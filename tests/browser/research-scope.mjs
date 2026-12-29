import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(fileURLToPath(new URL('../../sharp-service/',import.meta.url)));
const server=createServer(async(req,res)=>{try{const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!path.startsWith(root+sep))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[extname(path)]||'text/plain');res.end(await readFile(path));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const baseUrl=`http://127.0.0.1:${server.address().port}`;
async function verifyFixtureAssets(){
 for(const [path,type,pattern] of [['/research.html','text/html',/id="scope-form"/],['/research.js','text/javascript',/configureScopeControls/],['/research-scope.js','text/javascript',/RESEARCH_PROP_MARKETS/]]){
  const response=await fetch(baseUrl+path);assert.equal(response.status,200,`Fixture must serve ${path}`);assert.match(response.headers.get('content-type')||'',new RegExp(type));assert.match(await response.text(),pattern);
 }
}
let browser,page;const errors=[],requests=[];
try{
 await verifyFixtureAssets();
 browser=await chromium.launch({headless:true,...(process.env.EDGE_LAB_CHROMIUM_EXECUTABLE?{executablePath:process.env.EDGE_LAB_CHROMIUM_EXECUTABLE}:{})});
 page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(4000);page.on('pageerror',e=>errors.push(e.message));
 const stamp=new Date().toISOString(),startsAt=new Date(Date.now()+3600000).toISOString();
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());requests.push(url);
  if(url.pathname==='/api/matchups')return route.fulfill({json:{status:'UNAVAILABLE',teams:[]}});
  if(url.pathname==='/api/dashboard'&&url.searchParams.has('recentScores')){
   const league=url.searchParams.get('recentScores');
   const games=[{id:'next',home:'H',away:'A',homeName:'Home',awayName:'Away',time:Date.parse(startsAt)},
    ...Array.from({length:10},(_,i)=>({id:String(i),time:Date.parse(stamp)-(i+1)*86400000,
      home:i%2?'H':'X',away:i%2?'Y':'A',game:[110,113],'1h':[51,48]}))];
   return route.fulfill({json:{league,generatedAt:stamp,games,productionEligible:false}});
  }
  if(url.pathname==='/api/dashboard')return route.fulfill({json:{reviewedPicks:[],status:'UNAVAILABLE'}});
  const period=url.searchParams.get('period')||'game',alt=url.searchParams.get('includeAltLines')==='true';
  const market=url.searchParams.get('markets')?.split(',')[0]||(url.pathname==='/api/nflprops'?'rushing_yards':'points');
  const quote=(line=2.5)=>({odds:-110,line,available:true,updatedAt:stamp});
  const base={eventID:'scope-game',league:'NBA',startsAt,status:{},matchup:{home:{id:'HOME_NBA',name:'Home'},away:{id:'AWAY_NBA',name:'Away'}}};
  if(url.pathname==='/api/board'){
   const node=side=>({oddID:`points-all-${period}-ou-${side}`,books:{draftkings:{...quote(220.5),...(alt?{altLines:[quote(222.5)]}:{})}}});
   const league=url.searchParams.get('leagues');
   const events=['alpha','beta'].map(eventID=>({...base,eventID,league,markets:{total:{over:node('over'),under:node('under')}}}));
   return route.fulfill({json:{source:'SportsGameOdds',fetchedAt:stamp,providerObservations:[{league,provider:'SportsGameOdds',fetchedAt:stamp}],events}});
  }
  const player=lineType=>({prop:{playerID:'TEST_PLAYER_1_NBA',playerName:'Test Player',statID:market,periodID:period,lineType,over:{books:{draftkings:quote(lineType==='ALTERNATE'?3.5:2.5)}},under:{books:{draftkings:quote(lineType==='ALTERNATE'?3.5:2.5)}}},context:{features:{recentPlayerAverage:{value:25,gameCount:5},expectedMinutes:{value:30,gameCount:10}},baselineProjection:26},propReadiness:{contract:'nba-prop-readiness-v1',evidenceCheckedAt:stamp,summary:'Official report: QUESTIONABLE. Starting lineup is expected only; participation is not confirmed.',availability:{status:'QUESTIONABLE',sourceName:'NBA official injury report',sourceUrl:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_fixture.pdf',publishedAt:stamp,retrievedAt:stamp,reason:'Fixture availability evidence.'},lineup:{status:'EXPECTED_STARTER',sourceName:'Fixture expected lineup',sourceUrl:'https://www.nba.com/players',retrievedAt:stamp,reason:'Expected starters are not confirmed starters.'}}});
  return route.fulfill({json:{contract:url.pathname==='/api/nflprops'?'nfl-multibook-research-v1':'nba-multibook-research-v1',source:'SportsGameOdds',generatedAt:stamp,candidates:[],bookCoverage:{configured:['draftkings']},events:[{...base,players:[player('MAIN'),...(alt?[player('ALTERNATE')]:[])]}]}});
 });
 const initialResponse=await page.goto(baseUrl+'/research.html');assert.equal(initialResponse.status(),200);
 await page.locator('#cards > .research-market').first().waitFor();
 assert.equal(await page.locator('#scope-form').isVisible(),true,'Collection scope is visible before opening filters');
 assert.equal(await page.locator('#scope-market option[value="threePointersMade"]').count(),1);
 assert.equal(await page.locator('#scope-market option[value="points+rebounds+assists"]').count(),1);
 await page.locator('#scope-period').selectOption('1h');await page.locator('#scope-lines').selectOption('all');await page.locator('#scope-market').selectOption('threePointersMade');
 await page.locator('#apply-scope').click();await page.locator('.player-row-market').filter({hasText:/Made threes.*First half/}).waitFor();
 let request=requests.filter(u=>u.pathname==='/api/nbaprops').at(-1);
 assert.equal(request.searchParams.get('period'),'1h');assert.equal(request.searchParams.get('includeAltLines'),'true');assert.equal(request.searchParams.get('markets'),'threePointersMade');
 const marketGroup=page.locator('#cards > .research-market').first();await marketGroup.locator(':scope > summary').click();
 assert.match(await marketGroup.innerText(),/First half · Main line/);
 await marketGroup.locator('.more-quotes > summary').click();assert.match(await marketGroup.innerText(),/First half · Alternate line/);
 const details=marketGroup.locator('.target-research-details').first();await details.locator(':scope > summary').click();await details.getByRole('button',{name:'Why isn’t this cleared?'}).click();
 assert.match(await page.locator('#detail-body').innerText(),/Last evidence check:/);
 assert.match(await page.locator('#detail-body').innerText(),/QUESTIONABLE/);assert.match(await page.locator('#detail-body').innerText(),/EXPECTED STARTER/);
 assert.match(await page.locator('#detail-body').innerText(),/Full-game historical context/);assert.doesNotMatch(await page.locator('#detail-body').innerText(),/History-based estimate/);
 assert.equal(await page.locator('#detail-body a[href^="https://ak-static.cms.nba.com/"]').count(),1);
 await page.locator('#close-detail').click();
 await page.locator('#scope-market').selectOption('points+rebounds+assists');await page.locator('#apply-scope').click();await page.locator('.player-row-market').filter({hasText:/Points \+ rebounds \+ assists/}).waitFor();
 request=requests.filter(u=>u.pathname==='/api/nbaprops').at(-1);assert.equal(request.searchParams.get('markets'),'points+rebounds+assists','Plus signs survive URL encoding');
 const nflStart=requests.length;await page.locator('[data-sport="NFL"]').click();await page.locator('#cards > .research-market').first().waitFor();
 assert.ok(requests.slice(nflStart).some(u=>u.pathname==='/api/nflprops'&&u.searchParams.get('period')==='1h'));
 assert.ok(!requests.slice(nflStart).some(u=>u.searchParams.get('view')==='estimates'),'Full-game model is not requested for first-half alternatives');
 await page.locator('[data-kind="games"]').click();await page.locator('#cards > .fixture-card > .research-market').first().waitFor();
 request=requests.filter(u=>u.pathname==='/api/board').at(-1);assert.equal(request.searchParams.get('period'),'1h');assert.equal(request.searchParams.get('includeAltLines'),'true');
 await page.locator('#cards .market-meta').filter({hasText:/Model .*No-vig market .*Edge .*Recent results/}).first().waitFor();
 assert.match(await page.locator('#metric-coverage').innerText(),/2 of 2 markets with model and edge/);
 await page.locator('#other-league > details > summary').click();await page.locator('#league-code').fill('EPL');await page.locator('#league-form button').click();await page.locator('#research-board').filter({hasText:'EPL Game Markets'}).waitFor();
 // isDisabled() follows the wrapping label to its enabled select in
 // Playwright. Check this option's native state, then prove keyboard input
 // cannot select the unsupported half while the full-game control stays usable.
 assert.equal(await page.locator('#scope-period option[value="1h"]').evaluate(option=>option.disabled),true);
 await page.locator('#scope-period').focus();await page.locator('#scope-period').press('End');
 assert.equal(await page.locator('#scope-period').inputValue(),'game');
 await page.locator('#cards > .fixture-card > .research-market').first().waitFor();
 for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Scope controls fit ${width}px`);}
 // A long game name must not force WebKit's select track beyond the viewport.
 await page.locator('#research-filter-toggle').click();
 await page.locator('#game option').last().evaluate(o=>{o.textContent='Oklahoma City Thunder at Minnesota Timberwolves';o.selected=true;});
 for(const width of [320,375,390,430]){
  await page.setViewportSize({width,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Game filter fits '+width+'px');
 }
 await page.locator('#game').selectOption('');
 await page.locator('#research-filter-toggle').click();
 for(const league of ['MLB','NHL']){
  await page.locator('[data-sport="'+league+'"]').click();
  await page.locator('#cards .market-meta').filter({hasText:/Model .*No-vig market .*Edge .*Recent results/}).first().waitFor();
  assert.match(await page.locator('#metric-coverage').innerText(),/2 of 2 markets with model and edge/);
 }
 await page.locator('[data-sport="NFL"]').click();
 await page.locator('.fixture-card').first().waitFor();
 for(const card of await page.locator('.fixture-card').all()){
  await card.locator('.player-row-summary').first().click();
  await card.getByRole('button',{name:'Add to builder'}).first().click();
  await card.getByText('Added to builder',{exact:true}).waitFor();
 }
 await page.locator('.edge-view-nav').getByText('Slips').click();
 await page.locator('.slip-tabs a[href="#builder"]').click();
 await page.locator("#legs article").first().waitFor();
 assert.equal(await page.locator('#legs article').count(),2);
 assert.equal(await page.locator('.edge-view-nav a').first().getAttribute('href'),'/nfl.html');
 await page.locator('#save-slip').click();
 await page.locator('#saved-list > details > summary').waitFor();
 await page.reload();await page.locator('#saved-list > details > summary').waitFor();
 await page.locator('#saved-list > details > summary').click();
 const reasons=page.locator('#saved-list .leg-why');
 assert.equal(await reasons.count(),2);
 await reasons.first().locator('summary').click();
 assert.match(await reasons.first().innerText(),/At save time/);
 await page.locator('.slip-tabs a[href="#graded"]').click();
 await page.locator('.result-tile').first().waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 // Availability and workload must update independently of the price refresh.
 await page.unroute('**/api/**');
 const fixed='2026-12-25T18:00:00.000Z';
 await page.clock.install({time:new Date(fixed)});
 let calls=0,reads=0;
 await page.route('**/api/**',async route=>{
 if(route.request().url().includes('providerstatus')){reads++;
 return route.fulfill({json:{sport:'NBA',asOf:Date.parse(fixed),rows:[{player:'Test Player',team:'Home',athlete:'12',reportedAt:Date.parse(fixed)+reads-10,status:reads===1?'Out':'Active',note:'Player will play 15 minutes tonight.'}]}});}
 if(!route.request().url().includes('/api/nbaprops'))return route.fulfill({json:{}});
 calls++;
 const quote={line:2.5,odds:-110,available:true,updatedAt:fixed};
 const player={prop:{playerID:'TEST_PLAYER_1_NBA',playerName:'Test Player',statID:'points',periodID:'game',lineType:'MAIN',over:{books:{draftkings:quote}},under:{books:{draftkings:quote}}},historyMatch:{source:'ESPN_GAME_LOG',team:'Home',athlete:'12',minutesPlayed:Array(6).fill(30),asOf:Date.parse(fixed)},playerSample:[1,2,3,4,5,6]};
 return route.fulfill({json:{contract:'nba-multibook-research-v1',source:'SharpAPI',partialCoverage:true,generatedAt:fixed,events:[{eventID:'a',league:'NBA',startsAt:'2026-12-25T20:00:00.000Z',matchup:{home:{name:'Home'},away:{name:'Away'}},players:[player]}]}});
 });
 await page.goto(baseUrl+'/research.html?kind=props&sport=NBA');
 await page.getByText(/ESPN · Out/).first().waitFor();
 assert.doesNotMatch(await page.locator('#cards').innerText(),/Model [0-9]/);
 await page.clock.fastForward(46000);
 await page.getByText(/Return scenario · 15 min/).first().waitFor();
 assert.match(await page.locator('#cards').innerText(),/Model 25.0% · No-vig market 50.0% · Edge -25.0 pp/);
 assert.equal(calls,1);assert.equal(reads,2);assert.deepEqual(errors,[]);
 assert.deepEqual(errors,[]);console.log('PASS: visible scope selectors, native 1h/alternate/threes/combo requests, source-backed readiness, no first-half/full-game model mixing, mobile widths. Synthetic quotes only.');
}catch(error){
 console.error('Research scope failure context',JSON.stringify({pageErrors:errors,requests:requests.map(url=>url.pathname+url.search),...(page?await page.evaluate(()=>({status:document.querySelector('#status')?.textContent??null,cards:document.querySelectorAll('#cards > .research-market').length,period:document.querySelector('#scope-period')?.value,firstHalfDisabled:document.querySelector('#scope-period option[value="1h"]')?.disabled})).catch(()=>({pageUnavailable:true})):{} )}));
 throw error;
}finally{await browser?.close();await new Promise(r=>server.close(r));}
