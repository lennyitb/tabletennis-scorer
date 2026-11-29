/* Signing in, password changes, and the signed-in account's own settings. Accounts are made by
   an admin; anyone can browse history and stats without one. */
import {h, openSheet, closeSheet, sheetForm, field} from '../ui.js';
import {session, signIn, signOut, changePassword, setMyPlayer, getPlayers} from '../api.js';

const actions=(...b)=>h('div',{class:'sheet-actions'},b);

export function openSignIn(){
  openSheet([h('h2',{},'Sign in'),
    sheetForm([
      field('Username',h('input',{name:'username',autocomplete:'username',autocapitalize:'none',spellcheck:'false',required:true,autofocus:true})),
      field('Password',h('input',{name:'password',type:'password',autocomplete:'current-password',required:true})),
      actions(h('button',{type:'button',class:'btn btn-ghost',onclick:closeSheet},'Cancel'),h('button',{type:'submit',class:'btn btn-ball'},'Sign in')),
    ],async({username,password})=>{
      const a=await signIn(username,password);
      if(a.mustChangePw) openChangePassword(true); else closeSheet();
    }),
    h('p',{class:'muted small'},'An admin creates accounts. Signing in lets you start ranked matches and add players.')]);
}

export function openChangePassword(forced=false){
  openSheet([h('h2',{},forced?'Choose a new password':'Change password'),
    forced?h('p',{class:'muted'},'You signed in with a temporary password. Pick your own to carry on.'):null,
    sheetForm([
      h('input',{name:'username',autocomplete:'username',value:session.account.username,hidden:true}),
      field(forced?'Temporary password':'Current password',h('input',{name:'current',type:'password',autocomplete:'current-password',required:true,autofocus:true})),
      field('New password',h('input',{name:'password',type:'password',autocomplete:'new-password',minlength:'8',required:true})),
      field('Repeat new password',h('input',{name:'repeat',type:'password',autocomplete:'new-password',minlength:'8',required:true})),
      actions(forced?h('button',{type:'button',class:'btn btn-ghost',onclick:async()=>{await signOut(); closeSheet();}},'Sign out')
          :h('button',{type:'button',class:'btn btn-ghost',onclick:closeSheet},'Cancel'),
        h('button',{type:'submit',class:'btn btn-ball'},'Save password')),
    ],async({current,password,repeat})=>{
      if(password!==repeat) throw new Error("The new passwords don't match.");
      await changePassword(current,password); closeSheet();
    })],{locked:forced});
}

export async function openAccount(){
  const a=session.account;
  const select=h('select',{name:'playerId'},h('option',{value:''},'Loading…'));
  const err=h('p',{class:'form-error',role:'alert'});
  select.addEventListener('change',async()=>{
    err.textContent='';
    try{ await setMyPlayer(+select.value||null); }catch(x){ err.textContent=x.message; }
  });
  openSheet([h('h2',{},a.username),h('p',{class:'muted'},a.isAdmin?'Admin':'Account holder'),
    h('div',{class:'form'},field('Your player',select),h('p',{class:'muted small'},'Fills in player A when you set up a ranked match.'),err),
    h('div',{class:'sheet-actions wrap'},
      h('button',{class:'btn btn-ghost',onclick:()=>openChangePassword()},'Change password'),
      a.isAdmin?h('a',{class:'btn btn-ghost',href:'#/admin',onclick:closeSheet},'Admin'):null,
      h('button',{class:'btn btn-ghost danger',onclick:async()=>{await signOut(); closeSheet();}},'Sign out'),
      h('button',{class:'btn btn-ball',onclick:closeSheet},'Done'))]);
  try{
    const players=(await getPlayers()).filter(p=>!p.hidden||p.id===a.playerId);
    select.replaceChildren(h('option',{value:''},'None'),...players.map(p=>h('option',{value:p.id,selected:p.id===a.playerId},p.name)));
  }catch(e){ err.textContent=e.message; }
}
