/* Accounts (admins only), plus a way to reach hidden players. */
import {api, session, getPlayers} from '../api.js';
import {$, h, fill, fmtDay, openSheet, closeSheet, sheetForm, field} from '../ui.js';

const actions=(...b)=>h('div',{class:'sheet-actions'},b);

function showPassword(username,password,intro){
  openSheet([h('h2',{},`Password for ${username}`),h('p',{},intro),h('p',{class:'secret'},password),
    h('p',{class:'muted small'},"This is the only time it's shown. They'll pick their own password when they first sign in."),
    actions(h('button',{class:'btn btn-ball',onclick:closeSheet},'Done'))]);
}

function confirmSheet(title,text,ok,fn){
  openSheet([h('h2',{},title),h('p',{},text),
    actions(h('button',{class:'btn btn-ghost',onclick:closeSheet},'Cancel'),h('button',{class:'btn btn-ball',onclick:async()=>{closeSheet(); await fn();}},ok))]);
}

export async function renderAdmin(){
  const box=$('#admin-body');
  if(!session.account||!session.account.isAdmin){ fill(box,h('h1',{class:'page-title'},'Admin'),h('p',{class:'empty'},'Only admins can see this page.')); return; }
  const [{accounts},players]=await Promise.all([api.get('api/accounts'),getPlayers()]);
  const me=session.account.id, refresh=()=>renderAdmin();
  const act=async(fn)=>{ try{ await fn(); }catch(e){ openSheet([h('h2',{},"That didn't work"),h('p',{},e.message),actions(h('button',{class:'btn btn-ball',onclick:closeSheet},'OK'))]); } };
  const rows=accounts.map(a=>h('tr',{},
    h('td',{class:'strong'},a.username,a.id===me?h('span',{class:'badge'},'you'):null),
    h('td',{},a.isAdmin?'Admin':'Account holder'),
    h('td',{},a.playerId?h('a',{href:`#/player/${a.playerId}`,class:'pl'},a.playerName):'–'),
    h('td',{},a.disabled?h('span',{class:'badge bad'},'Disabled'):a.mustChangePw?h('span',{class:'badge'},'Temporary password'):'Active'),
    h('td',{},fmtDay(a.createdAt)),
    h('td',{},h('div',{class:'row-gap'},
      h('button',{class:'chip',onclick:()=>act(async()=>{ await api.patch(`api/accounts/${a.id}`,{isAdmin:!a.isAdmin}); refresh(); })},a.isAdmin?'Remove admin':'Make admin'),
      h('button',{class:'chip',onclick:()=>confirmSheet(`Reset ${a.username}'s password?`,'They get a new temporary password and are signed out everywhere.','Reset password',
        ()=>act(async()=>{ const r=await api.patch(`api/accounts/${a.id}`,{resetPassword:true}); refresh(); showPassword(a.username,r.password,'Give them this temporary password:'); }))},'Reset password'),
      h('button',{class:'chip',onclick:()=>act(async()=>{ await api.patch(`api/accounts/${a.id}`,{disabled:!a.disabled}); refresh(); })},a.disabled?'Enable':'Disable')))));

  const create=()=>{
    const opts=players.filter(p=>!p.hidden).map(p=>h('option',{value:p.id},p.name));
    openSheet([h('h2',{},'Create account'),sheetForm([
      field('Username',h('input',{name:'username',autocomplete:'off',autocapitalize:'none',spellcheck:'false',maxlength:'32',required:true,autofocus:true})),
      field('Their player',h('select',{name:'player'},h('option',{value:'new'},'New player named after the username'),h('option',{value:''},'None'),opts)),
      h('label',{class:'check'},h('input',{type:'checkbox',name:'isAdmin'}),' Admin'),
      actions(h('button',{type:'button',class:'btn btn-ghost',onclick:closeSheet},'Cancel'),h('button',{type:'submit',class:'btn btn-ball'},'Create')),
    ],async f=>{
      const body={username:f.username.trim(),isAdmin:!!f.isAdmin};
      if(f.player==='new') body.newPlayer=true; else if(f.player) body.playerId=+f.player;
      const r=await api.post('api/accounts',body);
      refresh(); showPassword(r.account.username,r.password,'Account created. Give them this temporary password:');
    })]);
  };

  const hidden=players.filter(p=>p.hidden);
  fill(box,
    h('div',{class:'detail-head'},h('h1',{class:'page-title'},'Admin'),h('button',{class:'btn btn-ball',onclick:create},'+ Create account')),
    h('section',{class:'detail-card'},h('h2',{},'Accounts'),
      h('div',{class:'tablewrap'},h('table',{class:'data'},h('thead',{},h('tr',{},['Username','Role','Player','Status','Created',''].map(t=>h('th',{},t)))),h('tbody',{},rows))),
      h('p',{class:'muted small'},'Account holders can start ranked matches and add players. Admins can also manage accounts, void matches from their page, and rename or hide players from theirs.')),
    h('section',{class:'detail-card'},h('h2',{},'Hidden players'),
      hidden.length?h('p',{class:'roster'},hidden.map(p=>h('a',{href:`#/player/${p.id}`,class:'tag'},p.name)))
        :h('p',{class:'muted small'},'None. Hide a player from their page to keep them off the roster and leaderboard.')));
}
