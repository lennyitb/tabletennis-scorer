/* Hash router: #/ home, #/board scoreboard, #/remote[/CODE/KEY] phone remote,
   #/history and #/match/ID. The key rides in the fragment, so it never reaches server logs. */
import {$, $$} from './ui.js';
import {joinTable} from './api.js';
import {initBoard, showBoard, hideBoard} from './board.js';
import {initRemote, showRemote, hideRemote} from './remote.js';
import {renderRecent, renderHistory, renderMatch} from './history.js';

const pages=['home','board','remote','history','match'];
let current=null;

function route(){
  const parts=location.hash.replace(/^#\/?/,'').split('/').filter(Boolean);
  const page=pages.includes(parts[0])?parts[0]:'home';
  if(current==='board'&&page!=='board') hideBoard();
  if(current==='remote'&&page!=='remote') hideRemote();
  pages.forEach(p=>{$('#'+p).hidden=p!==page;});
  current=page;
  document.title=page==='board'?'Scoreboard · Spinboard':page==='remote'?'Remote · Spinboard':'Spinboard · table tennis scorer';
  if(page==='home') renderRecent();
  if(page==='board') showBoard();
  if(page==='remote') showRemote(parts[1],parts[2]);
  if(page==='history') renderHistory();
  if(page==='match') renderMatch(parts[1]);
  window.scrollTo(0,0);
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

initBoard();
initRemote();
window.addEventListener('hashchange',route);
route();
