/* Small DOM helpers shared by every view. */
export const $=(s,root=document)=>root.querySelector(s);
export const $$=(s,root=document)=>[...root.querySelectorAll(s)];

export function h(tag,attrs={},...kids){
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(v==null||v===false) continue;
    if(k==='class') n.className=v;
    else if(k.startsWith('on')) n.addEventListener(k.slice(2),v);
    else n.setAttribute(k,v===true?'':v);
  }
  for(const kid of kids.flat()) if(kid!=null&&kid!==false) n.append(kid instanceof Node?kid:document.createTextNode(String(kid)));
  return n;
}

export function svg(markup){
  const t=document.createElement('template'); t.innerHTML=markup.trim(); return t.content.firstChild;
}

let toastTimer=null;
export function toast(el,msg,{bad=false,ms=2200}={}){
  el.textContent=msg; el.classList.toggle('bad',bad); el.hidden=false;
  el.style.animation='none'; void el.offsetWidth; el.style.animation='';
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{el.hidden=true;},ms);
}

export const store={
  get(k){ try{ return JSON.parse(localStorage.getItem('spinboard.'+k)); }catch(e){ return null; } },
  set(k,v){ try{ v==null?localStorage.removeItem('spinboard.'+k):localStorage.setItem('spinboard.'+k,JSON.stringify(v)); }catch(e){} },
};

// Keeps the screen on while the scoreboard or remote is showing. Browsers only allow it over HTTPS.
let lock=null, wantLock=false;
export async function keepAwake(on){
  wantLock=on;
  try{
    if(on&&!lock&&'wakeLock' in navigator&&document.visibilityState==='visible'){
      lock=await navigator.wakeLock.request('screen'); lock.addEventListener('release',()=>{lock=null;});
    }else if(!on&&lock){ await lock.release(); lock=null; }
  }catch(e){}
}
document.addEventListener('visibilitychange',()=>{ if(wantLock&&document.visibilityState==='visible') keepAwake(true); });

export const buzz=ms=>{ try{ navigator.vibrate&&navigator.vibrate(ms); }catch(e){} };

export function ago(t){
  const s=(Date.now()-t)/1000;
  if(s<60) return 'just now';
  if(s<3600) return `${Math.floor(s/60)} min ago`;
  if(s<86400) return `${Math.floor(s/3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:new Date(t).getFullYear()===new Date().getFullYear()?undefined:'numeric'});
}

/* ---------- The shared sheet dialog (sign in, account, admin forms) ---------- */
const sheetEl=()=>document.getElementById('sheet');
let sheetLocked=false;
export function openSheet(nodes,{locked=false}={}){
  const d=sheetEl(); sheetLocked=locked;
  d.replaceChildren(...[].concat(nodes).filter(n=>n!=null&&n!==false));
  if(!d.open) d.showModal();
  const f=d.querySelector('[autofocus]')||d.querySelector('input,select'); if(f) f.focus();
  return d;
}
export function closeSheet(){ sheetLocked=false; const d=sheetEl(); if(d.open) d.close(); }
// A forced password change can't be dismissed with Escape. Modules run after parsing, so the dialog exists.
sheetEl().addEventListener('cancel',e=>{ if(sheetLocked) e.preventDefault(); });

/* A form whose submit handler shows its error inline and keeps the button from double-firing. */
export function sheetForm(children,onSubmit){
  const err=h('p',{class:'form-error',role:'alert'});
  const f=h('form',{class:'form'},children,err);
  f.addEventListener('submit',async e=>{
    e.preventDefault(); err.textContent='';
    const btn=f.querySelector('button[type=submit]'); if(btn) btn.disabled=true;
    try{ await onSubmit(Object.fromEntries(new FormData(f)),f); }
    catch(x){ err.textContent=x.message||String(x); }
    finally{ if(btn&&btn.isConnected) btn.disabled=false; }
  });
  return f;
}
export const field=(label,input)=>h('label',{class:'field'},h('span',{},label),input);
export const fmtDay=ms=>new Date(ms).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
export const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
// replaceChildren, skipping the nulls that optional parts leave behind.
export const fill=(el,...kids)=>el.replaceChildren(...kids.flat().filter(k=>k!=null&&k!==false));
