import assert from 'node:assert/strict';
import test from 'node:test';
import {singles29} from '../dec29.js';
import {liveScores,collect} from '../handlers/slipfinals.js';

test('five tracked props with exact thresholds',()=>{
 assert.equal(singles29.length,5);
 singles29.forEach((leg,i)=>{
  assert.equal(leg.hit({actual:[2,2,4,5,8][i]}),true);
  assert.equal(leg.hit({actual:[1,1,3,6,7][i]}),false);
 });
});

test('Dec 29 live and final stats use made threes and correct teams',async()=>{
 const nba=(displayName,three,ast=0,reb=0)=>({labels:['3PT','AST','REB'],athletes:[{athlete:{displayName},stats:[three,ast,reb]}]});
 const events=[
  ['CHI','ATL',[nba('Matas Buzelis','2-7')],[nba('Dyson Daniels','0-0',4)]],
  ['MIL','OKC',[],[nba('Jared McCain','2-9'),nba('Isaiah Hartenstein','0-0',0,8)]],
  ['HOU','LAL',[],[nba('Austin Reaves','0-0',0,5)]]
 ].map(([a,h,x,y],i)=>{
  const teams=[a,h].map(abbreviation=>({abbreviation}));
  const c={date:'2026-12-30T01:00:00Z',competitors:teams.map((team,j)=>({team,homeAway:j?'home':'away',score:String(10+j)})),status:{type:{state:'in',completed:false}}};
  return {header:{id:String(i+1),competitions:[c]},boxscore:{players:teams.map((team,j)=>({team,statistics:j?y:x}))}};
 });
 const get=async url=>{
  if(url.includes('scoreboard')){
   assert.match(url,/dates=20261229/);
   return {events:events.map(e=>e.header)};
  }
  return events[Number(url.split('=').pop())-1];
 };
 const live=await liveScores(get,29);
 assert.equal(live.slip,'kalshi-20261229');
 assert.deepEqual((await collect({},get,29)).finals,{});
 for(const e of events)e.header.competitions[0].status.type={state:'post',name:'STATUS_FINAL',completed:true};
 const {finals}=await collect({},get,29);
 for(const l of singles29){
  assert.equal(live.events[l.matchup].players[l.player],finals[l.key].actual);
  assert.ok(l.hit(finals[l.key]));
 }
 for(const e of events)e.header.competitions[0].date='2026-12-28T01:00:00Z';
 assert.deepEqual((await collect({},get,29)).finals,{});
});
