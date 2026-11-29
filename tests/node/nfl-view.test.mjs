import {teamScoringHtml} from '../../sharp-service/team-scoring-view.js';
import {deepDiveHtml} from '../../sharp-service/deep-dive.js';
import {decisionPresentation,decisionTime} from '../../sharp-service/decision-display.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelRows,injurySourceSummary,injuryReportHtml } from '../../sharp-service/nfl-view.js';
import {buildMatchupEvidence} from '../../sharp-service/matchup-evidence.js';
const matchupEvidenceHtml=()=>'<section class="test-matchup-panel">Opponent matchup</section>';
const hydrateMatchupEvidence=()=>{};
test('NFL view distinguishes independent props from market-only shadow probabilities and never promotes plays',()=>{
 const now=Date.parse('2026-09-28T12:00Z');
 const row={eventID:'one',startsAt:'2026-09-28T23:00Z',playerName:'Receiver',statID:'receiving_yards',side:'over',line:55.5,rawIndependentProbability:.64,shadowModelProbability:.5,marketFairProbability:.5,shadowStatus:'PLAY',status:'PLAY'};
 const [actual]=modelRows({candidates:[row],generatedAt:'2026-09-28T11:59Z'},'props',now);
 assert.equal(actual.model,.64);assert.equal(actual.market,.5);assert.equal(actual.status,'SHADOW');assert.equal(actual.stale,false);
 assert.equal(modelRows({candidates:[{...row,startsAt:'2026-09-27T23:00Z'}]},'props',now).length,0);
 assert.equal(modelRows({candidates:[{...row,rawIndependentProbability:null}]},'props',now)[0].model,null);
 assert.equal(modelRows({candidates:[row],generatedAt:'2026-09-27T12:00Z'},'props',now)[0].stale,true);
});
test('NFL view preserves exact lines and missing probabilities',()=>{
 const rows=modelRows({markets:[{startsAt:'2026-09-28T23:00Z',line:0,label:'Home +0',modelProbability:.54,marketFairProbability:null,probabilitySource:'market_blend',independentContributionWeight:.1}]},'teams',Date.parse('2026-09-28T12:00Z'));
 assert.equal(rows[0].line,0);assert.equal(rows[0].model,.54);assert.equal(rows[0].market,null);
});

test('market-only and unknown team probabilities cannot appear as an independent model forecast',()=>{
 const row={startsAt:'2026-09-28T23:00Z',marketType:'moneyline',modelProbability:.75,marketFairProbability:.75};
 const data={generatedAt:'2026-09-28T11:59Z',markets:[
  {...row,probabilitySource:'market_only',independentContributionWeight:0},
  {...row},
  {...row,probabilitySource:'market_blend',independentContributionWeight:0},
  {...row,probabilitySource:'market_blend',independentContributionWeight:.125,modelProbability:.73}
 ]};
 const rows=modelRows(data,'teams',Date.parse('2026-09-28T12:00Z'));
 assert.deepEqual(rows.map(r=>r.model),[null,null,null,.73]);
 assert.equal(rows[0].market,.75);
 assert.match(rows[0].probabilityNote,/market prices only/i);
 assert.match(rows[1].probabilityNote,/source.*unverified/i);
 assert.equal(rows[3].probabilityLabel,'Market + model blend');
 assert.match(rows[3].probabilityNote,/12.5%/);
});

test('unavailable future NFL forecasts keep their reason visible without a model percentage',()=>{
 const data={generatedAt:'2026-09-28T11:59Z',events:[
  {eventID:'blocked',startsAt:'2026-09-28T23:00Z',available:false,matchup:{away:{name:'Away'},home:{name:'Home'}},reason:'Quarterback sources disagree.',forecastReadiness:{available:false,reasons:['QB_SOURCE_CONFLICT']}},
  {eventID:'past',startsAt:'2026-09-27T23:00Z',available:false,reason:'Past game.'}
 ]};
 const rows=modelRows(data,'teams',Date.parse('2026-09-28T12:00Z'));
 assert.equal(rows.length,1);
 assert.equal(rows[0].forecastBlocked,true);
 assert.equal(rows[0].model,null);
 assert.equal(rows[0].away,'Away');
 assert.equal(rows[0].reason,'Quarterback sources disagree.');
 assert.deepEqual(modelRows(data,'props',Date.parse('2026-09-28T12:00Z')),[]);
});

