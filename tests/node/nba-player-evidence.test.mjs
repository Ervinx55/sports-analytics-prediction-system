import test from 'node:test';
import assert from 'node:assert/strict';
import {withNbaPropReadiness} from '../../sharp-service/lib/nba-prop-readiness.js';
import {createNbaPlayerEvidenceService,parseOfficialNbaRoster,nbaEvidenceEvent} from '../../sharp-service/lib/nba-player-evidence.js';
import {nbaResearchResponse} from '../../sharp-service/api/nbaprops.js';
import {createWinnerLineupCollector} from '../../sharp-service/lib/winner-lineup-evidence.js';

const now=Date.parse('2026-11-29T15:15:00Z');
const start='2026-11-29T20:30:00Z',received='2026-11-29T15:14:00Z';
const home='CLEVELAND_CAVALIERS_NBA',away='MIAMI_HEAT_NBA';
const playerID='GIANNIS_ANTETOKOUNMPO_1_NBA';
const body=()=>({source:'SportsGameOdds',generatedAt:received,events:[{eventID:'sgo:today',provider:'SportsGameOdds',startsAt:start,matchup:{home:{id:home,name:'Cleveland Cavaliers'},away:{id:away,name:'Miami Heat'}},players:[{prop:{playerID,playerName:'Giannis Antetokounmpo',statID:'points',identityStatus:'PROVIDER_ROSTER_MATCHED'},explanationBinding:{contract:'sgo-event-roster-v1',eventID:'sgo:today',playerID,startsAt:start,teamId:away,opponentTeamId:home,position:null}}]}]});
const snapshot=()=>({contract:'nba-player-evidence-snapshot-v1',fetchedAt:received,expiresAt:'2026-11-29T15:16:00Z',rosters:{},officialRosters:{},coverage:{readiness:[]},lineupEvidence:[{eventID:'sgo:today',kind:'OFFICIAL_INJURY_REPORT',status:'OBSERVED',source:'NBA_OFFICIAL',sourceUrl:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-11-29_10_00AM.pdf',sourceHash:'a'.repeat(64),pdfSha256:'b'.repeat(64),publishedAt:'2026-11-29T15:00:00Z',reportRetrievedAt:received,fetchedAt:received,rows:[{gameDate:'11/29/2026',gameTime:'03:30(ET)',matchup:'MIA@CLE',team:'MiamiHeat',player:'Antetokounmpo,Giannis',status:'Available',reason:'Injury/Illness-RightGroinTendinitis',submission:'SUBMITTED'}]}]});

test('a fresh exact-game official Available row replaces the blanket injury-unverified flag without clearing the model',()=>{
 const result=withNbaPropReadiness(body(),now,snapshot()),r=result.events[0].players[0].propReadiness;
 assert.equal(r.availability?.status,'AVAILABLE');
 assert.equal(r.availability?.sourceUrl,snapshot().lineupEvidence[0].sourceUrl);
 assert.equal(r.availability?.participationConfirmed,false);
 assert.equal(r.reasons.includes('PLAYER_INJURY_CLEARANCE_UNVERIFIED'),false);
 assert.equal(r.modelProbability,null);assert.equal(r.productionEligible,false);
 assert.ok(r.reasons.includes('PROP_CALIBRATION_UNVALIDATED'));
 assert.match(r.summary,/official injury report: available/i);
});

const readiness=(data=body(),evidence=snapshot(),at=now)=>withNbaPropReadiness(data,at,evidence).events[0].players[0].propReadiness;
test('official injury designations stay distinct and unknown is never upgraded by absence',()=>{
 for(const [status,code] of [['Out','PLAYER_RULED_OUT'],['Doubtful','PLAYER_DOUBTFUL'],['Questionable','PLAYER_QUESTIONABLE'],['Probable','PLAYER_PROBABLE_NOT_CLEARED']]){
  const s=snapshot();s.lineupEvidence[0].rows[0].status=status;
  const r=readiness(body(),s);assert.equal(r.availability.status,status.toUpperCase());assert.ok(r.reasons.includes(code));assert.equal(r.modelProbability,null);
 }
 const absent=snapshot();absent.lineupEvidence[0].rows[0].player='Other,Player';
 assert.equal(readiness(body(),absent).availability.status,'NOT_LISTED');
 assert.ok(readiness(body(),absent).reasons.includes('PLAYER_NOT_LISTED_PARTICIPATION_UNCONFIRMED'));
 const unsubmitted=snapshot();unsubmitted.lineupEvidence[0].rows[0]={...unsubmitted.lineupEvidence[0].rows[0],player:null,status:'UNKNOWN',submission:'NOT_YET_SUBMITTED'};
 assert.equal(readiness(body(),unsubmitted).availability.status,'NOT_SUBMITTED');
 assert.ok(readiness(body(),unsubmitted).reasons.includes('TEAM_REPORT_NOT_SUBMITTED'));
});

test('game date, tipoff, team, event and source identity are required for official injury attachment',()=>{
 for(const change of [s=>s.lineupEvidence[0].eventID='sgo:other',s=>s.lineupEvidence[0].rows[0].gameDate='11/28/2026',s=>s.lineupEvidence[0].rows[0].gameTime='04:00(ET)',s=>s.lineupEvidence[0].rows[0].matchup='CLE@MIA',s=>s.lineupEvidence[0].rows[0].team='ClevelandCavaliers',s=>s.lineupEvidence[0].sourceUrl='https://example.test/report.pdf',s=>s.lineupEvidence[0].pdfSha256='wrong']){
  const s=snapshot();change(s);assert.notEqual(readiness(body(),s).availability.status,'AVAILABLE');
 }
 for(const change of [b=>b.events[0].players[0].explanationBinding.teamId=home,b=>b.events[0].players[0].explanationBinding.startsAt='2026-11-29T21:30:00Z',b=>b.events[0].matchup.away.name='Boston Celtics',b=>b.events[0].players[0].prop.playerName=playerID]){
  const b=body();change(b);assert.notEqual(readiness(b).availability.status,'AVAILABLE');
 }
});

test('stale, future, duplicate and unsubmitted conflicting records remain unresolved',()=>{
 for(const change of [s=>s.expiresAt='2026-11-29T15:14:59Z',s=>s.fetchedAt='2026-11-29T15:16:00Z',s=>s.lineupEvidence[0].publishedAt='2026-11-29T13:00:00Z',s=>s.lineupEvidence[0].reportRetrievedAt='2026-11-29T15:16:00Z']){
  const s=snapshot();change(s);assert.equal(readiness(body(),s).availability.status,'STALE');
 }
 const duplicate=snapshot();duplicate.lineupEvidence[0].rows.push(structuredClone(duplicate.lineupEvidence[0].rows[0]));
 assert.equal(readiness(body(),duplicate).availability.status,'SOURCE_CONFLICT');
 const conflict=snapshot();conflict.lineupEvidence[0].rows.push({...conflict.lineupEvidence[0].rows[0],submission:'NOT_YET_SUBMITTED',player:null});
 assert.equal(readiness(body(),conflict).availability.status,'SOURCE_CONFLICT');
 const aliases=body();aliases.events[0].players.push({...structuredClone(aliases.events[0].players[0]),prop:{...aliases.events[0].players[0].prop,playerID:'OTHER_ID_NBA'}});
 assert.equal(readiness(aliases).availability.status,'UNKNOWN');
});

const roster=position=>({contract:'edge-public-roster-v1',sport:'NBA',status:'AVAILABLE',teamId:away,teamName:'Miami Heat',espnTeamId:'14',season:'2026-27',fetchedAt:received,expiresAt:'2026-11-29T16:14:00Z',sourceUpdatedAt:'2026-11-29T15:00:00Z',sourceName:'ESPN current team roster',sourceUrl:'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/14/roster',players:[{espnPlayerID:'3032977',name:'Giannis Antetokounmpo',displayName:'Giannis Antetokounmpo',position}]});
test('current verified roster positions preserve broad positions and precise source attribution',()=>{
 for(const position of ['G','F','PG','PF']){
  const s=snapshot();s.rosters[away]=roster(position);
  const player=withNbaPropReadiness(body(),now,s).events[0].players[0];
  assert.equal(player.explanationBinding.position,position);
  assert.equal(player.explanationBinding.positionSource,'ESPN current team roster');
  assert.equal(player.propReadiness.positionEvidence.scope,['G','F'].includes(position)?'BROAD':'EXACT');
 }
 const b=body();b.events[0].players[0].explanationBinding.position='G';const s=snapshot();s.rosters[away]=roster('PG');
 assert.equal(withNbaPropReadiness(b,now,s).events[0].players[0].explanationBinding.position,'PG');
 b.events[0].players[0].explanationBinding.position='C';
 assert.equal(withNbaPropReadiness(b,now,s).events[0].players[0].explanationBinding.position,'C');
});
test('wrong-team, stale-season, duplicate-name or outdated roster cannot attach a position',()=>{
 for(const change of [r=>r.teamId=home,r=>r.season='2025-26',r=>r.expiresAt='2026-11-29T15:00:00Z',r=>r.sourceUpdatedAt='2026-11-27T15:00:00Z',r=>r.players.push({...r.players[0],espnPlayerID:'999'})]){
  const s=snapshot();s.rosters[away]=roster('PG');change(s.rosters[away]);assert.equal(readiness(body(),s).positionEvidence,null);
 }
});

function lineup(status='Expected',named=true){
 const proof={gameId:'0022600300',startsAt:start,gameStatus:1,period:0,home:{officialId:'1610612739',abbreviation:'CLE',canonicalId:home},away:{officialId:'1610612748',abbreviation:'MIA',canonicalId:away}};
 return {eventID:'sgo:today',kind:status==='Confirmed'?'CONFIRMED_STARTERS':'EXPECTED_STARTERS',status:status==='Confirmed'?'VERIFIED':'EXPECTED',source:'NBA_OFFICIAL',sourceUrl:'https://stats.nba.com/js/data/leaders/00_daily_lineups_20261129.json',sourceHash:'c'.repeat(64),fetchedAt:received,receiptContract:'NBA_OFFICIAL_DAILY_LINEUPS_V1',identitySource:{sourceUrl:'https://www.nba.com/games?date=2026-11-29',sourceHash:'d'.repeat(64),fetchedAt:received},identityEvidence:proof,startsAt:start,homeTeamId:home,awayTeamId:away,rows:['home','away'].flatMap((side,j)=>['PG','SG','SF','PF','C'].map((position,i)=>({side,team:proof[side].abbreviation,officialTeamId:proof[side].officialId,playerId:String(100+j*10+i),playerName:named?(side==='away'&&position==='PF'?'Giannis Antetokounmpo':`Player ${j} ${i}`):null,position,lineupStatus:status,rosterStatus:'Active'})))};
}
test('expected and confirmed starters are distinct, with model blockers retained',()=>{
 for(const [state,status,code] of [['Expected','EXPECTED_STARTER','STARTER_CONFIRMATION_PENDING'],['Confirmed','CONFIRMED_STARTER',null]]){
  const s=snapshot();s.lineupEvidence.push(lineup(state));const r=readiness(body(),s);
  assert.equal(r.lineup.status,status);assert.equal(r.reasons.includes('ROTATION_UNCONFIRMED'),false);
  if(code)assert.ok(r.reasons.includes(code));
  assert.equal(r.modelProbability,null);assert.ok(r.reasons.includes('PROJECTED_MINUTES_UNAVAILABLE'));
 }
 const s=snapshot();s.lineupEvidence.push(lineup('Confirmed'));s.lineupEvidence[0].rows[0].status='Out';
 assert.equal(readiness(body(),s).availability.status,'SOURCE_CONFLICT');
});
test('numeric official player IDs require a current exact-team official roster crosswalk',()=>{
 const s=snapshot();s.lineupEvidence.push(lineup('Confirmed',false));
 assert.equal(readiness(body(),s).lineup.status,'NOT_LISTED');
 s.officialRosters[away]={status:'AVAILABLE',teamId:away,officialTeamId:'1610612748',sourceUrl:'https://www.nba.com/team/1610612748/heat/roster',retrievedAt:received,players:[{name:'Giannis Antetokounmpo',nbaPlayerID:'113'}]};
 assert.equal(readiness(body(),s).lineup.status,'CONFIRMED_STARTER');
 assert.match(readiness(body(),s).lineup.matchMethod,/official NBA player ID/);
 s.officialRosters[away].officialTeamId='1610612739';
 assert.equal(readiness(body(),s).lineup.status,'NOT_LISTED');
});
test('invalid or expired lineup receipts cannot verify a starter',()=>{
 for(const change of [l=>l.homeTeamId=away,l=>l.startsAt='2026-11-29T21:30:00Z',l=>l.identityEvidence.home.canonicalId=away,l=>l.identityEvidence.gameStatus=2,l=>l.fetchedAt='2026-11-29T15:00:00Z',l=>l.identitySource.sourceUrl='https://example.test/schedule',l=>l.sourceUrl='https://example.test/lineups']){
  const s=snapshot(),l=lineup('Confirmed');change(l);s.lineupEvidence.push(l);assert.notEqual(readiness(body(),s).lineup.status,'CONFIRMED_STARTER');
 }
});
test('official roster parser validates source team, season and unique identities',()=>{
 const team=nbaEvidenceEvent(body().events[0],now).away;
 const data={props:{pageProps:{team:{info:{TEAM_ID:1610612748,TEAM_ABBREVIATION:'MIA',TEAM_CITY:'Miami',TEAM_NAME:'Heat',SEASON_YEAR:'2026-27'},roster:[{PLAYER_ID:203507,PLAYER:'Giannis Antetokounmpo'}]}}}};
 const html=data=>`<script id="__NEXT_DATA__">${JSON.stringify(data)}</script>`;
 assert.equal(parseOfficialNbaRoster(html(data),{team,officialTeamId:'1610612748',now})[0].nbaPlayerID,'203507');
 for(const change of [d=>d.props.pageProps.team.info.SEASON_YEAR='2025-26',d=>d.props.pageProps.team.info.TEAM_ID=1610612739,d=>d.props.pageProps.team.roster.push({...d.props.pageProps.team.roster[0]})]){const d=structuredClone(data);change(d);assert.throws(()=>parseOfficialNbaRoster(html(d),{team,officialTeamId:'1610612748',now}));}
});
test('source collection is coalesced across quote markets, and optional failure leaves quotes intact',async()=>{
 let calls=0,rosterCalls=0;
 const service=createNbaPlayerEvidenceService({now:()=>now,collectLineups:async({events})=>{calls++;assert.equal(events[0].home.abbreviation,'CLE');return {...snapshot(),coverage:{readiness:[]},sources:[]};},rosterService:{get:async()=>{rosterCalls++;return null;}}});
 const [a,b]=await Promise.all([service.get(body()),service.get(body())]);assert.equal(a,b);assert.equal(calls,1);assert.equal(rosterCalls,2);
 await service.get({...body(),events:body().events.map(e=>({...e,players:[]}))});assert.equal(calls,1);
 const result=await nbaResearchResponse({now,loadQuotes:async()=>({status:200,body:body()}),loadExplanation:async()=>null,loadPlayerEvidence:async()=>{throw Error('private upstream detail');}});
 assert.equal(result.status,200);assert.equal(result.body.events.length,1);assert.equal(result.body.events[0].players[0].prop.playerID,playerID);assert.ok(!JSON.stringify(result).includes('private upstream'));
 const attached=await nbaResearchResponse({now,loadQuotes:async()=>({status:200,body:body()}),loadExplanation:async()=>null,loadPlayerEvidence:async()=>snapshot()});
 assert.equal(attached.body.events[0].players[0].propReadiness.availability.status,'AVAILABLE');
});
test('unrecognized event teams never start public evidence requests',async()=>{
 let calls=0;const service=createNbaPlayerEvidenceService({now:()=>now,collectLineups:async()=>{calls++;throw Error('unexpected');},rosterService:{get:async()=>{calls++;throw Error('unexpected');}}});
 const b=body();b.events[0].matchup.home={id:'UNKNOWN_NBA',name:'Unknown'};assert.equal(await service.get(b),null);assert.equal(calls,0);
});

test('cold NBA evidence may finish after 3.5 seconds while existing winner callers keep their short source limit',async()=>{
 const record=snapshot().lineupEvidence[0],report={url:record.sourceUrl,sha256:record.pdfSha256,publishedAt:record.publishedAt,retrievedAt:record.reportRetrievedAt,rows:record.rows};
 const fetchImpl=async(url,{signal}={})=>{
  if(!url.endsWith('/api/nbaavailability'))return new Response('',{status:503});
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},3800);
   const abort=()=>{clearTimeout(timer);reject(Object.assign(new Error('aborted'),{name:'AbortError'}));};
   if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  });
  return new Response(JSON.stringify(report));
 };
 const service=createNbaPlayerEvidenceService({now:()=>now,fetchImpl,rosterService:{get:async()=>null}});
 const winner=createWinnerLineupCollector({now:()=>now,fetchImpl,timeoutMs:8000});
 const [evidence,existingWinner]=await Promise.all([service.get(body()),winner({events:[nbaEvidenceEvent(body().events[0],now)]})]);
 assert.equal(readiness(body(),evidence).availability.status,'AVAILABLE');
 assert.equal(existingWinner.lineupEvidence.some(row=>row.kind==='OFFICIAL_INJURY_REPORT'),false);
});

