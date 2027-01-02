import {liveSlipFixture,checkLiveSlipRoute} from './live-slip-fixture.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {reviewedDateWindow,reviewedDay} from '../../sharp-service/reviewed-picks-contract.js';
const require=createRequire(process.env.EDGE_LAB_BROWSER_PACKAGE||import.meta.url);
const {chromium}=require('playwright');
const root=resolve('sharp-service');
const server=createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname;const path=resolve(root,'.'+(pathname==='/dashboard'?'/dashboard.html':pathname));if(!path.startsWith(root))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[extname(path)]||'text/plain');res.end(await readFile(path));}catch{res.writeHead(404);res.end('Not found');}});
await new Promise(r=>server.listen(8787,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.EDGE_LAB_CHROMIUM_EXECUTABLE?{executablePath:process.env.EDGE_LAB_CHROMIUM_EXECUTABLE}:{})});const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
const dashboardViews=[];
const now=new Date().toISOString(),future=new Date(Date.now()+3600000).toISOString(),expires=new Date(Date.now()+600000).toISOString();
// Isolate a dated public publication from synthetic API fixtures. A real
// snapshot must not add unrelated sports/roster requests to this regression.
let draftManifest={contract:'edge-reviewed-slips-v1',date:reviewedDay(now),publishedAt:now,slips:[]};
await page.route('**/reviewed-slips.json',route=>route.fulfill({json:draftManifest}));
const live={contract:'nba-reviewed-live-v1',generatedAt:now,decisions:[{contract:'nba-reviewed-live-v1',eventID:'fixture',playerID:'TEST_PLAYER',playerName:'Test Player',market:'points',side:'over',line:20.5,book:'test-book',odds:-110,oppositeOdds:-110,status:'PASS',productionEligible:false,productionWeight:0,reason:'Missing current opposite-side price.',reasons:['QUOTE_NOT_CURRENT'],issuedAt:now,forecastAt:now,startsAt:future,validUntil:expires,modelProbability:.6,marketProbability:.5,evidence:{projectedMinutes:30,availability:{status:'Available',sourceUrl:'https://example.test/report',publishedAt:now}}}]};
const matchupIdentity={contract:'edge-matchup-identity-v1',sport:'NBA',eventID:'fixture',playerID:'TEST_PLAYER',startsAt:future,teamId:'UTAH_JAZZ_NBA',opponentTeamId:'DENVER_NUGGETS_NBA',position:'C',source:'SportsGameOdds event roster'};
live.decisions[0].context={matchupIdentity};
const matchupDataset={contract:'edge-public-matchups-v1',sport:'NBA',status:'AVAILABLE',fetchedAt:now,expiresAt:new Date(Date.now()+1800000).toISOString(),rows:[{sport:'NBA',teamId:'DENVER_NUGGETS_NBA',teamName:'Denver Nuggets',position:'C',metric:'points',value:25.4,unit:'provider_average',unitLabel:'FantasyPros position average; denominator not stated',classification:'POSITION_ALLOWED',windowLabel:'Season',season:'Fixture season',sampleSize:18,sampleUnit:'games',rank:2,rankOutOf:30,rankDirection:'MOST_ALLOWED_FIRST',leagueAverage:22,sourceName:'FantasyPros fixture',sourceUrl:'https://www.fantasypros.com/daily-fantasy/nba/fanduel-defense-vs-position.php'}]};
live.decisions[0].modelHash='baseline';live.decisions.push({...live.decisions[0],modelHash:'minutes'});
const quotes={generatedAt:now,source:'Synthetic fixture',events:[{eventID:'fixture',startsAt:future,matchup:{away:{name:'Away'},home:{name:'Home'}},players:[{context:{features:{opponentDefensiveRating:{value:109,source:'Synthetic fixture',sampleCount:10,cutoff:now},defenseVsPosition:{value:18,source:'Synthetic fixture',sampleCount:20},expectedMinutes:{value:29,source:'Synthetic fixture',gameCount:10}}},prop:{playerID:'TEST_PLAYER',playerName:'Test Player',statID:'points',over:{books:{'test-book':{line:20.5,odds:-110,updatedAt:now}}},under:{books:{'test-book':{line:20.5,odds:-110,updatedAt:now}}}}}]}]};
quotes.events[0].players[0].context.matchupIdentity=matchupIdentity;
let matchupRequests=0;
await page.route('**/api/**',async route=>{
 const url=new URL(route.request().url());let data;
 // Live scores share the endpoint but must never enter the module request log.
 const scores=liveSlipFixture(url);
 if(scores)return route.fulfill({json:scores});
 if(url.pathname==='/api/matchups'){matchupRequests++;data=matchupDataset;}
 else if(url.searchParams.has('nbaLive'))data=live;
 else if(url.pathname==='/api/nbaprops')data=quotes;
 else if(url.pathname==='/api/nflmodel')data={generatedAt:now,productionEligible:false,markets:[{eventID:'nfl-fixture',startsAt:future,away:'Away',home:'Home',marketType:'total',side:'over',line:44.5,modelProbability:.56,marketFairProbability:.51,reason:'Research only.'}]};
 else if(url.pathname==='/api/nflprops')data={generatedAt:now,candidates:[]};
 else if(url.pathname==='/api/dashboard'&&url.searchParams.get('reviewedPicks')==='1'){
  // NBA/NFL journal mounts use the dashboard endpoint, but are not dashboard
  // module navigations and must not pollute the later request-order regression.
  const sport=url.searchParams.get('sport');
  data={contract:'edge-reviewed-picks-v1',sport,generatedAt:now,date:reviewedDay(now),dateWindow:reviewedDateWindow(sport,now),timezone:'America/Chicago',picks:[]};
 }else if(url.pathname==='/api/dashboard'&&(url.searchParams.get('nbaForecast')==='1'||url.searchParams.has('recentScores'))){data={status:'UNAVAILABLE'};}else if(url.pathname==='/api/dashboard'){
  const view=url.searchParams.get('view');dashboardViews.push(view);
  if(view==='calibration')await new Promise(r=>setTimeout(r,300));
  data={fetchedAt:now,summary:{grades:view==='results'?300:view==='calibration'?200:100},marketCard:{markets:[],summary:{}},games:[],system:{sourceHealth:{}},calibration:{}};
 }else data={};
 await route.fulfill({json:data});
});
try{
 await page.goto('http://127.0.0.1:8787/nba.html');
 await checkLiveSlipRoute(page);
 await page.locator("#model-diagnostics > summary").click();
 const liveBoard=page.locator('#nba-live-decisions');
 await liveBoard.getByRole('heading',{name:'Test Player',exact:true}).waitFor();
 assert.equal(await liveBoard.locator('[data-player-market]').count(),1);
 const filterOptions=liveBoard.locator('.board-filter-options');
 const filterToggle=liveBoard.getByRole('button',{name:'Filter player props',exact:true});
 assert.equal(await filterOptions.isVisible(),false);
 assert.equal(await liveBoard.getByRole('searchbox',{name:'Search NBA decisions'}).isVisible(),false);
 await filterToggle.click();assert.equal(await filterToggle.getAttribute('aria-expanded'),'true');
 assert.equal(await liveBoard.getByRole('searchbox',{name:'Search NBA decisions'}).isVisible(),true);
 const statusFilter=liveBoard.getByRole('combobox',{name:/^Status\b/});
 await statusFilter.selectOption('AVOID');
 assert.match(await filterOptions.locator('.filter-caption').innerText(),/1 active/);
 assert.equal(await liveBoard.locator('[data-player-market]').count(),1);
 await statusFilter.selectOption('');
 await filterToggle.click();assert.equal(await filterToggle.getAttribute('aria-expanded'),'false');
 const playerRow=liveBoard.locator('[data-player-market]').first();assert.equal(await playerRow.getAttribute('open'),null);
 await playerRow.locator(':scope > summary').focus();await page.keyboard.press('Enter');assert.equal(await playerRow.getAttribute('open'),'');
 const visibleMatchup=liveBoard.locator('.prop-selection > .matchup-evidence').first();
 await visibleMatchup.getByText('25.4',{exact:true}).waitFor();
 assert.equal(await visibleMatchup.isVisible(),true,'Matchup evidence is visible before opening research details');
 assert.match(await visibleMatchup.innerText(),/Points to C/);assert.match(await visibleMatchup.innerText(),/#2 of 30/);assert.match(await visibleMatchup.innerText(),/denominator not stated/);
 assert.equal(await liveBoard.locator('.matchup-evidence').count(),await liveBoard.locator('.prop-selection').count());
 assert.equal(matchupRequests,1,'All NBA cards share a single sport dataset request');
 const selectionDetails=liveBoard.locator('.prop-selection > details[data-live-detail]').first();
 await selectionDetails.locator(':scope > summary').click();
 const evaluation=selectionDetails.locator('[data-nba-evaluation]').first();
 await evaluation.locator(':scope > summary').click();
 const detail=evaluation.locator('.el-deep-dive').first();await detail.locator(':scope > summary').click();
 await page.waitForTimeout(1300);
 assert.equal(await playerRow.getAttribute('open'),'');assert.equal(await selectionDetails.getAttribute('open'),'');assert.equal(await evaluation.getAttribute('open'),'');
 assert.equal(await detail.getAttribute('open'),'');assert.match(await detail.innerText(),/30 projected minutes/);assert.match(await detail.innerText(),/Missing current opposite-side price/);
 await page.locator('.quote-observations > summary').click();
 assert.match(await page.locator('#props-status').innerText(),/Provider: Synthetic fixture/);assert.equal(await page.locator('#team-metrics').isVisible(),false);
 await page.screenshot({path:'../deep-dives-desktop.png',fullPage:true});
 await page.goto('http://127.0.0.1:8787/research.html');await page.getByRole('heading',{name:'Test Player'}).first().waitFor();
 assert.equal(await page.locator('#cards > .research-market').count(),1,'Over and Under share one compact market row');
 const researchMarket=page.locator('#cards > .research-market').first();
 assert.equal(await researchMarket.getAttribute('open'),null);
 await researchMarket.locator(':scope > summary').focus();await page.keyboard.press('Enter');
 assert.equal(await researchMarket.getAttribute('open'),'');
 await researchMarket.locator('.matchup-evidence').first().getByText('25.4',{exact:true}).waitFor();
 assert.equal(await researchMarket.locator('.matchup-evidence').count(),await researchMarket.locator('.quote-option').count(),'Every exact research quote carries evidence');
 const quoteResearch=researchMarket.locator('.target-research-details').first();await quoteResearch.locator(':scope > summary').click();
 await page.getByRole('button',{name:'Why isn’t this cleared?',exact:true}).first().click();
 const sources=page.locator('#detail-body .source-details');await sources.locator(':scope > summary').click();
 await sources.locator('.el-deep-dive > summary').click();assert.match(await sources.locator('.el-deep-dive').innerText(),/109 points allowed per 100/);
 await page.locator('#close-detail').click();await page.locator('#refresh').click();
 await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
 assert.equal(await researchMarket.getAttribute('open'),'','The player-market row remains expanded after refresh');
 assert.equal(await quoteResearch.getAttribute('open'),'','Exact-quote research stays expanded after refresh');
 await page.getByRole('button',{name:'Why isn’t this cleared?',exact:true}).first().click();
 assert.equal(await sources.getAttribute('open'),'');assert.equal(await sources.locator('.el-deep-dive').getAttribute('open'),'');
 // Exercise the game panel in the research dialog with synthetic data only.
 await page.route('https://a.espncdn.com/i/headshots/nba/players/full/987654321.png',route=>route.abort());
 await page.route('https://a.espncdn.com/i/headshots/nba/players/full/987654322.png',route=>route.fulfill({
  contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"/>'}));
 await page.evaluate(async()=>{
  const {appendGameInjuries}=await import('/game-injuries.js');
  const add=(p,t,v,c)=>{const el=document.createElement(t);if(v)el.textContent=v;if(c)el.className=c;p.append(el);return el;};
  appendGameInjuries(document.querySelector('#detail-body'),{players:[
   {name:'Long Test Player Jr.',team:'DEN',status:'Questionable',reason:'Left ankle sprain',portraitId:'987654321'},
   {name:'Test Player',team:'LAL',status:'Out',portraitId:'987654322'}
  ]},add);
 });
 const injuries=page.locator('#detail-body .game-injuries');
 await page.waitForFunction(()=>document.querySelector('.game-injuries li:first-child img')?.naturalWidth===44 &&
  !document.querySelector('.game-injuries li:last-child img'));
 assert.match(await injuries.innerText(),/Out[\s\S]*Questionable[\s\S]*Left ankle sprain/i);
 assert.equal(await injuries.locator('.injury-avatar').last().textContent(),'LT');
 for(const width of [320,375,390,440]){
  await page.setViewportSize({width,height:844});
  assert.ok(await injuries.evaluate(el=>[el,...el.querySelectorAll('li')].every(x=>x.scrollWidth<=x.clientWidth+1)));
 }
 await page.locator('#close-detail').click();
 for(const width of [320,390]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`No horizontal overflow at ${width}px`);}
 await page.screenshot({path:'../deep-dives-mobile.png',fullPage:true});
 await page.goto('http://127.0.0.1:8787/nfl.html');await page.locator("#model-diagnostics > summary").click();await page.locator('.el-deep-dive').first().waitFor();await page.locator('.el-deep-dive summary').first().focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.el-deep-dive').first().getAttribute('open'),'');
 await page.goto('http://127.0.0.1:8787/dashboard');await page.waitForTimeout(500);
 assert.equal(dashboardViews[0],'today');
 await page.goto("http://127.0.0.1:8787/dashboard#calibration");await page.waitForTimeout(50);await page.goto("http://127.0.0.1:8787/dashboard#results");
 await page.waitForFunction(()=>document.querySelector('#mGrades').textContent==='300'&&!document.querySelector('#refreshBtn').disabled);
 assert.equal(dashboardViews.at(-1),'results');assert.ok(dashboardViews.includes('calibration'));
 // Exercise published drafts separately from the legacy request-count fixture.
 // Fixed midday keeps the same-day fixture valid even when CI runs near midnight.
 const draftNow='2026-11-28T18:00:00Z',draftFuture='2026-11-28T19:00:00Z';
 await page.addInitScript(epoch=>{Date.now=()=>epoch;},Date.parse(draftNow));
 matchupDataset.fetchedAt=draftNow;matchupDataset.expiresAt='2026-11-28T18:30:00Z';
 const draftIdentity={...matchupIdentity,startsAt:draftFuture};
 const draftLeg={sport:'NBA',eventID:'fixture',startsAt:draftFuture,playerID:'TEST_PLAYER',playerName:'Test Player',marketType:'points',marketScope:'FULL_GAME',side:'OVER',line:20.5,book:'draftkings',odds:-103,quoteUpdatedAt:'2026-11-28T17:54:00Z',away:'Utah Jazz',home:'Denver Nuggets',explanationBinding:draftIdentity,reviewNote:'Synthetic manual review with verified opponent identity.',journalId:'101'};
 const secondLeg={...draftLeg,eventID:'second-fixture',playerID:'SECOND_PLAYER',playerName:'Second Player',line:31.5,odds:-116,explanationBinding:{...draftIdentity,eventID:'second-fixture',playerID:'SECOND_PLAYER'},journalId:'102'};
 const manualDraft={id:'synthetic-props',title:'Synthetic prop draft',status:'DRAFT',book:'draftkings',platformType:'sportsbook',reviewedAt:draftNow,note:'Shared first leg with the PrizePicks alternative; treat the drafts as alternatives.',legs:[draftLeg,secondLeg],sources:[]};
 draftManifest={...draftManifest,date:reviewedDay(draftNow),publishedAt:draftNow,slips:[manualDraft,{...manualDraft,id:'synthetic-prizepicks',title:'Synthetic PrizePicks alternative',book:'prizepicks',platformType:'dfs',legs:manualDraft.legs.map(leg=>({...leg,book:'prizepicks',odds:null}))}]};
 await page.setViewportSize({width:390,height:844});await page.goto('http://127.0.0.1:8787/nba.html#reviewed-slips');
 const draftBoard=page.locator('#reviewed-slips');await draftBoard.getByRole('heading',{name:'Synthetic prop draft',exact:true}).waitFor();
 assert.equal(await draftBoard.locator('[data-reviewed-slip]').count(),2);assert.equal(await draftBoard.locator('.matchup-evidence').count(),4);
 assert.match(await draftBoard.innerText(),/Recorded-price estimate: \+267/);assert.match(await draftBoard.innerText(),/over 5 minutes old/);
 const ppDraft=draftBoard.locator('[data-reviewed-slip="synthetic-prizepicks"]');assert.match(await ppDraft.innerText(),/Payout: check PrizePicks entry screen/);assert.doesNotMatch(await ppDraft.innerText(),/Recorded -|decimal|[0-9]+x payout/);
 const draftDetails=draftBoard.locator('[data-slip-details]').first();await draftDetails.locator(':scope > summary').click();await draftDetails.getByText('25.4',{exact:true}).waitFor();
 assert.match(await draftDetails.innerText(),/Synthetic manual review/);assert.match(await draftDetails.innerText(),/Points to C/);
 await draftBoard.getByRole('button',{name:'Refresh drafts',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.reviewed-slips-refresh').getAttribute('aria-busy')==='false');assert.equal(await draftDetails.getAttribute('open'),'');
 for(const width of [320,390]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Drafts have no horizontal overflow at ${width}px`);}
 await page.evaluate(async()=>{
  await import('/play-stake.js');
  const holder=document.createElement('div');holder.id='stake-test';
  for(const delta of [60000,60000,-1000]){
   const el=document.createElement('play-stake');
   el.setAttribute('start',new Date(Date.now()+delta).toISOString());
   el.setAttribute('expires',String(Date.now()+60000));holder.append(el);
  }
  document.body.append(holder);
 });
 const units=page.locator('#stake-test play-stake');
 assert.equal(await units.last().textContent(),'');
 await units.first().getByRole('button').click();
 const editor=page.getByRole('dialog',{name:'Set your unit'});
 await editor.locator('input').fill('2.50');
 await editor.getByRole('button',{name:'Save'}).click();
 assert.match(await units.nth(1).textContent(),/\$2\.50/);
 await units.first().getByRole('button').click();
 await editor.locator('input').fill('0');
 await editor.getByRole('button',{name:'Save'}).click();
 assert.match(await units.first().textContent(),/\$0\.00/);
 assert.equal(await units.last().textContent(),'');
 assert.deepEqual(errors,[]);console.log('PASS: NBA grouped decisions and nested disclosures, quote evidence, research modal refresh, 320/390px overflow, NFL keyboard disclosure, dashboard modules, manual draft prices, DFS payout labels and per-leg matchup evidence; zero page errors. Synthetic data only.');
}finally{await browser.close();server.close();}
