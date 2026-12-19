import {fitNbaRatings} from './nba-vnext-baseline.js';

const day=86400000;
const dateMs=s=>Date.parse(s+'T00:00:00Z');

// Games carry their Eastern slate date. Fit once per slate, excluding all
// same-day scores, neutral sites, incomplete finals and other seasons.
export function spreadFeatures(games,date,season){
 const cutoff=dateMs(date);
 if(!Number.isFinite(cutoff))return ()=>null;
 const prior=[],seen=new Set(),dates=new Map();
 for(const g of games){
  const ms=dateMs(g.date);
  if(g.season!==season||g.completed!==true||g.neutral||!g.eventId||g.home===g.away||
    !(ms<cutoff&&cutoff-ms<=63*day)||g.homeScore===g.awayScore||
    ![g.homeScore,g.awayScore].every(x=>Number.isInteger(x)&&x>0&&x<=250))continue;
  if(seen.has(g.eventId))return ()=>null;
  seen.add(g.eventId);
  prior.push({...g,startsAt:g.date+'T00:00:00Z'});
  for(const t of [g.home,g.away]){
   if(!dates.has(t))dates.set(t,[]);
   dates.get(t).push((cutoff-ms)/day);
  }
 }
 const fit=days=>fitNbaRatings({games:prior.filter(g=>cutoff-dateMs(g.date)<=days*day),asOf:date});
 const short=fit(21),long=fit(63);
 return ({home,away})=>{
  if(!home||!away||home===away||!(short.counts[home]>=4&&short.counts[away]>=4))return null;
  const diff=fit=>fit.ratings[home]-fit.ratings[away];
  const rest=t=>Math.min(...dates.get(t));
  const crowded=t=>Number(dates.get(t).filter(x=>x<=3).length>=2);
  return [1,diff(short),diff(long),Number(rest(away)===1)-Number(rest(home)===1),
   crowded(away)-crowded(home),Number(rest(home)>=3)-Number(rest(away)>=3)];
 };
}

// OLS on 2021-22 through 2023-24. Selected on 2024-25 before testing
// 2025-26 and 2026-27. No market lines or prices enter this forecast.
export function spreadProjection(x){
 if(!Array.isArray(x)||x.length!==6||!x.every(Number.isFinite))return null;
 const rest=2.34411*x[3]+.57927*x[4]+.03926*x[5];
 const margin=2.02994+.10403*x[1]+.92051*x[2]+rest;
 return {margin,homeSpread:-margin,rest,productionEligible:false};
}

