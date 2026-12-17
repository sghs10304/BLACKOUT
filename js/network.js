import { BROKERS, GRACE } from './config.js';

const enc=new TextEncoder(), dec=new TextDecoder();
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const to64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const from64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const uid=()=>crypto.randomUUID();
const fingerprint=async key=>to64(await crypto.subtle.digest('SHA-256',from64(key)));
export const roomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),byte=>alphabet[byte%32]).join('');

async function identity() {
  if(!crypto.subtle) throw Error('HTTPS 또는 localhost에서 접속해 주세요.');
  const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
  return {privateKey:keys.privateKey,pub:to64(await crypto.subtle.exportKey('raw',keys.publicKey))};
}

async function session(local,remote,context) {
  const publicKey=await crypto.subtle.importKey('raw',from64(remote),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const bits=await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},local.privateKey,256);
  const secret=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(context),info:enc.encode('BLACKOUT v1')},
    secret,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

const connectOpen=(url,clientId)=>new Promise((resolve,reject)=>{
  if(!globalThis.mqtt) return reject(Error('MQTT.js를 불러오지 못했습니다. 네트워크를 확인하고 새로고침하세요.'));
  const client=globalThis.mqtt.connect(url,{clientId,connectTimeout:4300,reconnectPeriod:0,keepalive:15,
    clean:true,queueQoSZero:false,resubscribe:true});
  client.on('error',()=>{});
  const timer=setTimeout(fail,4650);
  function fail() {
    clearTimeout(timer);
    client.end(true);
    reject(Error('브로커에 연결할 수 없습니다.'));
  }
  client.once('connect',()=>{clearTimeout(timer);client.removeListener('error',fail);resolve(client);});
  client.once('error',fail);
});

export class Network {
  constructor({ game=null, onState, onStatus, onExit, brokers=BROKERS }) {
    this.game=game;
    this.onState=onState;
    this.onStatus=onStatus;
    this.onExit=onExit;
    this.brokers=brokers;
    this.id=uid();
    this.peers=new Map();
    this.pending=new Map();
    this.inbox=Promise.resolve();
    this.inflight=0;
    this.generation=0;
    this.bytesIn=0;
    this.bytesOut=0;
  }

  async open({name,code='',broker=null,pin=''}) {
    this.name=name;
    this.code=code || roomCode();
    this.pin=pin;
    this.me=await identity();
    this.keyPin=await fingerprint(this.me.pub);
    this.root=`blackout/v1/${this.code}`;
    const candidates=broker===null?this.brokers.map((_,i)=>i):[broker];
    let issue;
    for(const index of candidates) {
      try {
        this.onStatus(`브로커 ${index+1} 연결 중`);
        this.broker=index;
        await this.tryBroker(this.brokers[index]);
        this.client.options.reconnectPeriod=1600;
        this.onStatus('연결됨');
        this.startHeartbeat();
        return;
      } catch(error) {
        issue=error;
        this.dropAttempt();
      }
    }
    throw issue || Error('연결할 수 없습니다.');
  }

  dropAttempt() {
    this.generation++;
    this.client?.end(true);
    this.client=null;
    this.remote=null;
    this.joined=false;
    this.rejectJoin=null;
    this.resolveJoin=null;
  }

  async tryBroker(url) {
    const generation=++this.generation;
    const client=await connectOpen(url,`bo-${this.id.slice(0,16)}`);
    if(this.stopped) { client.end(true); throw Error('연결이 취소됐습니다.'); }
    this.client=client;
    const topic=this.game?`${this.root}/up`:`${this.root}/down/${this.id}`;
    client.on('message',(_,message)=>{
      this.bytesIn+=message.length;
      if(message.length>36000 || this.inflight>=96 || this.generation!==generation) return;
      this.inflight++;
      this.inbox=this.inbox.then(async()=>{
        if(this.generation===generation) await this.receive(JSON.parse(message.toString()),generation);
      }).catch(()=>{}).finally(()=>this.inflight--);
    });
    client.on('close',()=>{
      if(this.generation===generation && this.joined && !this.stopped) {
        this.onStatus(this.game?'방장 연결이 끊겼습니다.':'연결 끊김 · 복구 중');
        if(this.game) this.stop('방장 연결이 종료돼 게임이 끝났습니다.');
      }
    });
    client.on('connect',()=>{
      if(this.generation!==generation || !this.joined || this.game) return;
      this.onStatus('상태 재동기화 중');
      client.subscribe(topic,{qos:1},error=>{
        if(!error && this.remote) this.wrap(this.remote,'up','ping',performance.now(),1).catch(()=>{});
      });
    });
    await new Promise((resolve,reject)=>client.subscribe(topic,{qos:1},error=>error?reject(error):resolve()));
    if(this.game) {
      this.game.host=this.id;
      this.game.join(this.id,this.name);
      this.joined=true;
      this.onState(this.game.snapshot(this.id));
      return;
    }
    let timer,retry;
    try {
      await new Promise((resolve,reject)=>{
        this.resolveJoin=resolve;
        this.rejectJoin=reject;
        timer=setTimeout(()=>reject(Error('방을 찾을 수 없습니다. 방 코드와 브로커를 확인하세요.')),4500);
        retry=setInterval(()=>this.hello(),950);
        this.hello();
      });
    } finally {
      clearTimeout(timer);
      clearInterval(retry);
    }
  }

