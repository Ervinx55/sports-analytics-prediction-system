import test from 'node:test';
import assert from 'node:assert/strict';
import {settings,predict,freeze,grade,summary} from '../../scripts/nfl/shadow-pairs.mjs';
const row={season:2026,week:17,gameId:'2026_17_X_Y',team:'Y',id:'test',market:'rushing_yards',
 current:25,challenger:20,cutoff:'2027-01-03T00:00:00Z',recordedAt:'2026-12-30T06:00:00Z'};
const game={game_id:row.gameId,game_type:'REG',season:2026,week:17,home_team:'Y',away_team:'X',
 gameday:'2027-01-03',home_score:'0',away_score:'21'};
const stat={player_id:'test',season:2026,team:'Y',week:17,rushing_yards:'0'};
const now=Date.parse('2027-01-06');
test('one immutable pregame pair per player game market',()=>{
 const map=new Map();
 assert.ok(freeze(map,row));
 assert.equal(freeze(map,{...row,challenger:99}),false);
 assert.equal(freeze(map,{...row,id:'late',recordedAt:row.cutoff}),false);
 assert.equal([...map.values()][0].challenger,20);
});
test('strict final grading, no missing zeroes, idempotent corrections',()=>{
 const r={...row,status:'PENDING'};
 for(const data of [[],[stat,stat],[{...stat,team:'X'}],[{...stat,rushing_yards:''}],[{...stat,game_id:'wrong'}]])
   grade(r,game,data,now);
 grade(r,{...game,home_score:''},[stat],now);
 assert.equal(r.status,'PENDING');
 grade(r,game,[stat],now);
 assert.equal(r.actual,0);
 assert.equal(r.currentError,25);
 grade(r,game,[stat],now+1);
 assert.equal(Date.parse(r.gradedAt),now);
 grade(r,game,[{...stat,rushing_yards:'22'}],now+2);
 assert.equal(r.challengerError,2);
 assert.equal(summary([r]).find(a=>a[0]===r.market)[2],1);
});
test('four finite challenger outputs and no-history fallback',()=>{
 assert.equal(Object.keys(settings).length,4);
 for(const p of Object.values(settings)){
  assert.ok(p);
  assert.equal(predict({history:[],current:12},p),12);
  assert.ok(Number.isFinite(predict({history:[1,2,3],current:1,prediction:4},p)));
 }
});

test('rushing V2 only applies to newly frozen rows and grades separately',()=>{
 const original={...row,version:'paired-v1',status:'PENDING'};
 const ledger=new Map([[ [row.gameId,row.team,row.id,row.market].join('|'),{...original}]]);
 const forecast=predict({history:[0,10,20,90],prediction:40},settings.rushing_yards);
 assert.equal(forecast,27.25);
 assert.equal(predict({history:[0],prediction:0},settings.rushing_yards),0);
 assert.equal(freeze(ledger,{...row,challenger:forecast}),false);
 assert.ok(freeze(ledger,{...row,id:'next',challenger:forecast}));
 const [old,next]=[...ledger.values()];
 assert.deepEqual(old,original);
 assert.equal(next.version,'rushing-v2');
 assert.equal(next.productionWeight,0);
 const stats=[stat,{...stat,player_id:'next',rushing_yards:30}];
 for(const r of ledger.values())grade(r,game,stats,now);
 const report=summary([...ledger.values()]);
 assert.deepEqual(report.find(x=>x[0]==='rushing_yards').slice(2),[1,0,'25.000','20.000','20.000']);
 assert.deepEqual(report.find(x=>x[0]==='rushing-v2').slice(2),[1,0,'5.000','2.750','-2.750']);
 assert.ok(freeze(ledger,{...row,market:'passing_yards'}));
 assert.equal([...ledger.values()].at(-1).version,'paired-v1');
});
