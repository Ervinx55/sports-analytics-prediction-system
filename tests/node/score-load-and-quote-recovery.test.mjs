import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv} from '../../sharp-service/lib/nfl-model.js';
import {upcomingScoring} from '../../sharp-service/api/nflmodel.js';
import {quoteFallback} from '../../sharp-service/api/nbaprops.js';

test('team-only CSV path keeps all QB ranks, alternate column names and quoted fields',()=>{
 const csv='team,pos_abb,pos_name,position,pos_rank,player_name\r\nCIN,QB,,,1,"A, B"\r\nCIN,WR,QB,,1,Receiver\nCIN,,qb,,2,"Two\nLines"\nCIN,,,QB,1,Conflict';
 const all=parseCsv(csv);
 assert.equal(all.length,4);
 assert.deepEqual(parseCsv(csv,true),[all[0],all[2],all[3]]);
});
test('schedule preview uses only final previous weeks and expires at kickoff',()=>{
 const prior={season:'2026',game_type:'REG',week:'1',game_id:'2026_01_BAL_CIN',gameday:'2026-09-13',gametime:'13:00',home_team:'CIN',away_team:'BAL',home_score:'20',away_score:'17',result:'3'};
 const next={...prior,week:'2',game_id:'2026_02_BAL_CIN',gameday:'2026-09-20',home_score:'',away_score:'',result:''};
 const schedule=[prior,next],now=Date.parse('2026-09-18T12:00:00Z');
 const {games}=upcomingScoring(schedule,now);
 assert.equal(games.length,1);
 assert.equal(games[0].context.home.windows[0].pointsFor,20);
 assert.equal(games[0].context.away.windows[0].pointsFor,17);
 assert.equal(upcomingScoring(schedule,Date.parse(games[0].startsAt)).games.length,0);
 assert.equal(upcomingScoring([next],now).games.length,0);
});
test('NBA failover retains source identity, never promotes quotes, and reports exhaustion',async()=>{
 const down={status:503,body:{reason:'NBA_QUOTE_PROVIDER_UNAVAILABLE',events:[]}};
 const result=await quoteFallback(down,{},async()=>{throw Error('unavailable')},async()=>({status:200,body:{events:[{}],source:'SharpAPI'}}));
 assert.equal(result.body.source,'SharpAPI');
 assert.equal(result.body.productionEligible,false);
 assert.equal(result.body.productionWeight,0);
 assert.equal(result.body.partialCoverage,true);
 assert.equal(await quoteFallback(down,{},async()=>null,async()=>down),down);
});
