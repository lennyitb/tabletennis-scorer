/* API calls, and TableLink: the live connection a scoreboard or phone keeps to its table.
   Every path is relative, so the app works under any subpath. */

export class ApiError extends Error {
  constructor(status,body){super(body&&body.error||`HTTP ${status}`); this.status=status; this.body=body||{};}
}

async function call(method,path,body){
  let r;
  try{
    r=await fetch(path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  }catch(e){ throw new ApiError(0,{error:"Can't reach the server"}); }
  let data=null; try{ data=await r.json(); }catch(e){}
  if(!r.ok) throw new ApiError(r.status,data);
  return data;
}
export const api={get:p=>call('GET',p),post:(p,b)=>call('POST',p,b||{})};

export const openTable=body=>api.post('api/tables',body);
export const joinTable=code=>api.post('api/tables/join',{code});
export const listMatches=(before)=>api.get('api/matches'+(before?`?before=${before}`:''));
export const getMatch=id=>api.get(`api/matches/${encodeURIComponent(id)}`);

/* Holds the newest view of a table. Commands go out one at a time, each against the revision
   the previous answer left, so fast key presses all count; a 409 means another device got in first. */
export class TableLink {
  constructor({code,k,onView,onPresence,onEnd,onLink}){
    Object.assign(this,{code,k,onView,onPresence,onEnd,onLink});
    this.view=null; this.queue=Promise.resolve(); this.es=null; this.closed=false; this.pending=0;
  }
  connect(){
    this.close(); this.closed=false;
    const es=this.es=new EventSource(`api/tables/events?code=${encodeURIComponent(this.code)}&k=${encodeURIComponent(this.k)}`);
    es.onopen=()=>this.onLink&&this.onLink('live');
    es.onerror=()=>{ if(!this.closed) this.onLink&&this.onLink('down'); };
    es.onmessage=e=>{
      let m; try{ m=JSON.parse(e.data); }catch(err){ return; }
      if(m.type==='state') this.take(m.view);
      else if(m.type==='presence') this.onPresence&&this.onPresence(m);
      else if(m.type==='hello') this.onLink&&this.onLink('live');
      else if(['gone','full','closed'].includes(m.type)){ this.close(); this.onEnd&&this.onEnd(m.type); }
    };
  }
  take(view){
    if(!view) return;
    if(this.view&&view.rev<this.view.rev) return;
    this.view=view; this.onView&&this.onView(view);
  }
  send(cmd){
    const run=async()=>{
      try{
        const out=await api.post('api/tables/cmd',{code:this.code,k:this.k,rev:this.view?this.view.rev:0,cmd});
        this.take(out.view);
        return out;
      }catch(e){
        if(e.body&&e.body.view) this.take(e.body.view);
        throw e;
      }
    };
    this.pending++;
    const p=this.queue.then(run,run).finally(()=>{this.pending--;});
    this.queue=p.catch(()=>{});
    return p;
  }
  close(){ this.closed=true; if(this.es){ this.es.close(); this.es=null; } }
}
