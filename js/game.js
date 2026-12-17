import { COLORS, PRIORITY, SABOTAGE, SPEED, ROUND, MIN, MAX, GRACE, MEETING } from './config.js';
import { TILE, rooms, spawn, doors, move, trace, stationAt, roomAt, sight } from './map.js';

const taskRooms=rooms.filter(r=>r.task);
const shuffle=list=>list.map(value=>({value,key:crypto.getRandomValues(new Uint32Array(1))[0]}))
  .sort((a,b)=>a.key-b.key).map(entry=>entry.value);
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const meetingPhases=Object.keys(MEETING);
const stations=Object.fromEntries(rooms.map(r=>[r.id,r]));

export class Game {
  constructor(practice=false) {
    this.practice=practice;
    this.players=new Map();
    this.settings={ enemies:0, reveal:true };
    this.round='';
    this.phase='lobby';
    this.power=80;
    this.effects={};
    this.host='';
    this.logs=[];
    this.chat=[];
    this.isolatedChat=[];
  }

  join(id,name) {
    if (this.phase!=='lobby' || this.players.size>=MAX || typeof name!=='string' || !name.trim()) return false;
    const color=COLORS.findIndex((_,i)=>![...this.players.values()].some(p=>p.color===i));
    this.players.set(id,{id,name:name.trim().slice(0,18),color,ready:false,online:true,away:0,x:spawn.x,y:spawn.y});
    return true;
  }

  settingsValid(count=this.players.size) {
    return this.settings.enemies===0 || this.settings.enemies<count/2;
  }

  canStart() {
    return this.players.size>=MIN && this.settingsValid() && [...this.players.values()].every(p=>p.online && (p.ready || p.id===this.host));
  }

  start() {
    this.round=crypto.randomUUID();
    this.phase='play';
    this.remaining=ROUND;
    this.elapsed=0;
    this.blackout=0;
    this.power=80;
    this.effects={};
    this.priority='gen';
    this.logs=[];
    this.repairs=new Map();
    this.chat=[];
    this.isolatedChat=[];
    this.meeting=null;
    this.meetingCooldown=0;
    this.criticalMeeting=false;
    this.sabotageCooldown=12;
    this.winner=null;
    this.batteryReady=0;
    this.lastEvent=null;
    const players=[...this.players.values()];
    const enemies=this.practice?[]:shuffle(players).slice(0,this.settings.enemies || (players.length>=7?2:1));
    players.forEach((p,i)=>Object.assign(p,{
      role:enemies.includes(p)?'sab':'crew', isolated:false, ready:false,
      x:spawn.x+Math.cos(i*2.4)*60, y:spawn.y+Math.sin(i*2.4)*60,
      dx:0,dy:0,inputAge:1,report:true,tasks:shuffle(taskRooms.map(r=>r.id)).slice(0,4),
      task:null, completion:null, supplies:false, missions:0,lastRoom:'assembly', actionAt:0, lastChat:-Infinity,
    }));
    this.log('시설 가동 시작','assembly');
  }

  back() {
    this.phase='lobby';
    this.meeting=null;
    this.round='';
    for(const p of this.players.values()) if (!p.online) this.players.delete(p.id);
  }

  get closed() { return this.power<=50 || this.effects.door>0; }

  log(text,area) {
    this.logs.unshift({text,area,at:Math.floor(this.elapsed||0)});
    this.logs.length=Math.min(this.logs.length,24);
  }

  recover(amount) {
    this.power=clamp(this.power+amount,0,100);
    if(this.power>0) this.blackout=0;
  }

  isolate(p) {
    p.isolated=true;
    p.task=null;
    p.dx=p.dy=0;
  }

  disconnect(id,leave=false) {
    const p=this.players.get(id);
    if(!p) return;
    p.online=false;
    p.away=leave?0:GRACE;
    p.dx=p.dy=0;
    if(leave && this.phase==='lobby') this.players.delete(id);
  }

  reconnect(id) {
    const p=this.players.get(id);
    if(!p) return false;
    p.online=true;
    p.away=0;
    return true;
  }

  end(team,reason) {
    this.phase='end';
    this.winner={team,reason};
  }

