import { COLS,ROWS,TILE,rooms,openTile } from './map.js';
import { COLORS } from './config.js';

export const W=COLS*TILE,H=ROWS*TILE;
export const art=document.createElement('canvas');
art.width=W;art.height=H;
const paint=art.getContext('2d',{alpha:false});
const floor=new Path2D();
function traceWalls() {
  const edges=[];
  const starts=new Map();
  const stride=COLS+1;
  const steps=[1,stride,-1,-stride];
  function edge(from,direction) {
    const side={from,to:from+steps[direction],direction,used:false};
    const list=starts.get(from)||[];
    list.push(side);starts.set(from,list);
    edges.push(side);
  }
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) {
    if(!openTile(x,y)) continue;
    const top=y*stride+x;
    if(!openTile(x,y-1)) edge(top,0);
    if(!openTile(x+1,y)) edge(top+1,1);
    if(!openTile(x,y+1)) edge(top+stride+1,2);
    if(!openTile(x-1,y)) edge(top+stride,3);
  }
  const rank=[1,0,3,2];
  for(const origin of edges) {
    if(origin.used) continue;
    const corners=[];
    let side=origin;
    do {
      side.used=true;
      const next=starts.get(side.to).filter(candidate=>!candidate.used||candidate===origin)
        .sort((a,b)=>rank[(a.direction-side.direction+4)%4]-rank[(b.direction-side.direction+4)%4])[0];
      if(!next) break;
      if(next.direction!==side.direction) corners.push({
        x:(side.to%stride)*TILE,y:Math.floor(side.to/stride)*TILE,before:side.direction,after:next.direction,
      });
      side=next;
    } while(side!==origin);
    if(corners.length<3) continue;
    const dx=[1,0,-1,0],dy=[0,1,0,-1],radius=8;
    corners.forEach(({x,y,before,after},i)=>{
      const X=x-dx[before]*radius,Y=y-dy[before]*radius;
      if(i===0) floor.moveTo(X,Y);
      else floor.lineTo(X,Y);
      floor.quadraticCurveTo(x,y,x+dx[after]*radius,y+dy[after]*radius);
    });
    floor.closePath();
  }
}
traceWalls();

const props=new Image();
const ink='#172435';
function panel(x,y,w,h,r,fill,outline=ink,line=2) {
  paint.beginPath();paint.roundRect(x,y,w,h,r);
  paint.fillStyle=fill;paint.fill();
  if(outline){paint.strokeStyle=outline;paint.lineWidth=line;paint.stroke();}
}
function stripe(x,y,width,height,color) {
  paint.fillStyle=color;paint.fillRect(x,y,width,height);
}

function labRoom(room) {
  const [x,y,w,h]=room.box.map(n=>n*TILE);
  const accent=room.color;
  paint.save();
  paint.translate(x,y);
  panel(0,0,w,h,10,'#8d9c9d',null);
  panel(8,8,w-16,h-16,16,'#b2bcba','#556e81',3);
  panel(15,15,w-30,h-30,15,accent+'29','#f1f4e579',2);
  // Broad enamel panels and inlaid perimeter rails.
  for(let i=54;i<h-30;i+=62) {
    stripe(18,i,w-36,1,'#425a7330');
    stripe(18,i+1,w-36,1,'#faffff41');
  }
  for(const left of [23,w-37]) {
    for(const top of [34,h-64]) {
      panel(left,top,14,30,3,'#5e7282','#3a5165',1);
      for(let k=0;k<5;k++) stripe(left+3,top+4+k*5,8,2,'#21384b');
    }
  }
  // Wall service strips and embedded glass inspection ports.
  const center=room.x-x,mid=room.y-y;
  const [tx,ty,tw,th]=room.box;
  for(const side of [-1,1]) {
    const edge=side<0?tx:tx+tw-1;
    const edgeX=side<0?7:w-19;
    for(let row=1;row<th-1;row++) {
      if(!openTile(edge,ty+row)||openTile(edge+side,ty+row))continue;
      const top=row*TILE;
      panel(edgeX,top,12,TILE+1,2,'#496277','#253e57',1);
      stripe(edgeX+3,top+2,6,TILE-4,row%3===0?'#e2fbff':'#7591a3');
      stripe(edgeX+1,top+2,2,TILE-4,accent);
    }
  }
  for(let col=1;col<tw-1;col++) {
    if(!openTile(tx+col,ty)||openTile(tx+col,ty-1))continue;
    const X=col*TILE;
    panel(X,4,TILE,17,2,'#455c73','#243950',1);
    stripe(X+2,6,TILE-4,4,'#a6bdca');
    stripe(X+4,13,TILE-8,4,accent);
  }
  for(const offset of [-1,1]) {
    const col=offset<0?tx-1:tx+tw;
    for(let row=0;row<th;row++) {
      if(!openTile(col,ty+row)||!openTile(col-offset,ty+row))continue;
      const X=offset<0?0:w-7;
      stripe(X,row*TILE,7,TILE,'#435469');
      for(let i=0;i<3;i++) stripe(X,row*TILE+i*10,7,5,accent);
    }
  }

  if(room.id==='assembly') {
    for(const [text,dx,dy] of [['◀ 발전',-119,7],['관제 ▶',119,7],['휴게실 ▼',0,89]]) {
      paint.font='bold 13px system-ui';paint.fillStyle='#365a72';
      paint.fillText(text,center+dx,mid+dy);
    }
  }
  paint.restore();
}

