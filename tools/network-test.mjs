import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Network } from '../js/network.js';
import { Game } from '../js/game.js';

const load=createRequire(import.meta.url);
const broker=load('aedes')();
const {WebSocketServer,createWebSocketStream}=load('ws');
globalThis.mqtt=load('mqtt');
const http=createServer();
const ws=new WebSocketServer({server:http,path:'/mqtt'});
ws.on('connection',socket=>broker.handle(createWebSocketStream(socket)));
await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
const port=http.address().port;
const brokers=[`ws://127.0.0.1:${port}/mqtt`];
const packets=[];
const clients=[];
broker.on('publish',(packet,client)=>{
  if(client && packet.topic.startsWith('blackout/')) packets.push({topic:packet.topic,payload:packet.payload.toString()});
});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(condition,label,ms=9000) {
  const end=Date.now()+ms;
  while(Date.now()<end) {
    if(condition())return;
    await wait(50);
  }
  throw Error(label);
}
const states=new Map();
const make=(name,game=null)=>{
  const net=new Network({game,brokers,onState:s=>states.set(name,s),onStatus:()=>{},onExit:reason=>net.exit=reason});
  clients.push(net);return net;
};
try {
  const game=new Game();
  const host=make('host',game);
  await host.open({name:'암호화 확인 방장'});
  const guests=await Promise.all(['one','two','three'].map(async name=>{
    const net=make(name);
    await net.open({name,code:host.code,broker:0,pin:host.keyPin});
    net.send({type:'ready'});
    return net;
  }));
  await until(()=>states.get('host')?.canStart,'준비 상태가 동기화되지 않습니다.');
  host.send({type:'start'});
  await until(()=>['host','one','two','three'].every(name=>states.get(name)?.phase==='play'),'게임 시작이 동기화되지 않습니다.');
  const [guest]=guests;
  const round=states.get('one').round;
  assert.ok(round);
  assert.ok(['crew','sab'].includes(states.get('one').self.role));
  assert.ok(states.get('one').players.every(p=>!('role' in p)));
  const x=game.players.get(guest.id).x;
  for(let i=0;i<5;i++) {
    guest.send({type:'move',round,x:1,y:0});
    await wait(90);
  }
  await until(()=>states.get('host').players.find(p=>p.id===guest.id)?.x>x+20,'게스트 이동을 다른 클라이언트에서 볼 수 없습니다.');
  const power=game.power;
  await until(()=>states.get('two').power<=power,'전력 동기화 실패');
  guest.client.stream.destroy();
  await until(()=>guest.client.connected && guest.rtt!==undefined,'자동 재접속 실패');
  await until(()=>states.get('one').phase==='play' && states.get('one').round===round,'재접속 뒤 상태 복구 실패');
  const caller=game.players.get(host.id);
  host.send({type:'meeting',round});
  await until(()=>states.get('one').phase==='meeting','게스트 회의 상태 동기화 실패');
  const mainPower=game.power;
  game.tick(5.2);
  await until(()=>states.get('one').meeting.stage==='talk','토론 시작 동기화 실패');
  guest.send({type:'chat',round,text:'TEST_PRIVATE_CHAT_982'});
  await until(()=>states.get('three').chat.some(m=>m.text==='TEST_PRIVATE_CHAT_982'),'채팅 동기화 실패');
  game.tick(60.1);
  await until(()=>states.get('one').meeting.stage==='vote','투표 시작 동기화 실패');
  guest.send({type:'vote',round,target:caller.id});
  await until(()=>states.get('one').meeting.voted,'투표 확인 동기화 실패');
  const vote=packets.findLast(p=>p.topic.endsWith('/up') && JSON.parse(p.payload).lane==='reliable' &&
    JSON.parse(p.payload).id===guest.id);
  assert.ok(vote);
  const peer=host.peers.get(guest.id);
  const seq=peer.in.reliable;
  guest.client.publish(vote.topic,vote.payload,{qos:1});
  await wait(180);
  assert.ok(peer.in.reliable>=seq);
  assert.equal(game.meeting.votes.size,1);
  assert.equal(game.meeting.votes.get(guest.id),caller.id);
  assert.equal(game.power,mainPower);
  const sent=packets.map(p=>p.payload).join('\n');
  for(const privateValue of ['암호화 확인 방장','TEST_PRIVATE_CHAT_982','"role"','"target"','"mission"']) {
    assert.ok(!sent.includes(privateValue),`평문 노출: ${privateValue}`);
  }
  await host.stop();
  await until(()=>guests.every(net=>net.stopped),'방장 종료 안내 실패');
  console.log('실제 로컬 MQTT/WebSocket 연결, 4인 입장, 이동·전력·회의·채팅·투표, 중복, 재접속, 메시지 평문 검사 통과');
} finally {
  await Promise.allSettled(clients.map(net=>net.stop()));
  ws.close();
  http.close();
  await new Promise(resolve=>broker.close(resolve));
}
