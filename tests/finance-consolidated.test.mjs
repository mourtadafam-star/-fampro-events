import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidatedFinance as report} from '../src/domain/finance-consolidated.mjs';
const r={id:'R1',statut:'Confirmée',date_evenement:'2026-12-21',montant_total:'400000',montant_paye:'100000'};
const p={id:'P1',reservation_id:'R1',montant:'100000',date_paiement:'2026-12-19',mode_paiement:'Wave'};
const e={id:'E1',eventId:'R1',category:'transport',label:'Transport',amountXof:'125000',date:'2026-11-19'};
const s={id:'S1',expenseId:'E1',amountXof:'25000',date:'2026-12-20',method:'cash'};
test('trésorerie 75 000, contribution contractuelle 275 000',()=>{
 const x=report([r],[p],[e],[s],{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(x.cashNetXof,'75000');assert.equal(x.events[0].directContributionXof,'275000');
 assert.equal(x.costs.recordedXof,'0');assert.equal(x.costs.cashPaidXof,'25000');
});
test('cash négatif accepté',()=>assert.equal(report([{...r,montant_paye:'0'}],[],[e],[s]).cashNetXof,'-25000'));
test('charges fixes séparées de la contribution directe',()=>{
 const x=report([r],[p],[e,{...e,id:'E2',eventId:null,category:'charges_fixes'}],[s]);
 assert.equal(x.events[0].directContributionXof,'275000');assert.equal(x.fixed.recordedXof,'125000');
});
test('écart historique empêche de prétendre au cash fiable',()=>assert.equal(report([r],[],[e],[]).cashNetXof,null));
test('dépense orpheline signalée',()=>assert.equal(report([r],[p],[{...e,eventId:'Z'}],[]).cashNetXof,null));
test('réservation annulée non présentée comme contribution',()=>assert.equal(report([{...r,statut:'Annulée'}],[p],[e],[s]).events.length,0));
test('encaissements non datés bloquent la consolidation',()=>assert.equal(report([r],[{...p,date_paiement:null}],[e],[]).cashNetXof,null));
