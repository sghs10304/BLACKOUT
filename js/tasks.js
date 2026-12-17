const icons=['◆','▲','●','■'];
const colors=['#51e7c5','#ffac57','#7fbaff','#ff82ab'];
function add(parent,tag,cls,text='') {
  const node=document.createElement(tag);
  node.className=cls;
  node.textContent=text;
  parent.append(node);
  return node;
}
function key(parent,cls,text,handler) {
  const node=add(parent,'button',cls,text);
  node.type='button';
  node.onclick=handler;
  return node;
}

export function consoleTask(parent,task,audio,send) {
  const deck=add(parent,'div','instrument');
  const display=add(deck,'div','readback');
  display.setAttribute('role','status');
  const board=add(deck,'div','board');
  const status=add(deck,'div','task-progress');
  const start=performance.now();
  let result=null,submitted=false,finishedAt=0;
  function finish(code) {
    result=code;finishedAt=performance.now();
    audio.play('success');
    display.textContent='✓  조정 완료';
    status.textContent='결과 전송 중';
    board.inert=true;
  }
  function signal(i) {
    audio.play('use');
    const node=board.querySelectorAll('.pad')[i];
    node?.animate([{filter:'brightness(1.9)',transform:'translateY(4px)'},{filter:'none'}],220);
  }
  function recall() {
    display.textContent='점멸 순서를 기억하고 같은 순서로 입력하세요';
    const record=add(board,'div','record');
    const cells=task.code.map(()=>add(record,'span','slot','·'));
    const pads=add(board,'div','pads');
    let step=-1,next=0,answer=[];
    function replay() {
      answer=[];step=-1;next=performance.now()+350;
      for(const c of cells){c.textContent='·';c.style.color='';}
      pads.inert=true;
      status.textContent='신호 수신 중';
      display.textContent='순서대로 켜지는 패드를 기억하세요';
    }
    icons.forEach((symbol,i)=>{
      const pad=key(pads,'pad',symbol,()=>{
        if(step<5||result)return;
        signal(i);
        const cell=cells[answer.length];
        cell.textContent=symbol;cell.style.color=colors[i];
        if(task.code[answer.length]!==i) {
          audio.play('error');
          display.textContent='다른 신호예요. 이 칸부터 다시 입력하세요';
          cell.animate([{background:'#c33e54'},{background:'transparent'}],500);
          return;
        }
        answer.push(i);
        display.textContent='입력한 신호';
        status.textContent=`${answer.length} / 5  일치`;
        if(answer.length===5)finish(answer);
      });
      pad.style.setProperty('--tone',colors[i]);
      pad.setAttribute('aria-label',`신호 ${i+1} ${symbol}`);
    });
    key(board,'replay','신호 재생',replay);
    replay();
    return now=>{
      if(step>=task.code.length || now<next)return;
      step++;next=now+630;
      if(step===task.code.length) {
        pads.inert=false;
        display.textContent='기억한 순서로 패드를 누르세요';
        status.textContent='0 / 5  입력 대기';
        return;
      }
      const i=task.code[step];
      signal(i);
      status.textContent=`신호 ${step+1} / 5`;
      pads.children[i].animate([{background:colors[i],color:'#101929'},{background:colors[i],color:'#101929'},{background:'#243549'}],490);
    };
  }

  function connect() {
    display.textContent='왼쪽에서 같은 모양의 오른쪽 단자로 연결하세요';
    const rack=add(board,'div','patchboard');
    const canvas=add(rack,'canvas','leads');
    canvas.width=800;canvas.height=440;
    const ctx=canvas.getContext('2d');
    const left=add(rack,'div','jacks'),right=add(rack,'div','jacks');
    const pairs=new Map();
    let picked=null,tip=null;
    function point(node) {
      const box=node.getBoundingClientRect(),base=canvas.getBoundingClientRect();
      return [(box.left+box.width/2-base.left)*800/base.width,(box.top+box.height/2-base.top)*440/base.height];
    }
    function lead(a,b,color) {
      const [x,y]=point(a);
      ctx.beginPath();ctx.moveTo(x,y);
      ctx.bezierCurveTo(x+230,y+24,b[0]-230,b[1]+24,...b);
      for(const [width,tone] of [[20,'#0c1523'],[12,color],[3,'#ffffff69']]) {
        ctx.lineWidth=width;ctx.strokeStyle=tone;ctx.stroke();
      }
    }
    function redraw() {
      ctx.clearRect(0,0,800,440);
      for(const [a,b] of pairs)lead(a,point(b),colors[a.value]);
      if(picked && tip)lead(picked,tip,colors[picked.value]);
    }
    function choose(node) {
      if(node.disabled)return;
      picked?.classList.remove('chosen');
      picked=node;picked.classList.add('chosen');
      display.textContent=`${icons[node.value]}  선택됨 · 반대쪽 단자를 연결하세요`;
      audio.play('use');
    }
    function attach(node) {
      if(!picked || node.disabled)return;
      if(picked.value!==node.value) {
        audio.play('error');display.textContent='기호가 달라요. 다시 연결하세요';return;
      }
      picked.disabled=node.disabled=true;
      picked.classList.remove('chosen');
      pairs.set(picked,node);picked=null;
      audio.play('use');redraw();
      status.textContent=`${pairs.size} / 4  회로 연결`;
      display.textContent='회로 연결됨';
      if(pairs.size===4) finish([...left.children].map(a=>Number(pairs.get(a).value)));
    }
    for(const side of [left,right]) {
      const order=side===left?task.code:[...task.code.slice(2),...task.code.slice(0,2)];
      for(const i of order) {
        const node=key(side,'jack',icons[i],()=>side===left?choose(node):attach(node));
        node.value=i;node.style.setProperty('--tone',colors[i]);
        if(side===left) node.onpointerdown=e=>{
          choose(node);node.setPointerCapture(e.pointerId);
          node.onpointermove=event=>{
            const r=canvas.getBoundingClientRect();
            tip=[(event.clientX-r.left)*800/r.width,(event.clientY-r.top)*440/r.height];redraw();
          };
          node.onpointerup=event=>{
            const end=document.elementFromPoint(event.clientX,event.clientY);
            if(end?.parentNode===right) attach(end);
            node.onpointermove=null;tip=null;redraw();
          };
          node.onpointercancel=()=>{node.onpointermove=null;tip=null;redraw();};
        };
      }
    }
    status.textContent='0 / 4  회로 연결 · 드래그 또는 클릭';
    return ()=>{if(tip) redraw();};
  }

  function balance() {
    display.textContent='세 밸브를 움직여 압력을 노란 표시선에 맞추세요';
    const valves=add(board,'div','valves');
    const inputs=[];
    function adjust() {
      let count=0;
      inputs.forEach((input,i)=>{
        const matched=Number(input.value)===task.code[i];
        input.parentElement.classList.toggle('matched',matched);
        input.previousElementSibling.textContent=`${input.value} kPa`;
        if(matched)count++;
      });
      status.textContent=`${count} / 3  압력 안정`;
      if(count===3) finish(inputs.map(input=>Number(input.value)));
    }
    task.code.forEach((target,i)=>{
      const label=add(valves,'label','valve');
      add(label,'b','',String.fromCharCode(65+i)+'  ·  '+target+' kPa');
      add(label,'output','');
      const input=add(label,'input','');
      input.type='range';input.min=0;input.max=10;input.step=1;input.value=(target+5)%11;
      input.style.setProperty('--target',`${target*10}%`);
      input.oninput=adjust;
      input.onchange=()=>audio.play('use');
      inputs.push(input);
    });
    adjust();
  }
  const tick={dial:balance,pattern:connect,sequence:recall}[task.type]();
  return now=>{
    if(!result) tick?.(now);
    if(!result||submitted||now-start<3000||now-finishedAt<550)return;
    submitted=true;
    send('finish',{id:task.id,code:result});
  };
}
