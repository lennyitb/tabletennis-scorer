/* The leaderboard (#/players) and a page per player (#/player/ID). */
import {api, session, getPlayers} from '../api.js';
import {$, h, svg, pct, ago, fill, openSheet, closeSheet, sheetForm, field} from '../ui.js';
import {matchRow} from '../history.js';

const r0=x=>Math.round(x);
const formChips=f=>h('span',{class:'form-chips'},[...(f||'')].map(c=>h('span',{class:'fc '+(c==='W'?'w':'l'),title:c==='W'?'Won':'Lost'},c)));
const empty=msg=>h('p',{class:'empty'},msg);

function addPlayerSheet(done){
  openSheet([h('h2',{},'Add a player'),
    sheetForm([
      field('Name',h('input',{name:'name',maxlength:'20',required:true,autofocus:true,autocomplete:'off'})),
      h('div',{class:'sheet-actions'},h('button',{type:'button',class:'btn btn-ghost',onclick:closeSheet},'Cancel'),h('button',{type:'submit',class:'btn btn-ball'},'Add')),
    ],async({name})=>{ const {player}=await api.post('api/players',{name}); closeSheet(); done&&done(player); })]);
}
export {addPlayerSheet};

export async function renderLeaderboard(){
  const box=$('#players-body');
  fill(box,h('h1',{class:'page-title'},'Players'),h('p',{class:'muted'},'Loading…'));
  const [{players:board},roster]=await Promise.all([api.get('api/stats/leaderboard'),getPlayers()]);
  const rated=new Set(board.map(p=>p.id));
  const others=roster.filter(p=>!p.hidden&&!rated.has(p.id));
  const head=h('div',{class:'detail-head'},h('h1',{class:'page-title'},'Players'),
    session.account&&!session.account.mustChangePw?h('button',{class:'btn btn-ball',onclick:()=>addPlayerSheet(()=>renderLeaderboard())},'+ Add player'):null);
  const table=board.length?h('div',{class:'tablewrap'},h('table',{class:'data board-table'},
    h('thead',{},h('tr',{},['#','Player','Rating','Played','W–L','Win %','Games','Points','Form'].map((t,i)=>h('th',{class:i>1?'n':''},t)))),
    h('tbody',{},board.map((p,i)=>h('tr',{},
      h('td',{class:'rank'},i+1),
      h('td',{},h('a',{href:`#/player/${p.id}`,class:'pl'},p.name)),
      h('td',{class:'n strong'},r0(p.rating)),
      h('td',{class:'n'},p.played),
      h('td',{class:'n'},`${p.wins}–${p.played-p.wins}`),
      h('td',{class:'n'},pct(p.wins,p.played)),
      h('td',{class:'n'},`${p.gamesWon}–${p.gamesLost}`),
      h('td',{class:'n'},pct(p.pointsWon,p.pointsWon+p.pointsLost)),
      h('td',{class:'n'},formChips(p.form))))))):empty('No ranked matches yet. Sign in, then choose Ranked when you start a match on the scoreboard.');
  fill(box,head,table,
    others.length?h('section',{class:'recent'},h('h2',{},'Waiting for their first ranked match'),
      h('p',{class:'roster'},others.map(p=>h('a',{href:`#/player/${p.id}`,class:'tag'},p.name)))):null,
    h('p',{class:'muted small'},`Ratings are Elo, starting at 1500 and moving up to 32 points a match. Only ranked matches count.`));
}

