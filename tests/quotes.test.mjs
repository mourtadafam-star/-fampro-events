import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateQuote, minimumSellingPrice, createQuoteDraft, issueQuote, acceptQuote, createQuoteRevision, customerQuote } from '../src/domain/quotes.mjs';

const line=(extra={})=>({id:'L1',label:'Tente',unit:'forfait',quantity:'1',unitPriceXof:'300000',unitCostXof:'180000',...extra});
const calculate=(overrides={})=>calculateQuote({lines:[line()],targetMarginBps:2500,...overrides});
const draft=(overrides={})=>createQuoteDraft({quoteId:'D1',versionId:'V1',customerRef:'C1',lines:[line()],targetMarginBps:2500,...overrides});
const issued=(overrides={})=>issueQuote(draft(overrides),{issuedAtMs:100,validUntilMs:200});
test('prix minimum 180 000 / 75 % = 240 000',()=>{
  assert.equal(minimumSellingPrice('180000',2500),'240000');
  assert.equal(minimumSellingPrice('1',3333),'2');
});
test('calcul marge 40 %, résultat 120 000',()=>{
  const q=calculate();
  assert.equal(q.resultBeforeTaxXof,'120000');assert.equal(q.marginBps,'4000');
  assert.equal(q.netBeforeTaxXof,'300000');assert.equal(q.meetsTarget,true);
});
test('remise de 60 000 respecte exactement la cible; 60 001 non',()=>{
  assert.equal(calculate({discountXof:'60000'}).meetsTarget,true);
  const q=calculate({discountXof:'60001'});
  assert.equal(q.meetsTarget,false);assert.equal(q.requiresReview,true);
});
test('marge négative et zéro net',()=>{
  assert.equal(calculate({discountXof:'150000'}).resultBeforeTaxXof,'-30000');
  const q=calculate({discountXof:'300000'});
  assert.equal(q.marginBps,null);assert.equal(q.meetsTarget,false);
});
test('quantité de m² exacte et arrondi demi-franc par ligne',()=>{
  const q=calculate({lines:[line({unit:'m²',quantity:'0.50',unitPriceXof:'3',unitCostXof:'1'})],targetMarginBps:0});
  assert.equal(q.netBeforeTaxXof,'2');assert.equal(q.totalCostXof,'1');
});
test('plusieurs lignes et remise totale',()=>{
  const q=calculate({lines:[line(),line({id:'L2',label:'Chaises',unit:'unité',quantity:'10',unitPriceXof:'1000',unitCostXof:'500'})],discountXof:'10000'});
  assert.equal(q.subtotalXof,'310000');assert.equal(q.netBeforeTaxXof,'300000');
  assert.equal(q.totalCostXof,'185000');
});
test('montants et taux non valides rejetés',()=>{
  for(const value of [-1,0.1,NaN,Infinity,'1.5','1e2','01','-5',true,null]){
    assert.throws(()=>calculate({lines:[line({unitPriceXof:value})]}));
  }
  for(const targetMarginBps of [-1,10000,1.5,'25',NaN])assert.throws(()=>calculate({targetMarginBps}));
});
test('dépassement financier refusé',()=>{
  assert.throws(()=>minimumSellingPrice('999999999999999',9999),/limite/);
  assert.throws(()=>calculate({lines:[line({unit:'unité',quantity:'100',unitPriceXof:'999999999999999'})]}),/limite/);
});
test('unités invalides, lignes vides ou doublons, remise excessive',()=>{
  assert.throws(()=>calculate({lines:[]}));
  assert.throws(()=>calculate({lines:[line(),line()]}),/dupliquée/);
  assert.throws(()=>calculate({lines:[line({unit:'unité',quantity:'1.2'})]}));
  assert.throws(()=>calculate({lines:[line({quantity:'2'})]}));
  assert.throws(()=>calculate({lines:[line({unit:'inconnue'})]}));
  assert.throws(()=>calculate({discountXof:'300001'}));
});
test('snapshot indépendant des données source, immutable',()=>{
  const l=line(); const d=draft({lines:[l]}); l.unitPriceXof='1';
  assert.equal(d.calculation.netBeforeTaxXof,'300000');
  assert.throws(()=>{d.calculation.lines[0].unitPriceXof='1';},TypeError);
  assert.ok(Object.isFrozen(d.calculation.lines));
});
test('émission laisse le brouillon inchangé et fixe les dates',()=>{
  const d=draft();const q=issueQuote(d,{issuedAtMs:100,validUntilMs:200});
  assert.equal(d.status,'draft');assert.equal(q.status,'issued');assert.equal(q.versionNumber,1);
  assert.ok(Object.isFrozen(q));assert.throws(()=>issueQuote(q,{issuedAtMs:100,validUntilMs:200}));
  assert.throws(()=>issueQuote({...d,versionNumber:2},{issuedAtMs:100,validUntilMs:200}),/Chaîne/);
});
test('émission refusée en cas de marge insuffisante, même si un client modifie la valeur calculée',()=>{
  const low=draft({discountXof:'70000'});
  assert.throws(()=>issueQuote(low,{issuedAtMs:100,validUntilMs:200}),/Marge insuffisante/);
  const fake=structuredClone(low);fake.calculation.meetsTarget=true;
  assert.throws(()=>issueQuote(fake,{issuedAtMs:100,validUntilMs:200}),/Marge insuffisante/);
});
test('dates invalides ou expirées refusées',()=>{
  assert.throws(()=>issueQuote(draft(),{issuedAtMs:100,validUntilMs:100}));
  assert.throws(()=>issueQuote(draft(),{issuedAtMs:1.5,validUntilMs:200}));
  const q=issued();
  for(const acceptedAtMs of [99,200,201]) assert.throws(()=>acceptQuote(q,{versionId:'V1',acceptedAtMs,acceptanceRef:'P1'}));
});
test('acceptation liée à la version exacte et à une preuve',()=>{
  const q=issued();
  assert.throws(()=>acceptQuote(q,{versionId:'V2',acceptedAtMs:150,acceptanceRef:'P1'}),/Version/);
  assert.throws(()=>acceptQuote(q,{versionId:'V1',acceptedAtMs:150,acceptanceRef:''}));
  const accepted=acceptQuote(q,{versionId:'V1',acceptedAtMs:150,acceptanceRef:'P1'});
  assert.equal(accepted.status,'accepted');assert.equal(q.status,'issued');
  assert.throws(()=>acceptQuote(accepted,{versionId:'V1',acceptedAtMs:150,acceptanceRef:'P1'}));
});
test('nouvelle version sans réécriture du devis accepté',()=>{
  const q=acceptQuote(issued(),{versionId:'V1',acceptedAtMs:150,acceptanceRef:'P1'});
  const rev=createQuoteRevision(q,{versionId:'V2',lines:[line({unitPriceXof:'350000'})]});
  assert.equal(rev.versionNumber,2);assert.equal(rev.previousVersionId,'V1');assert.equal(rev.status,'draft');
  assert.equal(rev.calculation.netBeforeTaxXof,'350000');assert.equal(q.calculation.netBeforeTaxXof,'300000');
  assert.throws(()=>createQuoteRevision(q,{versionId:'V1'}));assert.throws(()=>createQuoteRevision(rev,{versionId:'V3'}));
});
test('une version révisée conserve la référence client et le devis',()=>{
  const q=issued();const rev=createQuoteRevision(q,{versionId:'V2',discountXof:'1000',quoteId:'other',customerRef:'other'});
  assert.equal(rev.quoteId,'D1');assert.equal(rev.customerRef,'C1');assert.equal(rev.calculation.netBeforeTaxXof,'299000');
});
test('projection document client sans données de coûts ou marges',()=>{
  const publicDoc=customerQuote(issued());
  assert.deepEqual(Object.keys(publicDoc.lines[0]).sort(),['id','label','lineTotalXof','quantity','unit','unitPriceXof'].sort());
  for(const term of ['Cost','cost','Margin','margin','requiresReview','minimumSelling','customerRef'])assert.ok(!JSON.stringify(publicDoc).includes(term));
  assert.equal(publicDoc.taxMode,'not_configured');assert.equal(publicDoc.netBeforeTaxXof,'300000');
  assert.throws(()=>customerQuote(draft()));
});
test('propriété du prix minimum : satisfait la cible, un franc en moins ne la satisfait pas',()=>{
  for(let cost=1;cost<=100;cost++)for(const target of [0,1,1000,2500,3333,5000,9999]){
    const min=BigInt(minimumSellingPrice(String(cost),target));const c=BigInt(cost),t=BigInt(target);
    assert.ok((min-c)*10000n>=min*t);
    assert.ok((min-1n-c)*10000n<(min-1n)*t);
  }
});
