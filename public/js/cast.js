/* Casting the scoreboard to a Chromecast (admins only).

   The scoreboard asks the server for a display key: a view-only link to this table that can
   watch the score but never change it. Then it casts one of two ways:

   - With a Cast app ID configured (CAST_APP_ID, a Custom Web Receiver pointed at
     <app URL>/?receiver), Google's Cast SDK starts Spinboard on the Chromecast itself and
     hands it the display link. The Chromecast keeps showing the score even if this laptop
     sleeps.
   - Without one, Chrome's Presentation API opens the display link in a hidden tab on this
     computer and streams it to the Chromecast, the same as Cast tab. Nothing to register,
     but this browser has to stay open.

   The receiver side (the ?receiver page running on the Chromecast) is at the bottom. */
import {api} from './api.js';

export const NS='urn:x-cast:zone.lenny.spinboard';
const SENDER_SDK='https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const RECEIVER_SDK='https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';

let config=null;
export const getConfig=async()=>config??=await api.get('api/config').catch(()=>({castAppId:null}));
// Chrome and Edge can cast a page straight to a Chromecast; Safari and Firefox can't.
export const canPresent=()=>'PresentationRequest' in window&&/Chrome\//.test(navigator.userAgent);
export const appUrl=()=>location.href.split(/[?#]/)[0];
export const displayUrl=(code,key)=>`${appUrl()}#/display/${code}/${key}`;

function loadScript(src){
  return new Promise((ok,bad)=>{
    const s=document.createElement('script'); s.src=src; s.async=true;
    s.onload=ok; s.onerror=()=>bad(new Error("Couldn't load Google's Cast library"));
    document.head.append(s);
  });
}

/* ---------- Sender ---------- */
let sdkReady=null;
function loadSender(){
  return sdkReady??=new Promise((ok,bad)=>{
    if(!/Chrome\//.test(navigator.userAgent)) return bad(new Error('Casting works from Chrome or Edge on a computer or Android phone'));
    let settled=false;
    const fail=()=>{ if(settled) return; settled=true; sdkReady=null; bad(new Error('This browser has no Cast support')); };
    window.__onGCastApiAvailable=available=>{ if(available&&window.cast&&cast.framework&&!settled){ settled=true; ok(); } else fail(); };
    loadScript(SENDER_SDK).catch(e=>{ sdkReady=null; bad(e); });
    setTimeout(fail,8000);
  });
}

// What's casting now: {how:'sdk'|'presentation', device, stop()} or null.
let active=null;
export const casting=()=>active;

/* Starts casting. getDisplayKey() asks the server for the view-only key; onChange(active)
   fires when casting starts or stops, including when the Chromecast side ends it. */
export async function startCast({code,getDisplayKey,onChange}){
  const {castAppId}=await getConfig();
  const key=await getDisplayKey();
  const done=()=>{ active=null; onChange(null); };

  // The Cast SDK when there's an app ID and the browser supports it; otherwise Chrome's own casting.
  let sdk=false;
  if(castAppId){
    try{ await loadSender(); sdk=true; }
    catch(e){ if(!('PresentationRequest' in window)) throw e; }
  }
  if(sdk){
    const ctx=cast.framework.CastContext.getInstance();
    ctx.setOptions({receiverApplicationId:castAppId,autoJoinPolicy:chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED});
    try{ await ctx.requestSession(); }
    catch(e){ if(e==='cancel') return null; throw new Error(`Couldn't start casting (${e})`); }
    const session=ctx.getCurrentSession();
    await session.sendMessage(NS,{code,key});
    const onState=e=>{
      if(e.sessionState===cast.framework.SessionState.SESSION_ENDED){ ctx.removeEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED,onState); done(); }
    };
    ctx.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED,onState);
    active={how:'sdk',device:session.getCastDevice().friendlyName||'Chromecast',stop:()=>ctx.endCurrentSession(true)};
  }else{
    if(!canPresent()) throw new Error("This browser can't cast. Open the TV view and cast it from Chrome instead.");
    let conn;
    try{ conn=await new PresentationRequest([displayUrl(code,key)]).start(); }
    catch(e){
      if(e.name==='NotAllowedError'||e.name==='AbortError') return null;      // closed the picker
      if(e.name==='NotFoundError') throw new Error('No Chromecast found. Check it is on the same network as this computer.');
      throw e;
    }
    conn.addEventListener('terminate',done);
    conn.addEventListener('close',done);
    active={how:'presentation',device:'Chromecast',stop:()=>conn.terminate()};
  }
  onChange(active);
  return active;
}

export function stopCast(){ if(active){ const a=active; active=null; try{ a.stop(); }catch(e){} } }

/* ---------- Receiver (runs on the Chromecast) ---------- */
export const isReceiver=()=>new URLSearchParams(location.search).has('receiver');

// Starts the Cast receiver, then hands each {code, key} the sender sends to show().
export async function startReceiver(show){
  await loadScript(RECEIVER_SDK);
  const ctx=cast.framework.CastReceiverContext.getInstance();
  ctx.addCustomMessageListener(NS,e=>{
    const d=e.data||{};
    if(typeof d.code==='string'&&typeof d.key==='string') show(d.code,d.key);
  });
  const opts=new cast.framework.CastReceiverOptions();
  opts.disableIdleTimeout=true;                 // a scoreboard sits still for minutes at a time
  opts.skipPlayersLoad=true;
  opts.customNamespaces={[NS]:cast.framework.system.MessageType.JSON};
  ctx.start(opts);
}
