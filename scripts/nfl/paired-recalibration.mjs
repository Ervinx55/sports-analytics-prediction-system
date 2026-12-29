// Replay only. MAE fits a point forecast, not a probability of beating a line.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const markets=['passing_yards','passing_touchdowns','rushing_yards','receiving_receptions'];
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function median(a){
 const b=[...a].sort((x,y)=>x-y);
 return (b[Math.floor(b.length/2)]+b[Math.floor((b.length-1)/2)])/2;
}
export function predict(row,p){
 if(!row.history.length||!p)return row.current;
 const h=row.history.slice(0,p.window);
 const center=(1-p.robust)*mean(h)+p.robust*median(h);
 return Math.max(0,p.scale*((1-p.weight)*center+p.weight*row.prediction)+p.offset);
}
function score(rows,fn){
 const errors=rows.map(r=>fn(r)-r.actual);
 assert.ok(errors.length&&errors.every(Number.isFinite));
 return {n:errors.length,mae:mean(errors.map(Math.abs)),rmse:Math.sqrt(mean(errors.map(x=>x*x))),bias:mean(errors)};
}
export function fit(rows,market){
 assert.ok(rows.length>=200&&rows.every(r=>r.season===2024));
 const current=score(rows,r=>r.current);
 let best=current,params=null;
 const rushing=market==='rushing_yards',passing=market==='passing_yards';
 // Optimize 2024 only. Penalize directional drift and large misses.
 const loss=s=>rushing?s.mae+.5*s.rmse+.35*Math.abs(s.bias):
    passing?s.mae+s.rmse+.1*Math.abs(s.bias):s.mae;
 const unit={passing_yards:5,passing_touchdowns:.1,rushing_yards:1,receiving_receptions:.1}[market];
 for(const window of (passing||rushing?[4,6,8]:[4,8]))for(const robust of [0,.5,1])
 for(const weight of (passing||rushing?[0,.125,.25,.375,.5,.625,.75]:[0,.125,.25,.5]))for(const scale of [1,.95,1.05,.9,1.1])
 for(const offset of [0,-unit,unit,-2*unit,2*unit]){
  const p={window,robust,weight,scale,offset};
  const s=score(rows,r=>predict(r,p));
  if(rushing&&Math.abs(s.bias)>1)continue;
  if(passing&&s.rmse>current.rmse)continue;
  if(loss(s)<loss(best)&&s.rmse<=current.rmse*1.02){params=p;best=s;}
 }
 return {params,current,best};
}
function compare(rows,p){
 const current=score(rows,r=>r.current),candidate=score(rows,r=>predict(r,p));
 const blocks=new Map();
 for(const r of rows){
  const key=r.season+'-'+r.week;
  const b=blocks.get(key)??{n:0,sum:0};
  b.sum+=Math.abs(r.current-r.actual)-Math.abs(predict(r,p)-r.actual);
  b.n++;blocks.set(key,b);
 }
 const weeks=[...blocks.values()];
 let seed=20241229;
 const samples=Array.from({length:5000},()=>{
  let n=0,sum=0;
  for(let i=0;i<weeks.length;i++){
   seed=(Math.imul(1664525,seed)+1013904223)>>>0;
   const b=weeks[Math.floor(seed/4294967296*weeks.length)];sum+=b.sum;n+=b.n;
  }
  return sum/n;
 }).sort((a,b)=>a-b);
 return {current,candidate,raw:score(rows,r=>r.prediction),gainPct:100*(1-candidate.mae/current.mae),
  improvementCI:[samples[125],samples[4874]],weeks:weeks.length,betterWeeks:weeks.filter(w=>w.sum>0).length,
  unchangedNoHistory:rows.filter(r=>!r.history.length).length};
}
function read(season){
 const data=JSON.parse(fs.readFileSync('paired-'+season+'.json','utf8'));
 for(const m of markets){
  const a=data[m];assert.ok(a.length>=200&&a.every(r=>r.season===season&&r.week>=4&&r.week<=(season===2026?16:18)));
  assert.equal(new Set(a.map(r=>r.gameId+'|'+r.id)).size,a.length);
 }
 return data;
}
if(process.argv.includes('--run')){
 // Distinct weeks with opposite errors must produce a nondegenerate interval.
 const probe=[0,2].map((actual,i)=>({season:2024,week:i+4,history:[2],actual,current:0,prediction:2}));
 const ci=compare(probe,{window:4,robust:0,weight:0,scale:1,offset:0}).improvementCI;
 assert.deepEqual(ci,[-2,2]);
 const train=read(2024);
 const frozen=Object.fromEntries(markets.map(m=>[m,fit(train[m],m)]));
 fs.writeFileSync('parameters.json',JSON.stringify(frozen,null,2));
 const results={};
 for(const year of [2025,2026]){
  const test=read(year);results[year]=test;
  for(const m of markets)console.log('YEAR',year,m,JSON.stringify(compare(test[m],frozen[m].params)));
 }
 const report={};
 for(const m of markets){
  const p=frozen[m].params;
  report[m]={fit:frozen[m],y2025:compare(results[2025][m],p),y2026:compare(results[2026][m],p),
   pooled:compare([...results[2025][m],...results[2026][m]],p)};
  console.log('PAIRED_RESULT='+JSON.stringify([m,report[m]]));
 }
 fs.writeFileSync('paired-results.json',JSON.stringify(report,null,2));
}
