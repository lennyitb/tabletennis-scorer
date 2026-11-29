/* The scoreboard: the big screen at the table. It owns the table (hostKey), scores from the
   keyboard, clickers and clicks, and shows the pairing QR code for phones. */
import {replay, normalizeConfig} from './scoring.js';
import {TableLink, openTable} from './api.js';
import {$, $$, h, svg, toast, store, keepAwake} from './ui.js';
import {qrSvg} from './qr.js';
import {summary} from './summary.js';

const el={};
let link=null, creds=null, view=null, state=null, phones=0, started=false, active=false, shown={};

const leftPlayer=()=>state?(state.ends^(view.flip?1:0)):0;
const playerAt=pos=>pos===0?leftPlayer():1-leftPlayer();
const name=p=>view?view.names[p]:'';

export function initBoard(){
  Object.assign(el,{
    halves:$$('#board .half'),meta:$('#board-meta'),strip:$('#game-strip'),callout:$('#callout'),over:$('#over'),
    overKicker:$('#over-kicker'),overTitle:$('#over-title'),overSub:$('#over-sub'),overSummary:$('#over-summary'),overActions:$('#over-actions'),
    toast:$('#toast'),dot:$('#link-dot'),pairLabel:$('#pair-label'),
    newDialog:$('#new-dialog'),newForm:$('#new-form'),pairDialog:$('#pair-dialog'),helpDialog:$('#help-dialog'),
  });
  el.halves.forEach((half,pos)=>{
    half.dataset.pos=pos?'right':'left';
    half.addEventListener('click',()=>point(playerAt(pos)));
  });
  $('#undo-btn').addEventListener('click',undo);
  $('#new-btn').addEventListener('click',openNew);
  $('#pair-btn').addEventListener('click',openPair);
  $('#help-btn').addEventListener('click',()=>el.helpDialog.showModal());
  $('#help-close').addEventListener('click',()=>el.helpDialog.close());
  $('#fs-btn').addEventListener('click',fullscreen);
  $('#pair-close').addEventListener('click',()=>el.pairDialog.close());
  $('#pair-rotate').addEventListener('click',rotate);
  $('#new-cancel').addEventListener('click',()=>el.newDialog.close());
  $('#toss-btn').addEventListener('click',toss);
  el.newForm.addEventListener('submit',startNew);
  el.newForm.addEventListener('input',e=>{ if(e.target.name==='a'||e.target.name==='b') labelFirst(); });
  document.addEventListener('keydown',onKey);
}

export async function showBoard(){
  active=true; keepAwake(true);
  if(!started){ started=true; await connect(); }
  else if(link&&!link.es) link.connect();
}
export function hideBoard(){ active=false; keepAwake(false); }

async function connect(){
  try{
    const saved=store.get('host');
    creds=await openTable({...(saved||{}),names:store.get('names'),cfg:store.get('cfg')});
    store.set('host',creds);
  }catch(e){
    setLink('down'); toast(el.toast,`${e.message}. Retrying…`,{bad:true,ms:4000});
    setTimeout(connect,4000); return;
  }
  link=new TableLink({code:creds.code,k:creds.hostKey,
    onView:v=>{view=v; render();},
    onPresence:m=>{phones=m.phones; renderPair();},
    onLink:setLink,
    // The table was cleared out on the server: start a fresh one.
    onEnd:()=>{ store.set('host',null); link=null; connect(); },
  });
  link.connect();
  renderPair();
}

function setLink(s){ el.dot.className='dot '+(s==='live'?'live':'down'); }

/* ---------- Commands ---------- */
function send(cmd){
  if(!link) return;
  return link.send(cmd).catch(e=>{
    if(e.status===409) toast(el.toast,'Another device changed the score first');
    else toast(el.toast,e.message,{bad:true});
  });
}
// The server has the last word on what's allowed, so fast presses queue up behind a game ending.
function point(p){ if(state&&state.phase!=='matchOver') send({type:'point',player:p}); }
function undo(){ if(view&&view.log) send({type:'undo'}); }
// Mid-game, Enter only counts when it's queued behind the point that ends the game.
function next(){ if(state&&(state.phase==='gameOver'||state.phase==='play'&&link&&link.pending)) send({type:'next'}); }
function rematch(){ if(state&&state.phase==='matchOver') send({type:'rematch'}); }
function flip(){ send({type:'flip'}); }
async function rotate(){
  const out=await send({type:'rotate'});
  if(out&&out.key){ creds={...creds,key:out.key}; store.set('host',creds); renderPair(); toast(el.toast,'Phones disconnected. Scan the new code to pair again.'); }
}

