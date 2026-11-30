import test from 'node:test';
import assert from 'node:assert/strict';
import {rotationRiskPilot, buildRows} from '../../scripts/evaluation/nba-rotation-risk-pilot.mjs';

const game=(n,{min=32,awayScore=90,homeScore=110}={})=>({
  id:'g'+n,date:'2026-10-'+String(n).padStart(2,'0'),
  away:{id:'B',points:awayScore,players:[{id:'b',minutes:32}]},
  home:{id:'A',points:homeScore,players:[{id:'a',minutes:min}]}
});
test('uses only earlier dates and requires five same-team appearances',()=>{
 const games=[1,2,3,4,5,6].map(n=>game(n,n===6?{min:24,awayScore:120,homeScore:90}:{}));
 const rows=buildRows(games);
 assert.equal(rows.length,2);
 assert.equal(rows[0].baseline,32);
 assert.ok(rows[0].gap>6);
 assert.equal(rows.find(r=>r.player==='a').actual,24);
 assert.deepEqual(buildRows([...games].reverse()),rows);
 assert.throws(()=>buildRows([...games,{...game(6),id:'same-date'}]),/duplicate/i);
});
test('training only sets the adjustment; later results cannot change it',()=>{
 const days=Array.from({length:12},(_,i)=>i+1);
 const games=days.flatMap(n=>{
  const g=game(n,{min:n>=6&&n<=10?27:32});
  const c=game(n,{homeScore:100,awayScore:100});
  return [g,{...c,id:'c'+n,home:{...c.home,id:'C'},away:{...c.away,id:'D'}}];
 });
 const input={trainingThrough:'2026-10-10',games};
 const p=rotationRiskPilot(input);
 const altered=rotationRiskPilot({...input,games:games.map(g=>g.id==='g11'?game(11,{min:15}):g)});
 assert.equal(p.status,'DEVELOPMENT_ONLY');
 assert.ok(p.fitted.wideExpectedMinutesDelta<0);
 assert.equal(p.fitted.wideExpectedMinutesDelta,altered.fitted.wideExpectedMinutesDelta);
 assert.equal(p.samples.validation.games,4);
 assert.notEqual(p.samples.validation.all.baselineMAE,altered.samples.validation.all.baselineMAE);
 assert.equal(p.productionEligible,false);
});
test('refuses invalid and potentially duplicate game identities',()=>{
 assert.throws(()=>buildRows([game(1),game(1)]),/duplicate/i);
 assert.throws(()=>buildRows([game(1,{min:-1})]),/minutes/i);
});
