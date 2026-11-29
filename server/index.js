/* The whole backend: static files from public/, the JSON API under /api, and /healthz.
   Zero dependencies: node:http, node:sqlite and node:crypto. */
import http from 'node:http';
import {readFileSync, readdirSync, statSync, mkdirSync} from 'node:fs';
import {join, extname, dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {openDb} from './db.js';
import {HttpError, readJson} from './http.js';
import {createTables} from './tables.js';
import {Limiter} from './limiter.js';

const HERE=dirname(fileURLToPath(import.meta.url));
export const PUBLIC=join(HERE,'..','public');

const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
const CSP=["default-src 'self'","script-src 'self'","style-src 'self' https://fonts.googleapis.com","font-src https://fonts.gstatic.com",
  "img-src 'self' data:","connect-src 'self'","form-action 'self'","frame-ancestors 'none'","base-uri 'none'","object-src 'none'"].join('; ');
const BASE_HEADERS={'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};

// Everything under public/ is read once at startup, so no request path ever touches the filesystem.
function loadStatic(dir){
  const files=new Map();
  (function walk(d,prefix){
    for(const name of readdirSync(d)){
      if(name.startsWith('.')) continue;
      const p=join(d,name);
      if(statSync(p).isDirectory()){walk(p,prefix+name+'/'); continue;}
      const type=TYPES[extname(name)]; if(!type) continue;
      const body=readFileSync(p);
      files.set('/'+prefix+name,{body,type,etag:`"${createHash('sha1').update(body).digest('base64url').slice(0,20)}"`,
        gz:/^text\/|svg|json/.test(type)&&body.length>512?gzipSync(body):null});
    }
  })(dir,'');
  files.set('/',files.get('/index.html'));
  return files;
}

const MUTATING=new Set(['POST','PUT','PATCH','DELETE']);
const int=v=>{const n=Number(v); return Number.isSafeInteger(n)?n:null;};
const matchJson=r=>({id:r.id,names:JSON.parse(r.names),cfg:JSON.parse(r.config),games:JSON.parse(r.games),
  gamesWon:JSON.parse(r.games_won),winner:r.winner,startedAt:r.started_at,finishedAt:r.finished_at});

export function createApp({dbFile=':memory:',publicDir=PUBLIC,joinLimiter=new Limiter({perKey:20,global:40}),tables:tableOpts={}}={}){
  const db=openDb(dbFile);
  const tables=createTables({db,joinLimiter,baseHeaders:BASE_HEADERS,...tableOpts});
  const files=loadStatic(publicDir);

  const H={
    openTable:({body})=>tables.open(body),
    joinTable:({body})=>tables.join(body),
    tableEvents:({req,res,url})=>tables.events(req,res,url),
    command:({body})=>tables.command(body),
    listMatches({url}){
      const q=url.searchParams, limit=Math.min(100,Math.max(1,int(q.get('limit'))||30)), before=(q.get('before')&&int(q.get('before')))||Number.MAX_SAFE_INTEGER;
      const rows=db.prepare('SELECT * FROM matches WHERE finished_at<? ORDER BY finished_at DESC LIMIT ?').all(before,limit+1);
      return {matches:rows.slice(0,limit).map(matchJson),more:rows.length>limit};
    },
    getMatch({params:[id]}){
      const r=db.prepare('SELECT * FROM matches WHERE id=?').get(id);
      if(!r) throw new HttpError(404,'No such match');
      return {match:{...matchJson(r),log:r.log}};
    },
  };

  const ROUTES=[
    ['POST','/api/tables',H.openTable],
    ['POST','/api/tables/join',H.joinTable],
    ['GET','/api/tables/events',H.tableEvents],
    ['POST','/api/tables/cmd',H.command],
    ['GET','/api/matches',H.listMatches],
    ['GET',/^\/api\/matches\/([0-9a-f]{32})$/,H.getMatch],
  ];

  // Browsers send Sec-Fetch-Site on every request; older ones and curl fall back to Origin vs Host.
  function checkOrigin(req){
    if(!/^application\/json\b/i.test(req.headers['content-type']||'')) throw new HttpError(415,'Send JSON');
    const site=req.headers['sec-fetch-site'];
    if(site){ if(site!=='same-origin'&&site!=='none') throw new HttpError(403,'Cross-site request refused'); return; }
    const origin=req.headers.origin;
    if(origin&&origin!=='null'){
      const host=req.headers['x-forwarded-host']||req.headers.host;
      let ok=false; try{ ok=new URL(origin).host===host; }catch(e){}
      if(!ok) throw new HttpError(403,'Cross-site request refused');
    }
  }

  async function handleApi(req,res,url){
    const matches=ROUTES.map(r=>{const m=typeof r[1]==='string'?(r[1]===url.pathname?[url.pathname]:null):r[1].exec(url.pathname); return m&&[r,m];}).filter(Boolean);
    if(!matches.length) throw new HttpError(404,'Not found');
    const hit=matches.find(([r])=>r[0]===req.method);
    if(!hit) throw new HttpError(405,'Method not allowed',{allow:matches.map(([r])=>r[0]).join(', ')});
    const [[,,handler],m]=hit;
    const mutating=MUTATING.has(req.method);
    if(mutating) checkOrigin(req);
    const body=mutating?await readJson(req):{};
    if(body===null||typeof body!=='object'||Array.isArray(body)) throw new HttpError(400,'Body must be a JSON object');
    const out=await handler({req,res,url,body,params:m.slice(1)});
    if(res.headersSent) return;
    send(res,200,JSON.stringify(out),'application/json',{'Cache-Control':'no-store'});
  }

  function send(res,status,body,type,headers={}){
    res.writeHead(status,{...BASE_HEADERS,'Content-Type':type,'Content-Length':Buffer.byteLength(body),...headers});
    res.end(res.req.method==='HEAD'?undefined:body);
  }

  function serveStatic(req,res,path){
    if(req.method!=='GET'&&req.method!=='HEAD') return send(res,405,'Method not allowed\n','text/plain',{Allow:'GET, HEAD'});
    const f=files.get(path);
    if(!f) return send(res,404,'Not found\n','text/plain; charset=utf-8');
    const headers={ETag:f.etag,'Cache-Control':'no-cache',Vary:'Accept-Encoding'};
    if(req.headers['if-none-match']===f.etag){res.writeHead(304,{...BASE_HEADERS,...headers}); return res.end();}
    const gz=f.gz&&/\bgzip\b/.test(req.headers['accept-encoding']||'');
    if(gz) headers['Content-Encoding']='gzip';
    send(res,200,gz?f.gz:f.body,f.type,headers);
  }

  const server=http.createServer(async(req,res)=>{
    let url;
    try{ url=new URL(req.url,'http://localhost'); }catch(e){ return send(res,400,'Bad request\n','text/plain'); }
    try{
      if(url.pathname==='/healthz') return send(res,200,'ok\n','text/plain; charset=utf-8',{'Cache-Control':'no-store'});
      if(url.pathname==='/api'||url.pathname.startsWith('/api/')) return await handleApi(req,res,url);
      return serveStatic(req,res,url.pathname);
    }catch(e){
      if(res.headersSent) return res.destroy();
      if(!(e instanceof HttpError)){ console.error(e); e=new HttpError(500,'Something went wrong'); }
      const headers=e.extra&&e.extra.allow?{Allow:e.extra.allow}:{};
      const body={error:e.message,...(e.extra&&!e.extra.allow?e.extra:{})};
      send(res,e.status,JSON.stringify(body),'application/json',{...headers,'Cache-Control':'no-store'});
    }
  });
  return {server,db,close(){tables.shutdown(); server.closeAllConnections(); server.close(); db.close();}};
}

/* ---------- Run ---------- */
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const dataDir=process.env.DATA_DIR||join(HERE,'..','data');
  mkdirSync(dataDir,{recursive:true});
  const app=createApp({dbFile:join(dataDir,'tabletennis.db')});
  const port=Number(process.env.PORT)||8080, host=process.env.HOST||'0.0.0.0';
  app.server.listen(port,host,()=>console.log(`Table tennis scorer on http://${host==='0.0.0.0'?'localhost':host}:${port}`));
  for(const sig of ['SIGTERM','SIGINT']) process.on(sig,()=>{app.close(); process.exit(0);});
}
