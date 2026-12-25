import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorIndex,statusFor,adjustedReturn,workload,createReturnMonitor} from '../../sharp-service/return-monitor.js';
import {injuryRows} from '../../sharp-service/lib/return-feed.js';
import {applyPitchReport} from '../../sharp-service/api/propmodel.js';
import {snapProfiles} from '../../sharp-service/lib/prop-recovery.js';
const now=Date.parse('2026-12-25T20:00Z');
const row={sport:'NBA',player:'Test Player',home:'Boston Celtics',away:'Miami Heat',startsAt:'2026-12-26T01:00Z',
 market:.51,model:.7,line:9.5,period:'game',lineType:'MAIN',side:'OVER',available:true,freshness:'CURRENT',
 historyMatch:{team:'Boston Celtics',athlete:'12',minutesPlayed:Array(8).fill(30)},playerSample:Array(8).fill(12)};
const entry={player:row.player,team:row.home,athlete:'12',status:'Active',reportedAt:now-30000,note:'Player will play 18 minutes Friday.'};
const feed={sport:'NBA',asOf:now,rows:[entry]};
const pdf=status=>({publishedAt:new Date(now).toISOString(),retrievedAt:new Date(now).toISOString(),sha256:'a'.repeat(64),
 url:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_example.pdf',rows:[{player:'Player,Test',team:'BostonCeltics',
 gameDate:'12/25/2026',gameTime:'08:00(ET)',matchup:'MIA@BOS',submission:'SUBMITTED',status}]});
test('official out withdraws a model, new active report adjusts workload and retains price',()=>{
 const run=status=>adjustedReturn(row,statusFor(row,monitorIndex('NBA',feed,pdf(status),now),now));
 const out=run('Out'),active=run('Available');
 assert.equal(out.model,null);assert.equal(out.market,.51);
 assert.equal(active.model,.1);assert.equal(active.market,.51);assert.equal(active.productionEligible,false);
 assert.match(active.returnLabel,/18 min/);
 assert.equal(adjustedReturn({...row,side:'UNDER'},statusFor(row,monitorIndex('NBA',feed,null,now),now)).model,.9);
});
test('no player, team, time, or athlete crossovers',()=>{
 const index=monitorIndex('NBA',feed,null,now);
 for(const patch of [{player:'Other'},{home:'Other'},{startsAt:new Date(now).toISOString()},{historyMatch:{athlete:'99'}}])
  assert.equal(statusFor({...row,...patch},index,now),undefined);
 assert.equal(statusFor(row,index,now+121000),undefined);
 assert.equal(statusFor(row,monitorIndex('NBA',{...feed,rows:[]},null,now),now),undefined);
});
test('workload is separate from activation, injury speculation and starters',()=>{
 for(const note of ['Will start tonight','May play 15 minutes','Expected to play 15 minutes','Played 15 minutes yesterday','Will play 86 minutes'])assert.equal(workload(note,'NBA'),undefined);
 assert.deepEqual(workload('will play 12-18 minutes','NBA'),{low:12,high:18,cap:false});
 assert.equal(workload('will be on a 20-snap count','NFL').high,20);
 assert.equal(workload('will be on a 75-pitch limit','MLB').high,75);
 assert.equal(workload('will be on a 20-snap count','NBA'),undefined);
 assert.equal(workload('will play without a minutes restriction','NBA').full,true);
});
test('report identity, age, duplicate IDs and league switches',async()=>{
 const athlete={displayName:row.player,links:[{href:'https://www.espn.com/nba/player/_/id/12/player'}]};
 const raw={injuries:[{displayName:row.home,injuries:[{athlete,status:'Out',date:new Date(now).toISOString()}]}]};
 assert.equal(injuryRows(raw,now)[0].athlete,'12');
 assert.equal(injuryRows(raw,now+49*3600000).length,0);
 athlete.id='13';assert.equal(injuryRows(raw,now).length,0);
 let resolve,t=now,events=[];
 const m=createReturnMonitor({clock:()=>t,onChange:i=>events.push(i.sport),read:async url=>{
  if(url.includes('NHL'))await new Promise(r=>resolve=r);
  return Response.json({...feed,sport:'NFL'});
 }});
 const late=m.check('NHL');await m.check('NFL');resolve();await late;
 await m.check('NFL');assert.deepEqual(events,['NFL']);
 t+=30000;await m.check('NFL');assert.deepEqual(events,['NFL','NFL']);
});
test('MLB workload restrictions cannot authorize a play or replace missing lineup evidence',()=>{
 const projection={available:true,lambda:6,inputs:{pitchesPerStart:90}},update={volume:{high:60}};
 const result=applyPitchReport(projection,update,'pitching_strikeouts');
 assert.equal(result.lambda,4);assert.equal(result.returnScenario,true);
 assert.equal(applyPitchReport({available:false},update,'pitching_strikeouts').available,false);
 assert.equal(applyPitchReport(projection,{hold:true},'batting_hits').available,false);
});
test('NFL uses game-matched offensive snaps from past weeks',()=>{
 const games=Array.from({length:7},(_,i)=>({game_id:String(i),gameday:i===6?'2026-12-26':'2026-12-01',team:'SEA'}));
 const get=snapProfiles({snapCounts:games.map(g=>({...g,player:row.player,offense_snaps:'40'})),
  playerStats:games.map(g=>({...g,player_display_name:row.player,player_id:'12',season_type:'REG',receptions:'4'}))},games,new Date(now).toISOString());
 const profile=get({matchup:{home:{name:'Seattle Seahawks'},away:{name:'Los Angeles Rams'}}},{playerName:row.player,statID:'receiving_receptions'});
 assert.deepEqual(profile.units,Array(6).fill(40));
 assert.equal(adjustedReturn({...row,sport:'NFL',line:2.5,workloadSample:profile},{active:true,volume:workload('will play 20 snaps','NFL')}).model,.125);
});