  publish(path,msg,qos=1) {
    if(!this.client?.connected) return;
    const payload=JSON.stringify(msg);
    this.bytesOut+=payload.length;
    this.client.publish(`${this.root}/${path}`,payload,{qos});
  }

  hello() {
    this.publish('up',{t:'hello',id:this.id,key:this.me.pub});
  }

  wrap(peer,path,type,body,qos) {
    if(!qos) return this.seal(peer,path,type,body,'fast',0);
    const message=(peer.reliableQueue||Promise.resolve()).then(()=>this.seal(peer,path,type,body,'reliable',1));
    peer.reliableQueue=message.catch(()=>{});
    return message;
  }

  async seal(peer,path,type,body,lane,qos) {
    const seq=++peer.out[lane];
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=enc.encode(`${this.root}|${path}|${this.id}|${lane}|${seq}`);
    const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},peer.key,enc.encode(JSON.stringify({type,body})));
    if(!this.stopped || type==='close' || type==='leave') this.publish(path,
      {t:'box',id:this.id,seq,lane,iv:to64(iv),box:to64(box)},qos);
  }

  async unwrap(peer,msg,path,limit) {
    if(!['fast','reliable'].includes(msg.lane) || !Number.isSafeInteger(msg.seq) ||
      msg.seq<=peer.in[msg.lane] || typeof msg.iv!=='string' || typeof msg.box!=='string' ||
      msg.iv.length!==16 || msg.box.length>limit) return null;
    const aad=enc.encode(`${this.root}|${path}|${msg.id}|${msg.lane}|${msg.seq}`);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(msg.iv),additionalData:aad},peer.key,from64(msg.box));
    peer.in[msg.lane]=msg.seq;
    return JSON.parse(dec.decode(plain));
  }

  async makePeer(id,pub,host,guest) {
    return {id,pub,key:await session(this.me,pub,`${this.root}|${host}|${guest}`), last:performance.now(),
      in:{reliable:0,fast:0},out:{reliable:0,fast:0}, wire:0, packetCount:0, bucket:0, pendingState:false};
  }

  async receive(msg,generation) {
    if(!msg || typeof msg.id!=='string' || !/^[\da-f-]{36}$/.test(msg.id) || msg.id===this.id) return;
    if(this.game) await this.receiveHost(msg,generation);
    else await this.receiveGuest(msg,generation);
  }

  async receiveHost(msg,generation) {
    const id=msg.id, path=`down/${id}`;
    let peer=this.peers.get(id)||this.pending.get(id);
    const now=performance.now();
    if(msg.t==='hello' && typeof msg.key==='string' && msg.key.length===88) {
      if(peer && peer.pub!==msg.key || peer && now-peer.helloAt<500) return;
      if(!peer) {
        if(this.pending.size>=18) return;
        peer=await this.makePeer(id,msg.key,this.id,id);
        if(generation!==this.generation) return;
        this.pending.set(id,peer);
      }
      peer.helloAt=now;
      this.publish(path,{t:'offer',id:this.id,key:this.me.pub});
      return;
    }
    if(!peer || msg.t!=='box') return;
    if(now-peer.bucket>=1000) { peer.bucket=now; peer.packetCount=0; }
    if(++peer.packetCount>48) return;
    const event=await this.unwrap(peer,msg,'up',1600);
    if(!event || generation!==this.generation) return;
    peer.last=now;
    if(event.type==='join') {
      if(typeof event.body?.name!=='string') return;
      if(!this.peers.has(id)) {
        if(!this.game.join(id,event.body.name)) {
          await this.wrap(peer,path,'reject','게임이 진행 중이거나 방이 가득 찼습니다.',1);
          return;
        }
        this.pending.delete(id);
        this.peers.set(id,peer);
      }
      this.game.reconnect(id);
      await this.sendState(peer,1);
    }
    if(!this.peers.has(id)) return;
    if(event.type==='ping' && this.game.reconnect(id)) {
      await this.wrap(peer,path,'pong',event.body,1);
    }
    if(event.type==='act') {
      if(!this.game.players.get(id)?.online) return;
      if(event.body?.type!=='move' || msg.lane==='fast') this.game.action(id,event.body);
    }
    if(event.type==='leave') {
      this.game.disconnect(id,true);
      this.peers.delete(id);
    }
  }

  async receiveGuest(msg,generation) {
    const path=`down/${this.id}`;
    if(msg.t==='offer' && typeof msg.key==='string' && msg.key.length===88) {
      if(this.remote && (msg.id!==this.remote.id || msg.key!==this.remote.pub)) return;
      if(this.pin && await fingerprint(msg.key)!==this.pin) return;
      if(!this.remote) {
        const peer=await this.makePeer(msg.id,msg.key,msg.id,this.id);
        if(generation!==this.generation) return;
        this.remote=peer;
      }
      await this.wrap(this.remote,'up','join',{name:this.name},1);
      return;
    }
    const host=this.remote;
    if(!host || msg.id!==host.id || msg.t!=='box') return;
    const event=await this.unwrap(host,msg,path,32000);
    if(!event || generation!==this.generation) return;
    host.last=performance.now();
    if(event.type==='reject') this.rejectJoin?.(Error(event.body));
    if(event.type==='close') this.stop('방장이 방을 종료했습니다.');
    if(event.type==='pong') {
      this.rtt=Math.round(performance.now()-event.body);
      this.onStatus('연결됨');
    }
    if(event.type==='state' && Number.isSafeInteger(event.body?.wire) && event.body.wire>host.wire) {
      host.wire=event.body.wire;
      this.joined=true;
      this.resolveJoin?.();
      this.onState(event.body.state);
    }
  }

  async sendState(peer,qos,state=this.game.snapshot(peer.id)) {
    if(state) await this.wrap(peer,`down/${peer.id}`,'state',{wire:++peer.wire,state},qos);
  }

  send(action) {
    if(this.game) this.game.action(this.id,action);
    else if(this.joined && this.remote) {
      const qos=action.type==='move'?0:1;
      this.wrap(this.remote,'up','act',action,qos).catch(()=>{});
    }
  }

  broadcast() {
    this.onState(this.game.snapshot(this.id));
    const now=performance.now();
    for(const peer of this.peers.values()) {
      if(peer.pendingState || now-peer.last>6500) continue;
      const state=this.game.snapshot(peer.id);
      if(!state) continue;
      const stamp=JSON.stringify([state.round,state.phase,state.meeting?.stage,state.meeting?.voted,
        state.priority,state.event,state.self.task?.id,state.self.completion?.id,state.paused,state.players.map(p=>[p.id,p.ready,p.color,p.isolated,p.online]),
        state.chat.at(-1),state.winner]);
      const reliable=stamp!==peer.stamp || now-(peer.lastReliable||0)>1800;
      peer.pendingState=true;
      this.sendState(peer,reliable?1:0,state).then(()=>{
        peer.stamp=stamp;
        if(reliable) peer.lastReliable=now;
      }).catch(()=>{}).finally(()=>peer.pendingState=false);
    }
  }

  startHeartbeat() {
    let last=performance.now();
    let accumulated=0;
    this.started=last;
    this.clock=setInterval(()=>{
      const now=performance.now();
      if(this.game) {
        this.game.paused=typeof document!=='undefined' && document.hidden && this.game.phase!=='lobby';
        accumulated+=this.game.paused?0:Math.min(now-last,250);
        last=now;
        while(accumulated>=50) {
          this.game.tick(.05);
          accumulated-=50;
        }
      }
      if(this.game && now-this.started>75) {this.started=now;this.broadcast();}
    },50);
    this.beat=setInterval(()=>{
      const now=performance.now();
      if(this.game) {
        for(const [id,p] of this.pending) if(now-p.last>8500) this.pending.delete(id);
        for(const [id,p] of this.peers) {
          if(!this.game.players.has(id)) this.peers.delete(id);
          else if(now-p.last>5000 && this.game.players.get(id)?.online) this.game.disconnect(id);
        }
      } else if(this.remote) {
        const elapsed=now-this.remote.last;
        if(elapsed>(GRACE+5)*1000) {this.stop('방장과의 연결이 종료됐습니다.');return;}
        if(elapsed>5000) this.onStatus('방장 응답 대기 · 재연결 중');
        this.wrap(this.remote,'up','ping',now,1).catch(()=>{});
      }
    },1300);
  }

  async stop(reason='') {
    if(this.stopped) return;
    this.stopped=true;
    clearInterval(this.clock);
    clearInterval(this.beat);
    const closing=this.game?[...this.peers.values()].map(p=>this.wrap(p,`down/${p.id}`,'close',null,1)):
      this.remote?[this.wrap(this.remote,'up','leave',null,1)]:[];
    await Promise.race([Promise.allSettled(closing),delay(180)]);
    if(this.client?.connected) await delay(80);
    this.dropAttempt();
    this.onExit?.(reason);
  }
}
