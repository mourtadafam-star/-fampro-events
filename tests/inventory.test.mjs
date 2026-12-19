import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quantityMinor, getAvailability, reconcileReturn } from '../src/domain/inventory.mjs';

const slot = (id, startMs, endMs, quantity, status = 'confirmed', extra = {}) =>
  ({ id, startMs, endMs, quantity, status, ...extra });
const availability = (allocations = [], extra = {}) => getAvailability({
  unit: 'unité', capacity: '10', startMs: 10, endMs: 40, nowMs: 0,
  requestQuantity: '3', allocations, ...extra,
});

test('stock vide d’engagements et quantité demandée', () => {
  assert.deepEqual(availability(), {unit:'unité',capacity:'10',peakOccupied:'0',available:'10',overallocated:false,canFit:true});
  assert.equal(availability([], {requestQuantity:'11'}).canFit, false);
});
test('deux réservations non simultanées ne sont pas additionnées', () => {
  const r = availability([slot('A',10,20,7),slot('B',20,30,7)]);
  assert.equal(r.peakOccupied,'7');
  assert.equal(r.available,'3');
});
test('chevauchement réel et conflit', () => {
  const r = availability([slot('A',10,30,5),slot('B',20,40,4)]);
  assert.equal(r.peakOccupied,'9');
  assert.equal(r.canFit,false);
});
test('créneaux contigus et hors fenêtre', () => {
  assert.equal(availability([slot('A',0,10,10),slot('B',40,50,10)]).available,'10');
});
test('intervalles englobants et saturation', () => {
  const r = availability([slot('A',0,45,10),slot('B',20,30,1)]);
  assert.equal(r.available,'0'); assert.equal(r.overallocated,true);
});
test('occupation maximale exacte aux bornes et invariant d’ordre', () => {
  const a=[slot('A',0,12,2),slot('B',12,50,3),slot('C',11,13,4)];
  assert.equal(availability(a).peakOccupied,'7');
  assert.deepEqual(availability(a),availability([...a].reverse()));
});
test('hold actif puis expiré à la borne', () => {
  const held=slot('A',10,40,8,'hold',{expiresAtMs:5});
  assert.equal(availability([held],{nowMs:4}).available,'2');
  assert.equal(availability([held],{nowMs:5}).available,'10');
});
test('annulation et retour validé libèrent l’allocation', () => {
  assert.equal(availability([slot('A',10,40,10,'cancelled'),slot('B',12,20,10,'returned')]).available,'10');
});
test('retard de retour bloque après la date prévue', () => {
  const out=slot('A',0,10,8,'out');
  assert.equal(availability([out],{nowMs:9}).available,'10');
  assert.equal(availability([out],{nowMs:10}).available,'2');
});
test('quarantaine et sortie sans fin bloquent l’avenir', () => {
  assert.equal(availability([slot('A',0,null,6,'blocked'),slot('B',5,null,4,'out')]).available,'0');
  assert.throws(()=>availability([slot('A',0,10,6,'blocked')]),/Quarantaine/);
});
test('simulation de modification exclut seulement une réservation identifiable', () => {
  const a=[slot('A',10,40,8),slot('B',10,40,2)];
  assert.equal(availability(a,{excludeAllocationId:'A'}).available,'8');
  assert.throws(()=>availability(a,{excludeAllocationId:'C'}),/introuvable/);
  assert.throws(()=>availability([slot('A',0,null,8,'out')],{excludeAllocationId:'A'}),/Exclusion/);
});
test('m² exact au centième, sans approximation flottante', () => {
  assert.equal(quantityMinor('0.10','m²'),10n);
  const r=availability([slot('A',10,40,'0.1'),slot('B',10,40,'0.2')],{unit:'m²',capacity:'0.4',requestQuantity:'0.1'});
  assert.equal(r.available,'0.1'); assert.equal(r.canFit,true);
  assert.throws(()=>quantityMinor('1.5','unité'),/Précision/);
  assert.throws(()=>quantityMinor('1.001','m²'));
  assert.throws(()=>quantityMinor(0.1,'m²'));
});
test('quantités et intervalles invalides refusés', () => {
  for(const value of [-1,NaN,Infinity,'1e2','-2','01','',null,true]) assert.throws(()=>quantityMinor(value,'unité'));
  assert.throws(()=>quantityMinor('1','inconnue'));
  assert.throws(()=>availability([],{startMs:40,endMs:40}));
  assert.throws(()=>availability([],{startMs:41}));
  assert.throws(()=>availability([],{nowMs:0.5}));
  assert.throws(()=>availability([],{requestQuantity:'0'}));
});
test('statuts, identifiants et allocations incohérentes refusés', () => {
  assert.throws(()=>availability([slot('A',0,40,1,'typo')]));
  assert.throws(()=>availability([slot('A',0,null,1)]));
  assert.throws(()=>availability([slot('A',0,40,0)]));
  assert.throws(()=>availability([slot('A',0,40,1),slot('A',5,30,2)]));
  assert.throws(()=>availability([slot('A',0,40,1,'hold')]));
  assert.throws(()=>availability([slot('',0,40,1)]));
});
test('calcul ne modifie pas son instantané', () => {
  const original=Object.freeze([Object.freeze(slot('A',11,25,2))]);
  assert.equal(availability(original).available,'8');
  assert.equal(original[0].quantity,2);
});
test('comparaison à une simulation exhaustive sur 200 jeux synthétiques', () => {
  let state=12345;
  const rand=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
  for(let i=0;i<200;i++){
    const allocations=Array.from({length:rand(12)},(_,j)=>{
      const start=rand(50)-5;return slot(String(j),start,start+1+rand(20),1+rand(5));
    });
    let peak=0;
    for(let t=10;t<40;t++) peak=Math.max(peak,allocations.filter(a=>a.startMs<=t&&t<a.endMs).reduce((n,a)=>n+a.quantity,0));
    const r=availability(allocations);
    assert.equal(r.peakOccupied,String(peak));assert.equal(r.available,String(Math.max(0,10-peak)));
  }
});
test('retour complet clôturé : 187 saines, 8 isolées, 5 manquantes', () => {
  assert.deepEqual(reconcileReturn({unit:'unité',dispatched:200,returned:195,isolated:8,finalized:true}),
    {unit:'unité',dispatched:'200',returned:'195',healthy:'187',isolated:'8',outstanding:'0',missing:'5',finalized:true});
});
test('retour partiel : les unités restantes ne sont pas présumées perdues', () => {
  const r=reconcileReturn({unit:'unité',dispatched:200,returned:195,isolated:8,finalized:false});
  assert.equal(r.outstanding,'5');assert.equal(r.missing,'0');
});
test('retour incohérent refusé et métrage exact', () => {
  const base={unit:'unité',dispatched:5,returned:4,isolated:1,finalized:false};
  assert.throws(()=>reconcileReturn({...base,returned:6}));
  assert.throws(()=>reconcileReturn({...base,isolated:5}));
  assert.throws(()=>reconcileReturn({...base,dispatched:0}));
  assert.throws(()=>reconcileReturn({...base,finalized:undefined}));
  assert.equal(reconcileReturn({unit:'m²',dispatched:'2.5',returned:'2.25',isolated:'0.1',finalized:true}).healthy,'2.15');
});
