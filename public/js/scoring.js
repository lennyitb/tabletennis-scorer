/* Table tennis rules, shared by the browser and the server.
   A match is a config plus a log string: '0' is a point to player A, '1' a point to player B,
   'n' starts the next game, and 's' (only at 0-0) swaps who serves first in the current game.
   Everything else (scores, server, ends, stats) is replayed from it, so undo is just dropping
   the last character.

   Redemption mode (cfg.redemption), house rules: the first time a player would win the game
   (at least the target, 11 or 21, and two points clear) it isn't over yet. The trailing player
   gets a redemption run in sudden death: they have to win every point until the scores are
   level. Drop one and the leader takes the game. Draw level and the run is over and play goes
   on as deuce: whoever pulls two points ahead wins. One redemption per game.

   Since redemptionRules 3, the trailing player serves every point of their run.

   Matches played before the house rules (cfg.redemptionRules 1) keep the rules they were
   played under: there, the first to the target got no deuce, and the trailer's run went to one
   above the target. New matches always get the house rules (see currentRules). */

export const RULES_VERSION=1;
export const BEST_OF=[1,3,5,7];

export function normalizeConfig(c){
  if(!c||typeof c!=='object') c={};
  const points=c.points===21?21:11;
  return {
    points,
    bestOf:BEST_OF.includes(c.bestOf)?c.bestOf:5,
    firstServer:c.firstServer===1?1:0,
    redemption:c.redemption===true,
    redemptionRules:c.redemption===true?([2,3].includes(c.redemptionRules)?c.redemptionRules:1):0,
    // Players change ends partway through the last possible game, unless this is turned off.
    midGameSwitch:c.midGameSwitch!==false,
    // Serves per turn: 2 or 5, by default two in a game to 11 and five to 21. One each from deuce.
    serveEvery:c.serveEvery===2||c.serveEvery===5?c.serveEvery:points===21?5:2,
  };
}

// A config for a match starting now: redemption matches get the current house rules.
export const currentRules=c=>normalizeConfig({...(c&&typeof c==='object'?c:{}),redemptionRules:3});

export const gamesToWin=bestOf=>Math.floor(bestOf/2)+1;

const cleanName=s=>typeof s==='string'?s.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().replace(/\s+/g,' ').slice(0,20):'';
export function normalizeNames(n){
  const a=Array.isArray(n)?n:[];
  return [cleanName(a[0])||'Player A',cleanName(a[1])||'Player B'];
}

// Who serves at a score, given who served first in the game, and how many serves they have left.
export function serverAt(cfg,first,a,b){
  const p=a+b, deuce=2*(cfg.points-1);
  const turn=p<deuce?Math.floor(p/cfg.serveEvery):Math.floor(deuce/cfg.serveEvery)+(p-deuce);
  const left=p<deuce?cfg.serveEvery-(p%cfg.serveEvery):1;
  return {server:(first+turn)%2,left};
}

export const gameWon=(cfg,a,b)=>(a>=cfg.points||b>=cfg.points)&&Math.abs(a-b)>=2;

export class RuleError extends Error {}

