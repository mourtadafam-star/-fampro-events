/* Optional owner-only financial MFA enrolment, no automatic factor creation. */
(() => {
 'use strict';
 const settings=document.getElementById('settings');
 if(!settings||!window.FamproMfa||new URLSearchParams(location.search).get('staffPreview')==='1')return;
 let active=true;
 async function showOption(){
  try{
   const {data,error}=await supabaseClient.auth.getUser();
   if(error||!active||data?.user?.email?.toLowerCase()!=='mourtadafam@gmail.com')return;
   const account=await supabaseClient.from('staff_accounts').select('role,active').eq('auth_user_id',data.user.id).maybeSingle();
   if(!active||account.error||account.data?.role!=='admin'||account.data?.active!==true)return;
   const card=document.createElement('div');card.className='card';card.id='financeSecuritySetup';
   const heading=document.createElement('h2');heading.className='name';heading.textContent='Sécurité financière';
   const desc=document.createElement('p');desc.className='small';desc.textContent='La saisie des dépenses requiert la double authentification. Vous pouvez la configurer ici.';
   const button=document.createElement('button');button.type='button';button.className='btn secondary';button.textContent='Configurer la double authentification';
   button.onclick=async()=>{button.disabled=true;try{
    const check=await supabaseClient.auth.getUser();
    if(!active||check.error||check.data?.user?.id!==data.user.id)throw new Error('Session expirée');
    await window.FamproMfa.carteParametres(supabaseClient,settings);
   }catch(error){desc.textContent=error.message||'Configuration indisponible';}finally{button.disabled=false;}};
   card.append(heading,desc,button);settings.prepend(card);
  }catch(_){/* Fail closed. */}
 }
 supabaseClient.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'){active=false;document.getElementById('financeSecuritySetup')?.remove();document.getElementById('mfa-card')?.remove();}});
 showOption();
})();
