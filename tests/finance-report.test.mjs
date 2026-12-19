import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyFinanceReport as report} from '../src/domain/finance-report.mjs';
const r=(id='E1',o={})=>({id,statut:'Confirmée',date_evenement:'2026-12-21',montant_total:'400000',montant_paye:'100000',...o});
const p=(id='P1',o={})=>({id,reservation_id:'E1',date_paiement:'2026-11-19',montant:'100000',mode_paiement:'Wave',...o});
test('axes différents : événement décembre, encaissement novembre',()=>{
 const x=report([r()],[p()],{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(x.contractedXof,'400000');assert.equal(x.receivedXof,'0');assert.equal(x.remainingXof,'300000');assert.equal(x.issues.length,0);
});
test('hors période événement mais encaissement inclus',()=>{
 const x=report([r()],[p()],{from:'2026-11-01',to:'2026-11-30'});
 assert.equal(x.contractedXof,'0');assert.equal(x.receivedXof,'100000');
});
test('réservation annulée exclue sans effacer encaissement',()=>{
 const x=report([r('E1',{statut:'Annulée'})],[p()]);assert.equal(x.contractedXof,'0');assert.equal(x.receivedXof,'100000');
});
test('écart montant historique vs journal',()=>{
 const x=report([r()],[p('P1',{montant:'80000'})]);assert.equal(x.issues[0].differenceXof,'20000');
});
test('dates invalides ou manquantes non intégrées aux périodes',()=>{
 const x=report([r('E1',{date_evenement:null})],[p('P1',{date_paiement:'2026-02-30'})]);assert.equal(x.undated,1);assert.equal(x.missingEventDates,1);assert.equal(x.receivedXof,'0');
});
test('mode ventilé et paiement orphelin signalé',()=>{
 const x=report([r()],[p(),p('P2',{reservation_id:'X',mode_paiement:'Espèces',montant:'10'})]);assert.equal(x.modes.length,2);assert.equal(x.receivedXof,'100010');assert.equal(x.issues.length,1);
});
test('doublons et montants non entiers bloquent le rapport',()=>{
 assert.throws(()=>report([r(),r()],[]));assert.throws(()=>report([r()],[p(),p()]));assert.throws(()=>report([r('E1',{montant_total:'20.5'})],[]));
});
test('période inversée refusée',()=>assert.throws(()=>report([],[],{from:'2026-12-31',to:'2026-12-01'})));
test('statut inconnu signalé, non traité comme actif',()=>{
 const x=report([r('E1',{statut:'Inconnu'})],[p()]);assert.equal(x.contractedXof,'0');assert.equal(x.issues[0].kind,'Statut non reconnu');
});
test('surpaiement historique ne donne pas un solde négatif',()=>{
 const x=report([r('E1',{montant_paye:'450000'})],[p('P1',{montant:'450000'})]);assert.equal(x.remainingXof,'0');assert.equal(x.issues.length,1);
});
