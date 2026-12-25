import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
import {offeredPrice,hasComparison} from '../../sharp-service/prop-comparisons.js';
import {recoverNflHistory} from '../../sharp-service/lib/prop-recovery.js';

test('visible prop checks recover without a click and coalesce simultaneous updates',async()=>{
 let calls=0,clock=Date.now();
 const loader=createResearchLoader({now:()=>clock,fetchImpl:async()=>{
  calls++;
  return Response.json({events:[],generatedAt:new Date(clock).toISOString()},{status:calls===1?503:200});
 }});
 await loader.load('NBA');
 assert.equal(loader.state.status,'error');
 clock+=59999;await loader.refreshDue();assert.equal(calls,1);
 clock++;await Promise.all([loader.refreshDue(),loader.refreshDue()]);
 assert.equal(loader.state.status,'ready');assert.equal(calls,2);
 clock+=210000;await loader.refreshDue();assert.equal(calls,3);
});
test('single offer comparison preserves absent no-vig value and rejects stale and conflicting prices',()=>{
 const row={provider:'SharpAPI',platformType:'sportsbook',period:'game',lineType:'MAIN',available:true,
 freshness:'CURRENT',priceCheck:{status:'NOT_COMPARABLE'},line:2.5,odds:-150,model:.63,market:null};
 assert.equal(offeredPrice(row),.6);assert.equal(hasComparison(row),true);assert.equal(row.market,null);
 for(const change of [{oppositeQuote:{}},{quoteConflict:true},{line:2},{freshness:'STALE'},{kind:'games'}])
  assert.equal(offeredPrice({...row,...change}),null);
});
test('Okonkwo roster alias requires matching ID and completed same-team games',async()=>{
 const now=Date.now(),events={},games=[];
 for(let i=0;i<7;i++){
  events[i]={id:String(i),gameDate:new Date(now-10000-i).toISOString(),team:{id:i?'WAS':'OTHER'},gameResult:'W',leagueAbbreviation:'NFL'};
  games.push({eventId:String(i),stats:[String(i)]});
 }
 const log={names:['receptions'],filters:[{name:'season',value:2026}],events,
  seasonTypes:[{displayName:'2026 Regular Season',categories:[{events:games}]}]};
 async function run(espnPlayerID){
  const player={prop:{playerName:'Chigoziem Okonkwo',statID:'receiving_receptions'}};
  await recoverNflHistory([{matchup:{home:{name:'WAS'},away:{name:'SEA'}},players:[player]}],[],2026,{
   now,read:async()=>Response.json(log),rosters:{get:async(_,team)=>({status:'AVAILABLE',expiresAt:new Date(now+60000).toISOString(),
    espnTeamId:team,players:team==='WAS'?[{displayName:'Chig Okonkwo',espnPlayerID}]:[]})}});
  return player.playerSample;
 }
 assert.equal(await run('123'),undefined);
 assert.deepEqual(await run('4360635'),[1,2,3,4,5,6]);
});
