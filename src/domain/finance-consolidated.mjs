// Consolidation only for the two documented journal sources; no tax or refund inference.
import {legacyFinanceReport} from './finance-report.mjs';
import {expenseReport,expenseCommand} from './expenses.mjs';
function validDate(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;
}
export function consolidatedFinance(reservations,receipts,expenses,settlements,period={}){
 const revenue=legacyFinanceReport(reservations,receipts,period);
 const costs=expenseReport(expenses,settlements,period);
 const allIds=new Set(reservations.map(r=>r.id));
 const orphanExpenses=expenses.map(expenseCommand).filter(e=>e.eventId!==null&&!allIds.has(e.eventId));
 const clean=revenue.issues.length===0&&revenue.undated===0&&orphanExpenses.length===0;
 // Contract amounts are not recognized revenue; this is cash movement, not profit.
 const cashNet=clean?(BigInt(revenue.receivedXof)-BigInt(costs.cashPaidXof)).toString():null;
 const fixed=expenseReport(expenses,settlements,{...period,eventId:null});
 const events=[];
 for(const r of reservations){
  const active=/^(confirmée?|en attente|terminée?|confirmé|terminé)$/i.test(String(r.statut||'').trim());
  if(!active)continue;
  const eventDate=r.date_evenement;
  if(!validDate(eventDate)||period.from&&eventDate<period.from||period.to&&eventDate>period.to)continue;
  // For these events, use all attached costs, not only expenses in the date filter.
  const direct=expenseReport(expenses,settlements,{eventId:r.id});
  const contract=String(r.montant_total);
  const contribution=(BigInt(contract)-BigInt(direct.recordedXof)).toString();
  events.push(Object.freeze({eventId:r.id,eventDate,contractXof:contract,directCostsXof:direct.recordedXof,
   directContributionXof:contribution,expenseDebtXof:direct.remainingOnPeriodExpensesXof}));
 }
 return Object.freeze({revenue,costs,fixed,cashNetXof:cashNet,issues:orphanExpenses.map(e=>({id:e.id,kind:'Dépense liée à une réservation inaccessible'})),events:Object.freeze(events)});
}
