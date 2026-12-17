import { COLS,ROWS,TILE,rooms,openTile } from './map.js';
import { COLORS } from './config.js';

export const W=COLS*TILE,H=ROWS*TILE;
export const art=document.createElement('canvas');
art.width=W;art.height=H;
const paint=art.getContext('2d',{alpha:false});
const floor=new Path2D();
const scene={
  aux:[0,'#61777a'], cool:[0,'#536b60'], comms:[2,'#756776'], lab:[2,'#676887'],
  main:[0,'#9b754f'], assembly:[1,'#85624f'], control:[2,'#617581'], cargo:[3,'#72564d'],
  battery:[4,'#587f6c'], lounge:[1,'#86705c'], security:[2,'#4e6875'], backup:[4,'#776357'],
};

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

const source=new Image();
function atlasPart(index) {
  const w=source.naturalWidth/3,h=source.naturalHeight/2;
  return [index%3*w+2,Math.floor(index/3)*h+2,w-4,h-4];
}
const furnishings=new Map();
function prepareFurnishings() {
  for(let index=0;index<5;index++) {
    const furnishing=document.createElement('canvas');
    furnishing.width=furnishing.height=384;
    const layer=furnishing.getContext('2d');
    layer.drawImage(source,...atlasPart(index),0,0,384,384);
    layer.globalCompositeOperation='destination-in';
    for(const [x,y] of [[384,0],[0,384]]) {
      const matte=layer.createLinearGradient(0,0,x,y);
      matte.addColorStop(0,'#fff0');
      matte.addColorStop(.13,'#fff');
      matte.addColorStop(.89,'#fff');
      matte.addColorStop(1,'#fff0');
      layer.fillStyle=matte;
      layer.fillRect(0,0,384,384);
    }
    furnishings.set(index,furnishing);
  }
}
function roomArt(r) {
  const [x,y,w,h]=r.box.map(n=>n*TILE);
  const [index,color]=scene[r.id];
  paint.fillStyle=color+'99';
  paint.fillRect(x,y,w,h);
  const image=furnishings.get(index);
  if(image) {
    const width=w*(r.id==='assembly'?.60:.78),height=h*(r.id==='assembly'?.59:.71);
    paint.drawImage(image,r.x-width/2,y+8,width,height);
  }
  paint.strokeStyle='#291c175e';
  paint.lineWidth=2;
  paint.strokeRect(x+8,y+8,w-16,h-16);
  paint.save();
  paint.strokeStyle='#ffe0a99c';
  paint.lineWidth=1.8;
  paint.setLineDash([6,5]);
  paint.beginPath();paint.ellipse(r.x,r.y+3,29,19,0,0,Math.PI*2);paint.stroke();
  paint.restore();
  const badgeWidth=paint.measureText(r.name).width+25;
  const badgeX=r.x-badgeWidth/2,badgeY=y+h-38;
  paint.fillStyle='#352e27';
  paint.beginPath();paint.roundRect(badgeX,badgeY,badgeWidth,22,5);paint.fill();
  paint.strokeStyle='#a89772';
  paint.lineWidth=1.2;
  paint.stroke();
  paint.fillStyle='#fbebc8';
  paint.fillText(r.name,r.x,badgeY+15);
}

function drawFacility() {
  paint.fillStyle='#1b1b19';
  paint.fillRect(0,0,W,H);
  paint.save();
  paint.clip(floor,'evenodd');
  paint.fillStyle='#535651';
  paint.fillRect(0,0,W,H);
  if(source.naturalWidth) {
    const [x,y,w,h]=atlasPart(5);
    const hall=document.createElement('canvas');
    hall.width=420;hall.height=350;
    hall.getContext('2d').drawImage(source,x,y,w,h,0,0,hall.width,hall.height);
    paint.fillStyle=paint.createPattern(hall,'repeat');
    paint.fillRect(0,0,W,H);
    paint.fillStyle='#29262234';
    paint.fillRect(0,0,W,H);
  }
  paint.textAlign='center';
  paint.font='800 14px system-ui';
  rooms.forEach(roomArt);
  paint.restore();

  paint.lineCap='round';
  paint.lineJoin='round';
  paint.lineWidth=15;paint.strokeStyle='#282521';paint.stroke(floor);
  paint.lineWidth=9;paint.strokeStyle='#8d826e';paint.stroke(floor);
  paint.lineWidth=2;paint.strokeStyle='#ceba8f79';paint.stroke(floor);
}

drawFacility();
source.addEventListener('load',()=>{prepareFurnishings();drawFacility();});
source.src=new URL('../assets/facility.webp',import.meta.url).href;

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
