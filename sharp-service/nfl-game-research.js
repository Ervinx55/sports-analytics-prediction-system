import {rawNflEstimate} from './nfl-research-probability.js';
import {researchFreshness} from './prop-price-checks.js';

function historyComparison(row,event){
 const sample=event.recentResults;
 if(!sample||sample.productionEligible!==false||event.available!==false||
    event.forecastReadiness?.historicalReplay!==false||event.forecastReadiness.available!==false||
    !event.forecastReadiness.reasons?.length||!event.forecastReadiness.reasons.every(r=>r.includes(' conflicts with depth-chart QB1 '))||
    row.period!=='game'||row.freshness!=='CURRENT'||row.available!==true||row.quoteConflict)return null;
 const {home,away}=sample;
 if(![home,away].every(a=>Array.isArray(a)&&a.length>=5&&a.length<=12&&a.every(pair=>
  Array.isArray(pair)&&pair.length===2&&pair.every(n=>Number.isInteger(n)&&n>=0&&n<100))))return null;
 const count=Math.min(home.length,away.length);
 const pairs=home.slice(0,count).concat(away.slice(0,count).map(([a,h])=>[h,a]));
 const {marketType,side,line}=row;
 const ml=marketType==='moneyline';
 if(ml?line!=null:!Number.isFinite(line)||!Number.isInteger(line*2))return null;
 const conditional=ml||Number.isInteger(line);
 if(conditional?!Number.isFinite(row.priceCheck?.conditionalMarketProbability):
    row.priceCheck?.status!=='COMPARABLE'||!Number.isFinite(row.market))return null;
 let margin;
 if((ml||marketType==='spread')&&['HOME','AWAY'].includes(side))
  margin=([h,a])=>(side==='HOME'?h-a:a-h)+(ml?0:line);
 else if(marketType==='total'&&line>0&&['OVER','UNDER'].includes(side))
  margin=([h,a])=>(side==='OVER'?1:-1)*(h+a-line);
 else return null;
 const outcomes=pairs.map(margin).filter(x=>x!==0);
 if(outcomes.length<10)return null;
 const p=(1+outcomes.filter(x=>x>0).length)/(2+outcomes.length);
 return {historyOnly:true,[conditional?'conditional':'probability']:p,
  reason:event.reason+' Starter forecast on hold. Research only · '+count+' prior nflverse games per team, with one win and loss added for smoothing. No QB, injury, weather or opponent-strength adjustment.'};
}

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
  return historyComparison(row,e)??blocked(typeof e.reason==='string'&&e.reason||'NFL forecast inputs are incomplete.');
 const game={...(e.teamScoringContext?.headToHead?{teamScoringContext:e.teamScoringContext}:{}),total:m.projectedTotal,margin:m.projectedHomeMargin,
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
