import { COLORS, PRIORITY, SABOTAGE, VERSION, TICK } from './config.js';
import { rooms, roomAt } from './map.js';
import { Game } from './game.js';
import { Network } from './network.js';
import { View,minimap } from './view.js';
import { Audio } from './audio.js';

const $=id=>document.getElementById(id);
const options={quality:'normal',volume:.45,effects:true,alarms:true,debug:false,...read('settings',{})};
const keys=new Set();
const room=id=>rooms.find(r=>r.id===id);
const modal=$('modal'), body=$('modal-body'), title=$('modal-title');
const clock=n=>`${String(Math.floor(Math.max(0,n||0)/60)).padStart(2,'0')}:${String(Math.floor(Math.max(0,n||0)%60)).padStart(2,'0')}`;
const roles={crew:'시설 관리원',sab:'방해자'};
const stages={brief:'사건 확인',talk:'자유 토론',vote:'최종 투표',recap:'투표 결과'};
const symbols=['◆','▲','●','■'];
const tints=['#85efd2','#ffb879','#84b0ff','#f18bab'];
const cache=new Map();
const audio=new Audio(options);
const view=new View($('world'),movement);
let network, practice, state, modalType='', localClock, msgRate='↑0 / ↓0', lastTraffic={out:0,in:0}, sessionStatus='';
let taskUI, seenTask='', lastInput='', lastSend=0, stepAt=0, resultRound='', invite='', feedIndex=0;
let connecting=false;
const initial=new URL(location.href);
const invitedCode=(initial.searchParams.get('room')||'').toUpperCase();
const invitedBroker=initial.searchParams.has('broker')?Number(initial.searchParams.get('broker')):null;
const invitedPin=initial.hash.startsWith('#host=')?decodeURIComponentSafe(initial.hash.slice(6)):'';
$('nickname').value=read('nick','');
$('code').value=invitedCode;
view.quality=options.quality;

function decodeURIComponentSafe(value) { try{return decodeURIComponent(value);}catch{return '';} }
function read(key,fallback) {try{return JSON.parse(localStorage.getItem(`blackout/${key}`))??fallback;}catch{return fallback;}}
function save(key,value) {try{localStorage.setItem(`blackout/${key}`,JSON.stringify(value));}catch{}}
function make(tag,text='',className='') {
  const node=document.createElement(tag);node.textContent=text;
  if(className) node.className=className;
  return node;
}
function button(text,command,value) {
  const b=make('button',text);b.type='button';b.dataset.command=command;
  if(value!==undefined) b.dataset.value=value;
  return b;
}
function update(id,key,render) {
  const value=JSON.stringify(key);
  if(cache.get(id)===value) return;
  cache.set(id,value);render($(id));
}
function nameOf(id) {return state?.players.find(p=>p.id===id)?.name||'접속 종료';}
function action(type,data={}) {
  const msg={type,round:state?.round,...data};
  if(practice) practice.action(practice.host,msg);
  else network?.send(msg);
}

function movement() {
  if(state?.phase!=='play' || modal.open || state.paused || state.self.task || state.self.isolated) return {x:0,y:0};
  const has=(a,b)=>keys.has(a)||keys.has(b);
  return {x:Number(has('KeyD','ArrowRight'))-Number(has('KeyA','ArrowLeft')),
    y:Number(has('KeyS','ArrowDown'))-Number(has('KeyW','ArrowUp'))};
}

function setStatus(text) {
  sessionStatus=text;
  $('home-status').textContent=text;
  $('lobby-status').textContent=text;
  $('connection').textContent=practice?'오프라인 연습':text;
}
function exit(reason='') {
  clearInterval(localClock);
  practice=null;network=null;invite='';keys.clear();cache.clear();seenTask='';lastInput='';
  dismiss(false);
  onState(null);setStatus(reason);
}

