/* Finished matches: recording them from a table, history, voiding, Elo ratings, and the stats
   behind the leaderboard and player pages.

   Every finished match goes into history. A match is ranked when it was started by a signed-in
   account with two players from the roster; only ranked matches that haven't been voided count
   toward ratings and stats. matches.log is the source of truth: match_players and ratings are
   derived from it and can be rebuilt at any time (node server/cli.js rebuild). */
import {replay, RULES_VERSION} from '../public/js/scoring.js';
import {tx} from './db.js';
import {HttpError} from './http.js';

export const ELO={start:1500,k:32};
export const MATCH_ID=/^[0-9a-f]{32}$/;

const rankedPlayers=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger)&&p[0]!==p[1];

function writePlayers(db,id,players,s){
  db.prepare('DELETE FROM match_players WHERE match_id=?').run(id);
  const ins=db.prepare(`INSERT INTO match_players(match_id,side,player_id,won,games_won,games_lost,points_won,points_lost) VALUES (?,?,?,?,?,?,?,?)`);
  for(const side of [0,1]) ins.run(id,side,players[side],+(s.winner===side),s.gamesWon[side],s.gamesWon[1-side],s.stats[side].points,s.stats[1-side].points);
}

/* Called after every change to a table's match. Writes the match to history when it finishes,
   and takes it back out if undo un-finishes it. Ratings are recomputed only when a ranked
   match comes or goes. */
