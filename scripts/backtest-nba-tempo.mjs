// Input is a private export of games with final observation times and
// box scores plus official injury rows with their original publication times.
import {readFileSync} from 'node:fs';
import {projectGameLines} from '../sharp-service/lib/nba-game-totals.js';
import {candidate,makeTeamSample} from '../sharp-service/nba-tempo.js';
import {matchReportRows} from '../sharp-service/nba-manual.js';

const {games,reports}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const day=86400000;
const boxes=games.flatMap(g=>{
 const [a,b]=g.teams;
 const x=makeTeamSample(a,b),y=makeTeamSample(b,a);
 return x&&y?[{id:g.eventId,start:Date.parse(g.startsAt),received:Date.parse(g.observedAt),teams:{[a.team]:x,[b.team]:y}}]:[];
});
const results=[];
for(const game of games){
 const now=Date.parse(game.startsAt)-900000;
 const prior=games.filter(g=>Date.parse(g.startsAt)<Date.parse(g.observedAt)&&Date.parse(g.observedAt)<now&&now-Date.parse(g.startsAt)<=21*day);
 const {eventId,startsAt,home,away}=game;
 const row=projectGameLines({asOf:new Date(now).toISOString(),historicalGames:prior,upcomingGames:[{eventId,startsAt,home,away}],historyComplete:true}).rows[0];
 const base=candidate(row,boxes,now);
 if(!base)continue;
 const report=reports.filter(r=>Date.parse(r.publishedAt)<now&&now-Date.parse(r.publishedAt)<=5400000&&
   r.rows.some(x=>x.matchup===away+'@'+home)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))[0];
 const status=(team,player)=>matchReportRows({player,team,start:startsAt,matchup:away+'@'+home},report.rows).split(' · ')[0];
 const known=report&&[home,away].every(t=>status(t,'unlisted')!=='Unknown');
 const full=known?candidate(row,boxes,now,status):null;
 const error=(margin,total)=>[Math.abs(margin-(game.homeScore-game.awayScore)),Math.abs(total-(game.homeScore+game.awayScore))];
 const score=m=>error(m.projectedHomeMargin,m.projectedTotal);
 const out=full?[...full.home.rotation,...full.away.rotation].filter(p=>p.status==='Out').length:0;
 results.push({startsAt,home,away,out,prior:score(row),tempo:error(base.beforeRotation.margin,base.beforeRotation.total),
  rotation:score(base),full:full?score(full):null});
}
function summarize(rows){
 const metrics={n:rows.length};
 for(const key of ['prior','tempo','rotation','full']){
  if(rows.length&&rows.every(r=>r[key]))metrics[key]=[0,1].map(i=>+(rows.reduce((s,r)=>s+r[key][i],0)/rows.length).toFixed(3));
 }
 return metrics;
}
console.log(JSON.stringify({games:games.length,boxes:boxes.length,first:results[0]?.startsAt,last:results.at(-1)?.startsAt,
 all:summarize(results),withReport:summarize(results.filter(r=>r.full)),withOut:summarize(results.filter(r=>r.out)),
 matchedOuts:results.reduce((s,r)=>s+r.out,0)},null,2));

// Pair errors by game and resample whole Eastern game dates to preserve
// common slate conditions. Descriptive only, adjacent dates still overlap.
const slates=new Map();
for(const r of results.filter(r=>r.full)){
 const date=new Date(Date.parse(r.startsAt)-5*3600000).toISOString().slice(0,10);
 if(!slates.has(date))slates.set(date,[]);
 slates.get(date).push(r);
}
if(slates.size>1){
 let seed=174;
 const draw=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const groups=[...slates.values()],diffs=[[],[]];
 for(let b=0;b<5000;b++){
  const sample=groups.flatMap(()=>groups[Math.floor(draw()*groups.length)]);
  for(const i of [0,1])diffs[i].push(sample.reduce((s,r)=>s+r.full[i]-r.prior[i],0)/sample.length);
 }
 console.log('Dates',groups.length,'paired MAE change 95% interval (margin, total)',diffs.map(d=>{
  d.sort((a,b)=>a-b);return [d[125],d[4874]].map(x=>+x.toFixed(3));
 }));
}