/* Replays a log. Throws RuleError on an entry that couldn't have happened. */
export function replay(config,log=''){
  const cfg=normalizeConfig(config), need=gamesToWin(cfg.bestOf), half=cfg.points===21?10:5, P=cfg.points;
  const games=[], won=[0,0];
  const stats=[0,1].map(()=>({points:0,served:0,serveWon:0,received:0,receiveWon:0,bestRun:0,redemptionTries:0,redemptionWins:0}));
  let a=0,b=0,game=0,phase='play',ends=0,switched=false,run=0,runner=-1,lastEvent=null;
  let streak=0,streaker=-1;          // points in a row within the current game, for the scoreboard's glow
  // The redeeming player serves their whole run (redemptionRules 3); otherwise the usual rotation.
  const serving=()=>redeem&&cfg.redemptionRules===3?{server:redeem.side,left:1}:serverAt(cfg,first,a,b);
  let first=cfg.firstServer;          // who served first in this game
  let redeem=null;                    // the redemption run in progress: {side, from}
  let redeemed=null;                  // this game's run, once it's over: {side, from, made}
  let flow=[[]];                      // point-by-point lead (A minus B) for each game, for the momentum chart
  const endGame=(w,extra={})=>{
    won[w]++; games.push({score:[a,b],winner:w,first,...extra});
    phase=won[w]===need?'matchOver':'gameOver';
    lastEvent=phase;
  };
  for(let i=0;i<log.length;i++){
    const ch=log[i];
    lastEvent=null;
    if(ch==='n'){
      if(phase!=='gameOver') throw new RuleError('The game is not over');
      // Whoever received first last game serves first in the next.
      game++; a=b=0; phase='play'; ends^=1; switched=false; flow.push([]); first=1-games[games.length-1].first; redeem=null; redeemed=null; streak=0; streaker=-1;
      lastEvent='newGame';
      continue;
    }
    if(ch==='s'){
      if(phase!=='play'||a+b>0) throw new RuleError('The server can only change before the first point of a game');
      first=1-first; lastEvent='switchServer';
      continue;
    }
    if(ch!=='0'&&ch!=='1') throw new RuleError(`Bad log entry ${ch}`);
    if(phase!=='play') throw new RuleError(phase==='matchOver'?'The match is over':'Start the next game first');
    const side=+ch, {server}=serving(), recv=1-server;
    stats[server].served++; stats[recv].received++;
    if(side===server) stats[side].serveWon++; else stats[side].receiveWon++;
    stats[side].points++;
    if(side) b++; else a++;
    if(runner===side) run++; else {runner=side; run=1;}
    if(streaker===side) streak++; else {streaker=side; streak=1;}
    if(run>stats[side].bestRun) stats[side].bestRun=run;
    flow[game].push(a-b);
    // In the deciding game the players change ends when someone first reaches 5 (10 in a game to 21).
    if(cfg.midGameSwitch&&game===cfg.bestOf-1&&!switched&&Math.max(a,b)===half){ends^=1; switched=true; lastEvent='switchEnds';}
    if(cfg.redemptionRules===1){
      // The original redemption rules: no deuce, and the run goes to one above the target.
      const mine=side?b:a;
      if(redeem){
        if(side!==redeem.side) endGame(side,{redemption:{...redeem,made:false}});
        else if(mine===P+1){ stats[side].redemptionWins++; endGame(side,{redemption:{...redeem,made:true}}); }
      }else if(mine===P){
        redeem={side:1-side,from:side?a:b}; stats[1-side].redemptionTries++; lastEvent='redemption';
      }
      continue;
    }
    if(redeem){
      // Sudden death: any point to the leader ends it; drawing level completes the run.
      if(side!==redeem.side) endGame(side,{redemption:{...redeem,made:false}});
      else if(a===b){ redeemed={...redeem,made:true}; redeem=null; stats[side].redemptionWins++; lastEvent='redeemed'; }
    }else if(gameWon(cfg,a,b)){
      const lead=a>b?0:1;
      if(cfg.redemption&&!redeemed){
        redeem={side:1-lead,from:lead?a:b}; redeemed={...redeem,made:false}; stats[1-lead].redemptionTries++;
        lastEvent='redemption';
      }else endGame(lead,redeemed?{redemption:redeemed}:{});
    }
  }

  const out={cfg,log,games,game,score:[a,b],gamesWon:won,phase,ends,lastEvent,stats,flow,first,
    winner:phase==='matchOver'?(won[0]>won[1]?0:1):null,
    gameWinner:phase!=='play'?games[games.length-1].winner:null,
    server:null,serveLeft:0,status:null,statusFor:null,need,run:run>=3?{side:runner,length:run}:null,
    streak:streaker<0?null:{side:streaker,length:streak},
    redemption:phase==='play'&&redeem?{side:redeem.side,from:redeem.from,toGo:cfg.redemptionRules===1?P+1-(redeem.side?b:a):Math.abs(a-b)}:null};
  if(phase==='play'){
    const s=serving(); out.server=s.server; out.serveLeft=s.left;
    if(redeem){ out.status='redemption'; out.statusFor=redeem.side; }
    // Before a redemption run, the next "winning" point only starts one, so it isn't game point.
    else if(!cfg.redemption||redeemed&&cfg.redemptionRules>=2){
      for(const p of [0,1]){
        const mine=p?b:a, theirs=p?a:b;
        if(gameWon(cfg,p?a:a+1,p?b+1:b)&&mine+1>theirs){
          out.statusFor=p; out.status=won[p]+1===need?'matchPoint':'gamePoint';
        }
      }
    }
    if(!out.status&&a===b&&a>=P-1&&cfg.redemptionRules!==1) out.status='deuce';
  }
  return out;
}

// Whether one more entry would be allowed.
export function canAppend(state,ch){
  if(ch==='n') return state.phase==='gameOver';
  if(ch==='s') return state.phase==='play'&&state.score[0]+state.score[1]===0;
  if(ch==='0'||ch==='1') return state.phase==='play';
  return false;
}

// Compact "11-7, 9-11, 11-5" line.
export const gameLine=games=>games.map(g=>`${g.score[0]}–${g.score[1]}`).join('  ');
