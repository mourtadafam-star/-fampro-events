// Expense journal: exact XOF integers, no external payment execution.
const MAX = 999999999999999n;
export const CATEGORIES = Object.freeze(['transport','personnel','location','achats','maintenance','communication','charges_fixes','autre']);
export const METHODS = Object.freeze(['cash','wave','orange_money','bank','cheque','other']);
function text(v,max=160){if(typeof v!=='string'||!v.trim()||v!==v.trim()||v.length>max)throw new Error('Champ texte invalide');return v;}
function amount(v){if(typeof v==='number'&&Number.isSafeInteger(v))v=String(v);if(typeof v!=='string'||! /^[1-9][0-9]{0,14}$/.test(v))throw new Error('Montant XOF entier positif attendu');return BigInt(v);}
function iso(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new Error('Date invalide');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)throw new Error('Date invalide');return v;}
function choice(v,values){if(!values.includes(v))throw new Error('Choix invalide');return v;}
function optional(v,max=160){return v==null||v===''?null:text(v,max);}
function out(v){if(v<0n||v>MAX)throw new Error('Total hors limite');return v.toString();}
export function expenseCommand(e){
 return Object.freeze({id:text(e.id),eventId:optional(e.eventId),category:choice(e.category,CATEGORIES),label:text(e.label),supplier:optional(e.supplier),amountXof:out(amount(e.amountXof)),date:iso(e.date),evidenceRef:optional(e.evidenceRef,200)});
}
export function settlementCommand(p){
 return Object.freeze({id:text(p.id),expenseId:text(p.expenseId),amountXof:out(amount(p.amountXof)),date:iso(p.date),method:choice(p.method,METHODS),reference:optional(p.reference,200)});
}
export function expenseSummary(expense, payments){
 const e=expenseCommand(expense);let paid=0n;const ids=new Set();
 for(const raw of payments){
  const p=settlementCommand(raw);if(p.expenseId!==e.id)throw new Error('Règlement hors dépense');
  if(ids.has(p.id))throw new Error('Règlement dupliqué');ids.add(p.id);
  if(p.date<e.date)throw new Error('Date antérieure à la dépense');
  paid+=amount(p.amountXof);if(paid>amount(e.amountXof))throw new Error('Règlement excessif');
 }
 return Object.freeze({expenseId:e.id,amountXof:e.amountXof,paidXof:out(paid),remainingXof:out(amount(e.amountXof)-paid),status:paid===0n?'unpaid':paid===amount(e.amountXof)?'paid':'partial'});
}
export function appendSettlement(expense,payments,raw){
 expenseSummary(expense,payments);const p=settlementCommand(raw);
 if(p.expenseId!==expense.id)throw new Error('Règlement hors dépense');
 const existing=payments.find(x=>x.id===p.id);
 if(existing&&JSON.stringify(settlementCommand(existing))!==JSON.stringify(p))throw new Error('Identifiant déjà utilisé');
 const next=existing?payments:[...payments,p];expenseSummary(expense,next);
 return Object.freeze(next.map(settlementCommand));
}
export function expenseReport(expenses,payments,{from='',to='',eventId=undefined}={}){
 if(from)iso(from);if(to)iso(to);if(from&&to&&from>to)throw new Error('Période invalide');
 const byId=new Map(), byExpense=new Map(), unique=new Set(), categories=new Map();
 for(const r of expenses){const e=expenseCommand(r);if(byId.has(e.id))throw new Error('Dépense dupliquée');byId.set(e.id,e);byExpense.set(e.id,[]);}
 for(const raw of payments){const p=settlementCommand(raw);if(unique.has(p.id)||!byId.has(p.expenseId))throw new Error('Règlement dupliqué ou orphelin');unique.add(p.id);byExpense.get(p.expenseId).push(p);}
 const inPeriod=d=>(!from||d>=from)&&(!to||d<=to);
 let recorded=0n, cash=0n, remaining=0n;
 for(const e of byId.values()){
  const rows=byExpense.get(e.id),s=expenseSummary(e,rows);
  if(eventId!==undefined&&e.eventId!==eventId)continue;
  const c=categories.get(e.category)||{recorded:0n,cash:0n};
  if(inPeriod(e.date)){recorded+=amount(e.amountXof);remaining+=BigInt(s.remainingXof);c.recorded+=amount(e.amountXof);}
  for(const p of rows)if(inPeriod(p.date)){cash+=amount(p.amountXof);c.cash+=amount(p.amountXof);}
  categories.set(e.category,c);
 }
 return Object.freeze({recordedXof:out(recorded),cashPaidXof:out(cash),remainingOnPeriodExpensesXof:out(remaining),
 categories:Object.freeze([...categories].map(([category,c])=>Object.freeze({category,recordedXof:out(c.recorded),cashPaidXof:out(c.cash)})))});
}