function onKey(e){
  if(!active||e.defaultPrevented) return;
  if(document.querySelector('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const k=e.key, mod=e.metaKey||e.ctrlKey;
  if(mod&&(k==='z'||k==='Z')){ e.preventDefault(); return undo(); }
  if(mod||e.altKey) return;
  const map={
    ArrowLeft:()=>point(playerAt(0)),a:()=>point(playerAt(0)),A:()=>point(playerAt(0)),PageUp:()=>point(playerAt(0)),
    ArrowRight:()=>point(playerAt(1)),l:()=>point(playerAt(1)),L:()=>point(playerAt(1)),PageDown:()=>point(playerAt(1)),
    '1':()=>point(0),'2':()=>point(1),
    Backspace:undo,u:undo,U:undo,
    Enter:next,' ':next,
    r:rematch,R:rematch,
    s:flip,S:flip,n:openNew,N:openNew,p:openPair,P:openPair,f:fullscreen,F:fullscreen,
    '?':()=>el.helpDialog.showModal(),
  };
  const fn=map[k];
  if(fn){ e.preventDefault(); fn(); }
}

function fullscreen(){
  if(document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  else document.documentElement.requestFullscreen?.().catch(()=>{});
}

/* ---------- Render ---------- */
function render(){
  if(!view) return;
  state=replay(view.cfg,view.log);
  const L=leftPlayer();
  el.halves.forEach((half,pos)=>{
    const p=pos===0?L:1-L;
    half.dataset.player=p;
    $('.pname',half).textContent=name(p);
    const pips=$('.games-pips',half); pips.replaceChildren(...Array.from({length:state.need},(_,i)=>h('span',{class:'pip'+(i<state.gamesWon[p]?' on':'')})));
    const num=$('.num',half), sc=String(state.score[p]);
    const key=`${view.matchId}:${state.game}:${p}`;
    if(num.textContent!==sc){
      num.textContent=sc;
      if(shown[key]!==undefined&&+sc>shown[key]){ num.classList.remove('bump'); void num.offsetWidth; num.classList.add('bump'); }
    }
    shown[key]=+sc;
    const serving=state.server===p;
    half.classList.toggle('serving',serving);
    $('.serve-label',half).textContent=serving?(state.serveLeft>1?`Serve · ${state.serveLeft} left`:'Serve · last'):'';
    half.setAttribute('aria-label',`${name(p)}: ${sc}${serving?', serving':''}`);
  });
  el.meta.replaceChildren(h('b',{},`Game ${state.game+1}`),` · best of ${view.cfg.bestOf} · to ${view.cfg.points}`);
  renderStrip(); renderCallout(); renderOverlay();
}

function renderStrip(){
  const items=state.games.map((g,i)=>h('li',{},h('span',{class:'g'},`G${i+1}`),
    h('span',{class:g.winner===0?'wa':''},g.score[0]),'–',h('span',{class:g.winner===1?'wb':''},g.score[1])));
  if(state.phase==='play') items.push(h('li',{class:'current'},h('span',{class:'g'},`G${state.game+1}`),`${state.score[0]}–${state.score[1]}`));
  el.strip.replaceChildren(...items);
}

function renderCallout(){
  let text=null, cool=false;
  if(state.phase==='play'){
    if(state.lastEvent==='switchEnds'){ text='Change ends'; cool=true; }
    else if(state.status==='matchPoint') text=`Match point · ${name(state.statusFor)}`;
    else if(state.status==='gamePoint') text=`Game point · ${name(state.statusFor)}`;
    else if(state.status==='deuce') { text='Deuce'; cool=true; }
    else if(state.lastEvent==='newGame') { text=`Game ${state.game+1} · ${name(state.server)} to serve`; cool=true; }
  }
  if(text!==el.callout.dataset.text){
    el.callout.dataset.text=text||'';
    el.callout.hidden=!text;
    if(text){ el.callout.textContent=text; el.callout.classList.toggle('cool',cool); el.callout.style.animation='none'; void el.callout.offsetWidth; el.callout.style.animation=''; }
  }
}

function renderOverlay(){
  const ph=state.phase;
  el.over.hidden=ph==='play';
  if(ph==='play') return;
  const card=$('.over-card',el.over);
  if(ph==='gameOver'){
    const g=state.games[state.games.length-1], w=g.winner;
    card.classList.add('over-board');
    el.overKicker.textContent=`Game ${state.games.length}`;
    el.overTitle.textContent=`${name(w)} takes it`;
    el.overSub.textContent=`${g.score[w]}–${g.score[1-w]} · games ${state.gamesWon[0]}–${state.gamesWon[1]}`;
    el.overSummary.replaceChildren();
    el.overActions.replaceChildren(
      h('button',{class:'btn btn-ghost',onclick:undo},'Undo last point'),
      h('button',{class:'btn btn-ball',onclick:next},'Start game ',String(state.games.length+1),'  ',h('kbd',{},'Enter')));
  }else{
    const w=state.winner;
    card.classList.remove('over-board');
    el.overKicker.textContent='Match';
    el.overTitle.textContent=`${name(w)} wins`;
    el.overSub.textContent=`${state.gamesWon[w]}–${state.gamesWon[1-w]} in games`;
    el.overSummary.replaceChildren(summary(view.names,state));
    el.overActions.replaceChildren(
      h('button',{class:'btn btn-ghost',onclick:undo},'Undo last point'),
      h('button',{class:'btn btn-ghost',onclick:openNew},'New match ',h('kbd',{},'N')),
      h('button',{class:'btn btn-ball',onclick:rematch},'Rematch ',h('kbd',{},'R')));
  }
}

/* ---------- Pairing ---------- */
function joinUrl(){ return `${location.href.split('#')[0]}#/remote/${creds.code}/${creds.key}`; }
function renderPair(){
  if(!creds) return;
  el.pairLabel.textContent=phones?`${phones} phone${phones>1?'s':''} · ${creds.code}`:`Pair phone · ${creds.code}`;
  if(!el.pairDialog.open) return;
  $('#pair-qr').replaceChildren(svg(qrSvg(joinUrl())));
  $('#pair-code').textContent=creds.code;
  $('#pair-phones').textContent=phones?`${phones} phone${phones>1?'s':''} connected`:'No phones connected yet';
  const local=/^(localhost|127\.|\[::1\])/.test(location.hostname);
  const warn=$('#pair-warn'); warn.hidden=!local;
  warn.textContent='This page is open on localhost, so the QR code points phones at themselves. Open the scoreboard at its network or public address instead.';
}
function openPair(){ if(!creds) return; el.pairDialog.showModal(); renderPair(); }

/* ---------- New match ---------- */
function labelFirst(){
  const f=el.newForm.elements;
  $('#first-a').textContent=f.a.value.trim()||'Player A';
  $('#first-b').textContent=f.b.value.trim()||'Player B';
}
function openNew(){
  if(!view) return;
  const f=el.newForm.elements;
  f.a.value=view.names[0]; f.b.value=view.names[1];
  f.points.value=String(view.cfg.points); f.bestOf.value=String(view.cfg.bestOf); f.first.value=String(view.cfg.firstServer);
  labelFirst();
  el.newDialog.showModal();
  f.a.select();
}
function toss(){
  const b=$('#toss-btn'), f=el.newForm.elements;
  b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
  const pick=crypto.getRandomValues(new Uint8Array(1))[0]&1;
  setTimeout(()=>{ f.first.value=String(pick); b.textContent=`Toss: ${pick?f.b.value.trim()||'Player B':f.a.value.trim()||'Player A'}`; },600);
}
function startNew(e){
  e.preventDefault();
  const f=el.newForm.elements;
  const names=[f.a.value,f.b.value], cfg=normalizeConfig({points:+f.points.value,bestOf:+f.bestOf.value,firstServer:+f.first.value});
  store.set('names',names); store.set('cfg',cfg);
  el.newDialog.close(); $('#toss-btn').textContent='Toss';
  send({type:'new',cfg,names});
}
