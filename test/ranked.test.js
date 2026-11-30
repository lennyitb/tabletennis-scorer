import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/index.js';
import {hashing, hashPassword} from '../server/auth.js';
import {nameKey} from '../server/db.js';

hashing.N=2**10;
let app, base, admin;
before(async()=>{
  app=createApp();
  await new Promise(ok=>app.server.listen(0,'127.0.0.1',ok));
  base=`http://127.0.0.1:${app.server.address().port}`;
  app.db.prepare('INSERT INTO accounts(username,username_key,pw_hash,is_admin,must_change_pw,created_at) VALUES (?,?,?,1,0,?)')
    .run('boss',nameKey('boss'),await hashPassword('hunter22!'),Date.now());
  admin=await signIn('boss','hunter22!');
});
after(()=>app.close());

async function req(method,path,body,cookie){
  const r=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
  return {status:r.status,body:await r.json(),cookie:(r.headers.get('set-cookie')||'').split(';')[0]};
}
async function signIn(username,password){
  const r=await req('POST','/api/session',{username,password});
  assert.equal(r.status,200,r.body.error); return r.cookie;
}
const addPlayer=async name=>(await req('POST','/api/players',{name},admin)).body.player;

// Plays a whole ranked match on a fresh table; winners lists which side takes each game.
async function playRanked(a,b,winners,{bestOf=3}={}){
  const {body:t}=await req('POST','/api/tables',{});
  let r=await req('POST','/api/tables/cmd',{code:t.code,k:t.hostKey,rev:0,cmd:{type:'new',cfg:{bestOf},players:[a.id,b.id]}},admin);
  assert.equal(r.status,200,r.body.error);
  let rev=r.body.view.rev;
  for(let g=0;g<winners.length;g++){
    if(g) rev=(await req('POST','/api/tables/cmd',{code:t.code,k:t.key,rev,cmd:{type:'next'}})).body.view.rev;
    for(let i=0;i<11;i++){
      r=await req('POST','/api/tables/cmd',{code:t.code,k:t.key,rev,cmd:{type:'point',player:winners[g]}});
      rev=r.body.view.rev;
    }
  }
  return {t,view:r.body.view};
}

test('accounts: admins create them with a temporary password that has to be changed', async()=>{
  const c=await req('POST','/api/accounts',{username:'ann',newPlayer:true},admin);
  assert.equal(c.status,201); assert.ok(c.body.account.playerId);
  const ann=await signIn('ann',c.body.password);
  assert.equal((await req('POST','/api/players',{name:'Zed'},ann)).status,403);
  assert.equal((await req('POST','/api/account/password',{current:c.body.password,password:'my own pass'},ann)).status,200);
  assert.equal((await req('POST','/api/players',{name:'Zed'},ann)).status,201);
  assert.equal((await req('POST','/api/players',{name:'zed'},ann)).status,409);
  assert.equal((await req('GET','/api/accounts',null,ann)).status,403);
  assert.equal((await req('POST','/api/session',{username:'ann',password:'nope'})).status,401);
});

test('a ranked match needs a signed-in account and roster players', async()=>{
  const a=await addPlayer('Rita'), b=await addPlayer('Sol');
  const {body:t}=await req('POST','/api/tables',{});
  assert.equal((await req('POST','/api/tables/cmd',{code:t.code,k:t.hostKey,rev:0,cmd:{type:'new',players:[a.id,b.id]}})).status,401);
  assert.equal((await req('POST','/api/tables/cmd',{code:t.code,k:t.hostKey,rev:0,cmd:{type:'new',players:[a.id,a.id]}},admin)).status,400);
  const r=await req('POST','/api/tables/cmd',{code:t.code,k:t.hostKey,rev:0,cmd:{type:'new',players:[a.id,b.id],names:['x','y']}},admin);
  assert.equal(r.status,200);
  assert.deepEqual(r.body.view.names,['Rita','Sol']);
  assert.equal(r.body.view.ranked,true);
});

