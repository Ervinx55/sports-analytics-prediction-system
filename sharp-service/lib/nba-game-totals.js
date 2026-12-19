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