function furniture(room) {
  const item=room.furniture;
  if(!item) return;
  const {x,y,w,h,kind}=item;
  paint.save();
  paint.translate(x,y);
  panel(0,1,w,h-1,5,'#233643');
  panel(1,0,w-2,h-6,5,'#9dacaf');
  switch(kind) {
    case 'shelf':
      for(let n=0;n<3;n++) {
        panel(5+n*16,3,14,15,2,['#9a795c','#977f68','#778d95'][n]);
        stripe(8+n*16,7,7,3,'#d9ccb0');
      }
      stripe(3,h-8,w-6,3,'#5e7178');
      break;
    case 'samples':
      panel(5,3,w-10,h-12,4,'#3a595a');
      for(let n=0;n<5;n++) {
        panel(9+n*8,5,5,10,2,n%2?'#b8d191':'#83d1bb',null);
        stripe(9+n*8,4,5,2,'#c6ded5');
      }
      break;
    case 'locker':
      panel(3,3,w-6,h-7,3,'#748992');
      for(const left of [5,29]) {
        panel(left,4,21,h-10,2,'#aebcb9');
        stripe(left+13,10,5,2,'#394d55');
        stripe(left+4,7,7,2,'#637b81');
      }
      break;
    case 'sink':
      panel(4,3,25,h-10,5,'#5b737c');
      panel(7,7,19,h-16,4,'#345563',null);
      panel(15,1,5,7,2,'#d4dce0',null);
      panel(37,5,10,12,3,'#77bcb0',null);
      stripe(39,3,6,3,'#e0e8df');
      break;
    case 'cart':
      panel(4,3,w-8,h-9,3,'#58757b');
      panel(7,6,15,11,3,'#96bbbb');
      panel(28,5,16,12,2,'#d1a27c');
      for(const left of [5,w-10]) panel(left,h-5,6,5,2,'#1e3037',null);
      break;
    case 'bench':
      panel(3,2,w-6,7,3,'#496868');
      panel(3,10,w-6,12,4,'#7bad9f');
      stripe(w/2-1,10,2,11,'#4d7471');
      break;
  }
  paint.restore();
}

