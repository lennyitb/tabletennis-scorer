/* Sliding-window failure counter: per key plus a global cap. Not per IP, because behind a
   proxy every request comes from the same address. */
export class Limiter {
  constructor({window=15*60e3,perKey=5,global=100}={}){Object.assign(this,{window,perKey,global}); this.fails=new Map(); this.all=[];}
  prune(list){const cut=Date.now()-this.window; while(list.length&&list[0]<cut) list.shift(); return list;}
  allowed(key){return this.prune(this.fails.get(key)||[]).length<this.perKey&&this.prune(this.all).length<this.global;}
  succeeded(key){this.fails.delete(key);}
  failed(key){const l=this.fails.get(key)||[]; l.push(Date.now()); this.fails.set(key,l); this.all.push(Date.now());}
}