test('the total NBA evidence deadline preserves a completed report when an optional roster stalls',async()=>{
 const service=createNbaPlayerEvidenceService({now:()=>now,totalTimeoutMs:80,collectLineups:async()=>({...snapshot(),sources:[]}),rosterService:{get:async()=>new Promise(()=>{})}});
 const began=Date.now();
 let guard;
 const evidence=await Promise.race([service.get(body()),new Promise(resolve=>{guard=setTimeout(()=>resolve(null),500);})]);
 clearTimeout(guard);
 assert.ok(evidence,'The optional source deadline must return the evidence already collected.');
 assert.ok(Date.now()-began<400);
 assert.equal(readiness(body(),evidence).availability.status,'AVAILABLE');
});

test('the final NBA response stays bounded after readiness and optional context enrichment',async()=>{
 const b=body(),template=b.events[0].players[0];
 b.events[0].players=Array.from({length:1800},(_,i)=>({...template,prop:{...template.prop,lineType:'ALTERNATE',over:{books:{draftkings:{line:i+.5,odds:-110,available:true,updatedAt:received}}},under:{books:{draftkings:{line:i+.5,odds:-110,available:true,updatedAt:received}}}},context:{note:'current source context '.repeat(80)}}));
 const result=await nbaResearchResponse({now,loadQuotes:async()=>({status:200,body:b}),loadExplanation:async()=>null,loadPlayerEvidence:async()=>snapshot()});
 assert.ok(Buffer.byteLength(JSON.stringify(result.body))<=3_200_000);
 assert.ok(result.body.coverage.responseTruncatedMarketRecords>0);
 const retained=result.body.events.flatMap(event=>event.players);
 assert.equal(result.body.propReadiness.evaluatedPlayerMarkets,retained.length);
 assert.equal(result.body.propReadiness.availabilityCounts.AVAILABLE,retained.length);
 assert.ok(retained.every(player=>player.prop.over&&player.prop.under&&player.propReadiness.availability.status==='AVAILABLE'));
});

