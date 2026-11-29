/* Recent matches on the home page, the history list, and a page per match. */
import {listMatches, getMatch, api, session} from './api.js';
import {replay} from './scoring.js';
import {$, h, ago, fill} from './ui.js';
import {summary} from './summary.js';

export function matchRow(m){
  const w=m.winner, l=1-w;
  return h('li',{},h('a',{class:'match-row'+(m.void?' void':''),href:`#/match/${m.id}`},
    h('span',{class:'match-names'},h('span',{class:'w'},m.names[w]),h('span',{class:'l'},` beat ${m.names[l]}`),
      m.ranked?h('span',{class:'badge'},m.void?'Void':'Ranked'):null),
    h('span',{class:'match-result'},`${m.gamesWon[w]}–${m.gamesWon[l]}`),
    h('span',{class:'match-games'},m.games.map(g=>h('span',{},`${g.score[0]}–${g.score[1]}`)),h('span',{class:'when'},ago(m.finishedAt)))));
}
const empty=msg=>h('li',{class:'empty'},msg);

export async function renderRecent(){
  const list=$('#recent-list');
  try{
    const {matches}=await listMatches({limit:5});
    list.replaceChildren(...(matches.length?matches.map(matchRow):[empty('No finished matches yet. Open the scoreboard and play one.')]));
  }catch(e){ list.replaceChildren(empty(e.message)); }
}

let next=null;
const rankedOnly=()=>$('#history-filter input:checked').value==='ranked';
$('#history-filter').addEventListener('change',()=>renderHistory());
export async function renderHistory(more=false){
  const list=$('#history-list'), btn=$('#history-more');
  if(!more){ next=null; list.replaceChildren(); }
  try{
    const r=await listMatches({before:more?next:null,ranked:rankedOnly()});
    if(!more&&!r.matches.length) list.replaceChildren(empty(rankedOnly()?'No ranked matches yet.':'No finished matches yet.'));
    list.append(...r.matches.map(matchRow));
    next=r.next; btn.hidden=!next;
    btn.onclick=()=>renderHistory(true);
  }catch(e){ list.replaceChildren(empty(e.message)); btn.hidden=true; }
}

export async function renderMatch(id){
  const box=$('#match-detail');
  fill(box,h('p',{class:'muted'},'Loading…'));
  try{
    const {match:m}=await getMatch(id);
    const s=replay(m.cfg,m.log), w=m.winner;
    const who=i=>m.playerIds?h('a',{href:`#/player/${m.playerIds[i]}`,class:'pl'},m.names[i]):m.names[i];
    const change=i=>{
      const r=m.playerIds&&m.ratings.find(x=>x.id===m.playerIds[i]); if(!r) return null;
      const d=Math.round(r.after)-Math.round(r.before);
      return h('span',{class:'delta '+(d>=0?'up':'down')},`${m.names[i]} ${Math.round(r.before)} → ${Math.round(r.after)} (${d>=0?'+':''}${d})`);
    };
    const admin=session.account&&session.account.isAdmin&&m.ranked;
    fill(box,
      h('div',{class:'detail-head'},
        h('div',{},h('p',{class:'muted'},new Date(m.finishedAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}),
          ` · best of ${m.cfg.bestOf} · to ${m.cfg.points}`,m.ranked?h('span',{class:'badge'},m.void?'Void':'Ranked'):' · casual',
          m.createdBy?` · started by ${m.createdBy}`:''),
          h('h1',{},who(w),' beat ',who(1-w))),
        h('div',{class:'result'},`${m.gamesWon[w]}–${m.gamesWon[1-w]}`)),
      m.ratings.length?h('p',{class:'deltas'},change(0),change(1)):null,
      m.void?h('p',{class:'warn'},'This match was voided by an admin, so it doesn’t count toward ratings or stats.'):null,
      h('div',{class:'detail-card'},summary(m.names,s)),
      admin?h('div',{class:'sheet-actions'},h('button',{class:'btn btn-ghost danger',onclick:async()=>{
        await api.post(`api/matches/${m.id}/void`,{void:!m.void}); renderMatch(id);
      }},m.void?'Restore this match':'Void this match')):null);
  }catch(e){ fill(box,h('p',{class:'form-error'},e.message)); }
}