async function connect(create) {
  if(connecting || network || practice || !$('nickname').reportValidity()) return;
  const nick=$('nickname').value.trim();
  if(!nick) {setStatus('닉네임을 입력하세요.');return;}
  const code=$('code').value.trim().toUpperCase();
  if(!create&&!/^[A-HJ-NP-Z2-9]{6}$/.test(code)){setStatus('초대받은 6자리 방 코드를 입력하세요.');return;}
  save('nick',nick);
  const exactInvite=!create && code===invitedCode;
  const selected=exactInvite && [0,1].includes(invitedBroker)?invitedBroker:null;
  connecting=true;$('create').disabled=true;$('join').disabled=true;
  const active=new Network({game:create?new Game():null,onState,onStatus:setStatus,onExit:exit});
  network=active;
  try {
    await active.open({name:nick,code:create?'':code,broker:selected,pin:exactInvite?invitedPin:''});
    const link=new URL(location.pathname,location.origin);
    link.searchParams.set('room',active.code);
    link.searchParams.set('broker',active.broker);
    const pin=create?active.keyPin:invitedPin;
    if(pin) link.hash=`host=${encodeURIComponent(pin)}`;
    invite=link.href;
    $('room-code').textContent=active.code;
  } catch(error) {
    exit(error.message);
  } finally {
    connecting=false;$('create').disabled=false;$('join').disabled=false;
  }
}
function startPractice() {
  if(connecting || network) return;
  practice=new Game(true);
  practice.host='practice';
  practice.join('practice',$('nickname').value.trim()||'수습 관리원');
  practice.start();
  setStatus('오프라인 연습');
  onState(practice.snapshot('practice'));
  let last=performance.now(),carry=0;
  localClock=setInterval(()=>{
    const now=performance.now();
    carry+=Math.min(now-last,250);last=now;
    while(carry>=TICK){practice.tick(TICK/1000);carry-=TICK;}
    onState(practice.snapshot('practice'));
  },TICK);
}

function onState(next) {
  const old=state;
  state=next;
  view.update(state);
  if(!next || old?.phase!==next.phase) {
    $('home').hidden=!!next;
    for(const section of ['lobby','meeting','end']) $(section).hidden=next?.phase!==section;
    $('hud').hidden=next?.phase!=='play';
    keys.clear();
    if(modal.open) dismiss(false);
  }
  if(!next) return;
  if(next.phase==='lobby') renderLobby();
  if(next.phase==='play') {
    renderHUD();
    if(next.round!==old?.round && !practice) {
      open('role',roles[next.self.role]);
      body.append(make('p',next.self.role==='crew'?'시설을 복구해 전력을 유지하고, 증언과 기록을 비교해 방해자를 찾아내세요.':
        '관리원인 척 행동하며 시설을 완전 정전으로 몰아넣으세요.'));
      if(next.self.role==='sab') body.append(make('p',`방해자 팀 · ${next.self.allies.map(nameOf).join(', ')}`));
      body.append(button('확인','dismiss'));
    }
    if(next.self.task?.id && seenTask!==next.self.task.id) {
      seenTask=next.self.task.id;
      showTask(next.self.task);
    } else if(!next.self.task && modalType==='task') dismiss(false);
    if(next.power<=0 && old?.power>0) audio.play('blackout');
    else if(next.power<=25 && old?.power>25) audio.play('warning');
    if(modalType==='camera') drawFeed();
    if(modalType==='control') renderControl();
    if(modalType==='isolated') renderIsolated();
  }
  if(next.phase==='meeting') {
    if(old?.phase!=='meeting') audio.play('meeting');
    if(next.meeting.stage==='recap' && old?.meeting?.stage!=='recap') audio.play('vote');
    renderMeeting();
  }
  if(next.phase==='end') {
    renderEnd();
    if(resultRound!==next.round) {
      resultRound=next.round;
      const won=next.winner.team===next.self.role;
      const totals=read('record',{games:0,wins:0});
      totals.games++;if(won) totals.wins++;
      save('record',totals);audio.play(won?'win':'loss');
    }
  }
}

