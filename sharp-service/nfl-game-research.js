import {rawNflEstimate} from './nfl-research-probability.js';
import {researchFreshness} from './prop-price-checks.js';

// A score is a game-level forecast. A probability belongs to one exact contract.
export function nflGameResearch(row, snapshot, now=Date.now()){
 const blocked=reason=>({reason});
 if(!snapshot)return blocked('No NFL forecast returned. Refresh to retry.');
 if(snapshot.loading)return blocked('Loading the NFL forecast…');
 if(snapshot.league!=='NFL'||snapshot.productionEligible!==false||!Array.isArray(snapshot.events)||
    researchFreshness(snapshot.generatedAt,snapshot.generatedAt,now)!=='CURRENT')
  return blocked('NFL forecast expired or incomplete. Refresh to retry.');
 const start=Date.parse(row.startsAt);
 if(!(start>now))return blocked('Pregame forecast closed.');
 const matches=snapshot.events.filter(e=>e&&String(e.eventID)===row.eventID&&
  Date.parse(e.startsAt)===start&&e.matchup?.away?.name===row.away&&e.matchup?.home?.name===row.home);
 if(matches.length!==1)return blocked('No unique forecast matches this game and kickoff.');
 const e=matches[0], m=e.model, ready=e.forecastReadiness;
 if(e.available!==true||ready?.available!==true||ready.historicalReplay!==false||
    m?.productionEligible!==false||!Number.isFinite(m.projectedTotal)||!Number.isFinite(m.projectedHomeMargin)||
    m.projectedTotal<=Math.abs(m.projectedHomeMargin))
  return blocked(typeof e.reason==='string'&&e.reason||'NFL forecast inputs are incomplete.');
 const game={total:m.projectedTotal,margin:m.projectedHomeMargin,
  away:(m.projectedTotal-m.projectedHomeMargin)/2,home:(m.projectedTotal+m.projectedHomeMargin)/2,
  context:e.gameContext,weather:m.weatherAdjustmentPoints,generatedAt:snapshot.generatedAt};
 const quoteOnly=reason=>({game,reason});
 if(row.period!=='game')return quoteOnly('Full-game forecast only. The quote period is unverified or differs.');
 if(row.freshness!=='CURRENT'||row.available!==true||row.quoteConflict)
  return quoteOnly('Refresh this quote before comparing prices.');
 const raw=rawNflEstimate(row,m);
 const fallback=reason=>raw?{game,...raw,reason:'Uncalibrated NFL margin and scoring model before market weighting. Research only.'}:quoteOnly(reason);
 const sides=row.marketType==='total'?['OVER','UNDER']:['HOME','AWAY'];
 if(!['spread','total'].includes(row.marketType)||!Number.isFinite(row.line)||!Number.isInteger(row.line-.5)||
    row.lineType!=='MAIN'||!sides.includes(row.side))
  return fallback('No independent probability for this contract. Use the game forecast above.');
 const markets=Array.isArray(e.markets)?e.markets.filter(x=>x?.marketType===row.marketType&&
  x.side===row.side.toLowerCase()&&x.line===row.line):[];
 const pick=markets[0];
 if(markets.length!==1||pick.probabilitySource!=='market_blend'||!(pick.independentContributionWeight>0)||
    !Number.isFinite(pick.modelProbability)||pick.modelProbability<0||pick.modelProbability>1)
  return fallback('No matching model estimate at this exact line.');
 return {game,probability:pick.modelProbability,reason:'Experimental NFL forecast blended with market prices. Research only.'};
}

export function appendNflForecast(parent,row,game,add){
 const box=add(parent,'div',undefined,'nfl-forecast');
 const score=n=>n.toFixed(1);
 add(box,'strong',row.away+' '+score(game.away)+' · '+row.home+' '+score(game.home));
 add(box,'p','Projected total '+score(game.total)+' · '+(game.margin===0?'Even':(game.margin>0?row.home:row.away)+' by '+score(Math.abs(game.margin))));
 const ctx=game.context,weather=ctx?.weather;
 const report=ctx?.injuries,impact=ctx?.injuryImpact;
 const injuryText=impact?.players?.length ?
  'Experimental injury adjustment before blending · Away '+score(impact.awayPoints)+' pts · Home '+score(impact.homePoints)+' pts · '+
  impact.players.map(p=>[p.team,p.name,p.position,p.status].join(' ')).join(', ') :
  report?.status==='REPORT_OBSERVED'?'No eligible injury adjustments':'Injuries unverified · No adjustment';
 const inputs=[ctx?.awayQB,ctx?.homeQB].filter(Boolean).join(' / ');
 add(box,'small',['NFL research · '+new Date(game.generatedAt).toISOString().slice(11,16)+' UTC',
  inputs?'QB '+inputs:'QB names unavailable',
  weather?.controlledEnvironment?'Indoor conditions':weather?.available&&Number.isFinite(game.weather)?
   'Weather adjustment '+score(game.weather)+' pts before blending':'Weather unavailable',
  ctx?.weatherRisk?.label,injuryText
 ].filter(Boolean).join(' · '));
}
