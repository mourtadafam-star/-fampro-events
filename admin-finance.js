/* FIN-02A : lecture seule, aucune mutation de service ni stockage local. */
(() => {
  'use strict';
  const target = document.getElementById('reports');
  if (!target) return;
  const panel=document.createElement('section');
  panel.className='card';
  panel.id='financeReportPanel';
  panel.hidden=true;
  panel.innerHTML=`<h2 class="name">Gestion financière</h2>
    <p class="small">Réservations par date d'événement ; encaissements par date de paiement. Les dépenses et remboursements ne sont pas encore intégrés au journal.</p>
    <form class="form-grid" id="financeReportForm">
      <label>Du<input type="date" name="from"></label>
      <label>Au<input type="date" name="to"></label>
      <button class="btn" type="submit">Actualiser le bilan</button>
    </form>
    <p role="status" aria-live="polite" id="financeReportState">Choisissez une période ou laissez les dates vides.</p>
    <div id="financeReportOutput"></div>`;
  target.insertBefore(panel, target.children[1]||null);
  const form=panel.querySelector('form'), feedback=panel.querySelector('[role="status"]');
  const result=panel.querySelector('#financeReportOutput');
  const submit=form.querySelector('button');
  let generation=0;
  const preview=()=>new URLSearchParams(location.search).get('staffPreview')==='1';
  const clear=()=>{generation++;result.replaceChildren();feedback.textContent='Actualisez le bilan.';submit.disabled=false;};
  async function owner(){
    if(preview())return false;
    const {data,error}=await supabaseClient.auth.getUser();
    if(error||!data.user||data.user.email?.toLowerCase()!=='mourtadafam@gmail.com')return false;
    const account=await supabaseClient.from('staff_accounts').select('role,active')
      .eq('auth_user_id',data.user.id).maybeSingle();
    if(account.error||account.data?.role!=='admin'||!account.data.active)return false;
    if(!window.FamproMfa||await window.FamproMfa.codeRequis(supabaseClient))return false;
    return true;
  }
  // Completeness guard: never display capped / incomplete aggregates.
  async function readAll(table,columns){
    const {data,error,count}=await supabaseClient.from(table).select(columns,{count:'exact'}).order('id').limit(1000);
    if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count!==data.length)
      throw new Error('Lecture incomplète. Aucun total partiel affiché.');
    return data;
  }
  function element(tag,text,cls){
    const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;
  }
  const money=v=>new Intl.NumberFormat('fr-FR').format(BigInt(v))+' FCFA';
  function render(report){
    const grid=document.createElement('div');grid.className='reports';
    for(const [label,value] of [
      ['Montant des réservations (hors annulées/refusées)',report.contractedXof],
      ['Déjà payé sur ces réservations (historique)',report.recordedPaidXof],
      ['Reste à payer sur ces réservations (historique)',report.remainingXof],
      ['Encaissements enregistrés pendant la période',report.receivedXof]]){
      const card=document.createElement('div');card.className='card';
      card.append(element('div',label,'small'),element('strong',money(value),'number'));grid.append(card);
    }
    result.append(grid,element('p',report.eventCount+' réservation(s) · '+report.paymentCount+' paiement(s) sur la période','small'));
    result.append(element('h3','Encaissements par mode','section'));
    for(const row of report.modes){
      const line=document.createElement('p');line.className='row';
      line.append(element('span',row.mode),element('strong',money(row.amountXof)));result.append(line);
    }
    if(!report.modes.length)result.append(element('p','Aucun encaissement daté pour cette période.','small'));
    result.append(element('h3','Rapprochement de l’historique','section'));
    result.append(element('p',report.issues.length+' anomalie(s) dans le journal complet, '+report.undated+' paiement(s) sans date valide, '+report.missingEventDates+' réservation(s) active(s) sans date valide.','small'));
    if(report.issues.length){
      const list=document.createElement('ul');
      for(const issue of report.issues.slice(0,100)) list.append(element('li',issue.kind+' — '+issue.id+(issue.differenceXof!=null?' : '+money(issue.differenceXof):'')));
      result.append(list);
      if(report.issues.length>100)result.append(element('p','Les 100 premières anomalies sont affichées.','small'));
    }
    result.append(element('p','Les écarts sont à contrôler avant utilisation comptable. Les lectures ne constituent pas une clôture transactionnelle. Aucune correction automatique.','small'));
  }
  form.addEventListener('submit',async e=>{
    e.preventDefault();clear();const token=generation;submit.disabled=true;
    feedback.textContent='Vérification de la session et chargement…';
    try{
      if(!await owner())throw new Error('Accès administrateur requis.');
      const dates=Object.fromEntries(new FormData(form));
      const [{legacyFinanceReport},reservations,payments]=await Promise.all([
        import('./src/domain/finance-report.mjs'),
        readAll('reservations','id,statut,date_evenement,montant_total,montant_paye'),
        readAll('paiements','id,reservation_id,montant,date_paiement,mode_paiement')
      ]);
      if(token!==generation)return;
      if(!await owner())throw new Error('Session expirée.');
      if(token!==generation)return;
      render(legacyFinanceReport(reservations,payments,dates));
      feedback.textContent='Bilan chargé à '+new Date().toLocaleTimeString('fr-FR')+'.';
    }catch(error){if(token===generation){result.replaceChildren();feedback.textContent='Bilan indisponible : '+(error.message||'Erreur de lecture');}}
    finally{if(token===generation)submit.disabled=false;}
  });
  form.addEventListener('input',clear);
  supabaseClient.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'){clear();panel.hidden=true;}});
  owner().then(ok=>{panel.hidden=!ok;}).catch(()=>{panel.hidden=true;});
})();