test('a confirmed starting five and fresh submitted non-conflicting report verify availability without approving a prop',()=>{
 const s=snapshot();s.lineupEvidence[0].rows[0].player='Other,Player';
 s.lineupEvidence.push(lineup('Confirmed'));
 const r=readiness(body(),s);
 assert.equal(r.availability.status,'STARTER_VERIFIED');
 assert.equal(r.availability.injuryReportStatus,'NOT_LISTED');
 assert.equal(r.availability.participationConfirmed,false);
 assert.ok(!r.reasons.includes('PLAYER_NOT_LISTED_PARTICIPATION_UNCONFIRMED'));
 assert.ok(r.reasons.includes('PROP_CALIBRATION_UNVALIDATED'));
 assert.ok(r.reasons.includes('PROJECTED_MINUTES_UNAVAILABLE'));
 assert.equal(r.modelProbability,null);
 assert.equal(r.productionEligible,false);
});

test('expected, partial, stale, conflicting or unsubmitted evidence cannot verify availability',()=>{
 for(const change of [
  s=>s.lineupEvidence[1]=lineup('Expected'),
  s=>s.lineupEvidence[1].rows.pop(),
  s=>s.lineupEvidence[1].rows[0].position='',
  s=>s.lineupEvidence[1].rows[0].lineupStatus='Expected',
  s=>s.lineupEvidence[1].rows[0].playerId=s.lineupEvidence[1].rows[1].playerId,
  s=>s.lineupEvidence[1].fetchedAt='2026-11-29T15:00:00Z',
  s=>s.lineupEvidence[0].publishedAt='2026-11-29T13:00:00Z',
  s=>s.lineupEvidence[0].rows[0].submission='NOT_YET_SUBMITTED',
  s=>s.lineupEvidence[0].rows[0].submission='UNKNOWN',
  ...['Out','Doubtful','Questionable','Probable','UNKNOWN'].map(status=>s=>Object.assign(s.lineupEvidence[0].rows[0],{player:'Antetokounmpo,Giannis',status}))
 ]){
  const s=snapshot();s.lineupEvidence[0].rows[0].player='Other,Player';s.lineupEvidence.push(lineup('Confirmed'));change(s);
  assert.notEqual(readiness(body(),s).availability.status,'STARTER_VERIFIED');
 }
});

