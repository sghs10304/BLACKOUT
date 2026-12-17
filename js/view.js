import { TILE,COLS,ROWS,rooms,doors,openTile,trace,move,spawn } from './map.js';
import { COLORS,SPEED } from './config.js';

const W=COLS*TILE,H=ROWS*TILE;
const art=document.createElement('canvas');
art.width=W;art.height=H;
const paint=art.getContext('2d');
const line=(ctx,x,y,X,Y)=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke();};

function drawFacility() {
  paint.fillStyle='#090f17';paint.fillRect(0,0,W,H);
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) {
    if(!openTile(x,y)) {
      if((x+y)%5===0) {
        paint.fillStyle='#101b24';paint.fillRect(x*TILE+12,y*TILE+12,2,2);
      }
      continue;
    }
    const room=rooms.find(({box:[a,b,w,h]})=>x>=a && x<a+w && y>=b && y<b+h);
    const bx=x*TILE, by=y*TILE;
    paint.fillStyle=room?room.color+'3b':'#23323d';
    paint.fillRect(bx,by,TILE,TILE);
    paint.strokeStyle='#7890a21e';paint.lineWidth=1;
    paint.strokeRect(bx+.5,by+.5,TILE-1,TILE-1);
    if(!room && (x+y)%3===0) {paint.fillStyle='#7ea5ab70';paint.fillRect(bx+13,by+12,3,3);}
    paint.strokeStyle=room?.color||'#456576';
    paint.lineWidth=5;
    if(!openTile(x-1,y))line(paint,bx+2,by,bx+2,by+TILE);
    if(!openTile(x+1,y))line(paint,bx+TILE-2,by,bx+TILE-2,by+TILE);
    if(!openTile(x,y-1))line(paint,bx,by+2,bx+TILE,by+2);
    if(!openTile(x,y+1))line(paint,bx,by+TILE-2,bx+TILE,by+TILE-2);
  }
  rooms.forEach((room,i)=>{
    const [x,y,w,h]=room.box.map(n=>n*TILE);
    paint.save();
    paint.translate(room.x,room.y);
    const size=room.id==='assembly'?37:23;
    paint.fillStyle='#0b1620';paint.strokeStyle=room.color;paint.lineWidth=3;
    paint.beginPath();paint.roundRect(-size-6,-size-2,2*size+12,2*size+4,8);paint.fill();paint.stroke();
    paint.fillStyle=room.color;
    if(room.id==='assembly') {
      paint.beginPath();paint.ellipse(0,0,24,18,0,0,2*Math.PI);paint.fill();
      paint.strokeStyle='#ffd083';paint.strokeRect(-6,-6,12,12);
    } else {
      const n=2+i%3;
      for(let l=0;l<n;l++) {
        paint.fillRect(-size+5,-size+4+l*10,1.5*size-l*4,4);
        paint.fillStyle='#91ebd1';paint.fillRect(size-5,-size+4+l*10,3,4);paint.fillStyle=room.color;
      }
    }
    paint.restore();
    paint.fillStyle='#d7e4ec';paint.textAlign='center';paint.font='700 12px system-ui';
    paint.fillText(room.name,room.x,room.y+size+20);
    paint.fillStyle=room.color;
    for(let j=0;j<4;j++) paint.fillRect(x+TILE*2+j*11,y+h-16,7,2);
    paint.strokeStyle='#a9d2e73a';paint.strokeRect(x+w-49,y+24,24,14);
  });
}
drawFacility();

