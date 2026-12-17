export const VERSION = '0.2.0';
export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
export const COLORS = ['#6be2cf','#feac61','#8bafff','#f480a6','#c5e875','#c39aff','#ffd77a','#e7f0f4','#ff7c72','#66cfff'];
export const PRIORITY = { gen:'발전', security:'보안', comms:'통신', light:'조명' };
export const SABOTAGE = {
  drain:{ name:'전력 교란', cost:18, area:'main' },
  light:{ name:'조명 차단', cost:7, area:'cool' },
  door:{ name:'자동문 잠금', cost:6, area:'control' },
  camera:{ name:'보안 중단', cost:6, area:'security' },
  radio:{ name:'관제 교란', cost:6, area:'comms' },
};
export const SPEED=176, ROUND=420, TICK=50, MIN=4, MAX=10, GRACE=25;
export const MEETING={ brief:5, talk:60, vote:15, recap:5 };
