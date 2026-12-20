export const books=['pinnacle','circa','bookmakereu','draftkings','fanduel','betmgm','caesars','bovada'];
export const markets=['points-home-game-sp-home','points-away-game-sp-away','points-all-game-ou-over','points-all-game-ou-under'];
const code=t=>({GS:'GSW',NY:'NYK',SA:'SAS',NO:'NOP',UTAH:'UTA',WSH:'WAS',PHO:'PHX'}[t]||t);
const number=v=>typeof v==='number'||(typeof v==='string'&&v.trim())?Number(v):NaN;
const price=v=>Number.isInteger(v)&&Math.abs(v)>=100&&Math.abs(v)<=10000;
function paired(x,y,key,t){
 if(x?.available!==true||y?.available!==true)return;
 const h=number(x[key]),a=number(y[key]),ho=number(x.odds),ao=number(y.odds);
 const ht=Date.parse(x.lastUpdatedAt),at=Date.parse(y.lastUpdatedAt);
 if(!Number.isInteger(2*h)||!price(ho)||!price(ao)||
    !(Math.max(ht,at)<=t&&t-Math.min(ht,at)<=600000&&Math.abs(ht-at)<=120000))return;
 if(key==='spread'?a!==-h||Math.abs(h)>60:a!==h||h<100||h>400)return;
 return [h,a,ho,ao,x.lastUpdatedAt,y.lastUpdatedAt];
}
export function extract(events,t){
 const rows=[],seen=new Set(),counts={};
 for(const b of books)counts[b]={spread:0,total:0};
 for(const e of events){
  const tip=Date.parse(e.status?.startsAt);
  const h=code(e.teams?.home?.names?.short),a=code(e.teams?.away?.names?.short);
  if(e.leagueID!=='NBA'||e.status?.started!==false||e.status.finalized||e.status.cancelled||
    !(tip>=t+300000&&tip<=t+86400000)||![h,a].every(v=>typeof v==='string'&&/^[A-Z]{3}$/.test(v))||h===a)continue;
  const id=h+a+tip;
  if(seen.has(id))throw Error('duplicate game');
  seen.add(id);
  const row={h,a,tip:new Date(tip).toISOString(),t:new Date(t).toISOString(),books:{},totals:{}};
  for(const b of books){
   const [home,away,over,under]=markets.map(m=>e.odds?.[m]?.byBookmaker?.[b]);
   const sp=paired(home,away,'spread',t),ou=paired(over,under,'overUnder',t);
   if(sp){row.books[b]=sp;counts[b].spread++;}
   if(ou){row.totals[b]=ou;counts[b].total++;}
  }
  rows.push(row);
 }
 return {rows,counts};
}

export function boardPairs(page,t){
 if(!Array.isArray(page.events))throw Error('invalid board');
 const failures=(page.providerFailures||[]).map(f=>({
  provider:f.provider,status:f.status,quotaBlocked:f.quotaBlocked===true,
  inactive:f.error==='Inactive API key'
 }));
 const observations=page.providerObservations||[];
 const events=page.events.filter(e=>e.league==='NBA'&&!e.status?.live&&!e.status?.completed&&
   observations.some(o=>o.league==='NBA'&&o.provider===(e.provider||page.source)&&
    o.cacheStatus!=='STALE'&&Date.parse(o.fetchedAt)<=t&&t-Date.parse(o.fetchedAt)<=600000))
  .map(e=>{
   const odds={};
   const sides=[e.markets?.spread?.home,e.markets?.spread?.away,e.markets?.total?.over,e.markets?.total?.under];
   sides.forEach((s,i)=>{
    const byBookmaker={};
    for(const b of books){
     const v=s?.books?.[b];
     if(v)byBookmaker[b]={available:v.available,lastUpdatedAt:v.updatedAt,odds:v.odds,[i<2?'spread':'overUnder']:v.line};
    }
    odds[markets[i]]={byBookmaker};
   });
   return {leagueID:e.league,status:{...e.status,startsAt:e.startsAt},odds,
    teams:{home:{names:e.matchup?.home},away:{names:e.matchup?.away}}};
  });
 return {...extract(events,t),failures,providers:page.providersUsed||[]};
}
