import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replay, serverAt, normalizeConfig, currentRules, normalizeNames, canAppend, RuleError} from '../public/js/scoring.js';

const cfg=normalizeConfig({points:11,bestOf:3,firstServer:0});
const pts=(s,n)=>s.repeat(n);

test('a game to 11 is won by two clear points', ()=>{
  assert.equal(replay(cfg,pts('0',11)).phase,'gameOver');
  const deuce=pts('01',10);                     // 10-10
  assert.equal(replay(cfg,deuce).status,'deuce');
  assert.equal(replay(cfg,deuce+'0').phase,'play');
  assert.equal(replay(cfg,deuce+'0').status,'gamePoint');
  assert.equal(replay(cfg,deuce+'00').phase,'gameOver');
  assert.deepEqual(replay(cfg,deuce+'00').games[0].score,[12,10]);
});

test('serve changes every two points, then every point from 10-10', ()=>{
  const order=[];
  for(let p=0;p<24;p++){ const a=Math.ceil(p/2), b=Math.floor(p/2); order.push(serverAt(cfg,0,a,b).server); }
  assert.deepEqual(order.slice(0,8),[0,0,1,1,0,0,1,1]);
  assert.deepEqual(order.slice(20),[0,1,0,1]);
  assert.equal(serverAt(cfg,0,0,0).left,2);
  assert.equal(serverAt(cfg,0,1,0).left,1);
  assert.equal(serverAt(cfg,0,10,10).left,1);
});

test('the receiver of the previous game serves first in the next', ()=>{
  const s=replay(cfg,pts('0',11)+'n');
  assert.equal(s.game,1);
  assert.equal(s.server,1);
  assert.equal(s.ends,1);
});

test('games to 21 serve five each', ()=>{
  const c=normalizeConfig({points:21});
  assert.equal(c.serveEvery,5);
  assert.equal(serverAt(c,0,4,0).server,0);
  assert.equal(serverAt(c,0,5,0).server,1);
  assert.equal(serverAt(c,0,20,20).left,1);
});

test('best of three ends at two games, with match point and an end switch in the decider', ()=>{
  const g=pts('0',11);
  let s=replay(cfg,g+'n'+pts('1',11)+'n');
  assert.equal(s.phase,'play'); assert.equal(s.game,2);
  const endsBefore=s.ends;
  s=replay(cfg,s.log+pts('0',5));
  assert.equal(s.lastEvent,'switchEnds');
  assert.equal(s.ends,1-endsBefore);
  s=replay(cfg,s.log+pts('0',5));
  assert.equal(s.status,'matchPoint'); assert.equal(s.statusFor,0);
  s=replay(cfg,s.log+'0');
  assert.equal(s.phase,'matchOver'); assert.equal(s.winner,0);
  assert.deepEqual(s.gamesWon,[2,1]);
  assert.equal(canAppend(s,'0'),false);
  assert.equal(canAppend(s,'n'),false);
});

test('impossible logs are refused', ()=>{
  assert.throws(()=>replay(cfg,'n'),RuleError);
  assert.throws(()=>replay(cfg,pts('0',11)+'0'),RuleError);
  assert.throws(()=>replay(cfg,'x'),RuleError);
});

test('stats count serve points and runs', ()=>{
  const s=replay(cfg,'0011100');
  assert.equal(s.stats[0].points,4); assert.equal(s.stats[1].points,3);
  assert.equal(s.stats[0].served+s.stats[1].served,7);
  assert.equal(s.stats[1].bestRun,3);
  assert.equal(s.stats[0].serveWon,3);           // A served 1, 2, 5, 6 and won 1, 2 and 6
  assert.deepEqual(s.flow[0],[1,2,1,0,-1,0,1]);
});

test('names and config are cleaned', ()=>{
  assert.deepEqual(normalizeNames(['  Ann   Lee ','']),['Ann Lee','Player B']);
  assert.equal(normalizeConfig(null).points,11);
  assert.deepEqual(normalizeConfig({points:7,bestOf:4,firstServer:'x'}),{points:11,bestOf:5,firstServer:0,redemption:false,redemptionRules:0,midGameSwitch:true,serveEvery:2});
});

test('the server can be switched before the first point of a game, and the next game follows on', ()=>{
  let s=replay(cfg,'s');
  assert.equal(s.server,1); assert.equal(s.lastEvent,'switchServer');
  assert.equal(canAppend(s,'s'),true);
  assert.equal(replay(cfg,'ss').server,0);
  s=replay(cfg,'s0');
  assert.equal(canAppend(s,'s'),false);
  assert.throws(()=>replay(cfg,'0s'),RuleError);
  // B served first in game 1, so A serves first in game 2.
  s=replay(cfg,'s'+'0'.repeat(11)+'n');
  assert.equal(s.server,0);
  assert.equal(replay(cfg,'s'+'0'.repeat(11)+'ns').server,1);
});