function player(ctx,p,x,y,time,quality,myId) {
  const active=p.busy||p.walk;
  const bob=active?Math.sin(time*.018)*2.6:0;
  const radius=p.id===myId?14:12;
  const color=COLORS[p.color]||'#e8eff3';
  ctx.save();ctx.translate(x,y);
  if(p.id===myId) {
    ctx.strokeStyle='#a2f5e8a0';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.ellipse(0,1,21,13,0,0,Math.PI*2);ctx.stroke();
  }
  ctx.fillStyle='#03080bc9';ctx.beginPath();ctx.ellipse(0,8,14,8,0,0,Math.PI*2);ctx.fill();
  ctx.translate(0,bob);
  ctx.fillStyle='#162635';
  ctx.fillRect(-9,5+(p.walk?bob:0),6,8);ctx.fillRect(3,5-(p.walk?bob:0),6,8);
  ctx.rotate(p.angle||0);
  ctx.fillStyle='#101923';ctx.fillRect(-12,-7,7,14);
  ctx.fillStyle=color;
  ctx.beginPath();ctx.roundRect(-radius+5,-11,radius+10,22,6);ctx.fill();
  ctx.fillStyle='#193847';ctx.beginPath();ctx.roundRect(1,-7,11,14,3);ctx.fill();
  ctx.fillStyle='#c0f6ee';ctx.fillRect(7,-5,2,8);
  if(p.supplies){ctx.fillStyle='#e6b665';ctx.fillRect(-15,-8,6,16);}
  if(p.busy && quality!=='low'){ctx.fillStyle='#eed38b';ctx.fillRect(15,Math.sin(time*.027)*4,3,3);}
  ctx.restore();
  ctx.fillStyle='#eef5f9';ctx.font='600 12px system-ui';ctx.textAlign='center';
  ctx.fillText(p.name,x,y-21);
}

export class View {
  constructor(canvas,keys) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d',{alpha:false});
    this.keys=keys;
    this.remote=new Map();
    this.pred=null;
    this.cam={x:spawn.x,y:spawn.y};
    this.quality='normal';
    this.look=[1,0];
    this.last=0;
    this.fps=60;
    this.frames=0;
    this.bytes=0;
    this.started=performance.now();
    this.frame=this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  update(s) {
    if(this.state?.round!==s?.round) { this.pred=null; this.remote.clear(); }
    this.state=s;
    const self=s?.players.find(p=>p.id===s.self.id);
    if(self?.x!==undefined && !this.pred) {
      this.pred={x:self.x,y:self.y};
      this.cam={...this.pred};
    }
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    const dt=Math.min((now-(this.last||now))/1000,.05);
    this.last=now;
    this.frames++;
    if(now-this.started>1000) {
      this.fps=Math.round(this.frames*1000/(now-this.started));this.frames=0;this.started=now;
    }
    const {canvas,ctx,state:s}=this;
    const width=canvas.clientWidth,height=canvas.clientHeight;
    const ratio=Math.min(devicePixelRatio||1,this.quality==='high'?1.7:this.quality==='low'?1:1.25);
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(canvas.width!==w || canvas.height!==h) {canvas.width=w;canvas.height=h;}
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.fillStyle='#080e14';ctx.fillRect(0,0,width,height);
    if(s?.phase==='play') this.drawGame(ctx,s,width,height,dt,now);
    else this.drawTitle(ctx,width,height,now);
  }

  drawTitle(ctx,w,h,now) {
    const scale=Math.max(w/1390,h/1050,.55);
    const offset=w*.61;
    ctx.save();ctx.translate(offset,h*.51);ctx.rotate(-.17);ctx.scale(scale,scale);
    ctx.globalAlpha=.9;
    ctx.drawImage(art,-W*.50+Math.sin(now/18000)*34,-H*.53);
    ctx.strokeStyle='#7ee5d12a';ctx.lineWidth=1;
    ctx.strokeRect(-W*.48,-H*.51,W-75,H-70);
    for(let i=0;i<9;i++){
      const room=rooms[i], x=room.x-W*.5,y=room.y-H*.53;
      ctx.fillStyle=i%2?'#77e2d1':'#f2a86c';
      ctx.globalAlpha=.45+.23*Math.sin(now/825+i);
      ctx.fillRect(x-2,y-2,4,4);
    }
    ctx.restore();
  }

