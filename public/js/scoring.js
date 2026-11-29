/* Table tennis rules, shared by the browser and the server.
   A match is a config plus a log string: '0' is a point to player A, '1' a point to player B,
   'n' starts the next game. Everything else (scores, server, ends, stats) is replayed from it,
   so undo is just dropping the last character. */

export const RULES_VERSION=1;
export const BEST_OF=[1,3,5,7];

export function normalizeConfig(c){
  if(!c||typeof c!=='object') c={};
  const points=c.points===21?21:11;
  return {
    points,
    bestOf:BEST_OF.includes(c.bestOf)?c.bestOf:5,
    firstServer:c.firstServer===1?1:0,
    // Two serves each to 11, five each to 21, one each once it reaches deuce.
    serveEvery:points===21?5:2,
  };
}

export const gamesToWin=bestOf=>Math.floor(bestOf/2)+1;

const cleanName=s=>typeof s==='string'?s.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().replace(/\s+/g,' ').slice(0,20):'';
export function normalizeNames(n){
  const a=Array.isArray(n)?n:[];
  return [cleanName(a[0])||'Player A',cleanName(a[1])||'Player B'];
}

// Who serves at a score, and how many serves they have left in their turn.
export function serverAt(cfg,game,a,b){
  const first=(cfg.firstServer+game)%2, p=a+b, deuce=2*(cfg.points-1);
  const turn=p<deuce?Math.floor(p/cfg.serveEvery):Math.floor(deuce/cfg.serveEvery)+(p-deuce);
  const left=p<deuce?cfg.serveEvery-(p%cfg.serveEvery):1;
  return {server:(first+turn)%2,left};
}

export const gameWon=(cfg,a,b)=>(a>=cfg.points||b>=cfg.points)&&Math.abs(a-b)>=2;

export class RuleError extends Error {}

/* Replays a log. Throws RuleError on an entry that couldn't have happened. */
export function replay(config,log=''){
  const cfg=normalizeConfig(config), need=gamesToWin(cfg.bestOf), half=cfg.points===21?10:5;
  const games=[], won=[0,0];
  const stats=[0,1].map(()=>({points:0,served:0,serveWon:0,received:0,receiveWon:0,bestRun:0}));
  let a=0,b=0,game=0,phase='play',ends=0,switched=false,run=0,runner=-1,lastEvent=null;
  let flow=[[]];                     // point-by-point lead (A minus B) for each game, for the momentum chart
  for(let i=0;i<log.length;i++){
    const ch=log[i];
    lastEvent=null;
    if(ch==='n'){
      if(phase!=='gameOver') throw new RuleError('The game is not over');
      game++; a=b=0; phase='play'; ends^=1; switched=false; flow.push([]);
      lastEvent='newGame';
      continue;
    }
    if(ch!=='0'&&ch!=='1') throw new RuleError(`Bad log entry ${ch}`);
    if(phase!=='play') throw new RuleError(phase==='matchOver'?'The match is over':'Start the next game first');
    const side=+ch, {server}=serverAt(cfg,game,a,b), recv=1-server;
    stats[server].served++; stats[recv].received++;
    if(side===server) stats[side].serveWon++; else stats[side].receiveWon++;
    stats[side].points++;
    if(side) b++; else a++;
    if(runner===side) run++; else {runner=side; run=1;}
    if(run>stats[side].bestRun) stats[side].bestRun=run;
    flow[game].push(a-b);
    // In the deciding game the players change ends when someone first reaches 5 (10 in a game to 21).
    if(game===cfg.bestOf-1&&!switched&&Math.max(a,b)===half){ends^=1; switched=true; lastEvent='switchEnds';}
    if(gameWon(cfg,a,b)){
      const w=a>b?0:1;
      won[w]++; games.push({score:[a,b],winner:w});
      phase=won[w]===need?'matchOver':'gameOver';
      lastEvent=phase;
    }
  }

  const out={cfg,log,games,game,score:[a,b],gamesWon:won,phase,ends,lastEvent,stats,flow,
    winner:phase==='matchOver'?(won[0]>won[1]?0:1):null,
    gameWinner:phase!=='play'?games[games.length-1].winner:null,
    server:null,serveLeft:0,status:null,statusFor:null,need,run:run>=3?{side:runner,length:run}:null};
  if(phase==='play'){
    const s=serverAt(cfg,game,a,b); out.server=s.server; out.serveLeft=s.left;
    for(const p of [0,1]){
      const mine=p?b:a, theirs=p?a:b;
      if(gameWon(cfg,p?a:a+1,p?b+1:b)&&mine+1>theirs){
        out.statusFor=p; out.status=won[p]+1===need?'matchPoint':'gamePoint';
      }
    }
    if(!out.status&&a===b&&a>=cfg.points-1) out.status='deuce';
  }
  return out;
}

// Whether one more entry would be allowed.
export function canAppend(state,ch){
  if(ch==='n') return state.phase==='gameOver';
  if(ch==='0'||ch==='1') return state.phase==='play';
  return false;
}

// Compact "11-7, 9-11, 11-5" line.
export const gameLine=games=>games.map(g=>`${g.score[0]}–${g.score[1]}`).join('  ');
