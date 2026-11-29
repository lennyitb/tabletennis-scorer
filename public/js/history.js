/* Recent matches on the home page, the history list, and a page per match. */
import {listMatches, getMatch} from './api.js';
import {replay} from './scoring.js';
import {$, h, ago} from './ui.js';
import {summary} from './summary.js';

function row(m){
  const w=m.winner, l=1-w;
  return h('li',{},h('a',{class:'match-row',href:`#/match/${m.id}`},
    h('span',{class:'match-names'},h('span',{class:'w'},m.names[w]),h('span',{class:'l'},` beat ${m.names[l]}`)),
    h('span',{class:'match-result'},`${m.gamesWon[w]}–${m.gamesWon[l]}`),
    h('span',{class:'match-games'},m.games.map(g=>h('span',{},`${g.score[0]}–${g.score[1]}`)),h('span',{class:'when'},ago(m.finishedAt)))));
}
const empty=msg=>h('li',{class:'empty'},msg);

export async function renderRecent(){
  const list=$('#recent-list');
  try{
    const {matches}=await listMatches();
    list.replaceChildren(...(matches.length?matches.slice(0,5).map(row):[empty('No finished matches yet. Open the scoreboard and play one.')]));
  }catch(e){ list.replaceChildren(empty(e.message)); }
}

let oldest=null;
export async function renderHistory(more=false){
  const list=$('#history-list'), btn=$('#history-more');
  if(!more){ oldest=null; list.replaceChildren(); }
  try{
    const {matches,more:has}=await listMatches(oldest);
    if(!more&&!matches.length) list.replaceChildren(empty('No finished matches yet.'));
    list.append(...matches.map(row));
    if(matches.length) oldest=matches[matches.length-1].finishedAt;
    btn.hidden=!has;
    btn.onclick=()=>renderHistory(true);
  }catch(e){ list.replaceChildren(empty(e.message)); btn.hidden=true; }
}

export async function renderMatch(id){
  const box=$('#match-detail');
  box.replaceChildren(h('p',{class:'muted'},'Loading…'));
  try{
    const {match:m}=await getMatch(id);
    const s=replay(m.cfg,m.log), w=m.winner;
    box.replaceChildren(
      h('div',{class:'detail-head'},
        h('div',{},h('p',{class:'muted'},new Date(m.finishedAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}),
          ` · best of ${m.cfg.bestOf} · to ${m.cfg.points}`),
          h('h1',{},`${m.names[w]} beat ${m.names[1-w]}`)),
        h('div',{class:'result'},`${m.gamesWon[w]}–${m.gamesWon[1-w]}`)),
      h('div',{class:'detail-card'},summary(m.names,s)));
  }catch(e){ box.replaceChildren(h('p',{class:'form-error'},e.message)); }
}
