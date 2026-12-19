/* FIN-02B candidate. NOT loaded in index.html until database acceptance. */
(() => {
 'use strict';
 const target=document.getElementById('reports');
 if(!target)return;
 const panel=document.createElement('section');
 panel.className='card';panel.hidden=true;panel.id='financeExpensePanel';
 panel.innerHTML=`<h2 class="name">Dépenses et règlements</h2>
 <p role="status" aria-live="polite">Vérification du journal financier…</p>
 <button class="btn secondary" type="button" data-refresh>Actualiser</button>
 <div data-content hidden>
 <div class="reports" data-totals></div>
 <h3 class="section">Nouvelle dépense constatée</h3>
 <form data-expense class="form-grid">
 <label>Événement<select name="eventId"><option value="">Frais généraux</option></select></label>
 <label>Catégorie<select name="category" required></select></label>
 <label>Libellé<input name="label" maxlength="160" required></label>
 <label>Fournisseur<input name="supplier" maxlength="160"></label>
 <label>Montant (FCFA)<input name="amountXof" inputmode="numeric" pattern="[1-9][0-9]{0,14}" required></label>
 <label>Date<input type="date" name="date" required></label>
 <label>Référence du justificatif<input name="evidenceRef" maxlength="200"></label>
 <button class="btn" type="submit">Enregistrer la dépense</button>
 </form>
 <h3 class="section">Enregistrer un règlement fournisseur</h3>
 <form data-payment class="form-grid">
 <label>Dépense<select name="expenseId" required></select></label>
 <label>Montant (FCFA)<input name="amountXof" inputmode="numeric" pattern="[1-9][0-9]{0,14}" required></label>
 <label>Date<input type="date" name="date" required></label>
 <label>Mode<select name="method" required></select></label>
 <label>Référence<input name="reference" maxlength="200"></label>
 <button class="btn" type="submit">Enregistrer le règlement</button>
 </form>
 <h3 class="section">Journal des dépenses</h3><div data-list></div>
 <h3 class="section">Trésorerie et contribution directe</h3>
 <form data-consolidate class="form-grid"><label>Du<input type="date" name="from"></label>
 <label>Au<input type="date" name="to"></label><button class="btn" type="submit">Calculer le bilan</button></form>
 <p data-consolidation-status class="small" role="status"></p><div data-consolidation></div>
 </div>`;
 target.append(panel);
 const status=panel.querySelector('[role=status]'),content=panel.querySelector('[data-content]');
 const create=panel.querySelector('[data-expense]'),pay=panel.querySelector('[data-payment]');
 const refreshButton=panel.querySelector('[data-refresh]');
 let api,snapshot,epoch=0,busy=false;
 const consolidation=panel.querySelector('[data-consolidation]'),consolidationStatus=panel.querySelector('[data-consolidation-status]');
 // Keys retained on ambiguous response; a changed form cannot accidentally repeat the mutation.
 const pending=new Map();
 const categoryLabels={transport:'Transport',personnel:'Personnel',location:'Location',achats:'Achats',maintenance:'Maintenance',communication:'Communication',charges_fixes:'Charges fixes',autre:'Autre'};
 const methodLabels={cash:'Espèces',wave:'Wave',orange_money:'Orange Money',bank:'Virement',cheque:'Chèque',other:'Autre'};
 const format=v=>new Intl.NumberFormat('fr-FR').format(BigInt(v))+' FCFA';
 function node(tag,txt,cls){const n=document.createElement(tag);n.textContent=txt;if(cls)n.className=cls;return n;}
 function addOption(select,value,label){const o=node('option',label);o.value=value;select.append(o);}
 function lock(value){busy=value;panel.querySelectorAll('button').forEach(b=>b.disabled=value);}
 function clear(){epoch++;snapshot=null;consolidation.replaceChildren();consolidationStatus.textContent='';content.hidden=true;panel.querySelector('[data-list]').replaceChildren();panel.querySelector('[data-totals]').replaceChildren();pay.elements.expenseId.replaceChildren();create.elements.eventId.replaceChildren();create.reset();pay.reset();pending.clear();}
 async function permitted(){
  if(new URLSearchParams(location.search).get('staffPreview')==='1')return false;
  const user=await supabaseClient.auth.getUser();
  if(user.error||user.data?.user?.email?.toLowerCase()!=='mourtadafam@gmail.com')return false;
  const level=await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
  return !level.error&&level.data?.currentLevel==='aal2';
 }
 async function rpc(name,args={}){
  const response=await supabaseClient.rpc(name,args);
  if(response.error)throw response.error;
  return response.data;
 }
 function render(){
  const {expenses,payments}=snapshot;
  const result=api.expenseReport(expenses,payments);
  const cards=panel.querySelector('[data-totals]');cards.replaceChildren();
  for(const [label,value] of [['Dépenses constatées',result.recordedXof],['Décaissements',result.cashPaidXof],['Reste à régler',result.remainingOnPeriodExpensesXof]]){
   const c=node('div','','card');c.append(node('span',label,'small'),node('div',format(value),'number'));cards.append(c);
  }
  const expensesSelect=pay.elements.expenseId,selected=expensesSelect.value;
  expensesSelect.replaceChildren();addOption(expensesSelect,'','Choisir une dépense');
  const list=panel.querySelector('[data-list]');list.replaceChildren();
  if(!expenses.length)list.append(node('p','Aucune dépense enregistrée.','small'));
  for(const e of expenses){
   const s=api.expenseSummary(e,payments.filter(p=>p.expenseId===e.id));
   const card=node('div','','card');card.append(node('strong',e.label),node('p',categoryLabels[e.category]+' · '+e.date+' · '+(e.supplier||'Fournisseur non renseigné'),'small'),node('p','Total : '+format(s.amountXof)+' · Réglé : '+format(s.paidXof)+' · Reste : '+format(s.remainingXof)));
   if(e.evidenceRef)card.append(node('p','Justificatif : '+e.evidenceRef,'small'));
   for(const p of payments.filter(p=>p.expenseId===e.id))card.append(node('p',p.date+' · '+methodLabels[p.method]+' · '+format(p.amountXof),'small'));
   list.append(card);
   if(s.remainingXof!=='0')addOption(expensesSelect,e.id,e.label+' — '+format(s.remainingXof));
  }
  expensesSelect.value=selected;
  if(!expensesSelect.value)expensesSelect.selectedIndex=0;
  const events=create.elements.eventId,eventChoice=events.value;events.replaceChildren();addOption(events,'','Frais généraux');
  const reservations=typeof data!=='undefined'&&Array.isArray(data.reservations)?data.reservations:[];
  for(const r of reservations)addOption(events,String(r.id),[r.type_evenement,r.date_evenement,r.client_nom].filter(Boolean).join(' · ')||String(r.id));
  if([...events.options].some(o=>o.value===eventChoice))events.value=eventChoice;
 }
 async function refresh(){
  const token=epoch;content.hidden=true;snapshot=null;consolidation.replaceChildren();consolidationStatus.textContent='';
  try{
   if(!await permitted())throw new Error('Compte administrateur avec MFA requis.');
   api||=await import('./src/domain/expenses.mjs');
   const fresh=await rpc('fin_expenses_snapshot');
   if(token!==epoch)return false;
   if(!fresh?.complete||!Array.isArray(fresh.expenses)||!Array.isArray(fresh.payments))throw new Error('Journal incomplet.');
   if(!await permitted()||token!==epoch)return false;
   snapshot=fresh;render();content.hidden=false;status.textContent='Journal actualisé. Aucun transfert d’argent n’est effectué par cette interface.';return true;
  }catch(error){if(token===epoch)status.textContent='Journal indisponible : '+(error.message||'Erreur');return false;}
 }
 async function submit(form,type){
  if(busy||!snapshot)return;
  const token=epoch;lock(true);
  try{
   if(!await permitted()||token!==epoch)throw new Error('Session non autorisée.');
   const raw=Object.fromEntries(new FormData(form));
   Object.keys(raw).forEach(k=>{if(typeof raw[k]==='string')raw[k]=raw[k].trim();});
   const signature=JSON.stringify(raw), previous=pending.get(type);
   if(previous&&previous.signature!==signature)throw new Error('Résultat précédent non confirmé. Rétablissez les mêmes valeurs et réessayez pour éviter un doublon.');
   const id=previous?.id||crypto.randomUUID();
   let cmd,args,name;
   if(type==='expense'){
    cmd=api.expenseCommand({...raw,id});
    args={p_id:id,p_reservation:cmd.eventId,p_category:cmd.category,p_label:cmd.label,p_supplier:cmd.supplier,p_amount:cmd.amountXof,p_date:cmd.date,p_evidence_ref:cmd.evidenceRef};name='fin_create_expense';
   }else{
    cmd=api.settlementCommand({...raw,id});
    // The server, not a potentially stale client snapshot, is authoritative.
    args={p_id:id,p_expense:cmd.expenseId,p_amount:cmd.amountXof,p_date:cmd.date,p_method:cmd.method,p_reference:cmd.reference};name='fin_record_settlement';
   }
   pending.set(type,{id,signature});
   const saved=await rpc(name,args);
   if(token!==epoch)return;
   if(saved!==id)throw new Error('Confirmation serveur inattendue. Réessayez sans changer les valeurs.');
   pending.delete(type);form.reset();
   const refreshed=await refresh();
   if(refreshed)status.textContent='Écriture enregistrée et journal actualisé.';
   else if(token===epoch)status.textContent='Écriture confirmée ; actualisez pour consulter le journal.';
  }catch(error){if(token===epoch){
   // Known constraint / validation failures roll back the SQL statement.
   // Ambiguous network errors and unique-key conflicts retain the key.
   if(['22023','23502','23503','23514','42501'].includes(error.code))pending.delete(type);
   status.textContent=error.message||'Écriture non confirmée.';
  }}
  finally{if(token===epoch)lock(false);}
 }
 // Fetch complete legacy rows separately, after the server-gated expense snapshot.
 async function readComplete(table,columns){
  const r=await supabaseClient.from(table).select(columns,{count:'exact'}).order('id').limit(1000);
  if(r.error||!Array.isArray(r.data)||r.count!==r.data.length)throw new Error('Journal incomplet : aucun total partiel.');
  return r.data;
 }
 panel.querySelector('[data-consolidate]').onsubmit=async e=>{
  e.preventDefault();if(busy||!snapshot)return;
  const period=Object.fromEntries(new FormData(e.currentTarget));
  const token=epoch;lock(true);consolidation.replaceChildren();consolidationStatus.textContent='Calcul en cours…';
  try{
   if(!await permitted())throw new Error('MFA requis.');
   const [mod,fresh,events,receipts]=await Promise.all([import('./src/domain/finance-consolidated.mjs'),rpc('fin_expenses_snapshot'),
    readComplete('reservations','id,statut,date_evenement,montant_total,montant_paye'),
    readComplete('paiements','id,reservation_id,montant,date_paiement,mode_paiement')]);
   if(!fresh?.complete||token!==epoch||!await permitted())return;
   if(token!==epoch)return;
   const x=mod.consolidatedFinance(events,receipts,fresh.expenses,fresh.payments,period);
   const cards=node('div','','reports');
   for(const [label,value] of [['Encaissements enregistrés',x.revenue.receivedXof],['Décaissements enregistrés',x.costs.cashPaidXof],
     ['Flux net enregistré',x.cashNetXof],['Charges générales constatées',x.fixed.recordedXof]]){
    const c=node('div','','card');c.append(node('span',label,'small'),node('div',value===null?'À rapprocher':format(value),'number'));cards.append(c);
   }
   consolidation.append(cards);
   for(const item of x.events){
    const label=typeof data!=='undefined'&&Array.isArray(data.reservations)?data.reservations.find(r=>String(r.id)===item.eventId):null;
    const c=node('div','','card');c.append(node('strong',label?[label.type_evenement,label.client_nom].filter(Boolean).join(' · '):item.eventId),
     node('p',item.eventDate+' · Contrat '+format(item.contractXof)+' · Coûts directs '+format(item.directCostsXof)),
     node('p','Contribution directe avant frais généraux : '+format(item.directContributionXof),'small'));consolidation.append(c);
   }
   consolidationStatus.textContent='Calcul sur les journaux disponibles : hors remboursements non intégrés, impôts et frais généraux non répartis. Les sources sont lues séparément ; ce n’est pas une clôture comptable.';
  }catch(error){if(token===epoch)consolidationStatus.textContent=error.message||'Calcul indisponible.';}
  finally{if(token===epoch)lock(false);}
 };
 panel.querySelector('[data-consolidate]').oninput=()=>{consolidation.replaceChildren();consolidationStatus.textContent='Actualisez le bilan.';};
 for(const [value,label] of Object.entries(categoryLabels))addOption(create.elements.category,value,label);
 for(const [value,label] of Object.entries(methodLabels))addOption(pay.elements.method,value,label);
 create.onsubmit=e=>{e.preventDefault();submit(create,'expense');};
 pay.onsubmit=e=>{e.preventDefault();submit(pay,'payment');};
 refreshButton.onclick=async()=>{if(busy)return;const token=epoch;lock(true);await refresh();if(token===epoch)lock(false);};
 supabaseClient.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'){clear();lock(false);panel.hidden=true;}});
 permitted().then(ok=>{if(ok){panel.hidden=false;refresh();}}).catch(()=>{panel.hidden=true;});
})();
