import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGameLog,historyService} from '../../sharp-service/lib/nba-manual-history.js';
import {compareSides,project,createLogLoader} from '../../sharp-service/nba-manual-model.js';
const now=Date.parse('2026-12-19T16:00Z'),day=86400000;
const row={player:'Test Player',team:'DEN',market:'PTS',line:20.5,over:-110,under:-110,start:'2026-12-20T02:00Z'};
const team={espnTeamId:'7'};
const roster={...team,status:'AVAILABLE',players:[{name:row.player,espnPlayerID:'42'}],expiresAt:new Date(now+60000).toISOString()};
function fixture(){
  const events={},list=[];
  for(let i=1;i<=20;i++){
    const id=String(i);
    events[id]={id,gameDate:new Date(now-i*day).toISOString(),team:{id:'7'},leagueAbbreviation:'NBA',gameResult:'W'};
    list.push({eventId:id,stats:['31','2-6','6','4',String(i%2?21:20)]});
  }
  return {filters:[{name:'league',value:'nba'},{name:'season',value:'2027'}],
    labels:['MIN','3PT','REB','AST','PTS'],events,
    seasonTypes:[{displayName:'2026-27 Regular Season',categories:[{events:list}]}]};
}
const history={games:parseGameLog(fixture(),team,now),asOf:now};
test('log excludes wrong team, nonfinal, future, conflicts and duplicate appearances',()=>{
  const d=fixture(),list=d.seasonTypes[0].categories[0].events;
  list.push(list[0],{...list[1],stats:['33','3-4','10','8','26']});
  d.events[3].gameResult='';
  d.events[4].gameDate=row.start;
  d.events[5].team.id='8';
  const games=parseGameLog(d,team,now);
  assert.equal(games.length,16);
  assert.equal(games[0].PRA,31);
  assert.equal(games[0]['3PT'],2);
  d.seasonTypes[0].displayName='2026-27 Preseason';
  assert.deepEqual(parseGameLog(d,team,now),[]);
});
test('price-independent estimates respect higher thresholds and paired PRA',()=>{
  const baseline=project(row,history,now);
  assert.deepEqual(project({...row,over:250,under:-300},history,now),baseline);
  assert.ok(baseline.mean>20.5&&baseline.mean<21);
  assert.ok(baseline.over>project({...row,line:21.5},history,now).over);
  assert.equal(baseline.productionEligible,false);
  for(const [market,line] of [['AST',4.5],['REB',6.5],['3PT',1.5],['PRA',30.5]]){
    const m=project({...row,market,line},history,now);
    assert.ok(m.over>0&&m.over<1);
    if(market==='PRA')assert.ok(Math.abs(m.mean-baseline.mean-10)<1e-8);
  }
  assert.equal(project({...row,line:20},history,now).over,undefined);
});
test('suppress stale, thin or unstable minutes and market comparisons',()=>{
  const games=history.games;
  for(const h of [null,{games,asOf:now-301000},{...history,games:games.slice(0,9)},
    {...history,games:games.slice(10)},{...history,games:games.map((g,i)=>i<3?{...g,minutes:4}:g)}])
    assert.equal(project(row,h,now).over,undefined);
  assert.deepEqual(compareSides({over:0.7},{status:'NOT_COMPARABLE'},row),[]);
});
test('positive market gap can fall short of the offered price',()=>{
  const [a,b]=compareSides({over:0.51},{status:'COMPARABLE',marketProbability:0.5},row);
  assert.ok(a.gap>0&&a.margin<0);
  assert.equal(a.required,110/210);
  assert.equal(a.gap,-b.gap);
  assert.equal(a.probability+b.probability,1);
});
test('client and service coalesce requests and reject mismatched athletes',async()=>{
  let reads=0;
  const service=historyService({clock:()=>now,rosters:{get:async()=>roster},fetcher:async url=>{
    assert.ok(url.endsWith('/42/gamelog'));reads++;return Response.json(fixture());
  }});
  const load=createLogLoader(async url=>Response.json(await service(Object.fromEntries(new URL(url,'https://example.org').searchParams))),()=>now);
  assert.equal(await service({team:'DEN',athlete:'17'}),null);
  assert.equal(await load(row,{...roster,players:[...roster.players,...roster.players]}),null);
  const [a,b]=await Promise.all([load(row,roster),load(row,roster)]);
  assert.equal(a.games.length,20);
  assert.deepEqual(a,b);
  assert.equal(reads,1);
});

const fact=(diff,metric='points',sampleSize=20)=>({metric,diff,sampleSize});
const scenario=(facts,status='Available')=>project(row,history,now,{status,defense:{complete:true,facts}});
test('defense respects the market, shrinkage, cap, conflicting positions and sample floor',()=>{
  const base=project(row,history,now);
  assert.equal(scenario([fact(10),fact(-2)]).mean,base.mean);
  assert.equal(scenario([fact(15,'assists')]).mean,base.mean);
  assert.equal(scenario([fact(100,'points',4)]).mean,base.mean);
  assert.ok(Math.abs(scenario([fact(300)]).mean/base.mean-1.05)<1e-8);
  assert.ok(Math.abs(scenario([fact(-4),fact(-20)]).mean/base.mean-0.98)<1e-8);
  assert.ok(scenario([fact(-10)]).over<base.over);
});
test('PRA uses component effects without breaking the paired game',()=>{
  const pra={...row,market:'PRA',line:30.5};
  const model=project(pra,history,now,{defense:{complete:true,facts:[fact(10,'assists'),fact(-10,'rebounds')]}});
  assert.ok(Math.abs(model.mean-model.baseMean+0.1)<1e-8);
  assert.equal(model.productionEligible,false);
});
test('minutes respond to recent role while injury gates prevent unsupported edges',()=>{
  const changed={...history,games:history.games.map((g,i)=>({...g,minutes:i<5?36:30}))};
  const m=project(row,changed,now,{status:'Not listed'});
  assert.ok(m.minutes>m.baseMinutes&&m.minutes<=36&&m.mean>m.baseMean);
  for(const status of ['Out · illness','Doubtful'])assert.equal(scenario([],status).mean,undefined);
  for(const status of ['Unknown','Probable','Questionable','Available · minutes restriction'])
    assert.equal(scenario([],status).conditional,true);
  const gap={...history,games:history.games.map((g,i)=>({...g,time:g.time-7*day,minutes:i<2?26:32}))};
  const capped=project(row,gap,now,{status:'Available · Injury/Illness'});
  assert.equal(capped.minutes,26);
  assert.equal(capped.conditional,true);
  assert.ok(capped.mean<capped.baseMean);
  assert.equal(project(row,gap,now,{status:'Available'}).injuryReturn,false);
});
