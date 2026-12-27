/* The scoreboard: the big screen at the table. It owns the table (hostKey), scores from the
   keyboard, clickers and clicks, and shows the pairing QR code for phones. */
import {replay, normalizeConfig, canAppend} from './scoring.js';
import {leftPlayer as leftPlayerOf, playerOnSide, SIDE_KEYS} from './sides.js';
import {TableLink, openTable, session, onSession, getPlayers} from './api.js';
import {openSignIn} from './views/account.js';
import {addPlayerSheet} from './views/players.js';
import {startCast, stopCast, casting, appUrl, displayUrl, getConfig, canPresent} from './cast.js';
import {$, $$, h, svg, fill, toast, store, keepAwake, openSheet, closeSheet} from './ui.js';
import {qrSvg} from './qr.js';
import {makeFlap, setFlap} from './flap.js';
import {summary} from './summary.js';

const el={};
let link=null, creds=null, view=null, state=null, phones=0, started=false, active=false, shown={};
// display: this page is a view-only screen (a Chromecast or TV), showing {code, key}.
let display=null;
let keyboardControl=null;

// A TV view adds its own swap on top, for a TV facing the table from the other side.
const flipped=()=>!!(view&&(view.flip^(display&&view.tvFlip?1:0)));
const leftPlayer=()=>leftPlayerOf(state,flipped());
const playerAt=pos=>playerOnSide(state,flipped(),pos);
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
    // The score tile, with a fire behind it for long runs: flame tongues and rising embers.
    const fire=h('div',{class:'fire','aria-hidden':'true'},
      Array.from({length:7},(_,i)=>h('i',{class:`tongue t${i}`})),
      Array.from({length:14},(_,i)=>h('b',{class:`ember e${i}`})));
    $('.score',half).append(fire,makeFlap('0'));
    half.addEventListener('click',()=>{ if(!display) point(playerAt(pos)); });
    $('.serve-take',half).addEventListener('click',e=>{ e.stopPropagation(); switchServer(); });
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
  el.newForm.addEventListener('input',e=>{ if(['a','b'].includes(e.target.name)) labelFirst(); });
  el.newForm.addEventListener('change',e=>{
    if(e.target.name==='kind') showKind();
    if(e.target.name==='ending'||e.target.name==='points') endingHelp();
    // Picking a game length suggests its usual serves: 2 to 11, 5 to 21.
    if(e.target.name==='points') el.newForm.elements.serves.value=e.target.value==='21'?'5':'2';
    if(e.target.name==='pa'||e.target.name==='pb'){
      if(e.target.value==='new') addPlayerSheet(async p=>{ await fillRoster(); e.target.value=String(p.id); labelFirst(); });
      else labelFirst();
    }
  });
  $('#cast-btn').addEventListener('click',toggleCast);
  $('#swap-btn').addEventListener('click',flip);
  // On a TV browser, double-click (or F) makes the view-only scoreboard fill the screen.
  document.addEventListener('dblclick',()=>{ if(display) fullscreen(); });
  onSession(s=>{ if(el.newDialog.open) showKind(); renderCast(); });
  // Check at focus time: a keydown can make even a clicked button match :focus-visible.
  const board=$('#board');
  board.addEventListener('focusin',e=>{
    keyboardControl=e.target.matches('button:focus-visible,a[href]:focus-visible')?e.target:null;
  });
  board.addEventListener('pointerdown',()=>{ keyboardControl=null; });
  document.addEventListener('keydown',onKey);
}

