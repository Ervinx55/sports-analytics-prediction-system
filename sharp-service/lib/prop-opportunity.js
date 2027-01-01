// Read-time veto only. A complete record never creates a BUY.
import {nbaVeto} from './nba-prop-review.js';
import {reviewedDay} from '../reviewed-picks-contract.js';
const points=['usageRate','fieldGoalAttempts','freeThrowAttempts'];
const rebounds=['reboundChances','conversionRate','teammateReboundChances'];
const assists=['potentialAssists','touches','possessionMinutes'];
const receiving=['targets','routes','airYards','targetShare'];
const rushing=['carries','snapShare','redZoneCarries'];
const passing=['dropbacks','attempts','pressureRate'];
const markets=new Map(Object.entries({
 NBA:{points,rebounds,assists,threes:['threeAttempts','shotQuality','opponentThreesAllowed'],
  points_assists:[...points,...assists],points_rebounds:[...points,...rebounds],
  rebounds_assists:[...rebounds,...assists],pra:[...points,...rebounds,...assists],
  points_rebounds_assists:[...points,...rebounds,...assists]},
 NFL:{receiving_yards:receiving,receptions:receiving,rushing_yards:rushing,rushing_attempts:rushing,
  passing_yards:passing,passing_attempts:passing}
}).flatMap(([sport,list])=>Object.entries(list).map(([market,keys])=>[sport+'/'+market,keys])));
const rates=new Set(['usageRate','conversionRate','shotQuality','targetShare','snapShare','pressureRate']);
const validMetric=(key,x)=>Number.isFinite(x)&&(key==='airYards'||x>=0)&&(!rates.has(key)||x<=1);
const instant=x=>typeof x==='string'&&reviewedDay(x)?Date.parse(x):NaN;
const named=x=>typeof x==='string'&&x.trim().length>0;

const avoid=reason=>({status:'AVOID',reason});
const implied=o=>o>0?100/(100+o):-o/(100-o);
const price=o=>Number.isInteger(o)&&Math.abs(o)>=100&&Math.abs(o)<=100000;

export function propReview(p,e,now){
 const watch=reason=>({status:p.sport==='NBA'?'PASS':'WATCH',reason});
 const metrics=markets.get(p.sport+'/'+p.marketType);
 if(!metrics)return watch('Opportunity checks unavailable for this market.');
 const missing=()=>watch('Missing verified '+metrics[0].replace(/[A-Z]/g,c=>' '+c.toLowerCase())+' or supporting workload data.');
 if(!e)return missing();
 const keys=['sport','eventId','playerId','marketType','marketScope','line','side','book','odds'];
 if(!named(p.eventId)||!named(p.playerId)||!named(p.book)||!named(p.marketScope)||!Number.isFinite(p.line)||
    !['OVER','UNDER'].includes(p.side)||!price(p.odds)||keys.some(k=>e[k]!==p[k])||
    instant(e.startsAt)!==instant(p.startsAt)||!(instant(p.startsAt)>now))
  return watch('Review does not match the exact player, game and price.');
 const at=instant(e.asOf),issued=instant(p.issuedAt);
 if(!(at<=issued&&issued<=now&&now-at<600000)||!named(e.source))
  return watch('Fresh pregame evidence required.');
 if(e.availability==='OUT'||e.matchup==='adverse'||e.opportunity==='adverse')
  return avoid('Availability, workload or matchup is unfavorable for this side.');
 if(e.availability!=='AVAILABLE'||!['starter','bench'].includes(e.confirmedRole)||!named(e.lineupSource)||
    !(instant(e.confirmedAt)<=at&&now-instant(e.confirmedAt)<3600000)||
    !(Number.isFinite(e.projectedWorkload)&&e.projectedWorkload>0&&e.projectedWorkload<=(p.sport==='NBA'?48:1))||
    !['injuries','rotation','positionDefense','competition','pace','gameScript','blowout','fatigue'].every(k=>e.checked?.[k]===true))
  return watch('Confirm availability, role, workload and matchup risks.');
 if(!['neutral','favorable'].includes(e.matchup)||e.opportunity!=='favorable')return watch('Opportunity review incomplete for this side.');
 for(const window of ['last5','last10','season']){
  const sample=e[window];
  if(!Number.isInteger(sample?.games)||(window==='season'?sample.games<10:sample.games!==(window==='last5'?5:10))||
     !metrics.every(k=>validMetric(k,sample[k])))return missing();
 }
 if(!named(e.sharpBook)||!price(e.sharpOdds)||!price(e.sharpOppositeOdds)||
    !(Number.isFinite(e.modelProbability)&&e.modelProbability>0&&e.modelProbability<1)||
    (p.modelProbability!=null&&p.modelProbability!==e.modelProbability))return watch('Verify paired sharp prices and model probability.');
 const fair=implied(e.sharpOdds)/(implied(e.sharpOdds)+implied(e.sharpOppositeOdds));
 if(e.modelProbability<=Math.max(implied(p.odds),fair)||(p.priceLimit!=null&&p.odds<p.priceLimit))
  return avoid('Price or no-vig comparison does not support this side.');
 const deadlines=[at+600000,instant(e.confirmedAt)+3600000,instant(p.startsAt)];
 if(p.sport==='NBA'){
  const veto=nbaVeto(p,e,instant,now);
  if(veto)return veto;
  for(const item of [e.pricing,e.forecast,e.rotation,e.roster,e.headToHead,...Object.values(e.defense)]){
   const observed=instant(item?.asOf);
   if(Number.isFinite(observed))deadlines.push(observed+600000);
  }
 }
 return {status:'VERIFIED',expiresAt:new Date(Math.min(...deadlines)).toISOString()};
}

export function reviewedProp(pick,review,now){
 if(!pick.playerId||pick.decision!=='BUY'||pick.historyOnly||!(Date.parse(pick.startsAt)>now))return pick;
 const result=propReview(pick,review,now);
 return result.status==='VERIFIED'?{...pick,opportunityCheck:result}:
  {...pick,decision:result.status,reviewNote:result.reason,opportunityCheck:result};
}

export function liveProp(row,now){
 const {opportunityReview,...record}=row;
 if(row.status!=='PLAY')return record;
 const check=propReview({...row,sport:'NBA',eventId:row.eventID,playerId:row.playerID,
  marketType:row.market,marketScope:row.marketScope??row.market_scope??row.periodID??row.period??'game'},opportunityReview,now);
 return {...record,opportunityCheck:check};
}
