/* Hash router: #/ home, #/board scoreboard, #/remote[/CODE/KEY] phone remote, #/history,
   #/match/ID, #/players, #/player/ID, #/admin, and #/display/CODE/KEY (a view-only scoreboard
   for a TV). ?receiver is the same view running on a Chromecast as a Cast receiver. The phone key rides in the fragment, so it
   never reaches server logs. */
import {$, $$, h} from './ui.js';
import {joinTable, session, onSession, loadSession} from './api.js';
import {initBoard, showBoard, hideBoard, showDisplay} from './board.js';
import {isReceiver, startReceiver} from './cast.js';
import {initRemote, showRemote, hideRemote} from './remote.js';
import {renderRecent, renderHistory, renderMatch} from './history.js';
import {renderLeaderboard, renderPlayer} from './views/players.js';
import {renderAdmin} from './views/admin.js';
import {openSignIn, openAccount, openChangePassword} from './views/account.js';

const pages=['home','board','remote','history','match','players','player','admin'];
const NAV={home:'home',history:'history',match:'history',players:'players',player:'players',admin:null};
let current=null, parts=[];

async function route(){
  parts=location.hash.replace(/^#\/?/,'').split('/').filter(Boolean);
  if(parts[0]==='display'){ showOnly('board'); return showDisplay(String(parts[1]||'').toUpperCase(),parts[2]||''); }
  const page=pages.includes(parts[0])?parts[0]:'home';
  if(current==='board'&&page!=='board') hideBoard();
  if(current==='remote'&&page!=='remote') hideRemote();
  showOnly(page);
  $$('#topnav [data-nav]').forEach(a=>a.toggleAttribute('aria-current',a.dataset.nav===NAV[page]));
  current=page;
  document.title=page==='board'?'Scoreboard · Spinboard':page==='remote'?'Remote · Spinboard':'Spinboard · table tennis scorer';
  if(page!=='board'&&page!=='remote') window.scrollTo(0,0);
  try{ await render(page); }
  catch(e){ const box=$(`#${page} .home-wrap`); if(box) box.replaceChildren(h('p',{class:'form-error'},e.status===404?'Not found.':e.message)); }
}
function showOnly(page){
  pages.forEach(p=>{$('#'+p).hidden=p!==page;});
  $('#topnav').hidden=page==='board'||page==='remote';
}
function render(page){
  if(page==='home') return renderRecent();
  if(page==='board') return showBoard();
  if(page==='remote') return showRemote(parts[1],parts[2]);
  if(page==='history') return renderHistory();
  if(page==='match') return renderMatch(parts[1]);
  if(page==='players') return renderLeaderboard();
  if(page==='player') return renderPlayer(+parts[1]);
  if(page==='admin') return renderAdmin();
}

$('#join-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const input=$('#join-code'), err=$('#join-error'), code=input.value.trim().toUpperCase();
  err.textContent='';
  if(!/^[A-Z0-9]{4}$/.test(code)){ err.textContent='Codes are 4 letters and numbers'; return; }
  try{
    const r=await joinTable(code);
    location.hash=`#/remote/${r.code}/${r.key}`;
  }catch(ex){ err.textContent=ex.message; }
});
$('#join-code').addEventListener('input',e=>{ e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''); });
$('#acct-btn').addEventListener('click',()=>session.account?openAccount():openSignIn());

// Signing in or out re-renders whatever page is showing, so admin tools appear and disappear.
let seen;
onSession(s=>{
  const a=s.account;
  $('#acct-btn').textContent=a?a.username:'Sign in';
  if(a&&a.mustChangePw&&!$('#sheet').open) openChangePassword(true);
  const key=a?`${a.id}:${a.isAdmin}`:'';
  if(seen!==undefined&&seen!==key&&['players','player','match','admin'].includes(current)) render(current).catch(()=>{});
  seen=key;
});

initBoard();
initRemote();
if(isReceiver()){
  // On the Chromecast: show the board's waiting screen until the scoreboard sends a table.
  showOnly('board');
  showDisplay(null,null,{waiting:'Waiting for the scoreboard…'});
  startReceiver((code,key)=>showDisplay(code,key)).catch(e=>showDisplay(null,null,{waiting:e.message}));
}else{
  window.addEventListener('hashchange',route);
  loadSession();
  route();
}
