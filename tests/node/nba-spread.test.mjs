import test from 'node:test';
import assert from 'node:assert/strict';
import {grade} from '../../scripts/nba-spread-grade.mjs';
import {spreadFeatures,spreadProjection} from '../../sharp-service/lib/nba-spread.js';
import {projectNbaGames} from '../../sharp-service/lib/nba-vnext-baseline.js';

const quote={actual:6,close:-5.5,homeOdds:-125,awayOdds:105};
test('settles signed home handicap using the selected closing price',()=>{
 assert.deepEqual(grade(quote,7),{side:'home',win:1,units:.8});
 assert.equal(grade(quote,4).units,-1);
 assert.equal(grade({...quote,actual:-3,close:2.5},-5).units,1.05);
 assert.equal(grade({...quote,close:-6},8).units,0);
 assert.equal(grade(quote,5.5),null);
 assert.equal(grade(quote,8,3),null);
 assert.equal(grade(quote,8.5,3).units,.8);
 for(const key of Object.keys(quote))assert.equal(grade({...quote,[key]:null},8),null);
});
const slate={home:'DEN',away:'LAL',startsAt:'2026-12-18T20:00:00Z'};
const date='2026-12-18';
const games=[9,11,13,15].map(d=>({date:'2026-12-'+String(d).padStart(2,'0'),
 home:'DEN',away:'LAL',homeScore:111,awayScore:101,completed:true,eventId:String(d),season:2027}));
const features=g=>spreadFeatures(g,date,2027)(slate);
test('replay reproduces original margin and excludes future or ineligible scores',()=>{
 const x=features(games);
 const report=projectNbaGames({historicalGames:games.map(g=>({...g,startsAt:g.date})),
  upcomingGames:[slate],asOf:date,historyComplete:true});
 assert.ok(Math.abs(report.rows[0].projectedHomeMargin-(2+x[1]))<1e-9);
 for(const change of [{date},{date:'2026-12-19'},{season:2026},{completed:false},{neutral:true},{date:'2026-10-01'}])
  assert.deepEqual(features([...games,{...games[0],eventId:'other',homeScore:140,...change}]),x);
 assert.equal(features(games.slice(1)),null);
 assert.equal(features([...games,games[0]]),null);
});
test('long window changes only long rating and back-to-back favors rested team',()=>{
 const x=features(games);
 const extended=features([...games,{...games[0],eventId:'old',date:'2026-11-01'}]);
 assert.equal(extended[1],x[1]);
 assert.notEqual(extended[2],x[2]);
 const y=features([...games,{...games[0],eventId:'last',date:'2026-12-17',home:'OKC'}]);
 assert.equal(y[3],1);
 const p=spreadProjection(y);
 assert.ok(p.rest>2);
 assert.equal(p.homeSpread,-p.margin);
 assert.equal(p.productionEligible,false);
 assert.equal(spreadProjection(null),null);
});
