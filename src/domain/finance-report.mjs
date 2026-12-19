// Read-only projection of legacy tables. The two date axes are deliberately separate.
const MAX = 999999999999999n;
function amount(v) {
  if (typeof v === 'number' && Number.isSafeInteger(v)) v = String(v);
  if (typeof v !== 'string' || !/^(0|[1-9][0-9]{0,14})$/.test(v))
    throw new Error('Montant historique non entier ou manquant');
  return BigInt(v);
}
function iso(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = new Date(v+'T00:00:00Z');
  return Number.isFinite(+t) && t.toISOString().slice(0,10) === v;
}
function id(v) {
  if (typeof v !== 'string' || !v.trim()) throw new Error('Identifiant historique absent');
  return v;
}
function sum(a,b) {
  const v = a+b;
  if (v > MAX || v < -MAX) throw new Error('Total hors limite');
  return v;
}
export function legacyFinanceReport(reservations, payments, {from='',to=''}={}) {
  if ((from && !iso(from)) || (to && !iso(to)) || (from && to && from>to)) throw new Error('Période invalide');
  const inPeriod = d => iso(d) && (!from||d>=from) && (!to||d<=to);
  const events = new Map(), receipts = new Set(), modes = new Map(), issues = [];
  let contracted=0n, due=0n, booked=0n, cash=0n, undated=0, missingEventDates=0, eventCount=0, paymentCount=0;
  for (const r of reservations) {
    const key=id(r.id);
    if (events.has(key)) throw new Error('Réservation dupliquée');
    const total=amount(r.montant_total), paid=amount(r.montant_paye);
    const active = /^(confirmée?|en attente|terminée?|confirmé|terminé)$/i.test(String(r.statut||'').trim());
    const excluded = /annul|refus/i.test(String(r.statut||''));
    if (!active && !excluded) issues.push({id:key,kind:'Statut non reconnu'});
    events.set(key,{total,paid,ledger:0n});
    if (active && !iso(r.date_evenement)) missingEventDates++;
    if (active && inPeriod(r.date_evenement)) {
      eventCount++; contracted=sum(contracted,total); booked=sum(booked,paid);
      due=sum(due, total>paid ? total-paid : 0n);
    }
    if (paid>total) issues.push({id:key,kind:'Montant enregistré supérieur au contrat'});
  }
  for (const p of payments) {
    const key=id(p.id);
    if (receipts.has(key)) throw new Error('Paiement dupliqué');
    receipts.add(key);
    const a=amount(p.montant);
    if (a===0n) issues.push({id:key,kind:'Paiement nul'});
    const e=events.get(p.reservation_id);
    if (e) e.ledger=sum(e.ledger,a);
    else issues.push({id:key,kind:'Paiement sans réservation accessible'});
    if (!iso(p.date_paiement)) {undated++; continue;}
    if (!inPeriod(p.date_paiement)) continue;
    paymentCount++; cash=sum(cash,a);
    const mode=String(p.mode_paiement||'Non renseigné');
    modes.set(mode,sum(modes.get(mode)||0n,a));
  }
  for (const [key,e] of events) {
    if (e.ledger!==e.paid) issues.push({id:key,kind:'Solde / journal divergent',differenceXof:(e.paid-e.ledger).toString()});
  }
  return {contractedXof:contracted.toString(),recordedPaidXof:booked.toString(),remainingXof:due.toString(),
    receivedXof:cash.toString(),eventCount,paymentCount,undated,missingEventDates,
    modes:[...modes].map(([mode,value])=>({mode,amountXof:value.toString()})),issues};
}
