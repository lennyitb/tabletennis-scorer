import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replay, serverAt, normalizeConfig, normalizeNames, canAppend, RuleError} from '../public/js/scoring.js';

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
  assert.deepEqual(normalizeConfig({points:7,bestOf:4,firstServer:'x'}),{points:11,bestOf:5,firstServer:0,redemption:false,serveEvery:2});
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

test('redemption: the trailer must run to one above the target without dropping a point', ()=>{
  const r=normalizeConfig({points:11,bestOf:3,redemption:true});
  // A reaches 11 with B on 4: B gets a run and needs 8 straight to reach 12.
  const lead='0'.repeat(7)+'1111'+'0000';            // 11-4
  let s=replay(r,lead);
  assert.equal(s.phase,'play'); assert.equal(s.status,'redemption'); assert.equal(s.statusFor,1);
  assert.deepEqual(s.redemption,{side:1,from:4,toGo:8});
  assert.equal(s.lastEvent,'redemption');
  // Drop one point and A takes it.
  s=replay(r,lead+'1110');
  assert.equal(s.phase,'gameOver'); assert.equal(s.gameWinner,0); assert.deepEqual(s.games[0].score,[12,7]);
  assert.equal(s.games[0].redemption.made,false);
  // Win all 8 and B takes it, 12-11.
  s=replay(r,lead+'1'.repeat(8));
  assert.equal(s.gameWinner,1); assert.deepEqual(s.games[0].score,[11,12]);
  assert.equal(s.stats[1].redemptionTries,1); assert.equal(s.stats[1].redemptionWins,1);
  // No deuce: 10-10 then 11-10 starts a two-point run.
  s=replay(r,'01'.repeat(10)+'0');
  assert.deepEqual(s.redemption,{side:1,from:10,toGo:2});
  assert.equal(replay(r,'01'.repeat(10)+'011').gameWinner,1);
  assert.equal(replay(normalizeConfig({points:11}),'01'.repeat(10)).status,'deuce');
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
