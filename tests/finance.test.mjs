import test from 'node:test';
import assert from 'node:assert/strict';
import { appendPayment, paymentSummary, reconcileLegacy, eventFinance } from '../src/domain/finance.mjs';
const a = {eventId:'E1',clientId:'C1',billedXof:'400000',state:'active'};
const receipt = (operationId='op1', amountXof='100000', overrides={}) => ({
  operationId,amountXof,eventId:'E1',clientId:'C1',kind:'receipt',date:'2026-12-19',mode:'wave',...overrides});
const refund = (operationId='r1', amountXof='25000', overrides={}) => receipt(operationId,amountXof,{
  kind:'refund',originalId:'op1',reason:'Ajustement',...overrides});
const expense = (overrides={}) => ({
  expenseId:'D1',eventId:'E1',category:'transport',state:'posted',
  plannedXof:'150000',actualXof:'125000',paidXof:'100000',...overrides});
const add = (rows=[],m=receipt(),agreement=a) => appendPayment(agreement,rows,m);
test('encaissement partiel, sans double comptage du chiffre facturé',()=>{
  const p=paymentSummary(a,add()); assert.equal(p.billedXof,'400000'); assert.equal(p.balanceXof,'300000');
});
test('plusieurs modes et solde exact',()=>{
  const rows=add(add(),receipt('op2','300000',{mode:'cash'})); assert.equal(paymentSummary(a,rows).balanceXof,'0');
});
test('surpaiement interdit',()=>assert.throws(()=>add(add(),receipt('op2','300001'))));
test('rejeu identique sans doublon',()=>assert.equal(add(add()).length,1));
test('clé réutilisée pour autre montant refusée',()=>assert.throws(()=>add(add(),receipt('op1','1'))));
test('montants invalides refusés',()=>{
  for(const x of [-1,0,1.2,'1e3','01','1000000000000000',Infinity]) assert.throws(()=>add([],receipt('op1',x)));
});
test('date impossible refusée',()=>assert.throws(()=>add([],receipt('op1','1',{date:'2026-02-30'}))));
test('mode inconnu refusé',()=>assert.throws(()=>add([],receipt('op1','1',{mode:'unknown'}))));
test('mauvaise réservation ou client refusés',()=>{
  for(const v of [{eventId:'E2'},{clientId:'C2'}]) assert.throws(()=>add([],receipt('op1','1',v)));
});
test('remboursement partiel et créance recalculée',()=>{
  const p=paymentSummary(a,add(add(),refund())); assert.equal(p.netReceivedXof,'75000');assert.equal(p.balanceXof,'325000');
});
test('remboursement cumulé plafonné au reçu',()=>{
  assert.throws(()=>add(add(add(),refund()),refund('r2','75001')));
});
test('remboursement sans reçu ou antidaté refusé',()=>{
  assert.throws(()=>add([],refund()));assert.throws(()=>add(add(),refund('r1','1',{date:'2026-12-18'})));
});
test('annulation : pas de nouvel encaissement mais remboursement possible',()=>{
  const cancelled={...a,state:'cancelled'}; assert.throws(()=>add([],receipt(),cancelled));
  const p=paymentSummary(cancelled,add(add(),refund(),cancelled));assert.equal(p.collectibleXof,null);
});
test('litige : créance non déclarée recouvrable',()=>assert.equal(paymentSummary({...a,state:'disputed'},[]).collectibleXof,null));
test('historique non modifié et sortie figée',()=>{
  const old=add(); const next=add(old,refund());assert.equal(old.length,1);assert.equal(next.length,2);assert.ok(Object.isFrozen(next[0]));
});
test('identifiant en double dans un journal importé refusé',()=>assert.throws(()=>paymentSummary(a,[receipt(),receipt()])));
test('écart historique détecté sans écriture',()=>assert.deepEqual(reconcileLegacy('90000',a,add()),{
  legacyXof:'90000',journalXof:'100000',differenceXof:'-10000',needsReview:true}));
test('avoir après réduction du montant facturé conservé',()=>assert.equal(paymentSummary({...a,billedXof:'50000'},add()).creditXof,'50000'));
test('contribution 275 000 distincte de trésorerie nulle',()=>{
  const p=eventFinance(a,add(),[expense()]);
  assert.equal(p.contributionOnPostedCostsXof,'275000');assert.equal(p.netCashFlowXof,'0');
  assert.equal(p.plannedContributionXof,'250000');assert.equal(p.expensesDueXof,'25000');assert.equal(p.budgetVarianceXof,'25000');
});
test('prévu et approuvé sans charge réalisée',()=>{
  const p=eventFinance(a,[],[expense({state:'approved',actualXof:'0',paidXof:'0'})]);
  assert.equal(p.plannedExpensesXof,'150000');assert.equal(p.postedExpensesXof,'0');
});
test('dépense annulée exclue des totaux',()=>{
  assert.equal(eventFinance(a,[],[expense({state:'cancelled',actualXof:'0',paidXof:'0'})]).plannedExpensesXof,'0');
});
test('règlement supérieur à la dépense ou prévu déjà réglé refusé',()=>{
  assert.throws(()=>eventFinance(a,[],[expense({paidXof:'125001'})]));
  assert.throws(()=>eventFinance(a,[],[expense({state:'planned'})]));
});
test('dépenses étrangères et doublons refusés',()=>{
  assert.throws(()=>eventFinance(a,[],[expense({eventId:'E2'})]));assert.throws(()=>eventFinance(a,[],[expense(),expense()]));
});
test('ventilation par catégorie et trésorerie négative',()=>{
  const p=eventFinance(a,[],[expense(),expense({expenseId:'D2',category:'main-d’œuvre',plannedXof:'50000',actualXof:'50000',paidXof:'50000'})]);
  assert.equal(p.categories.length,2);assert.equal(p.netCashFlowXof,'-150000');
});
test('annulation : contribution indéterminée mais trésorerie conservée',()=>{
  const p=eventFinance({...a,state:'cancelled'},add(),[expense()]);assert.equal(p.contributionOnPostedCostsXof,null);assert.equal(p.netCashFlowXof,'0');
});
