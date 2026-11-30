/* Tables: one per scoreboard. The server holds the match (config, names and the point log),
   checks every command against the rules, and streams the result to the scoreboard and every
   phone over server-sent events. Commands carry the revision they were made against, so two
   phones tapping the same rally only count it once.

   A table has two keys. The scoreboard holds hostKey and can do anything; phones hold key and
   can score, undo, start the next game and call a rematch. An admin signed in on the scoreboard
   can also mint a display key: a view-only link for a TV or Chromecast, which can watch the
   score but never change it. Tables are saved in SQLite, so a
   server restart loses nothing and everyone just reconnects. Finished matches go to history. */
import {randomBytes, randomInt, randomUUID, timingSafeEqual} from 'node:crypto';
import {HttpError} from './http.js';
import {replay, canAppend, currentRules, normalizeNames, RuleError} from '../public/js/scoring.js';
import {recordMatch} from './matches.js';

const ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE=/^[A-HJKMNP-Z2-9]{4}$/;
const PING='{"type":"ping"}';
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);

export function createTables({db,joinLimiter,baseHeaders={},maxTables=200,maxPhones=12,idleDays=30,heartbeatMs=25e3}){
  const live=new Map();                     // code -> table, loaded on first use
  const newKey=()=>randomBytes(12).toString('base64url');
  const same=(a,b)=>{if(typeof a!=='string') return false; const x=Buffer.from(a),y=Buffer.from(b); return x.length===y.length&&timingSafeEqual(x,y);};

  function load(code){
    if(typeof code!=='string') return null;
    code=code.trim().toUpperCase();
    if(!CODE.test(code)) return null;
    if(live.has(code)) return live.get(code);
    const row=db.prepare('SELECT * FROM tables WHERE code=?').get(code);
    if(!row) return null;
    const t={code,hostKey:row.host_key,key:row.key,...JSON.parse(row.state),host:new Set(),phones:new Set(),displays:new Set()};
    live.set(code,t);
    return t;
  }

  const stateJson=t=>JSON.stringify({displayKey:t.displayKey||null,tvFlip:!!t.tvFlip,matchId:t.matchId,cfg:t.cfg,names:t.names,players:t.players,createdBy:t.createdBy,log:t.log,rev:t.rev,flip:t.flip,startedAt:t.startedAt});
  function save(t){
    t.updatedAt=Date.now();
    db.prepare('UPDATE tables SET state=?,key=?,updated_at=? WHERE code=?').run(stateJson(t),t.key,t.updatedAt,t.code);
  }

  // A wrong key looks exactly like a missing table, so nothing tells anyone which codes are in use.
  function lookup(code,k){
    const t=load(code);
    const role=!t?null:same(k,t.hostKey)?'host':same(k,t.key)?'phone':t.displayKey&&same(k,t.displayKey)?'display':null;
    return role?{t,role}:{};
  }

  const view=t=>({code:t.code,matchId:t.matchId,cfg:t.cfg,names:t.names,players:t.players||null,ranked:!!t.players,log:t.log,rev:t.rev,flip:t.flip,tvFlip:!!t.tvFlip,startedAt:t.startedAt});
  function write(res,msg){
    if(res.writableEnded) return;
    if(res.writableLength>1<<20) return res.destroy();
    res.write(`data: ${typeof msg==='string'?msg:JSON.stringify(msg)}\n\n`);
  }
  const end=(res,msg)=>{if(msg) write(res,msg); res.end();};
  const everyone=t=>[...t.host,...t.phones,...t.displays];
  const presence=t=>({type:'presence',phones:t.phones.size,host:t.host.size>0,displays:t.displays.size});
  function broadcast(t){
    const msg=JSON.stringify({type:'state',view:view(t)});
    everyone(t).forEach(r=>write(r,msg));
  }

  // players: [idA, idB] from the roster for a ranked match (names then come from the roster), or null.
  function newMatch(t,cfg,names,players=null,createdBy=null){
    t.matchId=randomUUID().replace(/-/g,''); t.cfg=currentRules(cfg); t.names=normalizeNames(names);
    t.players=players; t.createdBy=createdBy; t.log=''; t.startedAt=Date.now();
  }

  // A ranked match needs a signed-in account and two different visible players from the roster.
  function rosterPair(ids,s){
    if(!s) throw new HttpError(401,'Sign in to start a ranked match');
    if(s.account.must_change_pw) throw new HttpError(403,'Choose a new password first');
    if(!Array.isArray(ids)||ids.length!==2||!ids.every(Number.isSafeInteger)||ids[0]===ids[1]) throw new HttpError(400,'A ranked match needs two different players');
    const rows=ids.map(id=>db.prepare('SELECT id,name,hidden FROM players WHERE id=?').get(id));
    if(rows.some(r=>!r||r.hidden)) throw new HttpError(422,'Unknown player');
    return rows.map(r=>r.name);
  }

  function evict(){
    const n=db.prepare('SELECT count(*) AS n FROM tables').get().n;
    if(n<maxTables) return;
    // The longest-idle table nobody is watching makes room.
    for(const row of db.prepare('SELECT code FROM tables ORDER BY updated_at').all()){
      const t=live.get(row.code);
      if(t&&(t.host.size||t.phones.size)) continue;
      drop(row.code); return;
    }
    throw new HttpError(503,'Too many tables are open. Try again later.');
  }
  function drop(code){
    const t=live.get(code);
    if(t) everyone(t).forEach(r=>end(r,{type:'gone'}));
    live.delete(code);
    db.prepare('DELETE FROM tables WHERE code=?').run(code);
  }

  /* POST api/tables {code?, hostKey?, cfg?, names?}: reopens the scoreboard's table, or makes a new one. */
  function open(body={}){
    const found=lookup(body.code,body.hostKey);
    if(found.role==='host') return {code:found.t.code,hostKey:found.t.hostKey,key:found.t.key};
    evict();
    let code;
    do code=Array.from({length:4},()=>ALPHABET[randomInt(ALPHABET.length)]).join(''); while(load(code));
    const now=Date.now();
    const t={code,hostKey:newKey(),key:newKey(),rev:0,flip:false,host:new Set(),phones:new Set(),displays:new Set()};
    newMatch(t,body.cfg,body.names);
    db.prepare('INSERT INTO tables(code,host_key,key,state,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(code,t.hostKey,t.key,stateJson(t),now,now);
    live.set(code,t);
    return {code,hostKey:t.hostKey,key:t.key};
  }

  /* POST api/tables/join {code}: typed codes are the only guessable way in, so misses are rate limited. */
  function join({code}={}){
    if(!joinLimiter.allowed('join')) throw new HttpError(429,'Too many wrong codes. Try again in a few minutes.');
    const t=load(code);
    if(!t){joinLimiter.failed('join'); throw new HttpError(404,'No table has that code');}
    return {code:t.code,key:t.key};
  }

  /* GET api/tables/events?code&k: always 200, because EventSource can't read a status. The outcome
     goes in the last event instead ('gone', 'full', 'closed'). */
  function events(req,res,url){
    res.writeHead(200,{...baseHeaders,'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});
    res.write('retry: 2000\n\n');
    const {t,role}=lookup(url.searchParams.get('code'),url.searchParams.get('k'));
    if(!t) return end(res,{type:'gone'});
    if(role==='phone'&&t.phones.size>=maxPhones) return end(res,{type:'full'});
    const set=role==='host'?t.host:role==='display'?t.displays:t.phones;
    set.add(res);
    write(res,{type:'hello',role});
    write(res,{type:'state',view:view(t)});
    const p=JSON.stringify(presence(t)); everyone(t).forEach(r=>write(r,p));
    res.on('close',()=>{ if(set.delete(res)){ const p=JSON.stringify(presence(t)); everyone(t).forEach(r=>write(r,p)); } });
  }

  const HOST_ONLY=new Set(['new','rotate','display','stopDisplay','tvFlip']);
  // Casting is for admins only: the display link shows the table to anyone who has it.
  const NO_REV=new Set(['flip','tvFlip','rotate','display','stopDisplay']);
  function requireAdmin(s){
    if(!s) throw new HttpError(401,'Sign in as an admin to cast');
    if(!s.account.is_admin) throw new HttpError(403,'Only admins can cast the scoreboard');
    if(s.account.must_change_pw) throw new HttpError(403,'Choose a new password first');
  }
  const endDisplays=t=>{ t.displays.forEach(r=>end(r,{type:'closed'})); t.displays.clear(); };
  /* POST api/tables/cmd {code, k, rev, cmd}: answers with the new view, or 409 and the current
     one when the command was made against an older revision. */
  function command(body={},s=null){
    const {t,role}=lookup(body.code,body.k);
    if(!t) throw new HttpError(404,"That table isn't open any more");
    const cmd=body.cmd;
    if(!plain(cmd)||typeof cmd.type!=='string') throw new HttpError(400,'cmd must be an object with a type');
    if(role==='display') throw new HttpError(403,'A display can only watch');
    if(HOST_ONLY.has(cmd.type)&&role!=='host') throw new HttpError(403,'Only the scoreboard can do that');
    if(!NO_REV.has(cmd.type)&&body.rev!==t.rev) throw new HttpError(409,'The score changed. Try again.',{view:view(t)});
    const state=replay(t.cfg,t.log);
    const nope=m=>{throw new HttpError(422,m,{view:view(t)});};
    let extra={};
    switch(cmd.type){
      case 'point':{
        if(cmd.player!==0&&cmd.player!==1) throw new HttpError(400,'player must be 0 or 1');
        if(!canAppend(state,String(cmd.player))) nope(state.phase==='matchOver'?'The match is over':'Start the next game first');
        t.log+=cmd.player; break;
      }
      case 'undo':
        if(!t.log) nope('Nothing to undo');
        t.log=t.log.slice(0,-1); break;
      case 'switchServer':
        if(!canAppend(state,'s')) nope('Who serves can only change before the first point of a game');
        t.log+='s'; break;
      case 'next':
        if(!canAppend(state,'n')) nope('The game is still going');
        t.log+='n'; break;
      case 'rematch':
        if(state.phase!=='matchOver') nope('The match is still going');
        newMatch(t,{...t.cfg,firstServer:1-t.cfg.firstServer},t.names,t.players,t.createdBy); break;
      case 'new':
        if(cmd.players!=null) newMatch(t,cmd.cfg,rosterPair(cmd.players,s),cmd.players,s.account.id);
        else newMatch(t,cmd.cfg,cmd.names);
        t.flip=false; break;
      case 'flip':
        t.flip=!t.flip; break;
      case 'tvFlip':
        // The TV may face the table from the other side: its sides swap on their own.
        t.tvFlip=!t.tvFlip; break;
      case 'rotate':{
        // A new phone key: anyone holding the old one is out.
        t.key=newKey();
        t.phones.forEach(r=>end(r,{type:'closed'})); t.phones.clear();
        const p=JSON.stringify(presence(t)); t.host.forEach(r=>write(r,p));
        extra={key:t.key}; break;
      }
      case 'display':
        // Reuses the current display key, so a cast that drops can pick up again.
        requireAdmin(s);
        if(!t.displayKey){ t.displayKey=newKey(); save(t); }
        return {view:view(t),displayKey:t.displayKey};
      case 'stopDisplay':
        // Revokes the display link and ends every stream using it. Neither changes the score,
        // so neither bumps the revision a phone might be scoring against.
        requireAdmin(s);
        t.displayKey=null; endDisplays(t); save(t);
        return {view:view(t)};
      default: throw new HttpError(400,'Unknown command');
    }
    try{ replay(t.cfg,t.log); }catch(e){ if(e instanceof RuleError) nope(e.message); throw e; }
    t.rev++;
    save(t);
    if(['point','undo','next'].includes(cmd.type)) recordMatch(db,t);
    broadcast(t);
    return {view:view(t),...extra};
  }

  // Heartbeats keep proxies from timing streams out, and let browsers notice a dead link.
  const timer=setInterval(()=>{
    for(const t of live.values()) everyone(t).forEach(r=>write(r,PING));
  },heartbeatMs);
  timer.unref();
  const cutoff=Date.now()-idleDays*864e5;
  for(const row of db.prepare('SELECT code FROM tables WHERE updated_at<?').all(cutoff)) drop(row.code);

  return {open,join,events,command,
    shutdown(){clearInterval(timer); for(const t of live.values()) everyone(t).forEach(r=>r.end()); live.clear();}};
}