function portrait(player) {
  const node=make('span','','portrait');
  node.style.setProperty('--player',COLORS[player.color]);
  node.setAttribute('aria-hidden','true');
  return node;
}
function playerCard(p,suffix) {
  const node=make('div','','player-card');
  const labels=make('span',p.name,'names');
  labels.append(make('small',suffix));
  node.append(portrait(p),labels);
  return node;
}
function renderLobby() {
  const me=state.players.find(p=>p.id===state.self.id),isHost=state.host===state.self.id;
  $('lobby-status').textContent=sessionStatus;
  $('player-count').textContent=`${state.players.length}/10`;
  update('roster',state.players,node=>node.replaceChildren(...state.players.map(p=>
    playerCard(p,!p.online?'재접속 대기':p.id===state.host?'방장':p.ready?'준비 완료':'대기 중'))));
  update('colors',state.players.map(p=>[p.id,p.color]),node=>node.replaceChildren(...COLORS.map((color,i)=>{
    const b=button('','color',i);b.style.setProperty('--player',color);
    b.setAttribute('aria-label',`색상 ${i+1}`);b.setAttribute('aria-pressed',me.color===i);
    b.disabled=state.players.some(p=>p.id!==me.id&&p.color===i);
    return b;
  })));
  update('enemy-count',[state.settings,isHost],node=>{
    node.disabled=!isHost;node.value=state.settings.enemies;
    $('reveal').disabled=!isHost;$('reveal').checked=state.settings.reveal;
  });
  $('ready').hidden=isHost;$('ready').textContent=me.ready?'준비 취소':'준비 완료';
  $('start').hidden=!isHost;$('start').disabled=!state.canStart;
  $('start-hint').textContent=state.players.length<4?'4명부터 시작할 수 있어요.':
    state.settings.enemies>=state.players.length/2?'현재 인원에 맞게 방해자 수를 줄여 주세요.':
      state.canStart?'모두 준비됐어요.':'참가자의 준비를 기다리는 중';
}
function renderHUD() {
  const me=state.players.find(p=>p.id===state.self.id);
  const area=me?.x!==undefined?roomAt(me.x,me.y):null;
  const station=room(state.station);
  const p=Math.ceil(state.power);
  $('timer').textContent=clock(Math.ceil(state.time));
  $('power').value=state.power;$('power-num').textContent=`${p}%`;
  $('location').textContent=state.self.isolated?'격리 관전':area?.name||'연결 통로';
  update('role',[state.self.role,state.self.isolated,!!practice],node=>node.replaceChildren(
    make('strong',state.self.isolated?'격리 상태':practice?'시설 연습':roles[state.self.role]||'',state.self.role==='sab'?'sab':'')));
  update('missions',[state.self.tasks,state.self.supplies,state.self.isolated,state.self.role],node=>{
    if(state.self.isolated) node.replaceChildren(button('관전 도구','isolated'));
    else node.replaceChildren(...(state.self.tasks||[]).map(id=>make('div',room(id).name)),
      ...(state.self.supplies?[make('div','배터리 운반 중 → 비상 전력실')]:[]));
  });
  const event=state.event;
  const alert=state.paused?'방장이 게임 탭으로 돌아오면 재개됩니다.':state.power<=0?`완전 정전 · ${Math.max(0,Math.ceil(30-state.blackout))}초 안에 전력을 복구하세요`:
    event?`${room(event.area)?.name} · ${SABOTAGE[event.key]?.name}`:state.power<=25?'비상 전력 단계':'';
  $('alert').hidden=!alert;$('alert').textContent=alert;
  $('interact-label').hidden=!station || state.self.isolated;
  $('interact-label').textContent=station?`E · ${station.name}`:'';
  $('interact').disabled=!station||state.self.isolated;
  $('ability').hidden=state.self.role!=='sab'||state.self.isolated;
  $('report').disabled=!state.self.report||!event||state.power<=0||!state.meetingAvailable||state.self.isolated||state.elapsed-event.at>45||
    me?.x===undefined||Math.hypot(me.x-room(event.area).x,me.y-room(event.area).y)>125;
  $('report').hidden=!!practice;
  $('debug').hidden=!options.debug;
  $('debug').textContent=`${view.fps} FPS · ${network?.rtt??'—'} ms · ${msgRate} B/s`;
}
function logs(node,entries,max=12) {
  node.classList.add('log-list');
  node.replaceChildren(...(entries.length?entries.slice(0,max).map(e=>{
    const line=make('div','','log-entry'),time=make('time',clock(e.at));
    line.append(time,document.createTextNode(`${room(e.area)?.name||'시설'} · ${e.text}`));return line;
  }):[make('p','표시할 기록이 없습니다.','muted')]));
}
function chatLog(node,entries) {
  const keep=node.scrollHeight-node.scrollTop-node.clientHeight<=45;
  node.replaceChildren(...entries.map(msg=>{
    const line=make('div','','message'),name=make('b',nameOf(msg.id));
    name.style.setProperty('--player',COLORS[state.players.find(p=>p.id===msg.id)?.color]||'#dce8ef');
    line.append(name,document.createTextNode(msg.text));
    return line;
  }));
  if(keep) node.scrollTop=node.scrollHeight;
}
function renderMeeting() {
  const m=state.meeting;
  $('meeting-stage').textContent=stages[m.stage];
  $('meeting-case').textContent=`${m.caller?nameOf(m.caller):'자동 경보'} · ${room(m.area)?.name||'중앙 회의실'} · 경과 ${clock(m.at)}`;
  $('meeting-timer').textContent=state.paused?'일시 정지':clock(Math.ceil(m.left));
  const canVote=m.stage==='vote'&&!m.voted&&!state.self.isolated;
  update('votes',[m.stage,m.voted,state.players],node=>{
    node.replaceChildren(...state.players.map(p=>{
      if(!canVote || p.isolated) return playerCard(p,p.isolated?'격리':p.online?'참가 중':'연결 끊김');
      const b=button(p.name,'vote',p.id);
      b.classList.add('vote-player');b.prepend(portrait(p));return b;
    }),...(canVote?[button('건너뛰기','vote','')]:[]));
  });
  const result=m.result;
  $('vote-result').textContent=result?
    `${result.ejected?`${nameOf(result.ejected)} 격리${result.role?` · ${roles[result.role]}`:''}`:'격리 없음'} · 과반 ${Math.floor(result.eligible/2)+1}표`+
    (result.tally.length?` · ${result.tally.map(([id,count])=>`${id?nameOf(id):'건너뛰기'} ${count}표`).join(' / ')}`:''):
    m.voted?'투표를 제출했습니다.':'';
  $('chat-input').disabled=!state.self.isolated && !['talk','vote'].includes(m.stage);
  $('chat-form').querySelector('button').disabled=$('chat-input').disabled;
  $('chat-input').placeholder=state.self.isolated?'격리된 참가자에게 보내기':'알리바이나 목격 정보를 공유하세요';
  update('chat-log',state.chat,node=>chatLog(node,state.chat));
  update('meeting-logs',state.logs,node=>logs(node,state.logs));
}
function renderEnd() {
  $('win').textContent=`${roles[state.winner.team]} 승리`;
  $('reason').textContent=state.winner.reason;
  $('again').hidden=$('back').hidden=state.host!==state.self.id;
  $('again').disabled=state.players.filter(p=>p.online).length<4;
  update('results',state.players,node=>node.replaceChildren(...state.players.map(p=>playerCard(p,`${roles[p.role]} · 미션 ${p.missions}회`))));
  update('end-logs',state.logs,node=>logs(node,state.logs,6));
}

