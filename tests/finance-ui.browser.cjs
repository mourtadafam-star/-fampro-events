// Optional browser test: node tests/finance-ui.browser.cjs
// Requires Playwright and a local Chromium; no real Supabase session or network.
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const fixture = `<!doctype html><meta name="viewport" content="width=device-width"><main><section id="reports"><h1>Rapports</h1></section></main>
<style>.card{padding:12px;overflow-wrap:anywhere}.reports{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}input{max-width:100%;box-sizing:border-box}</style>
<script>
const params=new URLSearchParams(location.search);
let user={id:'u',email:params.has('employee')?'employee@example.test':'mourtadafam@gmail.com'};
const tables={staff_accounts:[{role:'admin',active:true}],reservations:[{id:'E1',statut:'Confirmée',date_evenement:'2026-12-21',montant_total:400000,montant_paye:100000}],paiements:[{id:'P1',reservation_id:'E1',montant:100000,date_paiement:'2026-12-19',mode_paiement:'<img src=x onerror=alert(1)>'}]};
let authCallback;
window.signOutTest=()=>{user=null;authCallback('SIGNED_OUT')};
window.FamproMfa={codeRequis:async()=>params.has('mfa')};
const supabaseClient={auth:{getUser:async()=>({data:{user},error:null}),onAuthStateChange:cb=>{authCallback=cb}},from(table){return{select(){return this},eq(){return this},order(){return this},maybeSingle:async()=>({data:tables[table][0],error:null}),limit:async()=>({data:tables[table],count:params.has('capped')?1001:tables[table].length,error:null})}}};
</script><script src="/admin-finance.js"></script>`;
const files=new Set(['/admin-finance.js','/src/domain/finance-report.mjs']);
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(fixture);}
 else if(files.has(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(fs.readFileSync(path.join(root,url.pathname.slice(1))));}
 else{res.statusCode=404;res.end();}
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base);
 await page.locator('#financeReportPanel').waitFor({state:'visible'});
 await page.getByRole('button',{name:'Actualiser le bilan'}).click();
 await page.getByText('Bilan chargé à',{exact:false}).waitFor();
 assert.match(await page.locator('#financeReportOutput').innerText(),/400\s000 FCFA/);
 assert.equal(await page.locator('#financeReportOutput img').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.locator('[name=from]').fill('2026-11-01');
 assert.equal(await page.locator('#financeReportOutput').innerText(),'');
 await page.getByRole('button',{name:'Actualiser le bilan'}).click();
 await page.getByText('Bilan chargé à',{exact:false}).waitFor();
 await page.evaluate(()=>window.signOutTest());
 assert.equal(await page.locator('#financeReportPanel').isVisible(),false);
 assert.equal(await page.locator('#financeReportOutput').innerText(),'');
 for(const query of ['?employee','?mfa','?staffPreview=1']){
  await page.goto(base+query);await page.waitForFunction(()=>document.getElementById('financeReportPanel')!==null);
  assert.equal(await page.locator('#financeReportPanel').isVisible(),false);
 }
 await page.goto(base+'?capped');await page.locator('#financeReportPanel').waitFor({state:'visible'});
 await page.getByRole('button',{name:'Actualiser le bilan'}).click();
 await page.getByText('Lecture incomplète',{exact:false}).waitFor();
 assert.equal(await page.locator('#financeReportOutput').innerText(),'');
 console.log('FIN-02A : tests navigateur isolés OK (mobile, accès, déconnexion, XSS, lecture incomplète).');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