  drawGame(ctx,s,w,h,dt,now) {
    const myself=s.players.find(p=>p.id===s.self.id);
    const ghost=s.self.isolated;
    const input=this.keys();
    const length=Math.hypot(input.x,input.y)||1;
    let pos=this.pred||spawn;
    if(ghost) pos=spawn;
    else if(myself?.x!==undefined) {
      const err=Math.hypot(myself.x-pos.x,myself.y-pos.y);
      if(err>58) { pos.x=myself.x;pos.y=myself.y; }
      if(!s.self.task) {
        move(pos,input.x*SPEED*dt/length,input.y*SPEED*dt/length,s.closed);
        if(input.x||input.y) this.look=[input.x/length,input.y/length];
      }
      const adjust=(input.x||input.y)?Math.min(1,dt*5):Math.min(1,dt*15);
      move(pos,(myself.x-pos.x)*adjust,(myself.y-pos.y)*adjust,s.closed);
    }
    this.cam.x+=(pos.x-this.cam.x)*Math.min(1,dt*13);
    this.cam.y+=(pos.y-this.cam.y)*Math.min(1,dt*13);
    const cameraX=Math.round(this.cam.x-w/2),cameraY=Math.round(this.cam.y-h/2);
    const offsetX=Math.max(cameraX,0),offsetY=Math.max(cameraY,0);
    const regionW=Math.min(W-offsetX,w+Math.min(0,cameraX)),regionH=Math.min(H-offsetY,h+Math.min(0,cameraY));
    ctx.save();ctx.translate(-cameraX,-cameraY);
    if(regionW>0&&regionH>0) ctx.drawImage(art,offsetX,offsetY,regionW,regionH,offsetX,offsetY,regionW,regionH);
    ctx.fillStyle=s.power<=0?'#020410d9':'#030812a8';
    ctx.fillRect(cameraX,cameraY,w,h);
    ctx.save();
    const r=ghost?235:s.range||100;
    const count=this.quality==='high'?128:80;
    ctx.beginPath();
    for(let n=0;n<count;n++){
      const a=n/count*Math.PI*2;
      const dot=Math.cos(a)*this.look[0]+Math.sin(a)*this.look[1];
      const range=s.power<=0&&!ghost?r*(.50+.50*Math.max(0,dot)):r;
      const [x,y]=trace(pos.x,pos.y,pos.x+Math.cos(a)*range,pos.y+Math.sin(a)*range,s.closed);
      if(n===0) ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.closePath();ctx.clip();
    if(regionW>0&&regionH>0) ctx.drawImage(art,offsetX,offsetY,regionW,regionH,offsetX,offsetY,regionW,regionH);
    if(s.closed) for(const d of doors){
      ctx.fillStyle='#dd9569';
      ctx.fillRect((d.x+.39)*TILE,d.y*TILE,5,(d.b-d.y+1)*TILE);
      ctx.fillStyle='#5b4c39';
      for(let i=d.y;i<=d.b;i++)ctx.fillRect(d.x*TILE,i*TILE+10,TILE,3);
    }
    for(const p of s.players) {
      if(p.x===undefined || p.isolated || !p.online) {this.remote.delete(p.id);continue;}
      if(p.id===s.self.id) {
        player(ctx,{...p,angle:Math.atan2(this.look[1],this.look[0]),walk:!!(input.x||input.y)},pos.x,pos.y,now,this.quality,s.self.id);
        continue;
      }
      let visual=this.remote.get(p.id);
      if(!visual){visual={x:p.x,y:p.y};this.remote.set(p.id,visual);}
      const dist=Math.hypot(p.x-visual.x,p.y-visual.y);
      const alpha=dist>95?1:Math.min(1,dt*15);
      visual.x+=(p.x-visual.x)*alpha;visual.y+=(p.y-visual.y)*alpha;
      player(ctx,{...p,walk:dist>1.8},visual.x,visual.y,now,this.quality,s.self.id);
    }
    ctx.restore();ctx.restore();
  }
}

export function minimap(canvas,point=null,feed=null) {
  const ctx=canvas.getContext('2d');
  const width=canvas.width,height=canvas.height;
  ctx.fillStyle='#090f17';ctx.fillRect(0,0,width,height);
  if(feed) {
    const r=rooms.find(item=>item.id===feed.area);
    const [x,y,w,h]=r.box.map(n=>n*TILE);
    ctx.drawImage(art,x,y,w,h,0,0,width,height);
    for(const p of feed.players) player(ctx,p,(p.x-x)*width/w,(p.y-y)*height/h,0,'low','');
    return;
  }
  ctx.drawImage(art,0,0,width,height);
  ctx.font='600 13px system-ui';ctx.textAlign='center';
  for(const r of rooms){
    const x=r.x/W*width,y=r.y/H*height;
    const nameWidth=ctx.measureText(r.name).width;
    ctx.fillStyle='#08101ce8';ctx.fillRect(x-nameWidth/2-4,y-11,nameWidth+8,17);
    ctx.fillStyle='#e5eff6';ctx.fillText(r.name,x,y+2);
  }
  if(point?.x!==undefined){
    ctx.strokeStyle='#102027';ctx.lineWidth=2;ctx.fillStyle='#89f6df';
    ctx.beginPath();ctx.arc(point.x/W*width,point.y/H*height,5,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
}
