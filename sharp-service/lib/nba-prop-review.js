// Evidence stays private. Return only the reason for withholding an existing BUY.
const pass=reason=>({status:'PASS',reason});
const avoid=reason=>({status:'AVOID',reason});
const named=value=>typeof value==='string'&&value.trim().length>0;
const positive=value=>Number.isFinite(value)&&value>0;
const positions=new Set(['PG','SG','SF','PF','C']);
const components={
 points:['points'],rebounds:['rebounds'],assists:['assists'],threes:['threes'],
 points_assists:['points','assists'],points_rebounds:['points','rebounds'],
 rebounds_assists:['rebounds','assists'],pra:['points','rebounds','assists'],
 points_rebounds_assists:['points','rebounds','assists']
};

export function nbaVeto(p,e,instant,now){
 const at=instant(e.asOf);
 const fresh=x=>named(x?.source)&&instant(x.asOf)<=at&&now-instant(x.asOf)<600000;
 const role=e.roster;
 if(!fresh(e.pricing)||!fresh(e.forecast)||e.pricing.book!==p.book||
    e.pricing.odds!==p.odds||e.pricing.line!==p.line||e.pricing.side!==p.side||
    e.forecast.line!==p.line||e.forecast.side!==p.side||e.forecast.probability!==e.modelProbability)
  return pass('Require fresh pricing and a forecast for this exact line and side.');
 const identity=p.context?.matchupIdentity??p.matchupIdentity??p.explanationBinding;
 if(!fresh(role)||!positions.has(role.position)||!named(role.opponentTeamId)||
    role.eventId!==p.eventId||role.playerId!==p.playerId||p.matchupIdentityStatus==='CONFLICT'||
    (identity&&((identity.position&&identity.position!==role.position)||
    identity.opponentTeamId!==role.opponentTeamId||identity.playerID!==p.playerId||identity.eventID!==p.eventId)))
  return pass('Verify the exact player position and opponent.');
 if(!fresh(e.rotation)||!['stable','expanded','reduced'].includes(e.rotation.change)||
    !named(e.rotation.reason)||!named(e.rotation.impact)||!named(e.counterargument)||
    !named(e.modelVersion)||!named(e.sharpSource)||!named(e.quoteSource)||
    e.checked?.rest!==true||e.checked?.travel!==true)
  return pass('Verify rotation changes, rest, travel, prices, model and downside risk.');
 if((p.side==='UNDER'&&e.rotation.change==='expanded')||(p.side==='OVER'&&e.rotation.change==='reduced'))
  return avoid('The rotation change works against this side.');
 const h=e.headToHead;
 if(!fresh(h)||h.eventId!==p.eventId||h.playerId!==p.playerId||h.opponentTeamId!==role.opponentTeamId||
    h.marketType!==p.marketType||h.marketScope!==p.marketScope||!Array.isArray(h.games)||
    (h.games.length===0?h.status!=='NO_MEETINGS':h.status!=='REVIEWED'))
  return pass('Verify prior meetings or confirm there were none.');
 const seen=new Set();
 for(const game of h.games){
  const tip=instant(game?.startsAt);
  if(!(tip<instant(h.asOf))||seen.has(tip)||!Number.isInteger(game.value)||game.value<0||
     !positive(game.minutes)||typeof game.comparableLineup!=='boolean'||!named(game.role))
   return pass('Check prior game dates, results, minutes, roles and lineup comparability.');
  seen.add(tip);
 }
 for(const stat of components[p.marketType]){
  const split=e.defense?.[stat];
  if(!fresh(split)||split.eventId!==p.eventId||split.position!==role.position||split.opponentTeamId!==role.opponentTeamId||
     split.stat!==stat||split.rankOrder!=='fewestFirst')
   return pass('Verify opponent defense by position and statistic.');
  for(const [window,n] of [['season',null],['last10',10],['last5',5]]){
   const sample=split[window];
   if(!Number.isInteger(sample?.games)||(n===null?sample.games<10:sample.games!==n)||
      !Number.isInteger(sample.rank)||sample.rank<1||sample.rank>30||
      !Number.isFinite(sample.allowed)||sample.allowed<0||!positive(sample.leagueAverage))
    return pass('Missing season, last 10 or last 5 defensive evidence.');
   // Conservative development rule, not a calibrated probability adjustment.
   if(p.side==='OVER'?sample.rank<=5:sample.rank>=26)
    return avoid('Opponent defense conflicts with this side ('+stat+', '+window+', rank '+sample.rank+').');
  }
 }
 return null;
}