function open(type,label) {
  keys.clear();
  if(modalType==='task' && type!=='task') action('cancel');
  modalType=type;title.textContent=label;body.replaceChildren();
  if(!modal.open) modal.showModal();
}
function dismiss(cancel=true) {
  if(cancel && modalType==='task') action('cancel');
  taskUI=null;modalType='';keys.clear();
  if(modal.open) modal.close();
}
function actions(...items) {
  const node=make('div','','dialog-actions');node.append(...items);return node;
}
function showTask(task) {
  open('task',room(task.target).name);
  const instructions={dial:'바늘이 표시 구간 안에 들어올 때 멈추세요.',pattern:'왼쪽 단자를 선택한 뒤, 오른쪽에서 같은 기호를 선택하세요.',sequence:'잠깐 나타나는 기호 순서를 기억하고 입력하세요.'};
  const info=make('p',instructions[task.type]);body.append(info);
  taskUI={task,info,answer:[],start:performance.now(),locked:false};
  if(task.type==='dial') {
    const c=make('canvas','','dial');c.width=c.height=180;
    taskUI.dial=c;
    body.append(c,button('바늘 멈추기','stop-dial'));
    return;
  }
  if(task.type==='pattern') {
    const wires=make('div','','wires'), left=make('div','','wire-side'), right=make('div','','wire-side');
    task.code.forEach((value,i)=>{
      const b=button(symbols[value],'wire-left',i);
      b.style.setProperty('--cue',tints[value]);left.append(b);
    });
    const ordered=task.code.slice(1).reverse().concat(task.code[0]);
    ordered.forEach(value=>{
      const b=button(symbols[value],'wire-right',value);
      b.style.setProperty('--cue',tints[value]);right.append(b);
    });
    wires.append(left,make('div','↔','wire-arrow'),right);
    taskUI.wire={left,right,selected:-1,links:new Map()};
    body.append(wires);
    return;
  }
  const cues=make('div','','task-cues'),controls=make('div','','task-inputs');
  task.code.forEach(i=>{const tag=make('span',symbols[i],'cue');tag.style.setProperty('--cue',tints[i]);cues.append(tag);});
  symbols.forEach((symbol,i)=>{
    const b=button(symbol,'symbol',i);b.dataset.symbol=i;b.style.setProperty('--cue',tints[i]);
    b.setAttribute('aria-label',`단자 ${i+1}`);controls.append(b);
  });
  taskUI.cues=cues;taskUI.controls=controls;
  if(task.type==='sequence') for(const b of controls.children) b.disabled=true;
  body.append(cues,controls);
}
function taskBeat(now) {
  const t=taskUI;
  if(!t || modalType!=='task') return;
  const age=(now-t.start)/1000;
  if(t.task.type==='sequence' && age>=2.05 && !t.cues.hidden) {
    t.cues.hidden=true;
    for(const b of t.controls.children) b.disabled=false;
  }
  if(t.dial) {
    const c=t.dial.getContext('2d'),r=68,angle=(age*110)%360,target=t.task.angle*Math.PI/180;
    c.clearRect(0,0,180,180);
    c.strokeStyle='#3a5266';c.lineWidth=9;c.beginPath();c.arc(90,90,r,0,Math.PI*2);c.stroke();
    c.strokeStyle='#85efd2';c.beginPath();c.arc(90,90,r,target-.47,target+.47);c.stroke();
    c.strokeStyle='#f1ccb1';c.lineWidth=4;c.beginPath();c.moveTo(90,90);
    c.lineTo(90+Math.cos(angle*Math.PI/180)*r,90+Math.sin(angle*Math.PI/180)*r);c.stroke();
    c.fillStyle='#e1edf1';c.beginPath();c.arc(90,90,5,0,Math.PI*2);c.fill();
    body.querySelector('[data-command=stop-dial]').disabled=age<3 || t.locked;
  }
  if(t.answer.length===t.task.code.length && !t.dial && age>=3 && !t.locked) completeTask();
}
function completeTask(angle) {
  if(!taskUI || taskUI.locked) return;
  const t=taskUI;t.locked=true;
  const success=t.dial?Math.abs(((angle-t.task.angle+540)%360)-180)<27:
    t.answer.every((n,i)=>n===t.task.code[i]);
  audio.play(success?'success':'error');
  t.info.textContent=success?'입력 완료':'이번 입력은 맞지 않았습니다.';
  action('finish',{id:t.task.id,code:t.answer,angle});
}
function interact() {
  if(state?.phase!=='play'||state.self.isolated) return;
  if(modal.open){dismiss();return;}
  const s=room(state.station);
  if(!s) return;
  audio.play('use');
  if(s.id==='assembly') {
    open('assembly',s.name);
    const b=button('긴급회의 소집','meeting');
    b.disabled=!!practice||!state.self.report||!state.meetingAvailable||state.power<=0;
    body.append(make('p','라운드마다 한 번 회의를 소집하거나 현장 신고를 할 수 있어요.'),b);
  } else if(s.id==='control') {
    open('control',s.name);renderControl();
  } else if(s.id==='security') {
    open('camera',s.name);feedIndex=0;renderCamera();
  } else if(['battery','backup'].includes(s.id)) {
    open('battery',s.name);
    const carry=button(s.id==='battery'?'충전된 배터리 운반':'배터리 인계','carry');
    carry.disabled=s.id==='battery'?state.self.supplies:!state.self.supplies;
    body.append(actions(button('장비 점검','task'),carry));
  } else if(s.task) action('task');
}
function renderControl() {
  const stamp=JSON.stringify([state.priority,state.logs,state.radio,state.event]);
  if(body.dataset.control===stamp && body.childElementCount) return;
  body.dataset.control=stamp;
  const list=make('div'),buttons=actions(...Object.entries(PRIORITY).map(([key,label])=>{
    const b=button(label,'priority',key);b.setAttribute('aria-pressed',state.priority===key);b.disabled=state.radio;return b;
  }));
  logs(list,state.logs);
  body.replaceChildren(make('p',state.radio?'통신 장애 · 관제 데이터 수신 중단':`우선 공급 · ${PRIORITY[state.priority]}`),buttons,make('h3','시설 기록'),list);
  if(state.event?.area==='control') body.append(button('자동문 복구','task'));
}
function renderCamera() {
  body.replaceChildren(make('p','보안 우선 공급과 시설 전력 25% 초과가 필요합니다.'),
    make('p','','muted'),make('canvas','','camera-feed'),
    actions(button('이전 구역','feed-prev'),button('다음 구역','feed-next')));
  const canvas=body.querySelector('canvas');canvas.width=440;canvas.height=250;
  if(state.event?.area==='security') body.append(button('보안 복구','task'));
  drawFeed();
}
function drawFeed() {
  const c=body.querySelector('canvas'),feed=state.feeds[feedIndex];
  if(!c) return;
  body.querySelector('.muted').textContent=feed?room(feed.area).name:'카메라 오프라인';
  c.hidden=!feed;
  if(feed) minimap(c,null,feed);
  const repair=body.querySelector('[data-command=task]');
  if(repair) repair.disabled=state.event?.area!=='security';
}
function renderIsolated() {
  if(!body.childElementCount) {
    body.append(make('p','회의실 주변을 관전할 수 있어요.'),button('개인 기호 퍼즐','ghost-puzzle'));
    const list=make('div','','chat-log');list.id='ghost-log';
    const form=make('form');form.id='ghost-form';
    const input=make('input');input.maxLength=160;input.placeholder='격리 채팅';input.setAttribute('aria-label','격리 채팅');
    const send=make('button','전송');form.append(input,send);body.append(list,form);
  }
  update('ghost-log',state.chat,node=>chatLog(node,state.chat));
}
function ghostPuzzle() {
  open('puzzle','개인 기호 퍼즐');
  const solution=Array.from(crypto.getRandomValues(new Uint8Array(5)),n=>n%4);
  const hint=make('p',solution.map(n=>symbols[n]).join('  '));
  let index=0;
  const b=symbols.map((symbol,n)=>{
    const item=button(symbol,'ghost-key');item.addEventListener('click',()=>{
      index=n===solution[index]?index+1:0;
      hint.textContent=index===solution.length?'완료':solution.slice(index).map(i=>symbols[i]).join('  ');
      if(index===solution.length) for(const key of b) key.disabled=true;
    });
    return item;
  });
  body.append(hint,actions(...b));
}
function settings() {
  open('settings','설정');
  const grid=make('div','','option-grid');
  const quality=make('select');quality.id='opt-quality';
  for(const [value,label] of [['low','낮음'],['normal','보통'],['high','높음']]) {
    const item=make('option',label);item.value=value;quality.append(item);
  }
  quality.value=options.quality;
  const volume=make('input');volume.id='opt-volume';volume.type='range';volume.min=0;volume.max=1;volume.step=.05;volume.value=options.volume;
  const fields=[['그래픽 품질',quality],['전체 음량',volume]];
  for(const [key,label] of [['effects','발소리 및 조작음'],['alarms','경고 및 결과음'],['debug','FPS 및 네트워크 표시']]) {
    const input=make('input');input.id=`opt-${key}`;input.type='checkbox';input.checked=options[key];
    fields.push([label,input]);
  }
  for(const [label,field] of fields) {
    const row=make('label',label);row.htmlFor=field.id;row.append(field);grid.append(row);
  }
  body.append(grid);
  if(state) body.append(make('hr'),button('방 나가기','leave'));
}
function help() {
  open('help','게임 방법');
  for(const text of [
    'WASD / 방향키 이동 · E 시설 사용 · Q 방해자 능력 · R 현장 신고 · Tab 지도 · Enter 채팅 · Esc 닫기',
    '관리원은 시설 점검과 배터리 운반으로 전력을 회복합니다. 관제실에서 발전·보안·통신·조명 중 우선 공급 대상을 고를 수 있습니다.',
    '방해자는 가짜 점검과 전력 교란으로 시설을 완전 정전 상태로 몰아넣습니다. 0%가 30초 동안 유지되거나 생존 관리원 수가 방해자 수 이하로 줄면 방해자가 승리합니다.',
    '회의에서 목격담과 시설 기록을 비교하세요. 과반을 얻은 참가자는 격리됩니다. 모든 방해자를 격리하거나 제한 시간까지 시설 전력을 지키면 관리원이 승리합니다.',
  ]) body.append(make('p',text));
}
function showMap() {
  if(modalType==='map'){dismiss();return;}
  open('map','시설 지도');const canvas=make('canvas','','map');canvas.width=880;canvas.height=580;body.append(canvas);
  minimap(canvas,state?.players.find(p=>p.id===state.self.id));
}

