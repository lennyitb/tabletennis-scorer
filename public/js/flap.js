/* Split-flap score tiles, like an old station flipboard. Each change folds the top leaf down
   over the old number to reveal the new one. A jump of more than one (a reset to 0, or a new
   match) rattles quickly through the numbers in between, the way a real flipboard does. */
import {h} from './ui.js';

const FLIP_MS=420, RATTLE_MS=90, MAX_STEPS=12;

const half=(cls,text)=>h('div',{class:`flap-half ${cls}`},h('span',{},text));

export function makeFlap(value='0'){
  const el=h('div',{class:'flap','aria-hidden':'true'},
    half('flap-top flap-static-top',value),half('flap-bottom flap-static-bottom',value));
  el._value=String(value); el._queue=[]; el._busy=false;
  return el;
}

function flipOnce(el,from,to,ms){
  return new Promise(done=>{
    const top=el.querySelector('.flap-static-top span'), bottom=el.querySelector('.flap-static-bottom span');
    // The new number appears behind the top leaf; the old one stays on the bottom until the leaf lands.
    top.textContent=to; bottom.textContent=from;
    const front=half('flap-top flap-leaf-front',from), back=half('flap-bottom flap-leaf-back',to);
    front.style.animationDuration=back.style.animationDuration=`${ms/2}ms`;
    back.style.animationDelay=`${ms/2}ms`;
    el.append(front,back);
    setTimeout(()=>{ bottom.textContent=to; front.remove(); back.remove(); done(); },ms);
  });
}

async function run(el){
  if(el._busy) return;
  el._busy=true;
  while(el._queue.length){
    const {to,ms}=el._queue.shift();
    if(to!==el._value){ const from=el._value; el._value=to; await flipOnce(el,from,to,ms); }
  }
  el._busy=false;
}

/* Shows value; animate=false jumps straight there (first paint, or a reduced-motion setting). */
export function setFlap(el,value,{animate=true}={}){
  value=String(value);
  const target=el._queue.length?el._queue[el._queue.length-1].to:el._value;
  if(value===target) return;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!animate||reduce){
    el._queue=[]; el._value=value;
    el.querySelectorAll('.flap-static-top span,.flap-static-bottom span').forEach(s=>{s.textContent=value;});
    return;
  }
  const a=+target, b=+value;
  if(Number.isInteger(a)&&Number.isInteger(b)&&Math.abs(b-a)>1){
    // Rattle through the numbers in between, then land with a full flip.
    const step=b>a?1:-1, n=Math.min(Math.abs(b-a)-1,MAX_STEPS);
    const start=Math.abs(b-a)-1>MAX_STEPS?b-step*n:a+step;
    for(let i=0,v=start;i<n;i++,v+=step) el._queue.push({to:String(v),ms:RATTLE_MS});
  }
  el._queue.push({to:value,ms:FLIP_MS});
  run(el);
}