export async function showBoard(){
  active=true; keepAwake(true);
  if(display) return;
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

/* ---------- View-only display (TV or Chromecast) ---------- */
// Shows the table that {code, key} opens, with no controls. Called by the #/display route and by
// the Chromecast receiver when the scoreboard hands it a link.
export function showDisplay(code,key,{waiting=null}={}){
  document.body.classList.add('display');
  active=true; keepAwake(true);
  const wait=$('#display-wait');
  if(waiting){ $('#display-wait-msg').textContent=waiting; wait.hidden=false; return; }
  if(display&&display.code===code&&display.key===key&&link&&link.es) return;
  if(link) link.close();
  display={code,key}; view=null; shown={};
  $('#display-wait-msg').textContent='Connecting…'; wait.hidden=false;
  link=new TableLink({code,k:key,
    onView:v=>{ view=v; wait.hidden=true; render(); },
    onLink:setLink,
    onEnd:()=>{ link=null; display=null; $('#display-wait-msg').textContent='Casting stopped. Start it again from the scoreboard.'; wait.hidden=false; },
  });
  link.connect();
}

/* ---------- Casting and the TV view ---------- */
// tv: the TV view window this scoreboard opened, while its display link is live.
let tv=null;
const tvOpen=()=>!!(tv&&!tv.closed);
function renderCast(){
  const b=$('#cast-btn'), c=casting(), on=!!c||tvOpen();
  b.hidden=false;
  b.classList.toggle('on',on);
  $('#cast-label').textContent=c?`Casting · ${c.device}`:tvOpen()?'TV view on':'Cast';
}
// Notice when the TV view window gets closed.
setInterval(()=>{ if(tv&&tv.closed){ tv=null; renderCast(); } },2000);
const displayKey=async()=>(await link.send({type:'display'})).displayKey;

async function stopAll(){
  stopCast();
  if(tvOpen()) tv.close();
  tv=null;
  await link.send({type:'stopDisplay'}).catch(()=>{});
  closeSheet(); renderCast(); toast(el.toast,'Stopped. The TV link no longer works.');
}

async function openTv(){
  // Open the tab straight away, while the click still counts as the person's own action;
  // browsers block a window opened after waiting on the network.
  const w=window.open('','spinboard-tv');
  try{
    if(!w) throw new Error('The browser blocked the new tab. Allow pop-ups for this site and try again.');
    w.location.href=displayUrl(creds.code,await displayKey());
    tv=w; closeSheet(); renderCast();
  }catch(e){ if(w) w.close(); toast(el.toast,e.message,{bad:true,ms:5000}); }
}
async function copyTvLink(btn){
  try{
    await navigator.clipboard.writeText(displayUrl(creds.code,await displayKey()));
    btn.textContent='Copied ✓'; renderCast();
  }catch(e){ toast(el.toast,"Couldn't copy the link",{bad:true}); }
}
async function castDirect(){
  closeSheet();
  try{
    const c=await startCast({code:creds.code,getDisplayKey:displayKey,onChange:()=>renderCast()});
    if(c) toast(el.toast,`Casting to ${c.device}`);
  }catch(e){ toast(el.toast,e.message,{bad:true,ms:5000}); }
  renderCast();
}

// The Cast button opens a sheet of ways to get the clean, view-only scoreboard onto a TV.
async function toggleCast(){
  if(!link||!creds) return;
  const {castAppId}=await getConfig();
  const direct=!!castAppId&&/Chrome\//.test(navigator.userAgent)||canPresent();
  const live=casting()||tvOpen();
  const step=(n,text)=>h('li',{},h('span',{class:'step-n'},n),h('span',{},text));
  openSheet([
    h('h2',{},'Show the score on a TV'),
    h('p',{class:'muted'},'The TV gets a view-only scoreboard: no buttons, no cursor, no dialogs, and it can’t change the score. Keep scoring here or from phones.'),
    live?h('p',{class:'warn'},casting()?`Casting to ${casting().device}.`:'The TV view is open.'):null,
    h('div',{class:'tv-sides'},
      h('span',{},h('b',{},'TV sides: '),view&&view.tvFlip?'mirrored, for a TV facing this screen':'same as this screen'),
      h('button',{class:'chip',onclick:async e=>{ await send({type:'tvFlip'}); toggleCast(); }},'⇄ Swap TV sides')),
    h('div',{class:'cast-options'},
      h('section',{class:'cast-option'},
        h('h3',{},'Cast the TV view from Chrome'),
        h('ol',{class:'steps'},
          step(1,'Open the TV view. It opens in a new tab.'),
          step(2,'In that tab, open Chrome’s ⋮ menu → Cast… (or right-click → Cast…) and pick your Chromecast.'),
          step(3,'Come back to this tab to score. Leave the TV tab open.')),
        h('div',{class:'row-gap'},
          h('button',{class:'btn btn-ball',onclick:openTv},'Open TV view'),
          h('button',{class:'btn btn-ghost',onclick:e=>copyTvLink(e.currentTarget)},'Copy TV link'))),
      direct?h('section',{class:'cast-option'},
        h('h3',{},'Or cast straight from here'),
        h('p',{class:'muted small'},castAppId?'Starts Spinboard on the Chromecast itself, so this computer can sleep.':'Chrome streams the TV view to the Chromecast in the background.'),
        h('button',{class:'btn btn-ghost',onclick:castDirect},'Pick a Chromecast…'))
      :h('p',{class:'muted small'},'This browser can’t cast on its own (Safari and Firefox can’t). Open the TV view in Chrome, or copy the TV link to any screen with a browser, such as a smart TV.')),
    h('div',{class:'sheet-actions'},
      live?h('button',{class:'btn btn-ghost danger',onclick:stopAll},'Stop and revoke the TV link'):null,
      h('button',{class:'btn btn-ball',onclick:closeSheet},'Done')),
  ]);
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
// Before the first point of a game, either side can take the serve.
function switchServer(){ if(state&&canAppend(state,'s')) send({type:'switchServer'}); }
async function rotate(){
  const out=await send({type:'rotate'});
  if(out&&out.key){ creds={...creds,key:out.key}; store.set('host',creds); renderPair(); toast(el.toast,'Phones disconnected. Scan the new code to pair again.'); }
}

function onKey(e){
  if(active&&display&&(e.key==='f'||e.key==='F')){ e.preventDefault(); return fullscreen(); }
  if(!active||display||e.defaultPrevented) return;
  if(document.querySelector('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const k=e.key, mod=e.metaKey||e.ctrlKey;
  if(mod&&(k==='z'||k==='Z')){ e.preventDefault(); return undo(); }
  if(mod||e.altKey) return;
  if(e.target===keyboardControl&&(k==='Enter'||k===' '&&e.target.tagName==='BUTTON')) return;
  if(k in SIDE_KEYS){ e.preventDefault(); return point(playerAt(SIDE_KEYS[k])); }
  const map={
    Backspace:undo,u:undo,U:undo,
    Enter:next,' ':next,
    v:switchServer,V:switchServer,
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
    // The tile flips when the number changes; a side swap or first paint just shows it.
    const sc=String(state.score[p]), key=`${view.matchId}:${p}`;
    setFlap($('.flap',half),sc,{animate:shown[pos]===key});
    shown[pos]=key;
    // Points in a row this game warm the number up: glowing from 3, burning from 6.
    const st=state.streak, run=st&&st.side===p&&state.phase==='play'?st.length:0;
    half.dataset.heat=run>=3?Math.min(5,run-2):0;
    const serving=state.server===p;
    half.classList.toggle('serving',serving);
    $('.serve-label',half).textContent=serving?(state.serveLeft>1?`Serve · ${state.serveLeft} left`:'Serve · last'):'';
    $('.serve-take',half).hidden=serving||!canAppend(state,'s')||!!display;
    half.setAttribute('aria-label',`${name(p)}: ${sc}${serving?', serving':''}`);
  });
  fill(el.meta,h('b',{},`Game ${state.game+1}`),` · best of ${view.cfg.bestOf} · to ${view.cfg.points}`,
    view.cfg.serveEvery!==(view.cfg.points===21?5:2)?` · ${view.cfg.serveEvery} serves`:'',view.cfg.redemption?' · redemption':'',view.cfg.midGameSwitch===false?' · no mid-game end change':'',view.ranked?h('span',{class:'badge'},'Ranked'):null);
  renderStrip(); renderCallout(); renderOverlay();
  const join=$('#display-join'); join.hidden=!display;
  if(display) join.replaceChildren('Score from your phone: ',appUrl().replace(/^https?:\/\//,''),' · code',h('b',{},view.code));
}

function renderStrip(){
  const items=state.games.map((g,i)=>h('li',{},h('span',{class:'g'},`G${i+1}`),
    h('span',{class:g.winner===0?'wa':''},g.score[0]),'–',h('span',{class:g.winner===1?'wb':''},g.score[1])));
  if(state.phase==='play') items.push(h('li',{class:'current'},h('span',{class:'g'},`G${state.game+1}`),`${state.score[0]}–${state.score[1]}`));
  el.strip.replaceChildren(...items);
}

function renderCallout(){
  let text=null, cool=false, redeem=false;
  if(state.phase==='play'){
    const r=state.redemption;
    if(state.lastEvent==='switchEnds'){ text='Change ends'; cool=true; }
    else if(r){ redeem=true; text=`Redemption · ${name(r.side)} needs ${r.toGo} straight to level`; }
    else if(state.lastEvent==='redeemed'){ redeem=true; text='Redeemed! Level · two clear to win'; }
    else if(state.lastEvent==='switchServer'){ text=`${name(state.server)} to serve`; cool=true; }
    else if(state.status==='matchPoint') text=`Match point · ${name(state.statusFor)}`;
    else if(state.status==='gamePoint') text=`Game point · ${name(state.statusFor)}`;
    else if(state.status==='deuce') { text='Deuce'; cool=true; }
    else if(state.lastEvent==='newGame') { text=`Game ${state.game+1} · ${name(state.server)} to serve`; cool=true; }
  }
  if(text!==el.callout.dataset.text){
    el.callout.dataset.text=text||'';
    el.callout.hidden=!text;
    if(text){ el.callout.textContent=text; el.callout.classList.toggle('cool',cool); el.callout.classList.toggle('redeem',redeem); el.callout.style.animation='none'; void el.callout.offsetWidth; el.callout.style.animation=''; }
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
    const r=g.redemption, nextFirst=1-g.first;
    el.overSub.textContent=`${g.score[w]}–${g.score[1-w]}${r?(r.made?` · ${name(r.side)} redeemed from ${r.from} to level`:` · ${name(r.side)}'s redemption run fell short`):''} · games ${state.gamesWon[0]}–${state.gamesWon[1]} · ${name(nextFirst)} serves first next`;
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
const isRanked=()=>el.newForm.elements.kind.value==='ranked';
function labelFirst(){
  const f=el.newForm.elements;
  const label=(sel,inp,def)=>isRanked()?(sel.selectedOptions[0]&&sel.value&&sel.value!=='new'?sel.selectedOptions[0].textContent:def):(inp.value.trim()||def);
  $('#first-a').textContent=label(f.pa,f.a,'Player A');
  $('#first-b').textContent=label(f.pb,f.b,'Player B');
}
let roster=[];
async function fillRoster(){
  roster=(await getPlayers()).filter(p=>!p.hidden);
  const f=el.newForm.elements;
  for(const sel of [f.pa,f.pb]){
    const keep=sel.value;
    sel.replaceChildren(h('option',{value:''},'Choose a player'),...roster.map(p=>h('option',{value:p.id},p.name)),h('option',{value:'new'},'+ New player…'));
    if(keep&&keep!=='new') sel.value=keep;
  }
}
// Ranked needs a signed-in account (any visitor can still play casual matches).
function showKind(){
  const f=el.newForm.elements, a=session.account, can=!!a&&!a.mustChangePw;
  $('#kind-ranked').disabled=!can;
  if(!can&&isRanked()) f.kind.value='casual';
  const note=$('#kind-note');
  note.replaceChildren(...(can?[h('span',{class:'muted small'},`as ${a.username}`)]
    :[h('button',{type:'button',class:'link-btn',onclick:()=>openSignIn()},'Sign in'),h('span',{class:'muted small'},' to play ranked')]));
  $('#ranked-names').hidden=!isRanked(); $('#casual-names').hidden=isRanked();
  labelFirst();
}
function endingHelp(){
  const f=el.newForm.elements, P=+f.points.value;
  $('#ending-help').textContent=f.ending.value==='redemption'
    ?`The first time someone gets to ${P}+ and two clear, the other player gets a redemption run: sudden death, winning every point until it's level. Drop one and the game's over. Draw level and it's deuce: two clear to win.`
    :`Games to ${P}, won by two clear points.`;
}
async function openNew(){
  if(!view) return;
  const f=el.newForm.elements;
  f.a.value=view.names[0]; f.b.value=view.names[1];
  f.points.value=String(view.cfg.points); f.bestOf.value=String(view.cfg.bestOf); f.first.value=String(view.cfg.firstServer);
  f.serves.value=String(view.cfg.serveEvery); f.midswitch.value=view.cfg.midGameSwitch===false?'no':'yes'; f.ending.value=view.cfg.redemption?'redemption':'two'; endingHelp();
  f.kind.value=view.ranked&&session.account?'ranked':'casual';
  showKind();
  el.newDialog.showModal();
  if(!isRanked()) f.a.select();
  try{
    await fillRoster();
    if(view.players){ f.pa.value=String(view.players[0]); f.pb.value=String(view.players[1]); }
    else if(session.account&&session.account.playerId) f.pa.value=String(session.account.playerId);
    labelFirst();
  }catch(e){}
}
function toss(){
  const b=$('#toss-btn'), f=el.newForm.elements;
  b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
  const pick=crypto.getRandomValues(new Uint8Array(1))[0]&1;
  setTimeout(()=>{ f.first.value=String(pick); b.textContent=`Toss: ${$(pick?'#first-b':'#first-a').textContent}`; },600);
}
async function startNew(e){
  e.preventDefault();
  const f=el.newForm.elements;
  const cfg=normalizeConfig({points:+f.points.value,bestOf:+f.bestOf.value,firstServer:+f.first.value,
    serveEvery:+f.serves.value,redemption:f.ending.value==='redemption',midGameSwitch:f.midswitch.value!=='no'});
  store.set('cfg',cfg);
  let cmd;
  if(isRanked()){
    const pa=+f.pa.value, pb=+f.pb.value;
    if(!pa||!pb) return toast(el.toast,'Choose both players',{bad:true});
    if(pa===pb) return toast(el.toast,'Choose two different players',{bad:true});
    cmd={type:'new',cfg,players:[pa,pb]};
  }else{
    const names=[f.a.value,f.b.value];
    store.set('names',names);
    cmd={type:'new',cfg,names};
  }
  el.newDialog.close(); $('#toss-btn').textContent='Toss';
  send(cmd);
}