test('ranked matches move ratings, feed stats and head-to-head, and voiding undoes them', async()=>{
  const a=await addPlayer('Hana'), b=await addPlayer('Ivo');
  const m1=await playRanked(a,b,[1,0,0]);           // Hana loses game 1 and comes back
  await playRanked(a,b,[0,0]);
  await playRanked(a,b,[1,1]);
  let board=(await req('GET','/api/stats/leaderboard')).body.players;
  const ha=board.find(p=>p.id===a.id), iv=board.find(p=>p.id===b.id);
  assert.equal(ha.played,3); assert.equal(ha.wins,2); assert.equal(ha.form,'WWL');
  assert.ok(ha.rating>1500&&iv.rating<1500);
  assert.equal(Math.round(ha.rating+iv.rating),3000);

  const st=(await req('GET',`/api/players/${a.id}/stats`)).body;
  assert.equal(st.totals.matches,3); assert.equal(st.totals.wins,2);
  assert.equal(st.totals.gamesWon,4); assert.equal(st.totals.gamesLost,3);
  assert.equal(st.totals.comebacks,1);
  assert.equal(st.totals.deciderPlayed,1); assert.equal(st.totals.deciderWon,1);
  assert.equal(st.totals.served+st.totals.received,st.totals.pointsWon+st.totals.pointsLost);
  assert.equal(st.ratings.length,3);
  assert.deepEqual(st.h2h.map(h=>[h.name,h.matches,h.wins]),[['Ivo',3,2]]);
  assert.equal(st.recent.length,3);

  const list=(await req('GET',`/api/matches?player=${a.id}`)).body.matches;
  const id=list.at(-1).id;
  assert.equal(list.at(-1).ranked,true);
  assert.equal((await req('POST',`/api/matches/${id}/void`,{},)).status,401);
  assert.equal((await req('POST',`/api/matches/${id}/void`,{},admin)).status,200);
  board=(await req('GET','/api/stats/leaderboard')).body.players;
  assert.equal(board.find(p=>p.id===a.id).played,2);

  // Renames carry through history.
  await req('PATCH',`/api/players/${a.id}`,{name:'Hana K'},admin);
  const d=(await req('GET',`/api/matches/${m1.view.matchId}`)).body.match;
  assert.equal(d.names[0],'Hana K'); assert.equal(d.ratings.length,0);
});

test('undo after a ranked match ends takes it back out of the ratings', async()=>{
  const a=await addPlayer('Uma'), b=await addPlayer('Vic');
  const {t,view}=await playRanked(a,b,[0],{bestOf:1});
  assert.ok((await req('GET',`/api/players/${a.id}/stats`)).body.player.rating>1500);
  await req('POST','/api/tables/cmd',{code:t.code,k:t.key,rev:view.rev,cmd:{type:'undo'}});
  const st=(await req('GET',`/api/players/${a.id}/stats`)).body;
  assert.equal(st.player.rating,1500); assert.equal(st.totals.matches,0);
});

test('casting: only an admin on the scoreboard gets a display key, and a display can only watch', async()=>{
  const {body:t}=await req('POST','/api/tables',{});
  const cmd=(k,c,cookie,rev=0)=>req('POST','/api/tables/cmd',{code:t.code,k,rev,cmd:c},cookie);
  assert.equal((await cmd(t.hostKey,{type:'display'})).status,401);
  assert.equal((await cmd(t.key,{type:'display'},admin)).status,403);
  const c=await req('POST','/api/accounts',{username:'notadmin'},admin);
  const plain=await signIn('notadmin',c.body.password);
  await req('POST','/api/account/password',{current:c.body.password,password:'plain pass 1'},plain);
  assert.equal((await cmd(t.hostKey,{type:'display'},plain)).status,403);

  const r=await cmd(t.hostKey,{type:'display'},admin);
  assert.equal(r.status,200); assert.match(r.body.displayKey,/^[\w-]{16}$/);
  assert.equal(r.body.view.rev,0);                                  // casting doesn't disturb scoring
  assert.equal((await cmd(t.hostKey,{type:'display'},admin)).body.displayKey,r.body.displayKey);
  assert.equal((await cmd(r.body.displayKey,{type:'point',player:0})).status,403);
  assert.equal((await req('POST','/api/tables/join',{code:t.code})).body.key,t.key);   // and isn't a phone key

  const res=await fetch(`${base}/api/tables/events?code=${t.code}&k=${r.body.displayKey}`);
  const reader=res.body.getReader(); let text='';
  while(!text.includes('"type":"state"')) text+=new TextDecoder().decode((await reader.read()).value);
  assert.match(text,/"role":"display"/);
  // The TV can face the other way: its own swap, which phones and displays can't change.
  let f=await cmd(t.hostKey,{type:'tvFlip'});
  assert.equal(f.body.view.tvFlip,true); assert.equal(f.body.view.flip,false);
  assert.equal((await cmd(t.key,{type:'tvFlip'})).status,403);
  assert.equal((await cmd(r.body.displayKey,{type:'tvFlip'})).status,403);
  assert.equal((await cmd(t.hostKey,{type:'stopDisplay'},admin)).status,200);
  for(;;){ const {value,done}=await reader.read(); if(done) break; text+=new TextDecoder().decode(value); }
  assert.match(text,/"type":"closed"/);
  assert.equal((await cmd(r.body.displayKey,{type:'undo'})).status,404);
});

test('the Cast app ID is published and opens the CSP to Google’s Cast library only when set', async()=>{
  assert.deepEqual((await req('GET','/api/config')).body,{castAppId:null});
  assert.doesNotMatch((await fetch(base+'/')).headers.get('content-security-policy'),/www\.gstatic\.com/);
  const other=createApp({castAppId:'abcd1234'});
  await new Promise(ok=>other.server.listen(0,'127.0.0.1',ok));
  const b2=`http://127.0.0.1:${other.server.address().port}`;
  assert.deepEqual(await (await fetch(b2+'/api/config')).json(),{castAppId:'ABCD1234'});
  assert.match((await fetch(b2+'/')).headers.get('content-security-policy'),/script-src 'self' https:\/\/www\.gstatic\.com/);
  other.close();
});