export function recordMatch(db,t){
  const s=replay(t.cfg,t.log);
  const existing=db.prepare('SELECT ranked FROM matches WHERE id=?').get(t.matchId);
  if(s.phase!=='matchOver'){
    if(existing) tx(db,()=>{
      db.prepare('DELETE FROM matches WHERE id=?').run(t.matchId);
      if(existing.ranked) recomputeRatings(db);
    });
    return;
  }
  if(existing) return;
  const ranked=rankedPlayers(t.players);
  tx(db,()=>{
    db.prepare(`INSERT INTO matches(id,table_code,names,config,log,rules_version,games,games_won,winner,started_at,finished_at,ranked,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(t.matchId,t.code,JSON.stringify(t.names),JSON.stringify(t.cfg),t.log,RULES_VERSION,JSON.stringify(s.games),
        JSON.stringify(s.gamesWon),s.winner,t.startedAt,Date.now(),+ranked,t.createdBy??null);
    if(ranked){ writePlayers(db,t.matchId,t.players,s); recomputeRatings(db); }
  });
}

/* Rebuilds every rating from scratch in finishing order. Callers run it inside a transaction. */
export function recomputeRatings(db){
  const matches=db.prepare(`SELECT id FROM matches WHERE ranked=1 AND void=0 ORDER BY finished_at,id`).all();
  const sides=db.prepare('SELECT player_id,won FROM match_players WHERE match_id=? ORDER BY side');
  const ins=db.prepare('INSERT INTO ratings(match_id,player_id,before,after) VALUES (?,?,?,?)');
  const rating=new Map(), get=id=>rating.get(id)??ELO.start;
  db.exec('DELETE FROM ratings');
  for(const {id} of matches){
    const [a,b]=sides.all(id); if(!a||!b) continue;
    const ra=get(a.player_id), rb=get(b.player_id);
    const d=ELO.k*((a.won?1:0)-1/(1+10**((rb-ra)/400)));
    rating.set(a.player_id,ra+d); rating.set(b.player_id,rb-d);
    ins.run(id,a.player_id,ra,ra+d); ins.run(id,b.player_id,rb,rb-d);
  }
  db.prepare('UPDATE players SET rating=?').run(ELO.start);
  const up=db.prepare('UPDATE players SET rating=? WHERE id=?');
  for(const [id,r] of rating) up.run(r,id);
}

// Re-derives every ranked match from its log. Matches that no longer replay are reported.
export function rebuildAll(db){
  const bad=[];
  tx(db,()=>{
    for(const m of db.prepare('SELECT * FROM matches WHERE ranked=1').all()){
      const players=db.prepare('SELECT player_id FROM match_players WHERE match_id=? ORDER BY side').all(m.id).map(r=>r.player_id);
      try{ writePlayers(db,m.id,players,replay(JSON.parse(m.config),m.log)); }
      catch(e){ bad.push({id:m.id,error:e.message}); }
    }
    recomputeRatings(db);
  });
  return bad;
}

export function setVoid(db,id,v){
  return tx(db,()=>{
    const m=db.prepare('SELECT ranked,void FROM matches WHERE id=?').get(id);
    if(!m) throw new HttpError(404,'No such match');
    if(!!m.void!==v){
      db.prepare('UPDATE matches SET void=? WHERE id=?').run(+v,id);
      if(m.ranked) recomputeRatings(db);
    }
    return {id,void:v};
  });
}

/* ---------- Reading ---------- */
function sidesFor(db,ids){
  const out=new Map();
  if(!ids.length) return out;
  for(const r of db.prepare(`SELECT mp.match_id,mp.side,mp.player_id,p.name FROM match_players mp JOIN players p ON p.id=mp.player_id
    WHERE mp.match_id IN (${ids.map(()=>'?').join()})`).all(...ids)){
    if(!out.has(r.match_id)) out.set(r.match_id,[null,null]);
    out.get(r.match_id)[r.side]={id:r.player_id,name:r.name};
  }
  return out;
}

// Ranked matches show their players' current names, so a rename carries through history.
function matchJson(m,sides){
  const s=sides.get(m.id);
  return {id:m.id,names:s?s.map(x=>x.name):JSON.parse(m.names),playerIds:s?s.map(x=>x.id):null,
    cfg:JSON.parse(m.config),games:JSON.parse(m.games),gamesWon:JSON.parse(m.games_won),winner:m.winner,
    ranked:!!m.ranked,void:!!m.void,startedAt:m.started_at,finishedAt:m.finished_at};
}

export function listMatches(db,{player=null,before=null,limit=30,ranked=false}={}){
  const where=['1=1'], args=[];
  if(player!=null){ where.push('EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id=m.id AND mp.player_id=?)'); args.push(player); }
  if(ranked) where.push('m.ranked=1');
  if(before){
    const c=/^(\d+)_([0-9a-f]{32})$/.exec(before); if(!c) throw new HttpError(400,'Bad cursor');
    where.push('(m.finished_at<? OR (m.finished_at=? AND m.id<?))'); args.push(+c[1],+c[1],c[2]);
  }
  const rows=db.prepare(`SELECT m.* FROM matches m WHERE ${where.join(' AND ')} ORDER BY m.finished_at DESC,m.id DESC LIMIT ?`).all(...args,limit+1);
  const more=rows.length>limit; if(more) rows.pop();
  const sides=sidesFor(db,rows.map(r=>r.id));
  return {matches:rows.map(m=>matchJson(m,sides)),next:more?`${rows.at(-1).finished_at}_${rows.at(-1).id}`:null};
}

export function getMatch(db,id){
  const m=db.prepare('SELECT m.*,a.username FROM matches m LEFT JOIN accounts a ON a.id=m.created_by WHERE m.id=?').get(id);
  if(!m) throw new HttpError(404,'No such match');
  const ratings=db.prepare('SELECT player_id AS id,before,after FROM ratings WHERE match_id=?').all(id).map(r=>({...r}));
  return {match:{...matchJson(m,sidesFor(db,[id])),log:m.log,createdBy:m.username??null,ratings}};
}

export function leaderboard(db){
  const form=db.prepare(`SELECT mp.won FROM match_players mp JOIN matches m ON m.id=mp.match_id
    WHERE mp.player_id=? AND m.void=0 ORDER BY m.finished_at DESC LIMIT 5`);
  const players=db.prepare(`SELECT p.id,p.name,p.rating,count(*) AS played,sum(mp.won) AS wins,
      sum(mp.games_won) AS gamesWon,sum(mp.games_lost) AS gamesLost,sum(mp.points_won) AS pointsWon,sum(mp.points_lost) AS pointsLost,
      max(m.finished_at) AS lastPlayed
    FROM players p JOIN match_players mp ON mp.player_id=p.id JOIN matches m ON m.id=mp.match_id
    WHERE p.hidden=0 AND m.ranked=1 AND m.void=0 GROUP BY p.id ORDER BY p.rating DESC,p.id`).all()
    .map(p=>({...p,form:form.all(p.id).map(r=>r.won?'W':'L').reverse().join('')}));
  return {players};
}

/* A player's page, worked out by replaying their ranked matches. */
export function playerStats(db,id){
  const p=db.prepare('SELECT id,name,hidden,rating FROM players WHERE id=?').get(id);
  if(!p) throw new HttpError(404,'No such player');
  const rows=db.prepare(`SELECT m.*,me.side,opp.player_id AS opp_id,op.name AS opp_name FROM matches m
    JOIN match_players me ON me.match_id=m.id AND me.player_id=?
    JOIN match_players opp ON opp.match_id=m.id AND opp.side<>me.side JOIN players op ON op.id=opp.player_id
    WHERE m.ranked=1 AND m.void=0 ORDER BY m.finished_at,m.id`).all(id);
  const t={matches:0,wins:0,gamesWon:0,gamesLost:0,pointsWon:0,pointsLost:0,served:0,serveWon:0,received:0,receiveWon:0,
    bestRun:0,deucePlayed:0,deuceWon:0,redemptionTries:0,redemptionWins:0,redemptionsDenied:0,redemptionsFaced:0,deciderPlayed:0,deciderWon:0,comebacks:0,bestRecovery:0,form:''};
  const h2h=new Map();
  for(const m of rows){
    const s=replay(JSON.parse(m.config),m.log), me=m.side, op=1-me, won=s.winner===me;
    const st=s.stats[me];
    t.matches++; t.wins+=won; t.gamesWon+=s.gamesWon[me]; t.gamesLost+=s.gamesWon[op];
    t.pointsWon+=st.points; t.pointsLost+=s.stats[op].points;
    t.served+=st.served; t.serveWon+=st.serveWon; t.received+=st.received; t.receiveWon+=st.receiveWon;
    t.bestRun=Math.max(t.bestRun,st.bestRun);
    s.games.forEach((g,i)=>{
      const gw=g.winner===me;
      if(!s.cfg.redemption&&Math.min(...g.score)>=s.cfg.points-1){ t.deucePlayed++; t.deuceWon+=gw; }
      // Redemption runs: ones they went for, and ones they had to hold off.
      if(g.redemption){
        if(g.redemption.side===me){ t.redemptionTries++; t.redemptionWins+=g.redemption.made; }
        else{ t.redemptionsFaced++; t.redemptionsDenied+=!g.redemption.made; }
      }
      if(i===s.cfg.bestOf-1){ t.deciderPlayed++; t.deciderWon+=gw; }
      // The biggest deficit overcome in a game they went on to win.
      if(gw){ const worst=Math.max(0,...s.flow[i].map(v=>me===0?-v:v)); t.bestRecovery=Math.max(t.bestRecovery,worst); }
    });
    if(won&&s.games[0].winner===op) t.comebacks++;
    t.form=(won?'W':'L')+t.form;
    const h=h2h.get(m.opp_id)||{id:m.opp_id,name:m.opp_name,matches:0,wins:0,gamesWon:0,gamesLost:0,last:0};
    h.matches++; h.wins+=won; h.gamesWon+=s.gamesWon[me]; h.gamesLost+=s.gamesWon[op]; h.last=m.finished_at;
    h2h.set(m.opp_id,h);
  }
  t.form=t.form.slice(0,10);
  const ratings=db.prepare(`SELECT r.match_id AS matchId,m.finished_at AS at,r.before,r.after FROM ratings r JOIN matches m ON m.id=r.match_id
    WHERE r.player_id=? ORDER BY m.finished_at,m.id`).all(id).map(r=>({...r}));
  const ranked=leaderboard(db).players.map(x=>x.id), rank=ranked.indexOf(p.id);
  return {
    player:{id:p.id,name:p.name,hidden:!!p.hidden,rating:p.rating,rank:rank<0?null:rank+1,ranked:ranked.length},
    totals:t,ratings,
    h2h:[...h2h.values()].sort((a,b)=>b.matches-a.matches||a.name.localeCompare(b.name)),
    recent:listMatches(db,{player:id,limit:10}).matches,
  };
}
