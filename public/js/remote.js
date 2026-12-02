/* The phone remote: two big pads laid out like the table, plus undo and next game.
   The phone holds {code, key} for one table and mirrors the scoreboard's sides. */
import {replay, canAppend} from './scoring.js';
import {leftPlayer} from './sides.js';
import {TableLink} from './api.js';
import {$, $$, h, toast, store, keepAwake, buzz} from './ui.js';

const el={};
let link=null, view=null, state=null, active=false, creds=null;

export function initRemote(){
  Object.assign(el,{pads:$$('#remote .pad'),status:$('#remote-status'),code:$('#remote-code'),dot:$('#remote-dot'),
    undo:$('#remote-undo'),next:$('#remote-next'),rematch:$('#remote-rematch'),gone:$('#remote-gone'),goneMsg:$('#remote-gone-msg'),toast:$('#toast')});
  el.pads.forEach((pad,pos)=>pad.addEventListener('click',()=>{
    if(!state||state.phase!=='play') return;
    pad.classList.add('hit'); setTimeout(()=>pad.classList.remove('hit'),120);
    buzz(18);
    send({type:'point',player:+pad.dataset.player});
  }));
  el.undo.addEventListener('click',()=>{ if(view&&view.log){ buzz([10,40,10]); send({type:'undo'}); } });
  el.next.addEventListener('click',()=>send({type:'next'}));
  $('#remote-serve').addEventListener('click',()=>send({type:'switchServer'}));
  el.rematch.addEventListener('click',()=>send({type:'rematch'}));
  $('#remote-flip').addEventListener('click',()=>{ store.set('remoteFlip',!store.get('remoteFlip')); render(); });
}

// code and key come from the QR link the first time, then from storage.
export function showRemote(code,key){
  active=true; keepAwake(true);
  if(code&&key){ store.set('remote',{code:code.toUpperCase(),key}); history.replaceState(null,'','#/remote'); }
  const saved=store.get('remote');
  if(!saved) return location.replace('#/');
  el.gone.hidden=true;
  if(link&&creds&&creds.code===saved.code&&creds.key===saved.key){ if(!link.es) link.connect(); return; }
  if(link) link.close();
  creds=saved; view=null; state=null;
  el.code.textContent=creds.code;
  el.status.textContent='Connecting…';
  link=new TableLink({code:creds.code,k:creds.key,
    onView:v=>{view=v; render();},
    onLink:s=>{el.dot.className='dot '+(s==='live'?'live':'down');},
    onPresence:m=>{ if(m.host===false&&state) el.status.textContent='Scoreboard is offline. Points still count.'; else if(state) renderStatus(); },
    onEnd:type=>{
      store.set('remote',null); link=null; creds=null;
      el.goneMsg.textContent=type==='full'?'This table already has as many phones as it allows.'
        :'This phone was disconnected from the table. Scan the QR code on the scoreboard to pair again.';
      el.gone.hidden=false;
    },
  });
  link.connect();
}
export function hideRemote(){ active=false; keepAwake(false); }

function send(cmd){
  if(!link) return;
  link.send(cmd).catch(e=>{
    if(e.status===409){ buzz([40,60,40]); toast(el.toast,'Already scored on another device'); }
    else toast(el.toast,e.message,{bad:true});
  });
}

function renderStatus(){
  const n=p=>view.names[p];
  let s='';
  if(state.phase==='gameOver'){ const g=state.games[state.games.length-1]; s=`${n(g.winner)} wins game ${state.games.length} · ${g.score[g.winner]}–${g.score[1-g.winner]}${g.redemption?(g.redemption.made?' after a redemption':' · redemption fell short'):''}`; }
  else if(state.phase==='matchOver') s=`${n(state.winner)} wins the match ${state.gamesWon[state.winner]}–${state.gamesWon[1-state.winner]}`;
  else if(state.lastEvent==='switchEnds') s='Change ends';
  else if(state.redemption) s=`Redemption · ${n(state.redemption.side)} needs ${state.redemption.toGo} straight to level`;
  else if(state.lastEvent==='redeemed') s='Redeemed! Level · two clear to win';
  else if(canAppend(state,'s')) s=`${n(state.server)} to serve · switch below if not`;
  else if(state.status==='matchPoint') s=`Match point · ${n(state.statusFor)}`;
  else if(state.status==='gamePoint') s=`Game point · ${n(state.statusFor)}`;
  else if(state.status==='deuce') s='Deuce';
  else s=`Game ${state.game+1} · best of ${view.cfg.bestOf}`;
  el.status.textContent=s;
}

function render(){
  if(!view||!active&&!view) return;
  state=replay(view.cfg,view.log);
  // Mirrors the scoreboard's sides, flipped again if this phone is at the far end.
  const L=leftPlayer(state,view.flip)^(store.get('remoteFlip')?1:0);
  el.pads.forEach((pad,pos)=>{
    const p=pos===0?L:1-L;
    pad.dataset.player=p;
    $('.pad-name',pad).textContent=view.names[p];
    $('.pad-score',pad).textContent=state.score[p];
    $('.pad-games',pad).replaceChildren(...Array.from({length:state.need},(_,i)=>h('span',{class:'pip'+(i<state.gamesWon[p]?' on':'')})));
    const serving=state.server===p;
    pad.classList.toggle('serving',serving);
    const st=state.streak, run=st&&st.side===p&&state.phase==='play'?st.length:0;
    pad.dataset.heat=run>=3?Math.min(5,run-2):0;
    $('.pad-serve',pad).replaceChildren(...(serving?[h('span',{class:'ball'}),state.serveLeft>1?`${state.serveLeft} serves`:'last serve']:[]));
    pad.disabled=state.phase!=='play';
    pad.setAttribute('aria-label',`Point to ${view.names[p]}, now ${state.score[p]}`);
  });
  el.undo.disabled=!view.log;
  el.next.hidden=state.phase!=='gameOver';
  $('#remote-serve').hidden=!canAppend(state,'s');
  el.rematch.hidden=state.phase!=='matchOver';
  renderStatus();
}
