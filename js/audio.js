const tones={
  step:[85,.055,'triangle',.025],use:[410,.10,'sine',.07],success:[660,.18,'sine',.09],
  error:[180,.22,'triangle',.09],warning:[280,.32,'triangle',.10],blackout:[105,.65,'sawtooth',.06],
  meeting:[530,.32,'triangle',.12],vote:[370,.27,'sine',.09],win:[880,.55,'sine',.10],loss:[140,.55,'triangle',.10],
};
export class Audio {
  constructor(settings) {this.settings=settings;this.active=0;}
  unlock() {
    try {
      this.ctx ||= new AudioContext();
      if(this.ctx.state==='suspended') this.ctx.resume().catch(()=>{});
    } catch {}
  }
  play(type) {
    const ctx=this.ctx;
    const volume=Number(this.settings.volume);
    const group=['step','use','success','error'].includes(type)?'effects':'alarms';
    if(!ctx || ctx.state!=='running' || !volume || this.settings[group]===false || this.active>=5) return;
    const [frequency,length,wave,gain]=tones[type], now=ctx.currentTime;
    const node=ctx.createOscillator(), level=ctx.createGain();
    node.type=wave;node.frequency.setValueAtTime(frequency,now);
    node.frequency.exponentialRampToValueAtTime(frequency*(type==='win'?1.45:.68),now+length);
    level.gain.setValueAtTime(Math.max(.0002,volume*gain),now);
    level.gain.exponentialRampToValueAtTime(.0001,now+length);
    node.connect(level);level.connect(ctx.destination);
    this.active++;
    node.onended=()=>{this.active--;node.disconnect();level.disconnect();};
    node.start(now);node.stop(now+length);
  }
}