  checkWin() {
    if(this.practice) return;
    const active=[...this.players.values()].filter(p=>!p.isolated);
    const sab=active.filter(p=>p.role==='sab').length;
    if(sab===0) this.end('crew','모든 방해자가 격리됐습니다.');
    else if(sab>=active.length-sab) this.end('sab','방해자가 시설 운영권을 장악했습니다.');
    else if(this.blackout>=30) this.end('sab','완전 정전이 30초 동안 지속됐습니다.');
    else if(this.remaining<=0 && this.power>0) this.end('crew','제한 시간까지 시설을 유지했습니다.');
  }

  tick(dt) {
    for(const p of this.players.values()) {
      if(p.online) continue;
      p.away-=dt;
      if(p.away>0) continue;
      if(this.phase==='lobby') this.players.delete(p.id);
      else if(this.phase==='play' || this.phase==='meeting') this.isolate(p);
    }
    if(this.phase==='meeting') {
      this.meeting.left-=dt;
      if(this.meeting.left<=0) this.advanceMeeting();
      return;
    }
    if(this.phase!=='play') return;
    this.elapsed+=dt;
    this.remaining=Math.max(0,this.remaining-dt);
    this.power=Math.max(0,this.power-dt*.2);
    if(this.power<=0) this.blackout+=dt;
    for(const key of Object.keys(this.effects)) this.effects[key]=Math.max(0,this.effects[key]-dt);
    for(const p of this.players.values()) {
      if(!p.online || p.isolated) continue;
      p.inputAge+=dt;
      const oldX=p.x, oldY=p.y;
      // A closing door never locks a player standing inside it.
      const insideDoor=doors.some(d=>p.x>=(d.x-.4)*TILE && p.x<(d.a+1.4)*TILE && p.y>=(d.y-.4)*TILE && p.y<(d.b+1.4)*TILE);
      if(p.inputAge<.4 && !p.task) move(p,p.dx*dt*SPEED,p.dy*dt*SPEED,this.closed && !insideDoor);
      if(p.task && this.elapsed-p.task.started>45) p.task=null;
      const area=roomAt(p.x,p.y)?.id || '';
      if(area!==p.lastRoom && ['main','battery','comms','security','control','cool'].includes(area)) {
        const [x,y,w,h]=stations[area].box;
        const direction=oldX<x*TILE?'서':oldX>=(x+w)*TILE?'동':oldY<y*TILE?'북':'남';
        this.log(`${direction}쪽 입구 · 익명 진입`,area);
      }
      p.lastRoom=area;
      if(p.x!==oldX || p.y!==oldY) p.angle=Math.atan2(p.y-oldY,p.x-oldX);
    }
    if(this.practice && this.blackout>=30) this.recover(80);
    this.checkWin();
  }

  callMeeting(p,report,automatic=false) {
    if(this.practice || this.power<=0 || this.elapsed<this.meetingCooldown) return;
    const near=stationAt(p,this.closed);
    const event=this.lastEvent;
    if(!automatic && (report ? !p.report || !event || this.elapsed-event.at>45 ||
      Math.hypot(p.x-stations[event.area].x,p.y-stations[event.area].y)>125 : near?.id!=='assembly' || !p.report)) return;
    if(!automatic) p.report=false;
    this.phase='meeting';
    this.chat=[];
    this.meeting={stage:'brief',left:MEETING.brief,caller:automatic?'':p.id,area:report?event.area:'assembly',
      at:Math.floor(this.elapsed),votes:new Map(),result:null};
    for(const player of this.players.values()) { player.task=null; player.dx=player.dy=0; }
  }

  advanceMeeting() {
    const item=this.meeting;
    if(item.stage==='recap') {
      this.phase='play';
      this.meeting=null;
      this.meetingCooldown=this.elapsed+35;
      this.checkWin();
      return;
    }
    const next=meetingPhases[meetingPhases.indexOf(item.stage)+1];
    item.stage=next;
    item.left=MEETING[next];
    if(next!=='recap') return;
    const tally=new Map();
    const voters=[...this.players.values()].filter(p=>!p.isolated);
    for(const p of voters) {
      const target=item.votes.get(p.id);
      if(target!==undefined) tally.set(target,(tally.get(target)||0)+1);
    }
    const ejected=voters.find(p=>(tally.get(p.id)||0)>voters.length/2);
    if(ejected) this.isolate(ejected);
    item.result={ ejected:ejected?.id || '', role:this.settings.reveal?ejected?.role:undefined,
      tally:[...tally], eligible:voters.length };
  }

