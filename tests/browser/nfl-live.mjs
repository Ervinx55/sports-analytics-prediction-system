// Explicit live smoke test for a deployed release. One page load, one detail tap.
// Do not run with the fixture suite or on a schedule.
import {webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
const browser=await webkit.launch();
try{
 const page=await browser.newPage({...devices['iPhone 13'],timezoneId:'America/Chicago'});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.name));
 const feeds=[],checks=[];
 page.on('response',response=>{
  const url=new URL(response.url());
  if(!['/api/nflprops','/api/board'].includes(url.pathname)||url.searchParams.get('view')!=='research')return;
  feeds.push((async()=>{
   const body=await response.json();
   if(url.pathname==='/api/nflprops'&&body.source==='SharpAPI')checks.push(Boolean(body.validation&&body.validation.retained===body.candidates?.length&&body.candidates.every(c=>c.productionEligible===false&&c.productionWeight===0&&c.rawIndependentProbability>0&&c.rawIndependentProbability<1)));
   console.log('Feed',url.pathname,response.status(),JSON.stringify({
    expanded:body.coverage?.expanded,teams:body.events?.map(e=>e.matchup?.home?.name),failures:body.providerFailures?.map(f=>[f.provider,f.status,/subscription|upgrade|plan|tier/i.test(f.error)?'PLAN':/quota|objects|monthly|usage|limit/i.test(f.error)?'QUOTA':/billing|payment/i.test(f.error)?'BILLING':/invalid|key|token/i.test(f.error)?'CREDENTIAL':/missing/i.test(f.error)?'missing':/probe/i.test(f.error)?'probe':/circuit/i.test(f.error)?'circuit':/budget/i.test(f.error)?'budget':'other']),truncated:body.coverage?.providerTruncated,matched:body.events?.flatMap(e=>e.players||[]).filter(p=>p.rosterLabel).length,reports:body.events?.flatMap(e=>e.players||[]).filter(p=>p.reportStatus).length,validation:body.validation,provider:body.source,events:body.events?.length,estimates:body.candidates?.length,
    coverage:body.backupCoverage?.stage,rejectedBatchSize:body.backupCoverage?.received,
    limits:body.providerFailures?.map(f=>f.status),unavailable:body.unavailableLeagues?.length
   }));
  })().catch(()=>console.log('Unreadable feed',url.pathname,response.status())));
 });
 await page.goto('https://sports-analytics-prediction-system-tau.vercel.app/nfl.html',{waitUntil:'domcontentloaded'});
 const preview=page.locator('.edge-preview');
 await preview.locator('h3').waitFor({timeout:72000});
 await page.waitForFunction(()=>!document.querySelector('.edge-preview')?.innerText.includes('Checking '),null,{timeout:70000});
 await Promise.all(feeds);
 const cards=preview.locator('.board-edge');
 await cards.first().waitFor({timeout:65000}).catch(()=>{});
 const count=await cards.count();
 const width=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
 console.log('Board width',width,'ranked cards',count);
 console.log('Coverage',await preview.locator(':scope > small').innerText());
 assert.equal(width[0],390);
 assert.ok(width[1]<=width[0]);
 assert.ok(count>0,'No live research cards');
 for(const card of await cards.all()){
  console.log('Card',JSON.stringify((await card.innerText()).split('\n').slice(0,6)));
  for(const selector of ['.play-why','.play-risk','.play-metrics']){
   const line=card.locator(selector);
   assert.ok(await line.isVisible());
   assert.ok(await line.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.textContent.length>12));
  }
  assert.match(await card.locator('.play-metrics').innerText(),/Model .*%.*market .*%.*Edge .*pp/);
 }
 const prop=cards.filter({hasText:'Player prop'}).first();
 const link=new URL(await prop.getAttribute('href'),'https://sports-analytics-prediction-system-tau.vercel.app');
 assert.equal(link.pathname,'/research.html');
 await prop.tap();
 const dialog=page.locator('dialog[open]');
 await dialog.waitFor({timeout:70000});
 assert.equal(new URL(page.url()).searchParams.get('quote'),link.searchParams.get('quote'));
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 const text=await dialog.innerText();
 console.log('Detail',JSON.stringify(text.slice(0,380)));
 assert.match(text,/Why this estimate/);
 assert.match(text,/Main risk/);
 assert.deepEqual(errors,[]);assert.ok(checks.length&&checks.every(Boolean),'Expected screened backup feed');
 console.log('PASS iPhone 13 WebKit production Board and exact prop detail');
}finally{await browser.close();}