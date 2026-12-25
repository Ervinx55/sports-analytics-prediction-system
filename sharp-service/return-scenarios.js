// Event-scoped assumptions only. Expire at kickoff, never clear a play.
// https://uk.sports.yahoo.com/news/donte-divincenzo-return-christmas-day-141650740.html
// https://www.nbcsports.com/nfl/profootballtalk/rumor-mill/news/source-seahawks-currently-plan-to-start-rb-joe-mixon-vs-rams
// https://www.4for4.com/news/seahawks-plan-elevate-joe-mixon-emanuel-wilson-expected-lead-backfield
import {TEAM_REGISTRY} from './team-registry.js';
const scenarios=[
 {sport:'NBA',home:'MIN',away:'OKC',athlete:'3934673',player:'Donte DiVincenzo',
  start:'2026-12-26T01:00:00Z',minutes:[20,21,22,23,24,25]},
 {sport:'NFL',home:'SEA',away:'LAR',athlete:'3116385',player:'Joe Mixon',
  start:'2026-12-26T01:15:00Z'}
];
function matches(sport,club,name){
 const team=TEAM_REGISTRY.find(t=>t.sport===sport&&t.abbreviation===club);
 return team&&[team.name,club,...team.aliases].some(n=>n.toLowerCase()===name?.toLowerCase());
}

// Poisson counts of threes and remaining points, conditional on minutes.
// A made three contributes three points, not three independent scores.
function scoring(row,minutes){
 const {minutesPlayed,threes}=row.historyMatch;
 const points=row.marketType==='points';
 if(!['threePointersMade','points'].includes(row.marketType)||!Array.isArray(minutesPlayed)||
    !Array.isArray(threes)||[minutesPlayed,threes].some(a=>a.length!==row.playerSample.length)||
    !minutesPlayed.every(n=>Number.isInteger(n)&&n>0&&n<=80)||
    !threes.every((n,i)=>Number.isInteger(n)&&n>=0&&(points?3*n<=row.playerSample[i]:n===row.playerSample[i])))return;
 const sum=a=>a.reduce((x,y)=>x+y,0);
 const scale=minutes/sum(minutesPlayed);
 const triples=sum(threes)*scale;
 const other=points?(sum(row.playerSample)-3*sum(threes))*scale:0;
 const step=points?3:1;
 const pmf=[Math.exp(-triples-other)];
 for(let k=1;k<row.line;k++)pmf.push((other*pmf[k-1]+step*triples*(pmf[k-step]??0))/k);
 return Math.max(0,1-sum(pmf));
}

export function returnScenario(row,now){
 const log=row.historyMatch;
 const plan=scenarios.find(s=>s.sport===row.sport&&s.athlete===log?.athlete&&s.player===row.player);
 if(!plan||!log.season||row.line<0||row.line>150||row.lineType!=='MAIN'||
    !matches(plan.sport,plan.home,row.home)||!matches(plan.sport,plan.away,row.away)||
    !matches(plan.sport,plan.home,log.rosterTeam??log.team)||
    Date.parse(row.startsAt)!==Date.parse(plan.start)||!(now>=Date.parse('2026-12-25T16:00:00Z')&&now<Date.parse(plan.start)))return;
 let estimates,label,reason;
 if(plan.minutes){
  if(log.season!=='2025-26')return;
  estimates=plan.minutes.map(m=>scoring(row,m));
  label='Return scenario · 20–25 min if active';
  reason='Equal weight for each minute total in his reported capacity range. Uses 2025–26 ESPN scoring rates from '+row.playerSample.length+' games. Minutes unconfirmed. No recovery adjustment.';
 }else{
  const roles=log.roles;
  if(!roles||roles.stat!==row.marketType||!['rushing_yards','receiving_yards','receiving_receptions'].includes(row.marketType))return;
  const samples=[roles.lead,roles.secondary];
  if(!samples.every(a=>Array.isArray(a)&&a.length>=6&&a.every(Number.isSafeInteger)))return;
  estimates=samples.map(a=>(1+a.filter(n=>n>row.line).length)/(2+a.length));
  label='Return scenario · 50/50 lead or secondary RB if active';
  reason='Equal weight for both roles given conflicting workload reports. Uses 2026 nflverse Seattle RB results and RB results against the Rams, ranked by carries plus targets. One win and one loss added per role. No Mixon-specific efficiency or injury adjustment.';
 }
 if(!estimates.every(Number.isFinite))return;
 const values=estimates.map(p=>row.side==='OVER'?p:1-p);
 const range=(100*Math.min(...values)).toFixed(1)+'–'+(100*Math.max(...values)).toFixed(1)+'%';
 return {label:label+' · Range '+range,probability:values.reduce((x,y)=>x+y,0)/values.length,
  reason:label+'. '+reason+' Scenario range '+range+'. Research only. Availability unverified.'};
}
