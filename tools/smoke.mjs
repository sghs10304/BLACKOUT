import assert from 'node:assert/strict';
import { SPEED } from '../js/config.js';
import { Game } from '../js/game.js';
import { COLS, ROWS, TILE, clear, move, openTile, isPassage, stationAt, rooms, spawn, trace } from '../js/map.js';

function reachable(closed) {
  const sx=Math.floor(spawn.x/TILE),sy=Math.floor(spawn.y/TILE);
  const seen=new Set([sy*COLS+sx]),queue=[[sx,sy]];
  for(let i=0;i<queue.length;i++) {
    const [x,y]=queue[i];
    for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
      const key=ny*COLS+nx;
      if(!openTile(nx,ny,closed)||seen.has(key)) continue;
      seen.add(key);queue.push([nx,ny]);
    }
  }
  return seen;
}
for(const closed of [false,true]) {
  const seen=reachable(closed);
  const count=Array.from({length:ROWS},(_,y)=>Array.from({length:COLS},(_,x)=>openTile(x,y,closed)?1:0)
    .reduce((a,b)=>a+b,0)).reduce((a,b)=>a+b,0);
  assert.equal(seen.size,count,'자동문 상태에 관계없이 모든 이동 칸 연결');
  for(const r of rooms) assert.ok(clear(r.x,r.y,closed),r.name);
}
for(const room of rooms) {
  for(const item of [room.bench,room.furniture]) {
    assert.ok(item,room.id);
    for(let y=item.y/TILE;y<(item.y+item.h)/TILE;y++) {
      for(let x=item.x/TILE;x<(item.x+item.w)/TILE;x++) {
        assert.ok(!isPassage(x,y),`${room.id} 가구가 통로 침범`);
      }
    }
  }
  const {x,y,w,h}=room.bench;
  const approach={x:x+w/2,y:y+h+TILE/2};
  assert.ok(clear(approach.x,approach.y,false),room.id);
  assert.equal(stationAt(approach,false)?.id,room.id);
}
assert.equal(trace(spawn.x,spawn.y,0,0,false)[2],false);
const edge={x:spawn.x,y:spawn.y};
for(let i=0;i<300;i++)move(edge,0,-9,false);
assert.ok(clear(edge.x,edge.y,false));

const game=new Game();
game.host='a';
for(const id of ['a','b','c','d']) {
  assert.ok(game.join(id,id.toUpperCase()));
  if(id!=='a') game.action(id,{type:'ready'});
}
assert.ok(game.canStart());
game.action('a',{type:'start'});
assert.equal(game.phase,'play');
const players=[...game.players.values()], sab=players.find(p=>p.role==='sab'), crewers=players.filter(p=>p.role==='crew');
assert.equal(crewers.length,3);
const crew=crewers[0];
function act(p,type,data={}) {game.action(p.id,{type,round:game.round,...data});}
const priv=game.snapshot(crew.id);
assert.ok(priv.players.every(p=>!Object.hasOwn(p,'role')&&!Object.hasOwn(p,'tasks')));
assert.deepEqual(priv.self.allies,[]);
const x=crew.x,y=crew.y;
act(crew,'move',{x:1,y:1});
game.tick(.05);
assert.ok(Math.abs(Math.hypot(crew.x-x,crew.y-y)-SPEED*.05)<.01);
const taskRoom=rooms.find(r=>r.id==='lab');
Object.assign(crew,{x:taskRoom.x,y:taskRoom.y,dx:0,dy:0});
act(crew,'task');
assert.ok(crew.task);
const completed=crew.task;
for(let i=0;i<66;i++)game.tick(.05);
const before=game.power;
act(crew,'finish',{id:completed.id,code:completed.code});
const repaired=game.power;
assert.ok(repaired>before);
const completion=game.snapshot(crew.id).self.completion;
assert.equal(completion.id,completed.id);
assert.equal(completion.gain,repaired-before);
assert.equal(game.snapshot(crewers[1].id).self.completion,null);
act(crew,'finish',{id:completed.id,code:completed.code});
assert.equal(game.power,repaired);
act(crew,'move',{x:9,y:0});
assert.equal(crew.dx,0);

Object.assign(crew,{x:spawn.x,y:spawn.y});
act(crew,'meeting');
assert.equal(game.phase,'meeting');
const frozen=game.power,frozenTime=game.remaining;
game.tick(5.2);
assert.equal(game.meeting.stage,'talk');
act(crew,'chat',{text:'<b>목격</b>'});
assert.equal(game.snapshot(crew.id).chat[0].text,'<b>목격</b>');
game.tick(60.2);
assert.equal(game.meeting.stage,'vote');
for(const p of crewers)act(p,'vote',{target:sab.id});
act(crew,'vote',{target:''});
assert.equal(game.meeting.votes.get(crew.id),sab.id);
assert.equal(game.snapshot(sab.id).meeting.result,null);
assert.ok(!Object.hasOwn(game.snapshot(sab.id).meeting,'votes'));
game.tick(15.2);
assert.equal(game.meeting.result.ejected,sab.id);
assert.equal(game.power,frozen);assert.equal(game.remaining,frozenTime);
game.tick(5.2);
assert.equal(game.winner.team,'crew');

game.start();
game.action(crew.id,{type:'move',round:'old-round',x:1,y:0});
assert.equal(crew.dx,0);
const intruder=players.find(p=>p.role==='sab');
game.sabotageCooldown=0;
act(intruder,'sabotage',{key:'drain'});
assert.equal(game.lastEvent,null,'원격 방해 거부');
game.tick(.3);
const main=rooms.find(r=>r.id==='main');
Object.assign(intruder,{x:main.x,y:main.y});
act(intruder,'sabotage',{key:'drain'});
assert.equal(game.lastEvent.area,'main');
assert.equal(game.snapshot(players.find(p=>p.role==='crew').id).players.find(p=>p.id===intruder.id).x,undefined);
assert.equal(clear(main.bench.x+20,main.bench.y+20,false),false);
game.power=0;
game.tick(15);
assert.equal(game.blackout,15);
game.recover(3);
assert.equal(game.blackout,0);
game.power=0;
game.tick(30);
assert.equal(game.winner.team,'sab');

game.start();
game.disconnect(crew.id);
game.tick(1);
assert.equal(crew.isolated,false);
assert.ok(game.reconnect(crew.id));
game.tick(26);
assert.equal(crew.isolated,false);
game.disconnect(crew.id);
game.tick(26);
assert.ok(crew.isolated);
console.log('맵 연결·충돌, 역할 보호, 동시 이동, 미션 중복, 회의·투표, 격리, 정전, 재접속 검사 통과');