test('redemption (house rules): a winning lead starts a sudden-death run to level, then win by two', ()=>{
  const r=currentRules({points:21,bestOf:3,redemption:true});
  const lead='0'.repeat(17)+'1'.repeat(15)+'0000';       // 21-15
  // 21-20 isn't a trigger: nobody is two clear.
  assert.equal(replay(r,'01'.repeat(20)+'0').phase,'play');
  assert.equal(replay(r,'01'.repeat(20)+'0').redemption,null);
  let s=replay(r,lead);
  assert.equal(s.phase,'play'); assert.equal(s.status,'redemption'); assert.equal(s.statusFor,1);
  assert.deepEqual(s.redemption,{side:1,from:15,toGo:6});
  assert.equal(s.lastEvent,'redemption');
  // Drop a point on the way and the leader takes it.
  s=replay(r,lead+'1110');
  assert.equal(s.gameWinner,0); assert.deepEqual(s.games[0].score,[22,18]);
  assert.equal(s.games[0].redemption.made,false);
  // Draw level and it's deuce play: two clear wins, and no second redemption.
  s=replay(r,lead+'111111');
  assert.equal(s.phase,'play'); assert.equal(s.redemption,null); assert.equal(s.status,'deuce');
  assert.equal(s.lastEvent,'redeemed');
  assert.equal(s.stats[1].redemptionTries,1); assert.equal(s.stats[1].redemptionWins,1);
  assert.equal(replay(r,lead+'111111'+'1').status,'gamePoint');
  s=replay(r,lead+'111111'+'11');
  assert.equal(s.gameWinner,1); assert.deepEqual(s.games[0].score,[21,23]);
  assert.equal(s.games[0].redemption.made,true);
  s=replay(r,lead+'111111'+'0'+'1'+'0'+'0');
  assert.equal(s.gameWinner,0); assert.deepEqual(s.games[0].score,[24,22]);
  // Without redemption mode 21-15 just wins.
  assert.equal(replay(normalizeConfig({points:21,bestOf:3}),lead).phase,'gameOver');
});

test('serves per turn can be 2 or 5 whatever the game length', ()=>{
  const c=normalizeConfig({points:11,serveEvery:5});
  assert.equal(c.serveEvery,5);
  assert.equal(serverAt(c,0,4,0).server,0); assert.equal(serverAt(c,0,5,0).server,1);
  assert.equal(serverAt(c,0,0,0).left,5);
  assert.equal(serverAt(c,0,10,10).left,1);
  assert.equal(normalizeConfig({points:21,serveEvery:2}).serveEvery,2);
  assert.equal(normalizeConfig({points:21,serveEvery:3}).serveEvery,5);
});

test('matches played under the first redemption rules still replay the way they were played', ()=>{
  // Stored before the house rules: no redemptionRules in the config.
  const old={points:21,bestOf:1,firstServer:0,redemption:true,serveEvery:5};
  assert.equal(normalizeConfig(old).redemptionRules,1);
  // 20-20, A reaches 21, B runs 21-22 without dropping a point and wins.
  const s=replay(old,'01'.repeat(20)+'0'+'11');
  assert.equal(s.phase,'matchOver'); assert.equal(s.winner,1); assert.deepEqual(s.games[0].score,[21,22]);
  // A new match always gets the house rules, even when copied from an old config.
  assert.equal(currentRules(old).redemptionRules,3);
  assert.equal(replay(currentRules(old),'01'.repeat(20)+'0'+'11').phase,'play');
});

test('the mid-game end change in the last game can be turned off', ()=>{
  const off=normalizeConfig({bestOf:3,midGameSwitch:false});
  const decider='0'.repeat(11)+'n'+'1'.repeat(11)+'n';
  const before=replay(off,decider).ends;
  const s=replay(off,decider+'00000');
  assert.equal(s.ends,before); assert.notEqual(s.lastEvent,'switchEnds');
  // Ends still change between games.
  assert.notEqual(replay(off,'0'.repeat(11)+'n').ends,replay(off,'').ends);
  assert.equal(replay(normalizeConfig({bestOf:3}),decider+'00000').lastEvent,'switchEnds');
});

test('the trailing player serves through their redemption run, then deuce serving resumes', ()=>{
  const r=currentRules({points:21,bestOf:1,redemption:true});
  const lead='0'.repeat(17)+'1'.repeat(15)+'0000';        // 21-15: B's run starts
  let s=replay(r,lead);
  assert.equal(s.server,1); assert.equal(s.serveLeft,1);
  for(let i=1;i<6;i++) assert.equal(replay(r,lead+'1'.repeat(i)).server,1);
  // Level at 21-21: back to the usual one-each deuce rotation.
  const lvl=replay(r,lead+'111111'), next=replay(r,lead+'1111110');
  assert.equal(lvl.redemption,null); assert.notEqual(lvl.server,next.server);
  // Matches started under the previous house rules keep the normal rotation.
  const prev={...r,redemptionRules:2};
  assert.equal(normalizeConfig(prev).redemptionRules,2);
  assert.equal(replay(prev,lead).stats[1].served+replay(prev,lead).stats[0].served,36);
});

test('the streak counts points in a row within a game', ()=>{
  const c=normalizeConfig({bestOf:3});
  assert.deepEqual(replay(c,'0111').streak,{side:1,length:3});
  assert.equal(replay(c,'0'.repeat(11)+'n').streak,null);
  assert.deepEqual(replay(c,'0'.repeat(11)+'n0').streak,{side:0,length:1});
});
