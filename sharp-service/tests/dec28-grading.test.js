import assert from 'node:assert/strict';
import test from 'node:test';
import {filled4,filled8,singles28} from '../dec28.js';
import {liveScores,collect} from '../handlers/slipfinals.js';

test('two Dec 28 tickets and eight distinct singles with precise boundaries',()=>{
 assert.equal(filled4.length,4);
 assert.deepEqual(filled8.slice(0,4),filled4);
 assert.equal(singles28.length,8);
 assert.equal(new Set(singles28.map(l=>l.key)).size,8);
 for(const sport of ['NFL','NBA'])assert.equal(singles28.filter(l=>l.sport===sport).length,4);
 const wins=[4,7,324,70,11,4,89,150],losses=[3,8,325,69,12,3,90,149];
 singles28.forEach((l,i)=>{
  assert.equal(l.hit({actual:wins[i]}),true,l.label);
  assert.equal(l.hit({actual:losses[i]}),false,l.label);
 });
});

test('Dec 28 feed keeps live stats separate and grades only matching final events',async()=>{
 const group=(name,labels,displayName,stats)=>({name,labels,athletes:[{athlete:{displayName},stats}]});
 const nba=(name,ast,reb)=>group('statistics',['AST','REB'],name,[ast,reb]);
 const events=[
  ['CLE','BOS',[nba('Donovan Mitchell',7,1),nba('Jarrett Allen',2,11)],[nba('Derrick White',4,5)]],
  ['NOP','TOR',[nba('Yves Missi',0,4)],[]],
  ['NYG','DET',[group('passing',['YDS'],'J.J. McCarthy',[150]),group('rushing',['YDS'],'Cam Skattebo',[89])],
   [group('passing',['YDS'],'Jared Goff',[324]),group('rushing',['YDS'],'Jahmyr Gibbs',[70])]]
 ].map(([a,h,x,y],i)=>{
  const teams=[a,h].map(abbreviation=>({abbreviation}));
  const c={date:'2026-12-29T01:00:00Z',competitors:teams.map((team,j)=>({team,homeAway:j?'home':'away',score:String(10+j)})),status:{type:{state:'in',completed:false}}};
  return {header:{id:String(i+1),competitions:[c]},boxscore:{players:teams.map((team,j)=>({team,statistics:j?y:x}))}};
 });
 const get=async url=>{
  if(url.includes('scoreboard')){
   assert.match(url,/dates=20261228/);
   return {events:events.filter((_,i)=>(i===2)===url.includes('/nfl/')).map(e=>e.header)};
  }
  return events[Number(url.split('=').pop())-1];
 };
 const live=await liveScores(get,28);
 assert.equal(live.slip,'kalshi-20261228');
 assert.deepEqual((await collect({},get,28)).finals,{});
 for(const e of events)e.header.competitions[0].status.type={state:'post',name:'STATUS_FINAL',completed:true};
 const {finals}=await collect({},get,28);
 for(const l of singles28){
  assert.equal(live.events[l.matchup].players[l.player],finals[l.key].actual);
  assert.ok(l.hit(finals[l.key]));
 }
 for(const e of events)e.header.competitions[0].date='2026-12-28T01:00:00Z';
 assert.deepEqual((await collect({},get,28)).finals,{});
});