  action(id,a) {
    const p=this.players.get(id);
    if(!p?.online || !a || typeof a.type!=='string') return;
    if(this.phase==='lobby') {
      if(a.type==='ready') p.ready=!p.ready;
      if(a.type==='color' && COLORS[a.color] && ![...this.players.values()].some(other=>other.id!==id && other.color===a.color)) p.color=a.color;
      if(id===this.host && a.type==='settings' && [0,1,2].includes(a.enemies)) this.settings={enemies:a.enemies,reveal:a.reveal===true};
      if(id===this.host && a.type==='start' && this.canStart()) this.start();
      return;
    }
    if(a.round!==this.round || this.paused) return;
    if(this.phase==='end') {
      if(id===this.host && a.type==='back') this.back();
      if(id===this.host && a.type==='restart') {
        this.back();
        if(this.players.size>=MIN && this.settingsValid()) this.start();
      }
      return;
    }
    if(a.type==='chat' && (p.isolated || this.phase==='meeting' && ['talk','vote'].includes(this.meeting.stage))) {
      const now=performance.now();
      if(typeof a.text==='string' && a.text.trim() && now-p.lastChat>=650) {
        p.lastChat=now;
        const chat=p.isolated?this.isolatedChat:this.chat;
        chat.push({id,text:a.text.trim().slice(0,160)});
        if(chat.length>45) chat.shift();
      }
      return;
    }
    if(p.isolated) return;
    if(this.phase==='meeting') {
      if(a.type==='vote' && this.meeting.stage==='vote' && !this.meeting.votes.has(id) &&
        (a.target==='' || this.players.has(a.target) && !this.players.get(a.target).isolated)) this.meeting.votes.set(id,a.target);
      return;
    }
    if(this.phase!=='play') return;
    if(a.type==='move') {
      if(![-1,0,1].includes(a.x) || ![-1,0,1].includes(a.y)) return;
      const length=Math.hypot(a.x,a.y)||1;
      p.dx=a.x/length; p.dy=a.y/length; p.inputAge=0;
      return;
    }
    const station=stationAt(p,this.closed);
    if(a.type==='cancel') { p.task=null; return; }
    if(a.type==='finish') {
      this.finishTask(p,a,station);
      return;
    }
    if(this.elapsed<p.actionAt) return;
    p.actionAt=this.elapsed+.25;
    if(a.type==='report' || a.type==='meeting') this.callMeeting(p,a.type==='report');
    if(a.type==='priority' && station?.id==='control' && Object.hasOwn(PRIORITY,a.key) && !this.effects.radio) {
      this.priority=a.key;
      this.log(`우선 공급 · ${PRIORITY[a.key]}`,'control');
    }
    if(a.type==='sabotage' && p.role==='sab' && !p.task && Object.hasOwn(SABOTAGE,a.key) &&
      roomAt(p.x,p.y)?.id===SABOTAGE[a.key]?.area) this.sabotage(a.key);
    if(a.type==='task' && station && (station.task || this.lastEvent?.area===station.id) && !p.task) this.beginTask(p,station);
    if(a.type==='carry' && station?.id==='battery' && !p.supplies && this.elapsed>=this.batteryReady) {
      p.supplies=true;
      this.batteryReady=this.elapsed+25;
    }
    if(a.type==='carry' && station?.id==='backup' && p.supplies) {
      p.supplies=false;
      if(p.role==='crew') {
        const before=this.power;
        this.recover(10);
        p.completion={id:crypto.randomUUID(),target:station.id,gain:this.power-before,elapsed:this.elapsed};
        p.missions++;
        this.log('비상 배터리 인계 완료','backup');
      }
    }
  }

  beginTask(p,station) {
    const target=station.id;
    const type=station.task||'pattern';
    const code=type==='pattern'?shuffle([0,1,2,3]):type==='dial'?
      Array.from(crypto.getRandomValues(new Uint8Array(3)),n=>1+n%9):
      Array.from(crypto.getRandomValues(new Uint8Array(5)),n=>n%4);
    p.task={id:crypto.randomUUID(),type,target,code,started:this.elapsed};
  }

