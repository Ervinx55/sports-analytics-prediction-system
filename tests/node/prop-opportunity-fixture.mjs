// Synthetic, deliberately complete review. Never send fixture observations to the journal.
export function evidence(p){
 const sample=games=>({games,usageRate:.2,fieldGoalAttempts:11,freeThrowAttempts:4,
  reboundChances:13,conversionRate:.55,teammateReboundChances:18,potentialAssists:9,touches:55,
  possessionMinutes:4,threeAttempts:6,shotQuality:.39,opponentThreesAllowed:12,
  targets:8,routes:28,airYards:85,targetShare:.2,carries:17,snapShare:.65,
  redZoneCarries:2,dropbacks:36,attempts:32,pressureRate:.24});
 const source={source:'private fixture',asOf:p.issued_at};
 const roster={...source,playerId:p.player_id,eventId:p.event_id,position:'PG',opponentTeamId:'fixture-opp'};
 const allowance=games=>({games,rank:15,allowed:4,leagueAverage:4});
 const defense=Object.fromEntries(['points','assists','rebounds','threes'].map(stat=>[stat,{
  ...roster,stat,rankOrder:'fewestFirst',season:allowance(30),last10:allowance(10),last5:allowance(5)}]));
 return {pricing:{...source,line:p.line,side:p.side,book:p.book,odds:p.odds},
  forecast:{...source,line:p.line,side:p.side,probability:.65},roster,defense,rotation:{...source,change:'stable',reason:'same five',impact:'same usage'},
  headToHead:{...roster,marketType:p.market_type,marketScope:p.market_scope,games:[],status:'NO_MEETINGS'},
  counterargument:'minutes risk',modelVersion:'test',sharpSource:'fixture',quoteSource:'fixture',sport:p.sport,eventId:p.event_id,playerId:p.player_id,marketType:p.market_type,
  marketScope:p.market_scope,line:p.line,side:p.side,book:p.book,odds:p.odds,startsAt:p.starts_at,
  source:'private fixture',lineupSource:'fixture lineup',asOf:p.issued_at,confirmedAt:p.issued_at,
  confirmedRole:'starter',availability:'AVAILABLE',projectedWorkload:p.sport==='NFL'?.7:33,
  checked:{rest:true,travel:true,injuries:true,rotation:true,competition:true,positionDefense:true,pace:true,gameScript:true,blowout:true,fatigue:true},
  opportunity:'favorable',matchup:'neutral',modelProbability:.65,sharpBook:'fixture',sharpOdds:-110,sharpOppositeOdds:-110,
  last5:sample(5),last10:sample(10),season:sample(30)};
}
