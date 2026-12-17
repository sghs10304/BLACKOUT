export const TILE = 28;
export const COLS = 60;
export const ROWS = 42;

export const rooms = [
  { id:'aux', name:'보조 발전실', box:[3, 3, 9, 8], color:'#316688', task:'pattern', value:7 },
  { id:'cool', name:'냉각실', box:[17, 2, 10, 9], color:'#317c79', task:'dial', value:5 },
  { id:'comms', name:'통신실', box:[32, 4, 8, 8], color:'#6a619d', task:'sequence', value:4 },
  { id:'lab', name:'배양 연구실', box:[45, 2, 12, 10], color:'#855d9c', task:'pattern', value:4 },
  { id:'main', name:'주 발전실', box:[2, 15, 12, 11], color:'#a37440', task:'dial', value:10 },
  { id:'assembly', name:'중앙 회의실', box:[23, 14, 14, 12], color:'#7d6b50' },
  { id:'control', name:'중앙 관제실', box:[46, 16, 11, 9], color:'#427f91' },
  { id:'cargo', name:'물류 창고', box:[3, 31, 8, 8], color:'#786648', task:'sequence', value:3 },
  { id:'battery', name:'배터리 저장실', box:[15, 30, 9, 9], color:'#4f8b73', task:'pattern', value:6 },
  { id:'lounge', name:'휴게실', box:[28, 32, 8, 8], color:'#856a6a', task:'sequence', value:3 },
  { id:'security', name:'보안실', box:[40, 29, 8, 9], color:'#5678a7' },
  { id:'backup', name:'비상 전력실', box:[51, 31, 8, 9], color:'#ab6551', task:'dial', value:9 },
];

// Outer ring and two cross-lab shortcuts. All passage coordinates use the top-left tile.
const corridors = [
  [8,7,7,2],[13,5,2,4],[14,5,5,2],[22,8,14,2],[36,8,12,2],
  [6,8,2,12],[6,23,2,11],[51,8,2,13],[51,22,2,6],[51,26,6,2],[55,27,2,7],
  [6,35,14,2],[19,34,14,2],[32,35,13,2],[44,33,12,2],
  [8,19,43,2],
  [24,8,2,13],[33,21,2,14],
];
const floor=new Uint8Array(COLS*ROWS);
function carve(x,y,w,h) {
  for(let row=y;row<y+h;row++) floor.fill(1,row*COLS+x,row*COLS+x+w);
}
for(const path of corridors) carve(...path);
for(const room of rooms) {
  const [x,y,w,h]=room.box;
  carve(x,y,w,h);
  for(const col of [x,x+w-1]) {
    floor[y*COLS+col]=0;
    floor[(y+h-1)*COLS+col]=0;
  }
  // Recessed walls give each wing a distinct silhouette and break long sight lines.
  const recesses={
    assembly:[[0,9,3,3],[11,0,3,3]],main:[[0,0,3,3],[9,8,3,3]],
    control:[[8,0,3,3],[0,7,3,2]],lab:[[8,0,4,3],[0,7,4,3]],
    cool:[[0,7,4,2]],security:[[0,0,2,3]],battery:[[6,6,3,3]],
    backup:[[0,6,3,3]],aux:[[0,0,2,3]],
  };
  for(const [dx,dy,rw,rh] of recesses[room.id]||[]) {
    for(let row=y+dy;row<y+dy+rh;row++) floor.fill(0,row*COLS+x+dx,row*COLS+x+dx+rw);
  }
  room.x=(x+w/2)*TILE;
  room.y=(y+h/2)*TILE;
  // Physical footprint of the rear workbench. Keep incoming routes clear.
  const offset={main:2,control:-2,lab:-3,cargo:2,backup:0,lounge:-1}[room.id]||0;
  const width=room.id==='assembly'?4:3;
  const left=Math.floor(x+(w-width)/2)+offset;
  room.bench={x:left*TILE,y:(y+1)*TILE,w:width*TILE,h:2*TILE};
  for(let row=y;row<y+3;row++) floor.fill(0,row*COLS+left,row*COLS+left+width);
}
export const doors=[{x:18,y:19,a:18,b:20},{x:41,y:19,a:41,b:20}];
export function openTile(x,y,closed=false) {
  return x>=0 && x<COLS && y>=0 && y<ROWS && floor[y*COLS+x]===1 &&
    !(closed && doors.some(d=>x>=d.x && x<=d.a && y>=d.y && y<=d.b));
}
export function openPixel(x,y,closed) {
  return openTile(Math.floor(x/TILE),Math.floor(y/TILE),closed);
}
export function clear(x,y,closed,r=10) {
  return [-r,r].every(dx=>[-r,r].every(dy=>openPixel(x+dx,y+dy,closed)));
}
export function move(p,dx,dy,closed) {
  if (clear(p.x+dx,p.y,closed)) p.x+=dx;
  if (clear(p.x,p.y+dy,closed)) p.y+=dy;
}
export function trace(x,y,X,Y,closed) {
  const steps=Math.max(1,Math.ceil(Math.hypot(X-x,Y-y)/7));
  for(let i=1;i<=steps;i++) if(!openPixel(x+(X-x)*i/steps,y+(Y-y)*i/steps,closed)) {
    const t=(i-1)/steps;
    return [x+(X-x)*t,y+(Y-y)*t,false];
  }
  return [X,Y,true];
}
export function roomAt(x,y) {
  return rooms.find(r=>{ const [a,b,w,h]=r.box; return x>=a*TILE && y>=b*TILE && x<(a+w)*TILE && y<(b+h)*TILE; });
}
export const spawn = rooms.find(r=>r.id==='assembly');
export const stationAt = (p,closed) => rooms.find(r=>(Math.hypot(r.x-p.x,r.y-p.y)<68 || Math.hypot(r.bench.x+r.bench.w/2-p.x,r.bench.y+r.bench.h-p.y)<55) && trace(p.x,p.y,r.x,r.y,closed)[2]);
export const vision = power => power>75?185:power>50?157:power>25?130:power>0?103:78;
export const sight = s => vision(s.power)+(s.priority==='light' && s.power>0?20:0);
