// node scripts/backtest-manual-nba.mjs input.json
// Input: players [{id,teamId,position,log:ESPN gamelog}], quotes [{id,tip,issued,
// market,line,prob,actual}], reports [{id,tip,published,status}], defense rows
// [gameId,opponent,position,startSec,observedSec,seconds,PTS,REB,AST,3PT].
// The archived position sample is a proxy, not the live FantasyPros feed.
import {readFileSync} from 'node:fs';
import {parseGameLog} from '../sharp-service/lib/nba-manual-history.js';
import {project} from '../sharp-service/nba-manual-model.js';
import {participation} from '../sharp-service/nba-matchup-model.js';

const {players,quotes=[],reports=[],defense=[]}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const day=86400000;
const metrics=['points','rebounds','assists','threesMade'];
const keys=['PTS','REB','AST','3PT','PRA'];
const avg=a=>a.length?Number((a.reduce((s,v)=>s+v,0)/a.length).toFixed(5)):null;
const aliases={GS:'GSW',SA:'SAS',NY:'NYK',NO:'NOP',UTAH:'UTA',WSH:'WAS'};
function proxy(pos,opp,cut){
  const pool=defense.filter(r=>r[2]===pos&&r[3]<r[4]&&r[4]*1000<cut&&cut-r[3]*1000<=45*day&&r[5]>=1200);
  const own=pool.filter(r=>r[1]===(aliases[opp]??opp));
  if(own.length<5||pool.length<30||cut-Math.max(...own.map(r=>r[3]))*1000>14*day)return null;
  if(new Set(pool.map(r=>r[0]+':'+r[1])).size!==pool.length)return null;
  const rate=(rows,i)=>rows.reduce((s,r)=>s+r[6+i],0)/rows.reduce((s,r)=>s+r[5],0);
  return {complete:true,facts:metrics.map((metric,i)=>({metric,sampleSize:own.length,
    diff:100*(rate(own,i)/rate(pool,i)-1)}))};
}
const scores=[],prices=[],times=[],health=[];
for(const {id,teamId,position,log} of players){
  const team={espnTeamId:teamId};
  const events=Object.values(log.events).filter(e=>e.team?.id===teamId&&['W','L'].includes(e.gameResult));
  for(const e of events){
    const t=Date.parse(e.gameDate),cut=t-15*60000;
    const actual=parseGameLog(log,team,t+day).find(g=>g.time===t);
    if(!actual)continue;
    // Only earlier appearances. Give prior games at least six hours to finish.
    const prior=at=>({games:parseGameLog(log,team,at-6*3600000),asOf:at});
    const history=prior(cut),d=proxy(position,e.opponent.abbreviation,cut);
    for(const [i,market] of keys.entries()){
      if(!Number.isInteger(actual[market]))continue;
      const row={market,start:e.gameDate};
      const base=project(row,history,cut),minutes=project(row,history,cut,{}),full=project(row,history,cut,{defense:d});
      if(![base,minutes,full].every(m=>Number.isFinite(m.mean)))continue;
      if(!i)times.push([Math.abs(base.minutes-actual.minutes),Math.abs(minutes.minutes-actual.minutes),t,id]);
      scores.push({market,matched:!!d,error:[base,minutes,full].map(m=>Math.abs(m.mean-actual[market]))});
      const matches=quotes.filter(q=>q.id===id&&Date.parse(q.tip)===t&&q.market===metrics[i]&&q.actual!=null&&
        Number(q.actual)===actual[market]&&Date.parse(q.issued)<t&&+q.line%1===0.5&&+q.prob>0&&+q.prob<1);
      if(matches.length!==1)continue;
      const q=matches[0],at=Date.parse(q.issued),h=prior(at),line=+q.line;
      const models=[null,{}, {defense:proxy(position,e.opponent.abbreviation,at)}].map(c=>project({...row,line},h,at,c));
      if(models.every(m=>Number.isFinite(m.over)))prices.push({id,t,errors:[...models.map(m=>m.over),+q.prob].map(v=>(v-Number(actual[market]>line))**2)});
    }
  }
  for(const report of reports.filter(r=>r.id===id)){
    const tip=Date.parse(report.tip),age=tip-Date.parse(report.published);
    if(!(age>0&&age<=90*60000))throw Error('Invalid injury report time');
    health.push({id,tip:report.tip,state:participation(report.status),
      loggedAppearance:events.some(e=>Date.parse(e.gameDate)===tip)});
  }
}
const mae=rows=>[0,1,2].map(i=>avg(rows.map(r=>r.error[i])));
const counts=rows=>({n:rows.length,mae:mae(rows)});
console.log(JSON.stringify({playerGames:times.length,players:new Set(times.map(t=>t[3])).size,
  from:new Date(Math.min(...times.map(t=>t[2]))),to:new Date(Math.max(...times.map(t=>t[2]))),
  minutesMAE:[0,1].map(i=>avg(times.map(t=>t[i]))),
  order:['baseline','minutes','minutes+defense proxy'],
  markets:Object.fromEntries(keys.map(key=>{
    const rows=scores.filter(r=>r.market===key);
    return [key,{all:counts(rows),defenseAvailable:counts(rows.filter(r=>r.matched))}];
  })),quotedLines:prices.length,quotedPlayerGames:new Set(prices.map(r=>r.id+':'+r.t)).size,
  brierIncludingMarketLast:[0,1,2,3].map(i=>avg(prices.map(r=>r.errors[i]))),health},null,2));
