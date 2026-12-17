export const TILE = 28;
export const COLS = 88;
export const ROWS = 58;

export const rooms = [
  { id:'aux', name:'보조 발전실', box:[4,5,14,10], color:'#316688', task:'pattern', value:7 },
  { id:'cool', name:'냉각실', box:[24,4,15,11], color:'#317c79', task:'dial', value:5 },
  { id:'comms', name:'통신실', box:[49,5,13,10], color:'#6a619d', task:'sequence', value:4 },
  { id:'lab', name:'연구실', box:[70,4,14,12], color:'#855d9c', task:'pattern', value:4 },
  { id:'main', name:'주 발전실', box:[4,24,17,12], color:'#a37440', task:'dial', value:10 },
  { id:'assembly', name:'중앙 회의실', box:[32,22,19,14], color:'#7d6b50' },
  { id:'control', name:'중앙 관제실', box:[64,24,19,12], color:'#427f91' },
  { id:'cargo', name:'물류 창고', box:[4,44,13,10], color:'#786648', task:'sequence', value:3 },
  { id:'battery', name:'배터리 저장실', box:[24,43,14,11], color:'#4f8b73', task:'pattern', value:6 },
  { id:'lounge', name:'휴게실', box:[44,44,11,10], color:'#856a6a', task:'sequence', value:3 },
  { id:'security', name:'보안실', box:[60,43,11,11], color:'#5678a7' },
  { id:'backup', name:'비상 전력실', box:[76,44,9,10], color:'#ab6551', task:'dial', value:9 },
];

const passages = [
  [[11,10],[11,29],[10,48],[30,48],[49,48],[65,48],[80,48],[80,29],[77,10],[55,10],[31,10],[11,10]],
  [[12,29],[34,29],[45,29],[54,30],[69,29],[80,29]],
  [[31,10],[31,17],[38,22],[38,28],[37,35],[30,41],[30,48]],
  [[55,10],[55,17],[48,22],[45,29],[46,37],[49,42],[49,48]],
  [[21,10],[21,18],[25,22],[26,29],[24,36],[17,41],[10,48]],
  [[65,10],[65,18],[60,22],[56,30],[59,37],[65,42],[65,48]],
  [[66,29],[71,38],[80,43],[80,48]],
];
const floor = new Uint8Array(COLS * ROWS);
function carve(x,y) {
  if (x>1 && y>1 && x<COLS-2 && y<ROWS-2) floor[y*COLS+x]=1;
}
for (const path of passages) {
  for (let i=1; i<path.length; i++) {
    const [a,b]=path[i-1], [c,d]=path[i], steps=Math.max(Math.abs(c-a),Math.abs(d-b));
    for (let j=0;j<=steps;j++) {
      const x=Math.round(a+(c-a)*j/steps), y=Math.round(b+(d-b)*j/steps);
      for (let dy=-2;dy<=2;dy++) for (let dx=-2;dx<=2;dx++) carve(x+dx,y+dy);
    }
  }
}
for (const room of rooms) {
  const [x,y,w,h]=room.box;
  for (let dy=0;dy<h;dy++) for(let dx=0;dx<w;dx++) {
    if (Math.min(dx,w-1-dx)+Math.min(dy,h-1-dy)>=2) carve(x+dx,y+dy);
  }
  room.x=(x+w/2)*TILE;
  room.y=(y+h/2)*TILE;
}
export const doors = [[26,27,26,31],[56,28,56,32]].map(([x,y,a,b])=>({x,y,a,b}));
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
export const stationAt = (p,closed) => rooms.find(r=>Math.hypot(r.x-p.x,r.y-p.y)<65 && trace(p.x,p.y,r.x,r.y,closed)[2]);
export const vision = power => power>75?335:power>50?275:power>25?200:power>0?140:95;
export const sight = s => vision(s.power)+(s.priority==='light' && s.power>0?35:0);
