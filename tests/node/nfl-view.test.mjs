import {nflForecastRequest} from '../../sharp-service/nfl-forecast-request.js';
import {teamScoringHtml} from '../../sharp-service/team-scoring-view.js';
import {deepDiveHtml} from '../../sharp-service/deep-dive.js';
import {decisionPresentation,decisionTime} from '../../sharp-service/decision-display.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelRows,injurySourceSummary,injuryReportHtml,researchGameForecasts } from '../../sharp-service/nfl-view.js';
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
 const context=vm.createContext({nflForecastRequest,document:{getElementById:get},teamScoringHtml,researchGameForecasts,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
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
 const context=vm.createContext({nflForecastRequest,document:{getElementById:get},teamScoringHtml,researchGameForecasts,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence:root=>hydrationRoots.push(root),AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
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
 const context=vm.createContext({nflForecastRequest,document:{getElementById:get},teamScoringHtml,researchGameForecasts,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml:(row,options)=>{calls.push({row,options});return matchupEvidenceHtml();},hydrateMatchupEvidence:root=>hydrationRoots.push(root),AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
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
  const context=vm.createContext({nflForecastRequest,document:{getElementById:get},teamScoringHtml,researchGameForecasts,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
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

const primaryInjury=()=>({source:'nflverse_injuries',status:'REPORT_OBSERVED',reportStatus:'Questionable',practiceStatus:'Limited Participation in Practice',sourceUrl:'https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_2026.csv',sourceUpdatedAt:'2026-11-29T14:00:00Z',fetchedAt:'2026-11-29T15:00:00Z'});
const cbsInjury=()=>({source:'CBS_SPORTS',status:'AVAILABLE',sourceUrl:'https://www.cbssports.com/nfl/injuries/',fetchedAt:'2026-11-29T15:00:00Z',latestSourceUpdatedDate:'2026-11-28',datePrecision:'day',comparisons:[{playerId:'PLAYER_1_NFL',playerName:'Receiver',cbsPlayerId:'123',sourceUpdatedDate:'2026-11-28',sourceUpdatedDateText:'Nov 28, 2026',datePrecision:'day',cbsStatus:'Out',primaryStatus:'Questionable',comparison:'DIFFERENT',gameBindingStatus:'EXACT_WEEK_OPPONENT'}]});

test('CBS discrepancies render separately without replacing the primary injury report',()=>{
 const primary=primaryInjury(),cbs=cbsInjury(),original=injuryReportHtml(primary),html=injuryReportHtml({...primary,cbs});
 assert.ok(html.startsWith(original),'The primary report description and provenance must remain unchanged.');
 assert.match(html,/aria-label="CBS supplemental injury report"/);
 assert.match(html,/CBS status: Out/);assert.match(html,/Primary report status: Questionable/);
 assert.match(html,/Status discrepancy/);assert.match(html,/Exact week and opponent match/);
 assert.match(html,/href="https:\/\/www\.cbssports\.com\/nfl\/injuries\/"[^>]+rel="noopener noreferrer"/);
 assert.match(html,/Exact publication time: not supplied/);
 assert.match(html,/No quantitative injury adjustment applied/);
 cbs.comparisons[0]={...cbs.comparisons[0],comparison:'AGREE',cbsStatus:'Questionable'};
 assert.match(injuryReportHtml({...primary,cbs}),/Statuses agree/);
});

test('CBS source dates retain day precision and never pass through a timezone parser',()=>{
 const parse=Date.parse;
 Date.parse=value=>{assert.notEqual(value,'2026-11-28','CBS dates cannot be interpreted as UTC timestamps.');return parse(value);};
 try{
  const cbs=cbsInjury(),html=injuryReportHtml({...primaryInjury(),cbs});
  assert.match(html,/Source date: 2026-11-28 \(date only\)/);
  const summary=injurySourceSummary({status:'AVAILABLE',latestWeek:13,...primaryInjury(),cbs});
  assert.match(summary,/CBS Sports supplemental feed: available/);
  assert.match(summary,/Latest displayed date: 2026-11-28 \(date only\)/);
  assert.match(summary,/Exact publication time: not supplied/);
  cbs.comparisons[0].sourceUpdatedDate='2026-02-30';
  assert.match(injuryReportHtml({...primaryInjury(),cbs}),/Source date: Not supplied/);
 }finally{Date.parse=parse;}
});

test('absent CBS evidence keeps prior output compatible while unavailable CBS remains explicit',()=>{
 const primary=primaryInjury();
 assert.equal(injuryReportHtml({...primary,cbs:undefined}),injuryReportHtml(primary));
 assert.equal(injurySourceSummary({...primary,cbs:null}),injurySourceSummary(primary));
 const cbs={...cbsInjury(),status:'UNAVAILABLE',reason:'CBS_SOURCE_UNAVAILABLE',comparisons:[]};
 const html=injuryReportHtml({...primary,cbs}),summary=injurySourceSummary({status:'AVAILABLE',cbs});
 assert.match(html,/CBS supplemental report unavailable/);assert.match(html,/cbs source unavailable/i);
 assert.match(summary,/Injury report feed: available/);assert.match(summary,/CBS Sports supplemental feed: unavailable/);
 assert.doesNotMatch(html,/confirmed healthy|cleared to play|CBS status: Out/);
});

test('a usable CBS feed with no matching player report cannot imply player availability',()=>{
 const cbs={...cbsInjury(),comparisons:[],reason:'CBS_NO_MATCHING_REPORT'};
 const html=injuryReportHtml({...primaryInjury(),status:'NO_MATCHING_REPORT',cbs});
 assert.match(html,/No matching CBS player report/);
 assert.match(html,/A missing report does not confirm health or participation/);
 assert.doesNotMatch(html,/Player available|confirmed healthy|cleared to play/i);
});

test('context-only CBS records do not claim an exact-game comparison',()=>{
 const cbs=cbsInjury();cbs.comparisons[0]={...cbs.comparisons[0],gameBindingStatus:'CONTEXT_ONLY',comparison:'NOT_COMPARABLE'};
 const html=injuryReportHtml({...primaryInjury(),cbs});
 assert.match(html,/Context only/);assert.match(html,/exact week and opponent are unverified/);
 assert.match(html,/Statuses are not compared for this game/);
 assert.doesNotMatch(html,/Exact week and opponent match|Statuses agree|Status discrepancy/);
 // An inconsistent comparison flag cannot upgrade an unbound source record.
 cbs.comparisons[0].comparison='AGREE';
 assert.doesNotMatch(injuryReportHtml({...primaryInjury(),cbs}),/Statuses agree/);
});

test('CBS text is escaped and only the fixed CBS injury report URL can become a link',()=>{
 const cbs=cbsInjury(),attack='<img src=x onerror="alert(1)">';
 cbs.reason=attack;cbs.sourceUrl='javascript:alert(1)';
 Object.assign(cbs.comparisons[0],{playerName:attack,cbsStatus:attack,primaryStatus:attack,reason:attack,sourceUpdatedDate:attack,sourceUpdatedDateText:attack,cbsPlayerUrl:'javascript:alert(2)'});
 const html=injuryReportHtml({...primaryInjury(),cbs});
 assert.match(html,/&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
 assert.doesNotMatch(html,/<img|javascript:|href="https:\/\/www\.cbssports\.com/);
 assert.match(html,/Source date: Not supplied/);
 cbs.sourceUrl='https://www.cbssports.com.evil.test/nfl/injuries/';
 assert.doesNotMatch(injuryReportHtml({...primaryInjury(),cbs}),/href="https:\/\/www\.cbssports/);
});

test('NFL default prop view shows CBS source health and discrepancy without changing model numbers',async()=>{
 const f=nflPropFixture(),startsAt=new Date(Date.now()+3600000).toISOString(),fetchedAt=new Date().toISOString(),cbs={...cbsInjury(),fetchedAt};
 const injuries={...primaryInjury(),fetchedAt,cbs};
 const payload={...f.data,generatedAt:fetchedAt,sourceHealth:{injuries:{status:'AVAILABLE',latestWeek:13,fetchedAt,cbs}},candidates:[{...f.row,startsAt}],events:[{...f.event,startsAt,players:[{...f.player,opportunity:{...f.player.opportunity,featureAvailability:{injuries}}}]}]};
 const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,{value:id==='kind'?'props':'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){this.innerHTML='';}});return elements.get(id);};
 const script=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
 const context=vm.createContext({nflForecastRequest,document:{getElementById:get},teamScoringHtml,researchGameForecasts,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(){},fetch:async()=>({ok:true,json:async()=>payload})});
 await vm.runInContext(script,context);
 assert.match(get('source').textContent,/CBS Sports supplemental feed: available/);
 assert.match(get('cards').innerHTML,/Status discrepancy/);assert.match(get('cards').innerHTML,/Game designation: Questionable/);
 assert.match(get('cards').innerHTML,/64\.0%/);assert.match(get('cards').innerHTML,/50\.0%/);assert.match(get('cards').innerHTML,/NOT CLEARED/);
 const [row]=modelRows(payload,'props');assert.equal(row.model,.64);assert.equal(row.market,.5);assert.equal(row.status,'SHADOW');
});

test('NFL research scoreboard shows independent points, not market-only or blended inputs',()=>{
 const time=Date.parse('2026-11-30T21:30:00Z');
 const e={eventID:'kick',available:true,startsAt:'2026-12-01T01:15:00Z',
  matchup:{home:{name:'Tampa Bay Buccaneers'},away:{name:'Carolina Panthers'}},
  forecastReadiness:{available:true,asOf:'2026-11-30T21:28:00Z',scope:'quarterback_source_agreement',historicalReplay:false},
  model:{version:'NFL Team Markets v3-shadow',productionEligible:false,independentHomeMargin:2.627,independentTotal:45.294,projectedHomeMargin:3.5,projectedTotal:43.5},
  gameContext:{homeQB:'Baker Mayfield',awayQB:'Bryce Young'}};
 const rows=researchGameForecasts({generatedAt:'2026-11-30T21:28:01Z',productionEligible:false,productionWeight:0,events:[e]},time);
 assert.equal(rows.length,1);
 assert.deepEqual([rows[0].homeScore,rows[0].awayScore,rows[0].margin,rows[0].total],[24,21,2.627,45.294]);
 assert.match(rows[0].homeQB,/Mayfield/);
 for(const bad of [{...e,available:false},{...e,startsAt:new Date(time).toISOString()},{...e,forecastReadiness:{...e.forecastReadiness,historicalReplay:true}},{...e,forecastReadiness:{...e.forecastReadiness,asOf:'2026-11-30T21:32:00Z'}},{...e,model:{...e.model,independentTotal:null}}]){
  const data={generatedAt:'2026-11-30T21:28:01Z',productionEligible:false,productionWeight:0,events:[bad]};
  assert.deepEqual(researchGameForecasts(data,time),[]);
 }
 assert.deepEqual(researchGameForecasts({generatedAt:'2026-11-30T21:28:01Z',productionEligible:false,productionWeight:0,events:[e]},time+12*60_000),[]);
});

test('NFL page keeps a stale forecast anchor and refreshes only on request',async()=>{
 const clock=Date.parse('2026-11-30T21:33:00Z');
 let now=clock,requests=0,tick,fail=false;
 class FixedDate extends Date {static now(){return now;}}
 const elements=new Map(),get=id=>{
  if(!elements.has(id))elements.set(id,{value:id==='kind'?'teams':'',innerHTML:'',textContent:'',hidden:true,disabled:false,
   handlers:{},addEventListener(type,handler){this.handlers[type]=handler;},replaceChildren(){this.innerHTML='';}});
  return elements.get(id);
 };
 const script=fs.readFileSync(new URL('../../sharp-service/nfl.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
 const fixture=()=>({generatedAt:new Date(now).toISOString(),productionEligible:false,productionWeight:0,events:[{
  eventID:'kick',available:true,startsAt:'2026-12-01T01:15:00Z',
  matchup:{home:{name:'Tampa Bay Buccaneers'},away:{name:'Carolina Panthers'}},
  forecastReadiness:{available:true,asOf:new Date(now).toISOString(),scope:'quarterback_source_agreement',historicalReplay:false},
  model:{productionEligible:false,independentHomeMargin:2.627,independentTotal:45.294}}]});
 const context=vm.createContext({nflForecastRequest,document:{getElementById:get},Date:FixedDate,teamScoringHtml,modelRows,marketLabel,injurySourceSummary,injuryReportHtml,
  researchGameForecasts:(data,at=now)=>researchGameForecasts(data,at),decisionPresentation,decisionTime,deepDiveHtml,preserveDeepDives(){},
  matchupEvidenceHtml,hydrateMatchupEvidence,AbortController,setTimeout,clearTimeout,setInterval(fn){tick=fn;},
  fetch:async url=>{assert.equal(url,'/api/nflmodel');requests++;if(fail)throw new Error('offline');return {ok:true,json:async()=>fixture()};}});
 await vm.runInContext(script,context);
 assert.equal(get('nfl-research-forecast').hidden,false);
 assert.match(get('forecast-games').innerHTML,/Buccaneers 24/);
 now+=10*60_000;tick();
 assert.match(get('forecast-games').innerHTML,/Buccaneers 24/);
 now++;tick();
 assert.equal(get('nfl-research-forecast').hidden,false,'forecast link target must survive expiry');
 assert.equal(get('forecast-games').innerHTML,'','stale scores must not remain visible');
 assert.match(get('forecast-status').textContent,/Last eligible forecast expired.*3:33.*PM/);
 assert.equal(get('forecast-refresh').hidden,false);
 assert.equal(requests,1,'timer must not make an API request');
 await get('forecast-refresh').handlers.click();
 assert.equal(requests,2);
 assert.match(get('forecast-games').innerHTML,/Buccaneers 24/);
 assert.equal(get('forecast-refresh').hidden,true);
 get('search').value='not a team';tick();
 assert.match(get('forecast-status').textContent,/No eligible pregame forecasts match/);
 get('search').value='';now=Date.parse('2026-12-01T01:15:00Z');tick();
 assert.match(get('forecast-status').textContent,/No eligible pregame forecasts/);
 assert.doesNotMatch(get('forecast-status').textContent,/expired/);
 fail=true;await get('forecast-refresh').handlers.click();
 assert.equal(get('nfl-research-forecast').hidden,false);
 assert.match(get('forecast-status').textContent,/Could not load/);
 assert.equal(get('forecast-refresh').disabled,false);
});