const commands={
  practice:startPractice,settings,help,patch(){
    open('patch','패치노트');
    body.append(make('h3',`v${VERSION}`),make('p','발전소 일러스트, 관리원 걷기 애니메이션, 게임 조작 화면 및 회의 화면 개편'));
    const stats=read('record',{games:0,wins:0});
    body.append(make('p',`이 브라우저의 전적 · ${stats.games}경기 ${stats.wins}승`));
  },
  leave(){ if(practice) exit();else network?.stop(); },
  dismiss, map:showMap, interact,
  ready(){action('ready');}, start(){action('start');}, restart(){action('restart');}, back(){action('back');},
  color(value){action('color',{color:Number(value)});},
  async copy(){
    if(!invite)return;
    try {await navigator.clipboard.writeText(invite);setStatus('초대 링크를 복사했습니다.');}
    catch {open('invite','초대 링크');const field=make('input');field.value=invite;field.readOnly=true;body.append(field);field.select();}
  },
  ability(){
    if(state?.phase!=='play'||state.self.role!=='sab'||state.self.isolated)return;
    if(modalType==='sabotage'){dismiss();return;}
    open('sabotage','시설 교란');
    body.append(make('p',state.cd>0?`다시 사용까지 ${Math.ceil(state.cd)}초`:'시설에서 발생시킬 사건을 선택하세요.'));
    body.append(actions(...Object.entries(SABOTAGE).map(([key,e])=>{const b=button(e.name,'sabotage',key);b.disabled=state.cd>0;return b;})));
  },
  sabotage(key){action('sabotage',{key});dismiss();},
  report(){if(!$('report').disabled) action('report');},
  meeting(){action('meeting');dismiss();},
  task(){action('task');dismiss(false);},
  carry(){action('carry');dismiss();},
  priority(key){action('priority',{key});},
  'feed-next'(){feedIndex=(feedIndex+1)%3;drawFeed();},
  'feed-prev'(){feedIndex=(feedIndex+2)%3;drawFeed();},
  notes(){
    open('notes','개인 메모');const field=make('textarea');field.id='notes-field';field.maxLength=1300;
    field.placeholder='목격한 장소, 시각, 플레이어를 기록하세요.';field.value=read('notes','');body.append(field);
  },
  vote(value){action('vote',{target:value});},
  symbol(value){
    const t=taskUI;
    if(!t || t.locked || t.answer.length>=t.task.code.length) return;
    t.answer.push(Number(value));t.cues.children[t.answer.length-1].classList.add('done');
  },
  'wire-left'(value){
    const t=taskUI;
    if(!t?.wire||t.locked)return;
    t.wire.selected=Number(value);
    for(const [i,b] of [...t.wire.left.children].entries()) b.setAttribute('aria-pressed',i===t.wire.selected);
  },
  'wire-right'(value){
    const t=taskUI;
    if(!t?.wire||t.locked||t.wire.selected<0)return;
    const wire=t.wire,v=Number(value),index=wire.selected;
    if(t.task.code[index]!==v){audio.play('error');t.info.textContent='기호가 같은 단자를 고르세요.';return;}
    wire.links.set(index,v);
    wire.left.children[index].disabled=true;
    wire.left.children[index].setAttribute('aria-pressed','false');
    for(const b of wire.right.children) if(Number(b.dataset.value)===v) b.disabled=true;
    wire.selected=-1;
    if(wire.links.size===t.task.code.length)t.answer=t.task.code.map((_,i)=>wire.links.get(i));
  },
  'stop-dial'(){if(taskUI)completeTask(((performance.now()-taskUI.start)/1000*110)%360);},
  isolated(){if(state?.self.isolated){open('isolated','격리 관전');renderIsolated();}},
  'ghost-puzzle':ghostPuzzle,
};
$('create').addEventListener('click',()=>connect(true));
$('connect').addEventListener('submit',event=>{event.preventDefault();connect(false);});
$('code').addEventListener('input',event=>{event.target.value=event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'');});
$('enemy-count').addEventListener('change',roomSettings);
$('reveal').addEventListener('change',roomSettings);
function roomSettings(){action('settings',{enemies:Number($('enemy-count').value),reveal:$('reveal').checked});}
modal.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
document.addEventListener('click',event=>{
  audio.unlock();
  const b=event.target.closest('[data-command]');
  if(b&&!b.disabled) commands[b.dataset.command]?.(b.dataset.value);
});
body.addEventListener('input',event=>{
  const field=event.target;
  if(field.id==='notes-field') save('notes',field.value);
  if(field.id.startsWith('opt-')) {
    options[field.id.slice(4)]=field.type==='checkbox'?field.checked:field.type==='range'?Number(field.value):field.value;
    view.quality=options.quality;save('settings',options);
  }
});
document.addEventListener('submit',event=>{
  if(!['chat-form','ghost-form'].includes(event.target.id)) return;
  event.preventDefault();
  const input=event.target.querySelector('input');
  if(!input.value.trim()) return;
  action('chat',{text:input.value});input.value='';
});
document.addEventListener('keydown',event=>{
  const key=event.code;
  if(event.target.matches('input,textarea,select') && key!=='Escape') return;
  if(key==='Escape'&&modal.open){event.preventDefault();dismiss();return;}
  if(state?.phase==='meeting') {
    if(key==='Enter'&&!modal.open&&!$('chat-input').disabled){event.preventDefault();$('chat-input').focus();}
    return;
  }
  if(state?.phase!=='play')return;
  if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key) && !modal.open) {
    event.preventDefault();keys.add(key);return;
  }
  if(event.repeat) return;
  const handler={Tab:'map',KeyE:'interact',KeyQ:'ability',KeyR:'report',Escape:'settings',Enter:'isolated'}[key];
  if(handler && (!modal.open || ['map','interact'].includes(handler))) {
    event.preventDefault();audio.unlock();commands[handler]();
  }
});
window.addEventListener('keyup',event=>keys.delete(event.code));
window.addEventListener('blur',()=>keys.clear());
document.addEventListener('visibilitychange',()=>{if(document.hidden)keys.clear();});
setInterval(()=>{
  const now=performance.now();
  taskBeat(now);
  if(state?.phase!=='play') return;
  const input=movement(),stamp=`${input.x}/${input.y}`;
  if(stamp!==lastInput || stamp!=='0/0'&&now-lastSend>=82) {
    lastInput=stamp;lastSend=now;action('move',input);
  }
  if(stamp!=='0/0'&&now-stepAt>=290){stepAt=now;audio.play('step');}
},32);
setInterval(()=>{
  const traffic={out:network?.bytesOut||0,in:network?.bytesIn||0};
  msgRate=`↑${Math.max(0,traffic.out-lastTraffic.out)} / ↓${Math.max(0,traffic.in-lastTraffic.in)}`;
  lastTraffic=traffic;
},1000);