test('future response timestamps are not accepted as fresh forecasts',()=>{
 const [row]=modelRows({generatedAt:'2026-09-29T12:00Z',markets:[{startsAt:'2026-09-30T23:00Z'}]},'teams',Date.parse('2026-09-28T12:00Z'));
 assert.equal(row.stale,true);
});
import {marketLabel} from '../../sharp-service/nfl-view.js';
test('NFL cards identify exact spread and total thresholds including zero',()=>{
 assert.equal(marketLabel({marketType:'spread',label:'Home',line:0},'teams'),'spread · Home · 0');
 assert.equal(marketLabel({marketType:'total',label:'Over',line:44.5},'teams'),'total · Over · 44.5');
 assert.equal(marketLabel({marketType:'moneyline',label:'Home',line:null},'teams'),'moneyline · Home');
});
import vm from 'node:vm';
import fs from 'node:fs';
test('failed refresh cannot restore old cards through a filter or timer render',async()=>{
 const elements=new Map(); const get=id=>{if(!elements.has(id))elements.set(id,{value:id==='kind'?'teams':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){this.innerHTML='';}});return elements.get(id);};
 const html=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8');
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
 const payload={generatedAt:new Date().toISOString(),markets:[{eventID:'one',away:'Away',home:'Home',startsAt:new Date(Date.now()+3600000).toISOString(),marketType:'total',label:'Over',line:44.5,modelProbability:.55,marketFairProbability:.5}]};
 const context=vm.createContext({document:{getElementById:get},teamScoringHtml,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
 await vm.runInContext(script,context);assert.match(get('cards').innerHTML,/44.5/);assert.match(get('cards').innerHTML,/NOT CLEARED/);assert.match(get('cards').innerHTML,/Decision recorded: Not recorded/);
 context.fetch=async()=>{throw new Error('Upstream unavailable')};await vm.runInContext('load(true)',context);vm.runInContext('render()',context);
 assert.equal(get('cards').innerHTML,'');assert.match(get('status').textContent,/Upstream unavailable/);
});

test('NFL rendered cards distinguish market reference from model and show blocked-game reasons',async()=>{
 const elements=new Map(); const get=id=>{if(!elements.has(id))elements.set(id,{value:id==='kind'?'teams':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){this.innerHTML='';}});return elements.get(id);};
 const html=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8');
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
 const startsAt=new Date(Date.now()+3600000).toISOString();
 const payload={generatedAt:new Date().toISOString(),productionEligible:false,markets:[{eventID:'one',away:'Away',home:'Home',startsAt,marketType:'moneyline',label:'Home',modelProbability:.75,marketFairProbability:.75,probabilitySource:'market_only',independentContributionWeight:0}],events:[{eventID:'two',startsAt,available:false,matchup:{away:{name:'Visitor'},home:{name:'Host'}},reason:'Quarterback sources disagree: scheduled Old & depth New.'}]};
 const hydrationRoots=[];
 const context=vm.createContext({document:{getElementById:get},teamScoringHtml,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence:root=>hydrationRoots.push(root),AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
 await vm.runInContext(script,context);
 const cards=get('cards').innerHTML;
 assert.match(cards,/Market prices only; independent model contribution is 0%/);
 assert.match(cards,/Market-implied chance/);
 assert.doesNotMatch(cards,/Calibrated model/);
 assert.match(cards,/Forecast unavailable/);
 assert.match(cards,/Quarterback sources disagree: scheduled Old &amp; depth New/);
 assert.equal((cards.match(/75.0%/g)||[]).length,2); // market in card and deep dive; never a model value
 assert.doesNotMatch(cards,/Model: 75.0%/);
 assert.equal((cards.match(/test-matchup-panel/g)||[]).length,2);assert.deepEqual(hydrationRoots,[get('cards')]);
});

function nflPropFixture(){
 const startsAt='2026-09-28T23:00Z';
 const row={eventID:'one',startsAt,playerID:'PLAYER_1_NFL',playerName:'Receiver',statID:'receiving_yards',side:'over',line:55.5,rawIndependentProbability:.64,marketFairProbability:.5};
 const player={prop:{playerID:row.playerID,statID:row.statID,providerTeamID:'KANSAS_CITY_CHIEFS_NFL',playerPosition:'TE',teamSide:'home'},opportunity:{player:{position:'WR'},team:'UNVERIFIED',opponent:'LEGACY',environment:{opponentYardageFactor:1.1}}};
 const event={eventID:row.eventID,startsAt,matchup:{home:{id:'KANSAS_CITY_CHIEFS_NFL',name:'Kansas City'},away:{id:'BALTIMORE_RAVENS_NFL',name:'Baltimore'}},players:[player]};
 return {row,player,event,data:{generatedAt:'2026-09-28T11:59Z',candidates:[row],events:[event]},now:Date.parse('2026-09-28T12:00Z')};
}

test('NFL prop matchup identity uses exact event and provider roster evidence, keeping opportunity separate',()=>{
 const f=nflPropFixture(),before=structuredClone(f.data),[row]=modelRows(f.data,'props',f.now);
 assert.equal(row.matchup,f.event.matchup);assert.equal(row.opportunity,f.player.opportunity);
 assert.deepEqual(row.matchupIdentity,{contract:'edge-matchup-identity-v1',sport:'NFL',eventID:'one',playerID:'PLAYER_1_NFL',startsAt:'2026-09-28T23:00:00.000Z',teamId:'KANSAS_CITY_CHIEFS_NFL',opponentTeamId:'BALTIMORE_RAVENS_NFL',position:'TE',source:'SportsGameOdds event roster',positionSource:'SportsGameOdds event roster'});
 assert.equal(row.status,'SHADOW');assert.equal(row.model,.64);assert.equal(row.market,.5);assert.deepEqual(f.data,before);
});

test('verified NFL view identity attaches the matching raw-stat allowance in the shared panel',()=>{
 const f=nflPropFixture(),[row]=modelRows(f.data,'props',f.now);
 const dataset={contract:'edge-public-matchups-v1',sport:'NFL',fetchedAt:new Date(f.now).toISOString(),expiresAt:new Date(f.now+60000).toISOString(),rows:[{sport:'NFL',classification:'POSITION_ALLOWED',teamId:'BALTIMORE_RAVENS_NFL',teamName:'Baltimore Ravens',position:'TE',metric:'receivingYards',value:65.2,unitLabel:'receiving yards per game',sourceName:'FootballDB',sourceUrl:'https://www.footballdb.com/fantasy-football/points-allowed.html',leagueAverage:55}]};
 const result=buildMatchupEvidence(row,{sport:'NFL',now:f.now,dataset});
 assert.equal(result.publicCount,1);assert.equal(result.metrics[0].value,65.2);assert.equal(result.identity,'Baltimore Ravens · TE');assert.equal(row.status,'SHADOW');
});

test('NFL context is not joined by a player label, another stat, an ambiguous event, or an unverified start',()=>{
 const f=nflPropFixture();
 for(const events of [
  [{...f.event,eventID:'other'}],
  [{...f.event,startsAt:'2026-09-29T23:00Z'}],
  [{...f.event,startsAt:undefined}],
  [f.event,{...f.event}],
  [{...f.event,players:[{...f.player,prop:{...f.player.prop,playerID:'OTHER_PLAYER'}}]}],
  [{...f.event,players:[{...f.player,prop:{...f.player.prop,statID:'receptions'}}]}],
  [{...f.event,players:[f.player,{...f.player}]}]
 ]){
  const [row]=modelRows({...f.data,events},'props',f.now);assert.equal(row.matchupIdentity,undefined);assert.equal(row.opportunity,undefined);
 }
});

test('legacy NFL opportunity team and position cannot authorize a public matchup identity',()=>{
 const f=nflPropFixture();
 for(const patch of [{providerTeamID:null},{providerTeamID:'OTHER_NFL'},{teamSide:'away'}]){
  const events=[{...f.event,players:[{...f.player,prop:{...f.player.prop,...patch}}]}];
  const [row]=modelRows({...f.data,events},'props',f.now);assert.equal(row.matchupIdentity,undefined);assert.equal(row.opportunity,f.player.opportunity);
 }
 const events=[{...f.event,players:[{...f.player,prop:{...f.player.prop,playerPosition:null}}]}];
 const [row]=modelRows({...f.data,events},'props',f.now);assert.equal(row.matchupIdentity.position,null);assert.equal(row.matchupIdentity.positionSource,null);
});

test('conflicting candidate and event roster identities withhold the NFL matchup join',()=>{
 const f=nflPropFixture(),[verified]=modelRows(f.data,'props',f.now);
 for(const patch of [{opponentTeamId:'DENVER_BRONCOS_NFL'},{teamId:'DENVER_BRONCOS_NFL'},{position:'WR'},{startsAt:'2026-09-29T23:00Z'}]){
  const candidate={...f.row,matchupIdentity:{...verified.matchupIdentity,...patch}};
  const [row]=modelRows({...f.data,candidates:[candidate]},'props',f.now);
  assert.equal(row.matchupIdentityStatus,'CONFLICT');assert.equal(row.status,'SHADOW');
  assert.equal(buildMatchupEvidence(row,{sport:'NFL',now:f.now}).identity,'Opponent not linked to this play');
 }
});

test('NFL prop renders retain exact roster binding and hydrate once for the whole card list',async()=>{
 const f=nflPropFixture(),startsAt=new Date(Date.now()+3600000).toISOString(),payload={...f.data,generatedAt:new Date().toISOString(),candidates:[{...f.row,startsAt}],events:[{...f.event,startsAt}]};
 const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,{value:id==='kind'?'props':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){this.innerHTML='';}});return elements.get(id);};
 const script=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
 const calls=[],hydrationRoots=[];
 const context=vm.createContext({document:{getElementById:get},teamScoringHtml,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml:(row,options)=>{calls.push({row,options});return matchupEvidenceHtml();},hydrateMatchupEvidence:root=>hydrationRoots.push(root),AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
 await vm.runInContext(script,context);
 assert.equal(calls.length,1);assert.equal(calls[0].row.matchupIdentity.playerID,f.row.playerID);assert.equal(calls[0].options.sport,'NFL');
 assert.deepEqual(hydrationRoots,[get('cards')]);assert.match(get('cards').innerHTML,/test-matchup-panel/);assert.match(get('cards').innerHTML,/NOT CLEARED/);
});

test('NFL prop cards display matched injury evidence without treating practice or missing reports as final participation',async()=>{
 const f=nflPropFixture(),startsAt=new Date(Date.now()+3600000).toISOString(),fetchedAt=new Date().toISOString(),sourceUpdatedAt=new Date(Date.now()-3600000).toISOString();
 const sourceUrl='https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_2026.csv';
 for(const evidence of [
  {status:'REPORT_OBSERVED',reportStatus:'Questionable',practiceStatus:'Limited Participation in Practice'},
  {status:'REPORT_OBSERVED',reportStatus:null,practiceStatus:'Full Participation in Practice'},
  {status:'NO_MATCHING_REPORT',reportStatus:null,practiceStatus:null}
 ]){
  const injuries={...evidence,source:'nflverse_injuries',sourceUrl,fetchedAt,sourceUpdatedAt,publicationTimeKnown:false,finalInactivesVerified:false,adjustmentApplied:false};
  const payload={...f.data,generatedAt:fetchedAt,sourceHealth:{injuries:{status:'AVAILABLE',latestWeek:12,sourceUrl,fetchedAt,sourceUpdatedAt}},candidates:[{...f.row,startsAt}],events:[{...f.event,startsAt,players:[{...f.player,opportunity:{...f.player.opportunity,featureAvailability:{injuries}}}]}]};
  const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,{value:id==='kind'?'props':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){this.innerHTML='';}});return elements.get(id);};
  const script=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
  const context=vm.createContext({document:{getElementById:get},teamScoringHtml,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
  await vm.runInContext(script,context);
  const cards=get('cards').innerHTML;
  assert.match(cards,/Injury \/ practice report/);
  assert.match(cards,/Final inactives and game participation remain unverified/);
  assert.match(cards,/No quantitative injury adjustment applied/);
  assert.match(cards,/Report publication time: not supplied/);
  assert.match(cards,/File updated:/);assert.match(cards,/Retrieved:/);
  assert.ok(cards.includes('href="'+sourceUrl+'"'));
  if(evidence.status==='REPORT_OBSERVED'){
   assert.ok(cards.includes('Game designation: '+(evidence.reportStatus||'No designation reported')));
   assert.ok(cards.includes('Practice: '+evidence.practiceStatus));
  }else assert.match(cards,/A missing row does not confirm health or participation/);
  assert.doesNotMatch(cards,/confirmed healthy|confirmed active|cleared to play/i);
  assert.match(get('source').textContent,/Injury report feed: available/);
 }
});
