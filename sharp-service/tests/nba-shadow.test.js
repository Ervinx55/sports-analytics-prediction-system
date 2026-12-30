import assert from 'node:assert/strict';
import test from 'node:test';
import {pair,report,settle} from '../lib/nba-pair-model.js';
import {grade,offers,scheduled,comparison} from '../lib/nba-pair-tracker.js';
import {liveScores} from '../handlers/slipfinals.js';
const now=Date.parse('2026-12-29T18:00Z');
const row={market:'3PT',type:'MAIN',athlete:'55',game:'1',team:'3',away:'3',home:'1',line:1.5,over:-110,under:-110,start:'2026-12-30T00:00Z',espnTip:'2026-12-30T00:00Z'};
const history={asOf:now,games:Array.from({length:10},(_,i)=>({time:now-(i+1)*86400000,minutes:23,'3PT':i%3,attempts:5}))};
const f=pair(row,history,now);
test('one quote, both models, no production eligibility',()=>{
 assert.equal(f.fair,.5);assert.equal(f.productionEligible,false);
 assert.equal(f.blended,(f.baseline+.5)/2);
 assert.ok(f.adjusted>0&&f.adjusted<1);
 assert.deepEqual(f.flags,['Low minutes','Low attempt volume']);
 assert.equal(pair(row,history,Date.parse(row.start)),undefined);
 assert.equal(pair(row,{...history,games:history.games.map(g=>({...g,attempts:null}))},now),undefined);
});
test('fresh, two-sided, same-book lines only',()=>{
 const q={period:'game',available:true,platformType:'sportsbook',lineType:'ALTERNATE',updatedAt:new Date(now).toISOString(),line:1.5,odds:-110};
 const prop={period:'game',statID:'threePointersMade',lineType:'ALTERNATE',over:{books:{a:q}},under:{books:{a:{...q}}}};
 assert.equal(offers(prop,now).length,1);
 assert.equal(offers(prop,now+300001).length,0);
 prop.under.books.a.line=2.5;
 assert.equal(offers(prop,now).length,0);
});
test('matching finals only, DNP excluded, no duplicate main rows',()=>{
 const c={date:row.start,status:{type:{name:'STATUS_FINAL',completed:true}},competitors:[{team:{id:'3'},homeAway:'away'},{team:{id:'1'},homeAway:'home'}]};
 const player={athlete:{id:'55'},stats:['32','0-8']};
 const box={header:{id:'1',competitions:[c]},boxscore:{players:[{team:{id:'3'},statistics:[{labels:['MIN','3PT'],athletes:[player]}]}]}};
 const grade=settle(f,box);
 assert.equal(grade.win,false);assert.equal(grade.actual,0);
 assert.equal(settle({...f,team:'1'},box),undefined);
 const r=report([{forecast:f,grade},{forecast:f,grade},{forecast:f,grade:{status:'DNP'}}]);
 assert.equal(r.groups[0].n,1);assert.equal(r.groups[0].scores.at(-1).picks,0);
 player.didNotPlay=true;assert.equal(settle(f,box).status,'DNP');
 c.status.type.completed=false;assert.equal(settle(f,box),undefined);
});
test('admin and cron access guards',async()=>{
 const res={setHeader(){},status(n){return {json:()=>n,end:()=>n}}};
 for(const route of [scheduled,comparison])assert.equal(await route({headers:{}},res),401);
});
test('dated board failure falls back to matched Central date only',async()=>{
 const c={competitors:[{team:{abbreviation:'CHI'},homeAway:'away'},{team:{abbreviation:'ATL'},homeAway:'home'}],status:{type:{state:'pre'}}};
 const get=async url=>{if(url.includes('?'))throw Error();return {events:[{date:row.start,id:'4',competitions:[c]}]}};
 assert.equal((await liveScores(get,29)).events['CHI at ATL'].state,'pre');
 assert.deepEqual((await liveScores(get,28)).events,{});
});

test('main and alternate thresholds settle independently in storage',async()=>{
 const old=global.fetch,key=process.env.SUPABASE_SECRET_KEY,grades={};
 process.env.SUPABASE_SECRET_KEY='test-only';
 const c={date:f.start,status:{type:{name:'STATUS_FINAL',completed:true}},competitors:[{team:{id:'3'},homeAway:'away'},{team:{id:'1'},homeAway:'home'}]};
 const player={athlete:{id:'55'},stats:['32','2-8']};
 const rows=[{id:'main',forecast:f},{id:'alt',forecast:{...f,type:'ALTERNATE',line:2.5}}];
 try{
  global.fetch=async(url,opts)=>{
   if(url.includes('summary?'))return Response.json({header:{id:'1',competitions:[c]},boxscore:{players:[{team:{id:'3'},statistics:[{labels:['MIN','3PT'],athletes:[player]}]}]}});
   if(opts.method==='GET')return Response.json(rows);
   grades[new URL(url).searchParams.get('id')]=JSON.parse(opts.body).grade;
   return new Response(null,{status:204});
  };
  assert.equal((await grade()).linesUpdated,2);
  assert.equal(grades['eq.main'].win,true);
  assert.equal(grades['eq.alt'].win,false);
  const data=report(rows.map(r=>({...r,grade:grades['eq.'+r.id]})));
  assert.deepEqual(data.groups.filter(g=>g.market==='3PT').map(g=>g.n),[1,1]);
 }finally{global.fetch=old;if(key===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=key;}
});
