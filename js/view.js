import { TILE,rooms,doors,trace,move,spawn } from './map.js';
import { COLORS,SPEED } from './config.js';

import { W,H,art,engineer,drawBench } from './art.js';

function player(ctx,p,x,y,time,quality,myId) {
  const color=COLORS[p.color]||'#e8eff3';
  ctx.save();
  ctx.fillStyle='#20181091';
  ctx.beginPath();ctx.ellipse(x,y+3,20,7,0,0,Math.PI*2);ctx.fill();
  if(p.id===myId) {
    ctx.strokeStyle='#fff2ca';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.ellipse(x,y+3,19,8,0,0,Math.PI*2);ctx.stroke();
  }
  if(!engineer(ctx,p.color,x,y,p.angle,p.walk?Math.floor(time/85):1)) {
    ctx.fillStyle=color;
    ctx.beginPath();ctx.arc(x,y-12,10,0,Math.PI*2);ctx.fill();
  }
  if(p.supplies){ctx.fillStyle='#edc16a';ctx.fillRect(x+12,y-19,6,13);}
  if(p.busy&&quality!=='low'){ctx.fillStyle='#f7ca65';ctx.fillRect(x+18,y-21+Math.sin(time*.027)*4,4,4);}
  ctx.textAlign='center';ctx.font='800 13px system-ui';
  ctx.lineWidth=3;ctx.strokeStyle='#231b16';ctx.lineJoin='round';
  ctx.strokeText(p.name,x,y-55);
  ctx.fillStyle='#fff5db';ctx.fillText(p.name,x,y-55);
  ctx.restore();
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
    ctx.globalAlpha=.68;
    ctx.drawImage(art,-W*.50+Math.sin(now/18000)*18,-H*.53);
    ctx.restore();
  }

  drawGame(ctx,s,w,h,dt,now) {
    const zoom=Math.min(1.5,Math.max(1,h/510));
    ctx.save();ctx.scale(zoom,zoom);
    w/=zoom;h/=zoom;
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
    ctx.fillStyle=s.power<=0?'#080e19fa':s.power<=25?'#0c111ff2':'#0b1425d9';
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
    if(s.power<=25) {
      ctx.fillStyle=s.power<=0?'#57442543':'#6b302939';
      ctx.fillRect(cameraX,cameraY,w,h);
    }
    const light=ctx.createRadialGradient(pos.x,pos.y,r*.55,pos.x,pos.y,r);
    light.addColorStop(0,'#0b142500');
    light.addColorStop(1,'#0b1425bb');
    ctx.fillStyle=light;
    ctx.fillRect(pos.x-r,pos.y-r,2*r,2*r);
    ctx.restore();
    for(const room of rooms) {
      const b=room.bench;
      const x=b.x+b.w/2,y=b.y+b.h+2;
      if(Math.hypot(pos.x-x,pos.y-y)>r || !trace(pos.x,pos.y,x,y,s.closed)[2]) continue;
      drawBench(ctx,room);
      if(s.self.tasks?.includes(room.id)||s.event?.area===room.id) {
        ctx.save();
        ctx.strokeStyle=s.event?.area===room.id?'#ff745c':'#ffe26b';
        ctx.lineWidth=2.5;ctx.beginPath();ctx.roundRect(b.x-5,b.y-19,b.w+10,b.h+26,8);ctx.stroke();
        ctx.restore();
      }
    }
    if(s.closed) for(const d of doors) {
      const x=d.x*TILE,y=d.y*TILE;
      if(Math.hypot(pos.x-x,pos.y-y)>r+32) continue;
      ctx.fillStyle='#273348';ctx.fillRect(x,y,TILE,TILE*2);
      ctx.fillStyle='#f6825c';
      for(let i=0;i<5;i++)ctx.fillRect(x+4,y+5+10*i,TILE-8,4);
    }
    const visible=s.players.slice().sort((a,b)=>(a.y||0)-(b.y||0));
    for(const p of visible) {
      if(p.x===undefined || p.isolated || !p.online) {this.remote.delete(p.id);continue;}
      if(p.id===s.self.id) {
        if(input.x) this.facing=input.x<0?Math.PI:0;
        player(ctx,{...p,angle:this.facing||0,walk:!!(input.x||input.y)},pos.x,pos.y,now,this.quality,s.self.id);
        continue;
      }
      const dx=p.x-pos.x,dy=p.y-pos.y;
      const distance=Math.hypot(dx,dy);
      const forward=(dx*this.look[0]+dy*this.look[1])/(distance||1);
      const reach=s.power<=0&&!ghost?r*(.5+.5*Math.max(0,forward)):r;
      if(distance>reach || !trace(pos.x,pos.y,p.x,p.y,s.closed)[2]) continue;
      let visual=this.remote.get(p.id);
      if(!visual){visual={x:p.x,y:p.y};this.remote.set(p.id,visual);}
      const dist=Math.hypot(p.x-visual.x,p.y-visual.y);
      const alpha=dist>95?1:Math.min(1,dt*15);
      visual.x+=(p.x-visual.x)*alpha;visual.y+=(p.y-visual.y)*alpha;
      if(Math.abs(Math.cos(p.angle||0))>.25) visual.facing=p.angle;
      if(!trace(pos.x,pos.y,visual.x,visual.y,s.closed)[2]) continue;
      player(ctx,{...p,angle:visual.facing,walk:dist>1.8},visual.x,visual.y,now,this.quality,s.self.id);
    }
    ctx.restore();ctx.restore();
  }
}

export function minimap(canvas,point=null,feed=null,tasks=[],closed=false) {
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
  if(closed) for(const d of doors) {
    ctx.fillStyle='#ff6656';ctx.fillRect(d.x*TILE/W*width,d.y*TILE/H*height,10,2*TILE/H*height);
  }
  ctx.font='700 14px system-ui';ctx.textAlign='center';
  for(const r of rooms){
    const x=r.x/W*width,y=(r.y+27)/H*height;
    const nameWidth=ctx.measureText(r.name).width;
    ctx.fillStyle='#08101ce8';ctx.fillRect(x-nameWidth/2-4,y-11,nameWidth+8,17);
    ctx.fillStyle=tasks.includes(r.id)?'#ffe16c':'#e5eff6';ctx.fillText(r.name,x,y+2);
  }
  if(point?.x!==undefined){
    ctx.strokeStyle='#102027';ctx.lineWidth=2;ctx.fillStyle='#38ffbc';
    ctx.beginPath();ctx.arc(point.x/W*width,point.y/H*height,5,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
}
