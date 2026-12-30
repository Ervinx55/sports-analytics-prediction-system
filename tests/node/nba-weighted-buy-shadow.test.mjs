import test from 'node:test';
import assert from 'node:assert/strict';
import {freezeBuyShadow, buyShadowReport} from '../../sharp-service/lib/nba-buy-shadow.js';
import {pair,report} from '../../sharp-service/lib/nba-pair-model.js';

const now=Date.parse('2026-12-30T16:00:00Z');
const tip='2026-12-31T00:00:00Z';
const f={game:'1',athlete:'10',team:'3',market:'AST',type:'MAIN',line:4.5,book:'draftkings',
 start:tip,espnTip:tip,over:-110,under:-110,baseline:.75,fair:.5,v3:.55,v3Side:'PASS',flags:[]};
const at=new Date(now).toISOString();
const explicit={contract:'nba-prop-readiness-v1',identityStatus:'PROVIDER_ROSTER_MATCHED',evidenceCheckedAt:at,
 availability:{status:'AVAILABLE',sourceUrl:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-30_10AM.pdf',publishedAt:'2026-12-30T15:30:00Z',retrievedAt:at}};
const row=(forecast=f,grade=null)=>({forecast,grade,tip,captured:at});

test('paired prices, frozen availability weighting and production disabled',()=>{
 const a=freezeBuyShadow(f,explicit,now), b=freezeBuyShadow(f,null,now);
 assert.equal(a.availability.status,'AVAILABLE');
 assert.equal(a.weight,1);assert.equal(b.weight,.5);
 assert.equal(b.decisions.weighted.probability,.625);
 assert.equal(b.decisions.weighted.side,'OVER');
 assert.equal(a.productionEligible,false);assert.equal(a.productionWeight,0);
 assert.equal(f.buyShadow,undefined);
 assert.equal(freezeBuyShadow({...f,fair:.6},null,now),null);
 assert.equal(freezeBuyShadow({...f,under:null},null,now),null);
 assert.equal(freezeBuyShadow(f,explicit,Date.parse(tip)),null);
});

test('unknown or stale evidence is not treated as clearance and hard conflicts block research selection',()=>{
 for(const evidence of [{...explicit,evidenceCheckedAt:'2026-12-30T14:00:00Z'}, {...explicit,identityStatus:'UNVERIFIED'}, {...explicit,availability:{...explicit.availability,status:'STARTER_VERIFIED'}}]){
  assert.equal(freezeBuyShadow(f,evidence,now).weight,.5);
 }
 for(const status of ['OUT','DOUBTFUL','QUESTIONABLE','SOURCE_CONFLICT']){
  const s=freezeBuyShadow(f,{...explicit,availability:{...explicit.availability,status}},now);
  assert.equal(s.decisions.weighted.side,'PASS');assert.equal(s.decisions.strict.side,'PASS');
  assert.ok(s.reasons.includes('AVAILABILITY_HOLD'));
 }
});

test('freeze prospective cohorts, retain legacy replay separately, count first main quote only',()=>{
 const frozen={...f,buyShadow:freezeBuyShadow(f,null,now)};
 const legacy={...f,athlete:'11'};
 const records=[row(frozen,{status:'FINAL',win:true}),row(frozen,{status:'FINAL',win:false}),row(legacy,{status:'FINAL',win:false}),row({...frozen,athlete:'13',buyShadow:freezeBuyShadow({...frozen,athlete:'13'},null,now)},{status:'DNP'})];
 const before=JSON.stringify(records),result=buyShadowReport(records);
 const live=result.groups.find(g=>g.cohort==='prospective'&&g.type==='MAIN'&&g.market==='all');
 const replay=result.groups.find(g=>g.cohort==='replay'&&g.type==='MAIN'&&g.market==='all');
 assert.equal(live.captured,2);assert.equal(live.dnp,1);
 assert.equal(live.variants.weighted.picks,1);assert.equal(live.variants.weighted.wins,1);
 assert.equal(replay.captured,1);assert.equal(replay.variants.weighted.roi,-1);
 assert.equal(replay.variants.weighted.drawdown,1);
 assert.equal(live.variants.weighted.clv,null);
 assert.equal(JSON.stringify(records),before);
});

test('pending rows never create fake ROI, freeze attached on new pairs only',()=>{
 const history={asOf:now,games:Array.from({length:10},(_,i)=>({time:now-(i+1)*86400000,minutes:30,AST:4+i%4}))};
 const newPair=pair(f,history,now);
 assert.ok(newPair.buyShadow);assert.equal(newPair.productionEligible,false);
 const r=report([row(newPair)]);
 const g=r.buyShadow.groups.find(x=>x.cohort==='prospective'&&x.market==='all'&&x.type==='MAIN');
 assert.equal(g.pending,1);assert.equal(g.variants.weighted.roi,null);
 assert.equal(g.variants.weighted.drawdown,null);assert.equal(g.variants.weighted.brier,null);
 assert.equal(g.variants.weighted.clv,null);
});

test('the saved V3 benchmark is not silently recomputed and corrupt frozen records fail closed',()=>{
 const f2={...f,v3:.61,v3Side:'OVER'};
 const frozen={...f2,buyShadow:freezeBuyShadow(f2,null,now)};
 const r=buyShadowReport([row(frozen,{status:'FINAL',win:true}),row({...frozen,athlete:'99'})]);
 const g=r.groups.find(x=>x.cohort==='prospective'&&x.type==='MAIN'&&x.market==='all');
 assert.equal(r.invalid,1);
 assert.equal(g.variants.currentV3.picks,1);
 assert.equal(g.variants.currentV3.wins,1);
 assert.equal(g.marketCounts.AST,1);
 assert.equal(g.availabilityCounts.UNKNOWN,1);
});
