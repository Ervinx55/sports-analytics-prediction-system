import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyLeagueWindow} from '../../sharp-service/lib/empty-league.js';
import {attachRosterLabels} from '../../sharp-service/lib/public-rosters.js';
import {attachAlternates} from '../../sharp-service/lib/sharpapi-provider.js';
import {supplementalEstimate} from '../../sharp-service/research-estimates.js';

const now=Date.parse('2026-12-27T19:00Z'),iso=t=>new Date(now+t).toISOString();
test('empty MLS and WNBA windows require four successful, league-specific dates',async()=>{
 for(const [league,slug] of [['MLS','usa.1'],['WNBA','wnba']]){
  const run=async (bad,events=[],id=slug)=>{
   let count=0;
   const result=await emptyLeagueWindow(league,iso(0),iso(172800000),now,async url=>{
    assert.ok(url.includes('/'+slug+'/'));
    return {ok:++count!==bad,json:async()=>({leagues:[{slug:id}],events})};
   });
   assert.equal(count,4);return result;
  };
  assert.ok(await run(0));assert.equal(await run(1),false);assert.equal(await run(0,[{}]),false);
  assert.equal(await run(0,[],'wrong'),false);
 }
});
test('roster labels require a unique matchup and the correct athlete ID for aliases',async()=>{
 const p={espnPlayerID:'4688380',displayName:'Cam Ward',position:'QB'};
 const label=async(second,athlete=p)=>{
  const event={matchup:{home:{name:'Home'},away:{name:'Away'}},players:[{prop:{playerName:'Cameron Ward'}}]};
  await attachRosterLabels([event],'NFL',{get:async(_,teamName)=>({status:'AVAILABLE',teamName,espnTeamId:teamName,expiresAt:iso(10000),players:teamName==='Home'?[athlete]:second})},now);
  assert.equal(event.players[0].prop.playerID,undefined);
  return event.players[0].rosterLabel;
 };
 assert.equal((await label([])).position,'QB');
 assert.equal(await label([p]),undefined);
 assert.equal(await label([],{...p,espnPlayerID:'1'}),undefined);
});
test('alternate spreads cannot attach to a different game, period, book or main line',()=>{
 const main={line:3.5,period:'game'},event={providerEventID:'e',league:'NBA',sport:'BASKETBALL',startsAt:iso(60000),matchup:{home:{name:'A'},away:{name:'B'}},markets:{spread:{home:{books:{draftkings:main}}}}};
 const q={event_id:'e',league:'NBA',sport:'basketball',market_type:'point_spread',home_team:'A',away_team:'B',event_start_time:iso(60000),is_live:false,is_main_line:false,selection_type:'home',sportsbook:'draftkings',line:4.5,odds_american:-120,timestamp:iso(0)};
 attachAlternates([event],[q,...[{period:'1h'},{line:3.5},{home_team:'C'},{sportsbook:'fanduel'},{event_start_time:iso(30000)},{is_main_line:true}].map(x=>({...q,...x}))],'NBA');
 assert.equal(main.altLines.length,1);assert.equal(main.altLines[0].line,4.5);assert.equal(main.line,3.5);
});
test('college history matches the school field and excludes similar names',()=>{
 const row={sport:'NCAAB',eventID:'e',home:'Kentucky',away:'Gardner-Webb',startsAt:iso(60000),period:'game',kind:'games',marketType:'moneyline',side:'HOME',market:.55,available:true,freshness:'CURRENT',priceCheck:{status:'COMPARABLE'}};
 const data={league:'NCAAB',generatedAt:iso(0),productionEligible:false,games:[{time:now+60000,id:'e',home:'96',away:'2241',homeName:'Kentucky Wildcats',homeSchool:'Kentucky',awayName:"Gardner-Webb Runnin' Bulldogs",awaySchool:'Gardner-Webb'},...Array.from({length:12},(_,i)=>({time:now-i-1,id:String(i),home:i%2?'96':'2241',away:'9',game:[76,70]}))]};
 assert.ok(supplementalEstimate(row,data,now).model>0);
 assert.equal(supplementalEstimate({...row,home:'Kentucky State'},data,now).model,undefined);
});

import {offeredPrice} from '../../sharp-service/prop-comparisons.js';
test('one-sided alternate props only show the exact current break-even price',()=>{
 const row={lineType:'ALTERNATE',market:null,provider:'SharpAPI',platformType:'sportsbook',period:'game',
  freshness:'CURRENT',available:true,line:2.5,odds:150,priceCheck:{status:'NOT_COMPARABLE'},
  priceQuote:{lineType:'ALTERNATE',line:2.5,odds:150}};
 assert.equal(offeredPrice(row),.4);
 for(const patch of [{lineType:'MAIN'},{line:3.5},{odds:180}]){
  assert.equal(offeredPrice({...row,priceQuote:{...row.priceQuote,...patch}}),null);
 }
 assert.equal(offeredPrice({...row,oppositeQuote:{}}),null);
});
