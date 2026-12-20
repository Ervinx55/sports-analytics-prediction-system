import test from 'node:test';
import assert from 'node:assert/strict';
import {markets,extract} from '../../supabase/functions/nba-sharp-collect/pairs.mjs';
const t=Date.parse('2026-12-20T01:00:00Z');
function sample(){
 const odds={};
 markets.forEach((key,i)=>{
  const q={available:true,spread:i?-4:4,overUnder:225.5,odds:'-110',lastUpdatedAt:new Date(t).toISOString()};
  odds[key]={byBookmaker:{pinnacle:q,circa:{...q},bookmakereu:{...q}}};
 });
 return {leagueID:'NBA',teams:{home:{names:{short:'SA'}},away:{names:{short:'DEN'}}},status:{started:false,startsAt:new Date(t+3600000).toISOString()},odds};
}
test('paired sharp quotes preserve prices and provider times',()=>{
 const {rows:[r],counts}=extract([sample()],t);
 assert.equal(r.h,'SAS');
 assert.deepEqual(r.books.pinnacle.slice(0,4),[4,-4,-110,-110]);
 assert.equal(r.totals.circa[0],225.5);
 assert.equal(counts.bookmakereu.total,1);
});
test('reject one-sided, stale, skewed, future and crossed pairs',()=>{
 for(const patch of [{available:false},{lastUpdatedAt:new Date(t-610000).toISOString()},{lastUpdatedAt:new Date(t-121000).toISOString()},{lastUpdatedAt:new Date(t+1).toISOString()},{spread:''},{odds:0},{spread:-4}]){
  const e=sample();
  Object.assign(e.odds[markets[0]].byBookmaker.circa,patch);
  delete e.odds[markets[2]].byBookmaker.pinnacle;
  const {rows:[r]}=extract([e],t);
  assert.equal(r.books.circa,undefined);
  assert.equal(r.totals.pinnacle,undefined);
 }
});
test('no live, duplicated or late events',()=>{
 const e=sample();
 assert.throws(()=>extract([e,e],t));
 assert.equal(extract([e],t+3500000).rows.length,0);
 e.status.started=true;
 assert.equal(extract([e],t).rows.length,0);
});

import {boardPairs} from '../../supabase/functions/nba-sharp-collect/pairs.mjs';
test('protected board preserves missing books and rejects stale provider cache',()=>{
 const q={available:true,odds:-110,line:219.5,updatedAt:new Date(t).toISOString()};
 const side={books:{pinnacle:q,draftkings:q}};
 const page={source:'SharpAPI',providerObservations:[{provider:'SharpAPI',league:'NBA',fetchedAt:q.updatedAt}],
  events:[{league:'NBA',startsAt:sample().status.startsAt,status:{started:false},
   matchup:{home:{short:'CLE'},away:{short:'BOS'}},markets:{total:{over:side,under:side}}}]};
 const result=boardPairs(page,t);
 assert.equal(result.counts.pinnacle.total,1);
 assert.equal(result.counts.circa.total,0);
 page.providerObservations[0].cacheStatus='STALE';
 assert.equal(boardPairs(page,t).rows.length,0);
});