function drawFacility() {
  paint.fillStyle='#101725';paint.fillRect(0,0,W,H);
  paint.lineJoin='round';
  paint.save();
  paint.translate(0,-10);
  paint.strokeStyle='#080f1a';paint.lineWidth=31;paint.stroke(floor);
  paint.strokeStyle='#425973';paint.lineWidth=24;paint.stroke(floor);
  paint.strokeStyle='#94acbd';paint.lineWidth=12;paint.stroke(floor);
  paint.restore();
  paint.save();paint.clip(floor,'evenodd');
  paint.fillStyle='#728695';paint.fillRect(0,0,W,H);
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) {
    if(!openTile(x,y)) continue;
    const X=x*TILE,Y=y*TILE;
    if(!openTile(x,y-1)) stripe(X,Y+8,TILE,3,'#ccb878');
    if(!openTile(x,y+1)) stripe(X,Y+TILE-11,TILE,3,'#ccb878');
    if(!openTile(x-1,y)) stripe(X+8,Y,3,TILE,'#ccb878');
    if(!openTile(x+1,y)) stripe(X+TILE-11,Y,3,TILE,'#ccb878');
    if(x%2===0) stripe(X,Y,1,TILE,'#34465955');
    if(y%2===0) stripe(X,Y,TILE,1,'#34465955');
  }
  rooms.forEach(labRoom);
  paint.lineWidth=19;paint.strokeStyle='#14253844';paint.stroke(floor);
  paint.restore();
  paint.lineWidth=8;paint.strokeStyle=ink;paint.stroke(floor);
  paint.lineWidth=3;paint.strokeStyle='#7390a5';paint.stroke(floor);
  rooms.forEach(furniture);
  rooms.forEach(room=>drawBench(paint,room));
}
export function drawBench(ctx,room) {
  const index=rooms.indexOf(room);
  const {x,y,w,h}=room.bench;
  ctx.save();
  ctx.fillStyle='#142132';ctx.beginPath();ctx.roundRect(x,y,w,h,7);ctx.fill();
  ctx.fillStyle='#4a657f';ctx.fillRect(x+2,y+2,w-4,h-5);
  if(props.naturalWidth) {
    const sx=index%4*225,sy=Math.floor(index/4)*220;
    ctx.drawImage(props,sx,sy,225,220,x+2,y+1,w-4,h-4);
  }
  ctx.fillStyle='#ffda53';ctx.fillRect(x+w/2-13,y+h-4,26,2);
  ctx.restore();
}
drawFacility();
props.onload=drawFacility;
props.src=new URL('../assets/lab.webp',import.meta.url).href;

const frameWidth=92,frameHeight=104;
const sprite=new Image();
const uniforms=[];
sprite.addEventListener('load',()=>{
  const buffer=document.createElement('canvas');
  buffer.width=sprite.naturalWidth;buffer.height=sprite.naturalHeight;
  const ctx=buffer.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(sprite,0,0);
  const pixels=ctx.getImageData(0,0,buffer.width,buffer.height);
  for(const color of COLORS) {
    const tinted=document.createElement('canvas');
    tinted.width=buffer.width;tinted.height=buffer.height;
    const layer=tinted.getContext('2d');
    const out=layer.createImageData(buffer.width,buffer.height);
    const [red,green,blue]=color.match(/[\da-f]{2}/gi).map(channel=>parseInt(channel,16));
    out.data.set(pixels.data);
    for(let i=0;i<out.data.length;i+=4) {
      const r=pixels.data[i],g=pixels.data[i+1],b=pixels.data[i+2];
      // The reflective strips, hands, face and accessories retain their original colors.
      if(!pixels.data[i+3] || r<135 || r-g<52 || g-b<34 || b>65) continue;
      const light=(r*.68+g*.32)/220;
      out.data[i]=red*light;out.data[i+1]=green*light;out.data[i+2]=blue*light;
    }
    layer.putImageData(out,0,0);
    uniforms.push(tinted);
  }
});
sprite.src=new URL('../assets/engineer.webp',import.meta.url).href;

export function engineer(ctx,color,x,y,angle=0,steps=0,scale=1) {
  const sheet=uniforms[color]||(sprite.complete&&sprite.naturalWidth?sprite:null);
  if(!sheet) return false;
  const pose=steps%6;
  ctx.save();
  ctx.translate(x,y);
  if(Math.cos(angle)<-.15) ctx.scale(-1,1);
  const w=53*scale,h=w*frameHeight/frameWidth;
  ctx.drawImage(sheet,pose%3*frameWidth,Math.floor(pose/3)*frameHeight,frameWidth,frameHeight,-w/2,-h+6*scale,w,h);
  ctx.restore();
  return true;
}