function ratingChart(ratings){
  if(ratings.length<2) return null;
  const vals=[ratings[0].before,...ratings.map(r=>r.after)];
  const W=760,H=180,P=28, lo=Math.min(...vals)-10, hi=Math.max(...vals)+10;
  const x=i=>P+(W-2*P)*i/(vals.length-1), y=v=>H-P-(H-2*P)*(v-lo)/(hi-lo);
  const pts=vals.map((v,i)=>`${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const base=1500>=lo&&1500<=hi?`<line x1="${P}" x2="${W-P}" y1="${y(1500)}" y2="${y(1500)}" class="f-mid"/><text x="${W-P}" y="${y(1500)-6}" class="f-label" text-anchor="end">1500</text>`:'';
  return svg(`<svg class="flow rating-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rating after each ranked match">${base}
    <polyline points="${pts}" class="f-line"/>
    <circle cx="${x(vals.length-1)}" cy="${y(vals.at(-1))}" r="5" class="f-dot"/>
    <text x="${P}" y="16" class="f-label">${Math.round(hi-10)}</text><text x="${P}" y="${H-8}" class="f-label">${Math.round(lo+10)}</text></svg>`);
}

const tile=(label,value,sub)=>h('div',{class:'tile'},h('span',{class:'tile-label'},label),h('span',{class:'tile-value'},value),sub?h('span',{class:'tile-sub'},sub):null);

export async function renderPlayer(id){
  const box=$('#player-body');
  fill(box,h('p',{class:'muted'},'Loading…'));
  const d=await api.get(`api/players/${id}/stats`), p=d.player, t=d.totals;
  const admin=session.account&&session.account.isAdmin;
  const tools=admin?h('div',{class:'row-gap'},
    h('button',{class:'chip',onclick:()=>openSheet([h('h2',{},`Rename ${p.name}`),sheetForm([
      field('Name',h('input',{name:'name',value:p.name,maxlength:'20',required:true,autofocus:true})),
      h('div',{class:'sheet-actions'},h('button',{type:'button',class:'btn btn-ghost',onclick:closeSheet},'Cancel'),h('button',{type:'submit',class:'btn btn-ball'},'Save'))],
      async({name})=>{ await api.patch(`api/players/${p.id}`,{name}); closeSheet(); renderPlayer(id); })])},'Rename'),
    h('button',{class:'chip',onclick:async()=>{ await api.patch(`api/players/${p.id}`,{hidden:!p.hidden}); renderPlayer(id); }},p.hidden?'Unhide':'Hide')):null;
  fill(box,
    h('div',{class:'detail-head'},
      h('div',{},h('p',{class:'muted'},h('a',{href:'#/players',class:'link'},'← Players'),p.hidden?' · hidden from the roster':''),
        h('h1',{},p.name),
        h('p',{class:'muted'},p.rank?`Ranked #${p.rank} of ${p.ranked}`:'No ranked matches yet'),tools),
      h('div',{class:'rating-big'},h('span',{},r0(p.rating)),h('small',{},'rating'))),
    t.matches?h('div',{class:'tiles'},
      tile('Matches',`${t.wins}–${t.matches-t.wins}`,`${pct(t.wins,t.matches)} won`),
      tile('Games',`${t.gamesWon}–${t.gamesLost}`,`${pct(t.gamesWon,t.gamesWon+t.gamesLost)} won`),
      tile('Points won',pct(t.pointsWon,t.pointsWon+t.pointsLost),`${t.pointsWon}–${t.pointsLost}`),
      tile('On serve',pct(t.serveWon,t.served),`${t.serveWon} of ${t.served} points`),
      tile('On return',pct(t.receiveWon,t.received),`${t.receiveWon} of ${t.received} points`),
      tile('Deuce games',`${t.deuceWon}–${t.deucePlayed-t.deuceWon}`,t.deucePlayed?`${pct(t.deuceWon,t.deucePlayed)} won`:'none yet'),
      tile('Deciding games',`${t.deciderWon}–${t.deciderPlayed-t.deciderWon}`,t.deciderPlayed?`${pct(t.deciderWon,t.deciderPlayed)} won`:'none yet'),
      t.redemptionTries?tile('Redemption runs',`${t.redemptionWins}/${t.redemptionTries}`,'made, in redemption-mode games'):null,
      t.redemptionsFaced?tile('Runs held off',`${t.redemptionsDenied}/${t.redemptionsFaced}`,'opponent redemption runs stopped'):null,
      tile('Comebacks',t.comebacks,'matches won after losing game 1'),
      tile('Longest run',t.bestRun,'points in a row'),
      tile('Biggest recovery',t.bestRecovery,'points down in a game they won'),
      h('div',{class:'tile wide'},h('span',{class:'tile-label'},'Form, newest first'),formChips(t.form))):null,
    d.ratings.length>1?h('section',{class:'detail-card'},h('h2',{},'Rating'),ratingChart(d.ratings)):null,
    d.h2h.length?h('section',{class:'recent'},h('h2',{},'Head to head'),h('div',{class:'tablewrap'},h('table',{class:'data'},
      h('thead',{},h('tr',{},['Opponent','Matches','W–L','Games','Last played'].map((x,i)=>h('th',{class:i?'n':''},x)))),
      h('tbody',{},d.h2h.map(o=>h('tr',{},h('td',{},h('a',{href:`#/player/${o.id}`,class:'pl'},o.name)),h('td',{class:'n'},o.matches),
        h('td',{class:'n strong'},`${o.wins}–${o.matches-o.wins}`),h('td',{class:'n'},`${o.gamesWon}–${o.gamesLost}`),h('td',{class:'n'},ago(o.last)))))))):null,
    h('section',{class:'recent'},h('h2',{},'Recent matches'),
      d.recent.length?h('ol',{class:'match-list'},d.recent.map(matchRow)):empty('No matches yet.')));
  document.title=`${p.name} · Spinboard`;
}
