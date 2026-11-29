import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/index.js';

let app, base;
before(async()=>{
  app=createApp({tables:{heartbeatMs:50}});
  await new Promise(ok=>app.server.listen(0,'127.0.0.1',ok));
  base=`http://127.0.0.1:${app.server.address().port}`;
});
after(()=>app.close());

const post=async(path,body,headers={})=>{
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  return {status:r.status,body:await r.json()};
};
const cmd=(t,k,rev,c)=>post('/api/tables/cmd',{code:t.code,k,rev,cmd:c});

// Reads server-sent events until pred matches one, then closes the stream.
async function waitEvent(url,pred,timeout=2000){
  const ac=new AbortController(), timer=setTimeout(()=>ac.abort(),timeout);
  const r=await fetch(url,{signal:ac.signal}); const reader=r.body.getReader(), dec=new TextDecoder(); let buf='';
  try{
    for(;;){
      const {value,done}=await reader.read(); if(done) throw new Error('stream ended');
      buf+=dec.decode(value);
      let i; while((i=buf.indexOf('\n\n'))>=0){
        const chunk=buf.slice(0,i); buf=buf.slice(i+2);
        const line=chunk.split('\n').find(l=>l.startsWith('data: '));
        if(line){ const ev=JSON.parse(line.slice(6)); if(pred(ev)) return ev; }
      }
    }
  }finally{ clearTimeout(timer); ac.abort(); }
}

test('serves the page and health check', async()=>{
  const r=await fetch(base+'/');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);
  assert.equal(await (await fetch(base+'/healthz')).text(),'ok\n');
  assert.equal((await fetch(base+'/nope')).status,404);
});

test('a table scores points, rejects stale revisions, and reopens with its host key', async()=>{
  const {body:t}=await post('/api/tables',{cfg:{bestOf:1},names:['Ann','Bo']});
  assert.match(t.code,/^[A-Z2-9]{4}$/);
  let r=await cmd(t,t.hostKey,0,{type:'point',player:0});
  assert.equal(r.status,200); assert.equal(r.body.view.log,'0'); assert.equal(r.body.view.rev,1);
  // A second phone tapping the same rally is told the score changed.
  r=await cmd(t,t.key,0,{type:'point',player:1});
  assert.equal(r.status,409); assert.equal(r.body.view.rev,1);
  r=await cmd(t,t.key,1,{type:'undo'});
  assert.equal(r.body.view.log,'');
  // Phones can't start a new match; a wrong key looks like a missing table.
  assert.equal((await cmd(t,t.key,2,{type:'new'})).status,403);
  assert.equal((await cmd(t,'x'.repeat(16),2,{type:'undo'})).status,404);
  const again=await post('/api/tables',{code:t.code,hostKey:t.hostKey});
  assert.equal(again.body.code,t.code);
  const other=await post('/api/tables',{code:t.code,hostKey:'wrong'});
  assert.notEqual(other.body.code,t.code);
});

test('the rules are enforced on the server', async()=>{
  const {body:t}=await post('/api/tables',{cfg:{bestOf:1}});
  let rev=0;
  assert.equal((await cmd(t,t.key,rev,{type:'next'})).status,422);
  for(let i=0;i<11;i++) rev=(await cmd(t,t.key,rev,{type:'point',player:1})).body.view.rev;
  const r=await cmd(t,t.key,rev,{type:'point',player:1});
  assert.equal(r.status,422); assert.match(r.body.error,/over/);
  assert.equal((await cmd(t,t.key,rev,{type:'point',player:2})).status,400);
});

test('finished matches show up in history, and undo takes them back out', async()=>{
  const {body:t}=await post('/api/tables',{cfg:{bestOf:1},names:['Winner','Loser']});
  let rev=0;
  for(let i=0;i<11;i++) rev=(await cmd(t,t.hostKey,rev,{type:'point',player:0})).body.view.rev;
  let list=(await (await fetch(base+'/api/matches')).json()).matches;
  const m=list.find(x=>x.names[0]==='Winner');
  assert.ok(m); assert.equal(m.winner,0); assert.deepEqual(m.games[0].score,[11,0]);
  const detail=await (await fetch(base+`/api/matches/${m.id}`)).json();
  assert.equal(detail.match.log,'0'.repeat(11));
  rev=(await cmd(t,t.hostKey,rev,{type:'undo'})).body.view.rev;
  list=(await (await fetch(base+'/api/matches')).json()).matches;
  assert.ok(!list.find(x=>x.id===m.id));
  rev=(await cmd(t,t.hostKey,rev,{type:'point',player:0})).body.view.rev;
  const re=await cmd(t,t.key,rev,{type:'rematch'});
  assert.equal(re.body.view.log,''); assert.equal(re.body.view.cfg.firstServer,1);
});

test('phones join by code and get live state; rotating the key shuts them out', async()=>{
  const {body:t}=await post('/api/tables',{});
  const j=await post('/api/tables/join',{code:t.code.toLowerCase()});
  assert.equal(j.body.key,t.key);
  assert.equal((await post('/api/tables/join',{code:'ZZZZ'})).status,404);
  const url=`${base}/api/tables/events?code=${t.code}&k=${t.key}`;
  const got=waitEvent(url,e=>e.type==='state'&&e.view.log==='1');
  await new Promise(r=>setTimeout(r,100));
  await cmd(t,t.hostKey,0,{type:'point',player:1});
  assert.equal((await got).view.rev,1);
  const rot=await cmd(t,t.hostKey,null,{type:'rotate'});
  assert.notEqual(rot.body.key,t.key);
  assert.equal((await waitEvent(url,e=>e.type==='gone')).type,'gone');
});

test('cross-site posts are refused', async()=>{
  assert.equal((await post('/api/tables',{},{'Sec-Fetch-Site':'cross-site'})).status,403);
  const r=await fetch(base+'/api/tables',{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'});
  assert.equal(r.status,415);
});

test('who serves can be switched before the first point, and redemption is a match setting', async()=>{
  const {body:t}=await post('/api/tables',{});
  let r=await cmd(t,t.hostKey,0,{type:'new',cfg:{bestOf:1,redemption:true,serveEvery:5}});
  assert.equal(r.body.view.cfg.redemption,true); assert.equal(r.body.view.cfg.serveEvery,5);
  r=await cmd(t,t.key,r.body.view.rev,{type:'switchServer'});
  assert.equal(r.status,200); assert.equal(r.body.view.log,'s');
  r=await cmd(t,t.key,r.body.view.rev,{type:'point',player:0});
  assert.equal((await cmd(t,t.key,r.body.view.rev,{type:'switchServer'})).status,422);
});
