import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreboard,horizon,officialClose,officialResult,buildHistory,predict} from '../../supabase/functions/nba-spread-shadow/model.js';

const tip='2026-12-20T00:00:00.000Z';
const now=Date.parse(tip)-360000;
const home='1610612737',away='1610612753';
const event={id:'123',date:tip,season:{type:2,year:2027},status:{type:{name:'STATUS_SCHEDULED'}},
 competitions:[{competitors:[{team:{abbreviation:'ATL'},homeAway:'home',score:'110'},
 {team:{abbreviation:'ORL'},homeAway:'away',score:'99'}],odds:[{provider:{id:'100'},pointSpread:{
 home:{open:{line:'-4.5'},close:{line:'-3.5',odds:'-115'}},
 away:{open:{line:'+4.5'},close:{line:'+3.5',odds:'-105'}}}}]}]};
const record={event_id:'123',nba_id:'0022600397',home:'ATL',away:'ORL',tip};
const scheduled={game_id:record.nba_id,game_date:new Date('2026-12-19'),start_time:new Date(tip),
 season:2027,home_team_id:home,away_team_id:away,arena_city:'Atlanta'};

test('capture horizon gates and explicit pregame quote only',()=>{
 assert.equal(horizon(tip,now),'pregame');
 assert.equal(horizon(tip,now-1800000),'early');
 for(const m of [0,4,9,14,61])assert.equal(horizon(tip,Date.parse(tip)-60000*m),null);
 assert.equal(scoreboard(event).quote.line,-3.5);
 const bad=structuredClone(event);
 bad.competitions[0].odds[0].pointSpread.home.close.line=null;
 assert.equal(scoreboard(bad).quote,undefined);
 const live=scoreboard({...event,status:{type:{name:'STATUS_IN_PROGRESS'}}});
 assert.equal(live.quote,undefined);
 assert.equal(live.final,undefined);
 const final=scoreboard({...event,status:{type:{name:'STATUS_FINAL',completed:true}}});
 assert.deepEqual(final.final,[110,99]);
 assert.equal(final.quote,undefined);
});

test('only exact event, teams, provider and available prices supply closes',()=>{
 const q={game_id:record.nba_id,espn_event_id:'123',provider_id:'100',home_team_id:home,
  away_team_id:away,close_spread:-4,close_home_spread_odds:-112,close_away_spread_odds:-108};
 assert.equal(officialClose(record,[q]).home_line,-4);
 for(const patch of [{provider_id:'58'},{espn_event_id:'124'},{home_team_id:away},{close_spread:null},{close_home_spread_odds:null}])
  assert.equal(officialClose(record,[{...q,...patch}]),null);
 assert.equal(officialClose(record,[q,q]),null);
});

test('NBA logs recover exact finals, void reschedules and reject partial scores',()=>{
 const logs=[home,away].map((team_id,i)=>({...scheduled,team_id,pts:110-i}));
 assert.equal(officialResult(record,[scheduled],logs).home_score,110);
 assert.equal(officialResult(record,[scheduled],logs.slice(1)),null);
 assert.equal(officialResult({...record,tip:'2026-12-21T00:00Z'},[scheduled],logs).outcome,'VOID');
});

test('live input preserves neutral-site history flag and refuses hindsight',()=>{
 const history=buildHistory([{schedule:[{...scheduled,neutral_site:true}],teams:[],players:[]}]);
 assert.equal(history[0].neutral,true);
 assert.throws(()=>predict(scoreboard(event),history,[],[],Date.parse(tip)),/ineligible/);
 assert.throws(()=>predict(scoreboard(event),[],[],[],now),/schedule mismatch/);
});
