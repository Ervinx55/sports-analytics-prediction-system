import {returnScenario} from './return-scenarios.js';
import {offeredPrice} from './prop-comparisons.js';
// Supplemental research only. These distributions never grant clearance.
const name=x=>String(x||'').trim().toLowerCase().replace(/\s+/g,' ');
// Match a provider abbreviation only when the scoreboard confirms both
// the expected ESPN ID and full name. The logo registry is display-only.
const nbaNames=new Map([['los angeles clippers',['12','la clippers']]]);
const nhlNames=new Map([
 ['mtl canadiens',['10','montreal canadiens']],
 ['cbj blue jackets',['29','columbus blue jackets']],
 ['was capitals',['23','washington capitals']],
 ['la kings',['8','los angeles kings']]
]);
const cfbNames=new Map([
 ['army',['349','army black knights']],
 ['duke',['150','duke blue devils']],
 ['arizona',['12','arizona wildcats']],
 ['east carolina',['151','east carolina pirates']],
 ['south carolina',['2579','south carolina gamecocks']],
 ['oklahoma state',['197','oklahoma state cowboys']],
 ['clemson',['228','clemson tigers']],
 ['oregon',['2483','oregon ducks']],
 ['houston',['248','houston cougars']],
 ['louisville',['97','louisville cardinals']],
 ['auburn',['2','auburn tigers']],
 ['penn state',['213','penn state nittany lions']],
 ['kentucky',['96','kentucky wildcats']],
 ['utah',['254','utah utes']],
 ['virginia tech',['259','virginia tech hokies']],
 ['northwestern',['77','northwestern wildcats']],
 ['virginia',['258','virginia cavaliers']],
 ['pittsburgh',['221','pittsburgh panthers']],
 ['pitt',['221','pittsburgh panthers']],
 ['illinois',['356','illinois fighting illini']],
 ['marshall',['276','marshall thundering herd']],
 ['ucf',['2116','ucf knights']],
 ['minnesota',['135','minnesota golden gophers']],
 ['james madison',['256','james madison dukes']],
 ['north carolina',['153','north carolina tar heels']],
 ['central michigan',['2117','central michigan chippewas']]
]);
const schools=new Map([
 ['ulm',['2433','ul monroe warhawks']],
 ['mississippi valley',['2400','mississippi valley state delta devils']]
]);
function sameTeam(sport,quote,display,id,school){
 if(!name(quote)||!name(display))return false;
 if(name(quote)===name(display))return true;
 if(sport==='NCAAB'&&name(school)===name(quote)&&name(display).startsWith(name(school)+' '))return true;
 const alias=(sport==='NBA'?nbaNames:sport==='NHL'?nhlNames:sport==='NCAAF'?cfbNames:sport==='NCAAB'?schools:null)?.get(name(quote));
 return alias&&alias[0]===id&&alias[1]===name(display);
}
// Schedule matching never changes a price, event ID, period or provider key.
// Repeated fixtures need an exact time. Never choose the nearest doubleheader.
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',dateStyle:'short'});
const windowMs=12*3600000;
const indexes=new WeakMap();
function scheduled(row,data,start){
 let index=indexes.get(data);
 if(!index){index=new Map();indexes.set(data,index);}
 const key=JSON.stringify([row.home,row.away,start]);
 if(!index.has(key))index.set(key,data.games.filter(g=>Math.abs(g.time-start)<=windowMs&&
   sameTeam(row.sport,row.home,g.homeName,g.home,g.homeSchool)&&sameTeam(row.sport,row.away,g.awayName,g.away,g.awaySchool)));
 return index.get(key);
}
export function reconcileStart(row,data,now=Date.now()){
 const start=Date.parse(row.startsAt),age=now-Date.parse(data?.generatedAt);
 if(!(start>now)||!row.eventID||data?.league!==row.sport||data.productionEligible!==false||
    !Array.isArray(data.games)||!(age>=0&&age<600000))return row;
 const games=scheduled(row,data,start);
 const exact=games.filter(g=>g.time===start);
 if(!games.length)return row;
 const blocked={...row,scheduleConflict:true,productionEligible:false};
 if(exact.length>1||!exact.length&&games.length!==1)return blocked;
 const game=exact[0]||games[0];
 if(game.scheduleBlocked||game.time<=now)return blocked;
 const official=row.sport==='NHL'&&game.nhlGameId;
 if(game.time===start&&(!official||game.scoreboardTime===start))return row;
 if(!game.scheduleVerified||!game.id||!game.home||!game.away||game.home===game.away||
    row.sport==='NHL'&&!official||data.missingUpcomingDates>0&&game.time!==start||
    Math.abs(game.time-start)>7200000||day.format(start)!==day.format(game.time))return blocked;
 return {...row,startsAt:new Date(game.time).toISOString(),quotedStartsAt:row.startsAt,
  scheduleSource:official?'NHL':'ESPN',scoreboardTime:game.scoreboardTime??game.time,
  scheduleId:official||game.id,productionEligible:false};
}
export function conflictingStart(row,data,now=Date.now()){
 if(!row||row.kind!=='games'||data?.league!==row.sport||data.productionEligible!==false||
    !Array.isArray(data.games)||!(Date.parse(data.generatedAt)<=now&&now-Date.parse(data.generatedAt)<600000))return false;
 const start=Date.parse(row.startsAt);
 const games=data.games.filter(g=>g.time>now&&Math.abs(g.time-start)<=6*3600000&&
  sameTeam(row.sport,row.home,g.homeName,g.home,g.homeSchool)&&sameTeam(row.sport,row.away,g.awayName,g.away,g.awaySchool));
 return games.length===1&&games[0].time!==start;
}
const samples=new WeakMap();
function history(row,data,now){
 if(data?.league!==row.sport||data.productionEligible!==false||!Array.isArray(data.games))return null;
 const age=now-Date.parse(data.generatedAt),start=Date.parse(row.startsAt);
 if(!Number.isFinite(age)||age<0||age>600000||!(start>now))return null;
 let cache=samples.get(data);if(!cache){cache=new Map();samples.set(data,cache);}
 const key=JSON.stringify([start,row.home,row.away,row.period]);
 if(cache.has(key))return cache.get(key);
 const matches=data.games.filter(g=>g.time===start&&sameTeam(row.sport,row.home,g.homeName,g.home,g.homeSchool)&&sameTeam(row.sport,row.away,g.awayName,g.away,g.awaySchool));
 if(matches.length!==1||matches[0].scheduleBlocked){cache.set(key,null);return null;}
 const target=matches[0],seen=new Set(),home=[],away=[];
 for(const g of data.games.filter(g=>g.time<Date.parse(data.generatedAt)&&g.id!==target.id).sort((a,b)=>b.time-a.time)){
  const score=g[row.period];
  if(!Array.isArray(score)||score.length!==2||!score.every(n=>Number.isInteger(n)&&n>=0)||seen.has(g.id))continue;
  seen.add(g.id);
  // Never count a head-to-head meeting twice.
  if(g.home===target.home||g.away===target.home)home.push(g.home===target.home?score:[score[1],score[0]]);
  else if(g.home===target.away||g.away===target.away)away.push(g.away===target.away?score:[score[1],score[0]]);
 }
 const n=Math.min(home.length,away.length,12);
 const pairs=n>=5?[...home.slice(0,n),...away.slice(0,n)]:null;
 cache.set(key,pairs);return pairs;
}
export function supplementalEstimate(row,data,now=Date.now()){
 if(row.scheduleConflict||row.model!=null||row.available!==true||row.quoteConflict||row.freshness!=='CURRENT'||
    ((row.priceCheck?.status!=='COMPARABLE'||!Number.isFinite(row.market))&&offeredPrice(row)===null)||!(Date.parse(row.startsAt)>now)||
    !['1h','game','reg'].includes(row.period))return row;
 const apply=(probability,reason)=>({...row,model:probability,reason,status:'SHADOW',supplemental:true,
  originalReason:row.reason,productionEligible:false,productionWeight:0});
 const half=Number.isFinite(row.line)&&Math.abs(row.line%1)===.5;
 if(row.kind!=='games'){
  const a=row.playerSample;
  const log=row.historyMatch;
  const historical=log?.source==='ESPN_GAME_LOG'&&['SharpAPI','The Odds API'].includes(row.provider)&&
   row.matchupIdentityStatus==='UNVERIFIED'&&log.asOf<=now&&now-log.asOf<=300000;
  if((row.sport!=='NBA'&&!(row.sport==='NFL'&&historical))||row.period!=='game'||!half||!['OVER','UNDER'].includes(row.side)||
     (row.matchupIdentityStatus!=='VERIFIED'&&!historical)||!Array.isArray(a)||a.length<6||a.length>12||
     !a.every(n=>Number.isSafeInteger(n)&&(n>=0||row.sport==='NFL'&&row.marketType.endsWith('_yards')))||['OUT','DOUBTFUL','QUESTIONABLE','SOURCE_CONFLICT'].includes(row.propReadiness?.availability?.status)||row.propReadiness?.lineup?.status==='SOURCE_CONFLICT')return row;
  const wins=a.filter(n=>row.side==='OVER'?n>row.line:n<row.line).length;
  const prior=historical&&log.season;
  const scenario=prior&&returnScenario(row,now);
  if(scenario)return {...apply(scenario.probability,scenario.reason),returnLabel:scenario.label};
  if(prior)return apply((wins+1)/(a.length+2),prior+' historical comparison only · '+log.team+' · '+wins+' of '+a.length+' appearances, smoothed with one win and one loss. No current role or availability adjustment. Do not use as a current forecast.');
  return apply((wins+1)/(a.length+2),(historical?'Experimental ESPN game log · '+log.team+' · Roster match only. Participation unverified. ':'Experimental player model · ')+wins+' of '+a.length+' verified same-team appearances at this line, smoothed with one win and one loss. Assumes participation. No minutes or injury adjustment.');
 }
 if(row.sport==='NFL'&&row.period==='game'||row.sport==='NBA'&&row.period==='game'&&row.nbaLineEstimate)return row;
 const pairs=history(row,data,now);
 if(!pairs)return row;
 let result;
 if(row.marketType==='total'&&half&&['OVER','UNDER'].includes(row.side))
  result=([h,a])=>row.side==='OVER'?h+a>row.line:h+a<row.line;
 else if(row.marketType==='spread'&&half&&['HOME','AWAY'].includes(row.side))
  result=([h,a])=>(row.side==='HOME'?h-a:a-h)+row.line>0;
 else if(row.marketType==='moneyline'&&row.period==='game'&&['HOME','AWAY'].includes(row.side)&&!pairs.some(([h,a])=>h===a))
  result=([h,a])=>row.side==='HOME'?h>a:a>h;
 else if(row.marketType==='threeWay'&&['reg','1h'].includes(row.period)&&['HOME','AWAY','DRAW'].includes(row.side))
  result=([h,a])=>row.side===(h>a?'HOME':h<a?'AWAY':'DRAW');
 else return row;
 const wins=pairs.filter(result).length;
 return apply((wins+1)/(pairs.length+(row.marketType==='threeWay'?3:2)),
  'Experimental recent-results model · '+(row.sport==='NCAAF'&&[0,11].includes(new Date(now).getUTCMonth())?'Regular season · ':'')+pairs.length/2+' ESPN games per team for this period. One observation added per outcome for smoothing. No lineup, weather or strength-of-schedule adjustment.');
}
