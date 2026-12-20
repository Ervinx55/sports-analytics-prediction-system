// Supply a local JSON export {games,quotes}. See the evaluation note for fields.
import {readFileSync} from 'node:fs';
import {projectGameLines} from '../sharp-service/lib/nba-game-totals.js';
import {totalAnchor} from '../sharp-service/lib/nba-total-anchor.js';
const {games,quotes}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const club=t=>({SA:'SAS',GS:'GSW',NY:'NYK',NO:'NOP',WSH:'WAS',UTAH:'UTA',PHO:'PHX'}[t]||t);
const day=t=>Math.floor((Date.parse(t)-5*3600000)/86400000);
const rows=[],used=new Set(),skips={};
function skip(reason){skips[reason]=(skips[reason]||0)+1;}
for(const q of quotes){
 const tip=new Date(q.tip).toISOString(), asOf=new Date(q.t).toISOString();
 const home=club(q.h),away=club(q.a),id=home+away+tip;
 const matches=games.filter(g=>g.home===home&&g.away===away&&g.startsAt===tip&&g.completed);
 if(matches.length!==1||q.side!=='home'||used.has(id)){skip('identity');continue;}
 used.add(id);
 const prior=games.filter(g=>day(g.startsAt)<day(tip)&&day(g.startsAt)>=day(tip)-21);
 const row=projectGameLines({asOf,upcomingGames:[{eventId:q.id,startsAt:tip,home,away}],
  historicalGames:prior,historyComplete:true}).rows[0];
 if(!row||row.projectedTotal==null){skip('history');continue;}
 const pick=totalAnchor(row,{eventId:q.id,startsAt:tip,state:'pre',book:'draftkings',observedAt:asOf,
  over:{line:q.l,odds:q.op},under:{line:q.u,odds:q.up}},asOf);
 if(!pick){skip('quote');continue;}
 const actual=matches[0].homeScore+matches[0].awayScore;
 const edge=pick.projectedTotal-pick.line;
 const win=Math.sign(edge)*Math.sign(actual-pick.line);
 const price=edge>0?pick.over:pick.under;
 rows.push({...pick,actual,edge,win,units:win>0?(price>0?price/100:-100/price):win});
}
const round=x=>+x.toFixed(4);
function metrics(a){
 const avg=f=>round(a.reduce((s,r)=>s+f(r),0)/a.length);
 return {n:a.length,errors:Object.fromEntries(['baseline','projectedTotal','line'].map(k=>[k,{
  mae:avg(r=>Math.abs(r[k]-r.actual)),rmse:round(Math.sqrt(avg(r=>(r[k]-r.actual)**2)))}])),
  wins:a.filter(r=>r.win>0).length,losses:a.filter(r=>r.win<0).length,pushes:a.filter(r=>!r.win).length,
  units:round(a.reduce((s,r)=>s+r.units,0)),roi:avg(r=>r.units)};
}
console.log(JSON.stringify({skips,all:metrics(rows),december:metrics(rows.filter(r=>day(r.observedAt)>=day('2026-12-01T12:00Z'))),
 threshold2:metrics(rows.filter(r=>Math.abs(r.edge)>=2))},null,1));
