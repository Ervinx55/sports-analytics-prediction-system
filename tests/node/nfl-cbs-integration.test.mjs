import test from 'node:test';
import assert from 'node:assert/strict';
import {loadNflInjuryData,nflInjuryEvidence,nflInjurySourceHealth,parseNflInjuryCsv} from '../../sharp-service/lib/nfl-injury-evidence.js';

const at='2026-11-29T16:00:00.000Z';
const csv='season,game_type,team,week,gsis_id,position,full_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status\n2026,REG,CIN,12,00-0036410,WR,Tee Higgins,Hamstring,,Questionable,Hamstring,,Did Not Participate In Practice\n';
const cbs={contract:'cbs-nfl-injury-evidence-v1',source:'CBS_SPORTS',sourceUrl:'https://www.cbssports.com/nfl/injuries/',season:2026,status:'AVAILABLE',fetchedAt:at,rows:[{team:'CIN',playerName:'Tee Higgins',position:'WR',cbsPlayerId:'2809208',sourceUpdatedDate:'2026-11-27',sourceUpdatedDateText:'Fri, Nov 27',datePrecision:'day',dateYearBasis:'PAGE_SEASON',week:12,opponent:'NO',venue:'home',hasGameReference:true,cbsStatus:'Questionable',privateFixtureMarker:'RAW_SOURCE_ROWS'}],rowCount:1,teamCount:1,latestSourceUpdatedDate:'2026-11-27',datePrecision:'day'};

test('combined NFL source health retains CBS provenance without exposing either raw dataset',()=>{
 const primary=parseNflInjuryCsv(csv,{season:2026,fetchedAt:at});
 const result=nflInjurySourceHealth({...primary,cbs});
 assert.equal(result.status,'AVAILABLE');assert.equal(result.cbs.status,'AVAILABLE');
 assert.equal(result.cbs.source,'CBS_SPORTS');assert.equal(result.cbs.fetchedAt,at);
 assert.equal('rows' in result,false);assert.equal('rows' in result.cbs,false);
 assert.equal(JSON.stringify(result).includes('RAW_SOURCE_ROWS'),false);
});

test('an available secondary page cannot supply an unverified primary player or game identity',()=>{
 const data={...parseNflInjuryCsv(csv,{season:2026,fetchedAt:at}),cbs};
 const result=nflInjuryEvidence({data,season:2026,schedule:[],homeTeam:'CIN',awayTeam:'NO',startsAt:'2026-11-29T18:00:00.000Z',asOf:at,playerId:'00-0036410',team:'CIN'});
 assert.equal(result.status,'UNAVAILABLE');assert.equal(result.reason,'INJURY_GAME_IDENTITY_UNVERIFIED');
 assert.deepEqual(result.cbs.comparisons,[]);assert.equal(result.cbs.productionEligible,false);
 assert.equal(result.cbs.reason,'CBS_GAME_IDENTITY_UNVERIFIED');
 assert.equal(result.participationConfirmed,false);assert.equal(result.finalInactivesVerified,false);
});

test('the combined matcher retains primary evidence and requires the originally requested full name',()=>{
 const data={...parseNflInjuryCsv(csv,{season:2026,fetchedAt:at}),cbs};
 const args={data,season:2026,schedule:[{game_id:'2026_12_NO_CIN',season:2026,week:12,game_type:'REG',gameday:'2026-11-29',home_team:'CIN',away_team:'NO'}],homeTeam:'CIN',awayTeam:'NO',startsAt:'2026-11-29T18:00:00.000Z',asOf:at,playerId:'00-0036410',team:'CIN',playerName:'Tee Higgins'};
 const result=nflInjuryEvidence(args),{cbs:supplemental,...primary}=result;
 assert.equal(supplemental.comparisons.length,1);assert.equal(supplemental.comparisons[0].comparison,'AGREE');
 assert.deepEqual(primary,nflInjuryEvidence({...args,data:{...data,cbs:undefined}}));
 const wrongName=nflInjuryEvidence({...args,playerName:'Tee Higgins Jr.'});
 assert.equal(wrongName.cbs.comparisons.length,0);assert.equal(wrongName.cbs.excludedReasons.CBS_TARGET_PLAYER_MISMATCH,1);
});

test('CBS access failure leaves the current primary NFL reports available and is not retried',async t=>{
 t.mock.method(Date,'now',()=>Date.parse(at));
 const primaryCache=globalThis.__edgeLabNflInjuryDataCache,cbsCache=globalThis.__edgeLabCbsNflInjuryCache;
 globalThis.__edgeLabNflInjuryDataCache=new Map();globalThis.__edgeLabCbsNflInjuryCache=new Map();
 t.after(()=>{globalThis.__edgeLabNflInjuryDataCache=primaryCache;globalThis.__edgeLabCbsNflInjuryCache=cbsCache;});
 const requests=[];t.mock.method(globalThis,'fetch',async input=>{
  const url=String(input);requests.push(url);
  return url==='https://www.cbssports.com/nfl/injuries/'?new Response('Access denied',{status:403}):new Response(csv);
 });
 const result=await loadNflInjuryData(2026);
 assert.equal(result.status,'AVAILABLE');assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].reportStatus,'Questionable');
 assert.equal(result.cbs.status,'UNAVAILABLE');assert.deepEqual(result.cbs.rows,[]);
 assert.equal(requests.filter(url=>url==='https://www.cbssports.com/nfl/injuries/').length,1);
 assert.equal(result.adjustmentApplied,false);assert.equal(result.productionEligible,false);
});
