import {webkit,devices} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const production=process.env.CHECK_DEPLOYED==='1';
const origin=production?'https://sports-analytics-prediction-system-tau.vercel.app':'http://localhost:8793';
const browser=await webkit.launch();
try{
 const page=await browser.newPage({...devices['iPhone 13'],timezoneId:'America/Chicago'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const load=p=>readFile('sharp-service/'+p,'utf8');
 const html=await load('admin.html');
 // Keep the signed-in HTML shell local when the runner lacks an admin session.
 // No credentials or authentication headers are copied into CI.
 const shell=html.replace('<script type="module" src="/nba-manual-view.js"></script>','');
 const headers={'content-type':'text/html'};
 const url=origin+'/tracker-test';
 await page.route(url,r=>r.fulfill({headers,body:shell}));
 const panel=page.locator('#nfl-comparison');
 const row={week:17,gameId:'2026_17_BAL_CIN',team:'CIN',id:'1',playerName:'Example RB',market:'rushing_yards',recordedAt:new Date().toISOString(),gradedAt:new Date().toISOString(),current:5,challenger:2,actual:0,status:'GRADED'};
 let requests=0;
 if(!production){
  await page.route(origin+'/**',async r=>{
   const path=new URL(r.request().url()).pathname.slice(1);
   if(path==='tracker-test')return r.fulfill({headers,body:shell});
   if(!/^[a-z0-9.-]+\.(css|js)$/.test(path))return r.abort();
   return r.fulfill({body:await load(path),contentType:path.endsWith('.css')?'text/css':'application/javascript'});
  });
  await page.route('https://raw.githubusercontent.com/**',r=>{
   requests++;
   if(requests===2)return r.fulfill({status:503,body:''});
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{season:2026,updatedAt:new Date().toISOString(),rows:[row,{...row,id:'2',status:'NO STAT'},{...row,id:'3',status:'PENDING'},{...row,id:'4',version:'rushing-v2',actual:8}]}});
  });
 }else{
  const lock=await page.request.get(origin+'/admin.html');
  assert.equal(lock.status(),401);
  console.log('Anonymous admin access denied');
 }
 // Exercise the NBA controls in WebKit without reading private production data.
 const {report}=await import('../../sharp-service/lib/nba-pair-model.js');
 const {freezeBuyShadow}=await import('../../sharp-service/lib/nba-buy-shadow.js');
 const captured=new Date(Date.now()-86400000).toISOString(),tip=new Date(Date.now()-3600000).toISOString();
 const fixture=report(['PTS','AST','REB','3PT'].flatMap(market=>['MAIN','ALTERNATE'].flatMap(type=>
  ['OVER','UNDER'].map((v3Side,i)=>{
   const forecast={game:'1',athlete:String(i),type,market,line:1.5,book:'draftkings',team:'3',start:tip,espnTip:tip,
    v3Side,v3:i?.3:.7,baseline:i?.25:.75,adjusted:.5,blended:.5,fair:.5,flags:[],over:-110,under:-110};
   return {forecast:{...forecast,buyShadow:freezeBuyShadow(forecast,null,Date.parse(captured))},grade:{status:'FINAL',win:true},captured};
  }))));
 await page.route(origin+'/api/nbaprops?view=nba-comparison',r=>r.fulfill({json:fixture}));
 await page.goto(url+'#nfl-comparison');
 await page.locator('#pc-data').waitFor({timeout:25000});
 console.log('Sync',await page.locator('#pc-sync').innerText(),'counts',await page.locator('#pc-counts').innerText());
 assert.equal(await page.locator('#pc-markets article').count(),5);
 assert.ok(await page.locator('#pc-players article').count()>0);
 const width=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
 assert.deepEqual(width,[390,390]);
 const overflow=()=>panel.evaluate(e=>[e,...e.querySelectorAll('article,.pc-line,button')].some(n=>n.scrollWidth>n.clientWidth+1));
 assert.equal(await overflow(),false);
 if(!production){
  const card=await page.locator('#pc-markets article').nth(2).innerText();
  for(const s of ['1 graded of 3','5.00','2.00'])assert.ok(card.includes(s));
  await page.locator('#pc-market').selectOption('rushing-v2');
  const v2=await page.locator('#pc-markets').innerText();
  for(const s of ['Rushing yards · V2','1 graded of 1','-6.00','below actual yards in 1 of 1','Current bias -3.00'])assert.ok(v2.includes(s),v2);
  assert.equal(await page.locator('#pc-players article').count(),1);
  await page.locator('#pc-market').selectOption('rushing_yards');
  await page.locator('#pc-status').selectOption('GRADED');
  assert.equal(await page.locator('#pc-players article').count(),1);
  await page.locator('#pc-refresh').tap();
  await page.getByText(/Sync failed/).waitFor();
  assert.equal(await page.locator('#pc-players article').count(),1);
  await page.setViewportSize({width:320,height:700});
  assert.equal(await overflow(),false);
 }else{
  await page.locator('#pc-market').selectOption('rushing-v2');
  assert.match(await page.locator('#pc-markets').innerText(),/Rushing yards · V2/);
  assert.equal(await overflow(),false);
  await page.locator('#pc-market').selectOption('');
  await page.locator('#pc-more').tap();
  assert.equal(await page.locator('#pc-players article').count(),20);
  await page.locator('#pc-week').selectOption('17');
  await page.locator('#pc-search').fill('CIN');
 }
 await page.locator('#pc-market').selectOption('rushing_yards');
 assert.equal(await page.locator('#pc-markets article').count(),1);
 assert.ok(await page.locator('#pc-players article').count()>0);
 assert.equal(await overflow(),false);
 const synced=page.waitForResponse(r=>r.url().endsWith('/comparison.json')&&r.ok());
 await page.locator('#pc-refresh').tap();
 await synced;
 await page.getByText(/^Synced/).waitFor();
 const nba=page.locator('#nba-comparison');
 const v3=nba.locator('article').first();
 await v3.waitFor({timeout:10000});
 for(const stat of ['3PT','AST','REB','PTS']){
  await nba.locator('#nba-split').selectOption(stat);
  await nba.locator('#nba-type').selectOption(stat==='REB'?'ALTERNATE':'MAIN');
  await nba.locator('#nba-side').selectOption('OVER');
  assert.match(await v3.innerText(),/OVER · 1W 0L/);
  assert.doesNotMatch(await v3.innerText(),/UNDER/);
  await nba.locator('#nba-side').selectOption('UNDER');
  assert.match(await v3.innerText(),/UNDER · 0W 1L/);
  assert.equal(await nba.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
 }
 console.log('NBA V3 iPhone 13 side filters passed with graded fixture');
 if(!production){
  await nba.locator('#nba-split').selectOption('AST');
  await nba.locator('#nba-type').selectOption('MAIN');
  await nba.locator('#nba-side').selectOption('both');
  await nba.locator('#buy-shadow-panel summary').tap();
  const shadow=nba.locator('#buy-shadow-results');
  assert.match(await shadow.innerText(),/2 captured/);
  assert.match(await shadow.innerText(),/Weighted · EV 3%/);
  assert.match(await shadow.innerText(),/CLV unavailable/);
  await nba.locator('#buy-shadow-cohort').selectOption('replay');
  assert.match(await shadow.innerText(),/Waiting for qualifying historical forecasts/);
  for(const width of [320,390]){
   await page.setViewportSize({width,height:700});
   assert.equal(await nba.evaluate(el=>[el,...el.querySelectorAll('#buy-shadow-panel,#buy-shadow-panel label,#buy-shadow-panel select,#buy-shadow-results')].some(n=>n.scrollWidth>n.clientWidth+1)),false,`Weighted research overflow at ${width}px`);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  }
 }
 assert.deepEqual(errors,[]);
 console.log('PASS WebKit',width,production?'deployed assets and live ledger':'local graded fixture and retry');
}finally{await browser.close();}