test('pregame evidence is rechecked at 30, 10 and 2 minutes, without multiplying concurrent reads',async()=>{
 let tick,calls=0;
 const service=createNbaPlayerEvidenceService({now:()=>tick,collectLineups:async()=>{calls++;return {lineupEvidence:[],sources:[]};},rosterService:{get:async()=>null}});
 for(const mark of [30,10,2]){
  tick=Date.parse(start)-mark*60_000-5_000;
  const before=await service.get(body());
  assert.equal(Date.parse(before.expiresAt),Date.parse(start)-mark*60_000);
  tick+=5_000;
  const old=calls,[a,b]=await Promise.all([service.get(body()),service.get(body())]);
  assert.equal(a,b);assert.notEqual(a,before);assert.equal(calls,old+1);
  await service.get(body());assert.equal(calls,old+1);
 }
});

test('a collection started before the final checkpoint is not cached as a post-checkpoint attempt',async()=>{
 let tick=Date.parse(start)-125_000,calls=0;
 const service=createNbaPlayerEvidenceService({now:()=>tick,collectLineups:async()=>{if(++calls===1)tick+=6_000;return {lineupEvidence:[],sources:[]};},rosterService:{get:async()=>null}});
 const a=await service.get(body());
 assert.ok(Date.parse(a.expiresAt)<=tick);
 const b=await service.get(body());
 assert.notEqual(a,b);assert.equal(calls,2);
 assert.equal(readiness(body(),b,tick).evidenceCheckedAt,b.fetchedAt);
});
