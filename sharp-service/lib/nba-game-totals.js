import {projectNbaGames} from './nba-vnext-baseline.js';
// Full-game scores include overtime. Each club contributes one scoring
// environment effect, capturing combined offense, defense and pace.
export function fitTotals(games) {
 if(!games.length)return null;
 const league=games.reduce((sum,g)=>sum+g.total,0)/games.length;
 const effects=new Map(),counts=new Map();
 for(const {home,away} of games)for(const team of [home,away]){
  effects.set(team,0);
  counts.set(team,(counts.get(team)||0)+1);
 }
 // Ridge penalty equivalent to seven league-average games per team.
 for(let iteration=0;iteration<24;iteration++){
  const sums=new Map();
  for(const {home,away,total} of games){
   const residual=total-league;
   sums.set(home,(sums.get(home)||0)+residual-effects.get(away));
   sums.set(away,(sums.get(away)||0)+residual-effects.get(home));
  }
  for(const [team,sum] of sums)effects.set(team,sum/(counts.get(team)+7));
 }
 return {league,effects:Object.fromEntries(effects)};
}

// Keep the frozen prospective winner implementation byte-for-byte intact.
export function projectGameLines(options){
 const {asOf,historicalGames}=options;
 const seen=new Set(),finals=[];
 for(const game of historicalGames||[]){
  if(!game?.completed||!(Date.parse(game.startsAt)<Date.parse(asOf)))continue;
  const {home,away,homeScore,awayScore}=game;
  if(!home||!away||home===away||homeScore===awayScore||
     ![homeScore,awayScore].every(x=>Number.isInteger(x)&&x>0&&x<=250))continue;
  const key=game.eventId||[game.startsAt,home,away].join('|');
  if(seen.has(key))continue;
  seen.add(key);
  finals.push(game);
 }
 const report=projectNbaGames({...options,historicalGames:finals});
 const fit=fitTotals(finals.map(g=>({...g,total:g.homeScore+g.awayScore})));
 return {...report,rows:(report.rows||[]).map(row=>{
  const margin=row.projectedHomeMargin;
  const eligible=Number.isFinite(margin)&&report.historyComplete===true;
  const total=eligible&&fit?fit.league+fit.effects[row.home]+fit.effects[row.away]:null;
  return {...row,projectedHomeSpread:eligible?-margin:null,projectedTotal:total,
   projectedHomePoints:total===null?null:(total+margin)/2,
   projectedAwayPoints:total===null?null:(total-margin)/2,
   totalModelVersion:'nba-team-total-ridge-v1-unvalidated'};
 })};
}