  finishTask(p,a,station) {
    const t=p.task;
    if(!t || a.id!==t.id || station?.id!==t.target) return;
    const seconds=this.elapsed-t.started;
    if(seconds<2.8) return;
    p.task=null;
    const s=stations[t.target];
    const valid=Array.isArray(a.code) && a.code.length===t.code.length && t.code.every((value,i)=>a.code[i]===value);
    if(!valid) return;
    const before=this.power;
    p.completion={id:t.id,target:t.target,gain:0,elapsed:this.elapsed};
    if(p.role!=='crew') return;
    const assigned=p.tasks.includes(t.target);
    const urgent=this.lastEvent?.area===t.target;
    const key=`${p.id}/${t.target}`;
    if(!(this.repairs.get(key)?.round===this.round && this.elapsed-this.repairs.get(key).at<23)) {
      this.repairs.set(key,{round:this.round,at:this.elapsed});
      this.recover((assigned?(s.value||3):3)+(this.priority==='gen'?1:0)+(urgent?2:0));
      p.tasks=p.tasks.filter(target=>target!==t.target);
      p.missions++;
      this.log('시설 점검 완료',s.id);
    }
    p.completion.gain=this.power-before;
    if(urgent) {
      this.effects[this.lastEvent.key]=0;
      this.lastEvent=null;
      this.log('장애 복구 완료',s.id);
    }
  }

  sabotage(key) {
    if(!Object.hasOwn(SABOTAGE,key) || this.elapsed<this.sabotageCooldown) return;
    const event=SABOTAGE[key];
    this.recover(-event.cost);
    this.effects[key]=20;
    this.sabotageCooldown=this.elapsed+32;
    this.lastEvent={key,area:event.area,at:Math.floor(this.elapsed)};
    this.log(event.name,event.area);
    if(this.power>0 && this.power<=15 && !this.criticalMeeting && this.elapsed>=this.meetingCooldown) {
      this.criticalMeeting=true;
      this.callMeeting(this.players.get(this.host),true,true);
    }
  }

  snapshot(id) {
    const self=this.players.get(id);
    if(!self) return null;
    const all=[...this.players.values()];
    const camera=this.power>25 && this.priority==='security' && !this.effects.camera;
    const range=this.effects.light>0?Math.min(95,sight(this)):sight(this);
    const at=stationAt(self,this.closed);
    const cameras=['main','control','battery'];
    const players=all.map(p=>{
      const visible=p.id===id || !p.isolated && (self.isolated ?
        Math.hypot(p.x-spawn.x,p.y-spawn.y)<235 && trace(spawn.x,spawn.y,p.x,p.y,this.closed)[2] :
        Math.hypot(p.x-self.x,p.y-self.y)<=range && trace(self.x,self.y,p.x,p.y,this.closed)[2]);
      const view={id:p.id,name:p.name,color:p.color,online:p.online,ready:p.ready,isolated:!!p.isolated};
      if(visible && this.phase==='play') Object.assign(view,{x:p.x,y:p.y,angle:p.angle,busy:!!p.task,supplies:p.supplies});
      if(this.phase==='end') Object.assign(view,{role:p.role,missions:p.missions});
      return view;
    });
    const meeting=this.meeting;
    return {
      phase:this.phase,round:this.round,host:this.host,settings:this.settings,players,canStart:this.canStart(),
      paused:!!this.paused,meetingAvailable:this.elapsed>=this.meetingCooldown,
      self:{id,role:self.role,task:self.task,tasks:self.tasks,completion:self.completion,supplies:self.supplies,report:self.report,
        allies:self.role==='sab'?all.filter(p=>p.role==='sab').map(p=>p.id):[],isolated:!!self.isolated},
      power:this.power,time:this.remaining,elapsed:this.elapsed,blackout:this.blackout,closed:this.closed,range,
      priority:this.priority,event:this.lastEvent,cd:Math.max(0,this.sabotageCooldown-this.elapsed)||0,
      camera,radio:!!this.effects.radio,station:at?.id,
      feeds:camera && at?.id==='security' && !self.isolated ? cameras.map(area=>({area,players:all
        .filter(p=>!p.isolated && p.online && roomAt(p.x,p.y)?.id===area)
        .map(p=>({name:p.name,color:p.color,x:p.x,y:p.y}))})) : [],
      logs:this.phase==='end'? this.logs : this.phase==='meeting' || at?.id==='control' && !this.effects.radio ?
        this.logs.slice(0,this.priority==='comms'?18:8) : [],
      chat:self.isolated?this.isolatedChat:this.chat,
      meeting:meeting?{stage:meeting.stage,left:meeting.left,caller:meeting.caller,area:meeting.area,at:meeting.at,
        voted:meeting.votes.has(id),result:meeting.result}:null,
      winner:this.winner,
    };
  }
}
