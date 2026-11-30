/* End-of-match summary: game scores, a stats table, and a momentum chart of the lead
   point by point. Used by the scoreboard when a match ends and by the history pages. */
import {h, svg} from './ui.js';

let uid=0;
const pct=(n,d)=>d?`${Math.round(100*n/d)}%`:'–';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

export function statsTable(names,s){
  const [A,B]=s.stats;
  const rows=[
    ['Points won',A.points,B.points],
    ['Won on own serve',`${A.serveWon}/${A.served} · ${pct(A.serveWon,A.served)}`,`${B.serveWon}/${B.served} · ${pct(B.serveWon,B.served)}`],
    ['Won on return',`${A.receiveWon}/${A.received} · ${pct(A.receiveWon,A.received)}`,`${B.receiveWon}/${B.received} · ${pct(B.receiveWon,B.received)}`],
    ['Longest run',A.bestRun,B.bestRun],
  ];
  return h('table',{class:'stats'},
    h('thead',{},h('tr',{},h('th',{},names[0]),h('th',{},''),h('th',{},names[1]))),
    h('tbody',{},rows.map(([l,a,b])=>h('tr',{},h('td',{},a),h('td',{class:'label'},l),h('td',{},b)))));
}

// One panel per game; the line is A's lead, so above the middle is A ahead and below is B.
export function flowChart(names,s){
  const games=s.flow.filter(f=>f.length);
  if(!games.length) return h('div');
  const W=800,H=150,gap=14, max=Math.max(3,...games.flat().map(Math.abs));
  const total=games.reduce((n,g)=>n+g.length,0), usable=W-gap*(games.length-1);
  let x0=0, parts=''; const id='f'+(++uid);
  games.forEach((g,i)=>{
    const w=Math.max(40,usable*g.length/total), step=w/g.length, mid=H/2, y=v=>mid-v/max*(H/2-10);
    const pts=[[x0,mid],...g.map((v,j)=>[x0+(j+1)*step,y(v)])];
    const line=pts.map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ');
    const area=`${line} ${(x0+w).toFixed(1)},${mid} ${x0},${mid}`;
    parts+=`<rect x="${x0}" y="0" width="${w.toFixed(1)}" height="${H}" rx="8" class="f-bg"/>`
      +`<clipPath id="${id}a${i}"><rect x="${x0}" y="0" width="${w.toFixed(1)}" height="${mid}"/></clipPath>`
      +`<clipPath id="${id}b${i}"><rect x="${x0}" y="${mid}" width="${w.toFixed(1)}" height="${mid}"/></clipPath>`
      +`<polygon points="${area}" class="f-a" clip-path="url(#${id}a${i})"/>`
      +`<polygon points="${area}" class="f-b" clip-path="url(#${id}b${i})"/>`
      +`<line x1="${x0}" x2="${(x0+w).toFixed(1)}" y1="${mid}" y2="${mid}" class="f-mid"/>`
      +`<polyline points="${line}" class="f-line"/>`
      +`<text x="${x0+8}" y="18" class="f-label">G${i+1}</text>`;
    x0+=w+gap;
  });
  const chart=svg(`<svg class="flow" viewBox="0 0 ${x0-gap} ${H}" role="img" aria-label="Lead point by point in each game">${parts}</svg>`);
  return h('div',{},chart,h('div',{class:'flow-cap'},h('span',{class:'ca'},`▲ ${names[0]} ahead`),h('span',{},'Momentum'),h('span',{class:'cb'},`${names[1]} ahead ▼`)));
}

export function summary(names,s){
  return h('div',{class:'summary'},
    h('div',{class:'summary-games'},s.games.map((g,i)=>h('span',{title:`Game ${i+1}${g.redemption?.made?', with a redemption run that drew level':''}`,class:g.redemption?.made?'made':null},
      `${g.score[0]}–${g.score[1]}`))),
    flowChart(names,s),
    statsTable(names,s));
}
export {esc};
