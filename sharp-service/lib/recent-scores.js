import {nhlSchedule,confirmNhlStarts} from './nhl-schedule.js';
import {validateSchedule} from './cfb-sources.js';
// Fixed, public scoreboards only. No client-supplied upstream URLs or dates.
const leagues={
 MLB:['baseball/mlb',28],NHL:['hockey/nhl',21],NBA:['basketball/nba',21],
 NFL:['football/nfl',84],NCAAF:['football/college-football',84],
 NCAAB:['basketball/mens-college-basketball',35],WNBA:['basketball/wnba',35],
 MLS:['soccer/usa.1',98],EPL:['soccer/eng.1',98]
};
const cache=new Map();
const value=x=>typeof x==='number'||(typeof x==='string'&&/^\d+$/.test(x))?Number(x):NaN;
const score=x=>Number.isSafeInteger(x)&&x>=0&&x<300;
export function extractGame(event,league,now){
 const c=event?.competitions?.[0],teams=c?.competitors;
 const time=Date.parse(event?.date),status=event?.status?.type;
 if(!event?.id||!Number.isFinite(time)||teams?.length!==2||!Array.isArray(teams)||!status||
   /cancel|postpon|delay|suspend|abandon|forfeit/i.test(status.name))return null;
 const home=teams.find(t=>t.homeAway==='home'),away=teams.find(t=>t.homeAway==='away');
 if(!home?.team?.id||!away?.team?.id||home.team.id===away.team.id||!home.team.displayName||!away.team.displayName)return null;
 const game={id:String(event.id),time,home:String(home.team.id),away:String(away.team.id)};
 if(status.state==='pre'&&time>now)return {...game,
  scheduleVerified:status.name==='STATUS_SCHEDULED'&&!status.completed&&c.timeValid!==false&&
   /^\d+$/.test(game.id)&&String(c.id)===game.id&&Date.parse(c.date)===time&&
   /^\d+$/.test(game.home)&&/^\d+$/.test(game.away),
  ...(league==='NCAAB'?{homeSchool:home.team.location,awaySchool:away.team.location}:{}),
  homeName:home.team.displayName,awayName:away.team.displayName};
 if(!status.completed||status.state!=='post'||time>=now)return null;
 const points=[home,away].map(t=>value(t.score?.value??t.score));
 if(!points.every(score))return null;
 const soccer=['EPL','MLS'].includes(league);
 if(!soccer)game.game=points;
 else if(!/penalt|extra time/i.test(status.detail||''))game.reg=points;
 const periods=league==='NHL'?3:league==='NCAAB'?1:2;
 if(league!=='MLB'&&!soccer){
  const parts=[home,away].map(t=>Array.isArray(t.linescores)?t.linescores.slice(0,periods).map(l=>value(l.value)):[]);
  if(parts.every((a,i)=>a.length===periods&&a.every(score)&&a.reduce((x,y)=>x+y,0)<=points[i]))
   game[league==='NHL'?'reg':'1h']=parts.map(a=>a.reduce((x,y)=>x+y,0));
 }
 return game;
}
// During bowl season a regular-season team schedule covers the historical
// sample without requiring a large multi-week conference scoreboard.
async function bowlHistory(games,bad,now,deadline){
 const targets=[...games.values()].filter(g=>g.time>now&&!bad.has(g.id));
 const teams=[...new Set(targets.flatMap(g=>[g.home,g.away]))].slice(0,32);
 const year=new Date(now).getUTCFullYear()-(new Date(now).getUTCMonth()===0?1:0);
 const verified=new Set();
 let cursor=0;
 async function worker(){
  while(cursor<teams.length&&!deadline.aborted){
   const id=teams[cursor++];
   if(!/^\d+$/.test(id))continue;
   try{
    const url=new URL('https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/'+id+'/schedule');
    url.searchParams.set('season',String(year));url.searchParams.set('seasontype','2');
    const response=await fetch(url,{signal:AbortSignal.any([deadline,AbortSignal.timeout(5000)])});
    if(!response.ok)continue;
    const payload=await response.json();
    validateSchedule(payload,id,year,new Date(now).toISOString());
    for(const e of payload.events){
     const c=e.competitions[0];
     const g=extractGame({...e,date:c.date||e.date,status:c.status||e.status},'NCAAF',now);
     if(!g?.game)continue;
     if(games.has(g.id)&&JSON.stringify(games.get(g.id))!==JSON.stringify(g))bad.add(g.id);
     games.set(g.id,g);
    }
    verified.add(id);
   }catch{ /* Withhold the entire matchup if either schedule is invalid. */ }
  }
 }
 await Promise.all(Array.from({length:4},worker));
 for(const g of targets)if(!verified.has(g.home)||!verified.has(g.away))bad.add(g.id);
 if(targets.length&&!targets.some(g=>!bad.has(g.id)))throw Error('College schedules unavailable');
}
async function collect(league,now,scheduleOnly){
 const [path,days]=leagues[league],day=n=>new Date(now+n*86400000).toISOString().slice(0,10).replaceAll('-','');
 const games=new Map(),bad=new Set();
 // Small windows keep college slates below the provider's event limit.
 const width=league==='NCAAB'?4:league==='NCAAF'?7:21;
 const daily=['NHL','NBA','NCAAB','MLS','WNBA','EPL'].includes(league);
 const checkFirst=!scheduleOnly&&['MLS','WNBA','EPL'].includes(league);
 const ranges=daily?Array.from({length:days+4},(_,i)=>[3-i,3-i]):
  league==='NCAAF'?[[0,0],[1,1],[2,2],[3,3]]:[[0,3]];
 const deadline=AbortSignal.timeout(17000);
 const schedule=league==='NHL'?nhlSchedule(now,deadline):null;
 if(scheduleOnly)ranges.splice(0,ranges.length,[0,0],[1,1],[2,2],[3,3]);
 let missing=0;
 const bowls=!scheduleOnly&&league==='NCAAF'&&[0,11].includes(new Date(now).getUTCMonth());
 if(!daily&&!bowls&&!scheduleOnly)
 for(let i=1;i<=days;i+=width)ranges.push([-Math.min(days,i+width-1),-i]);
 const past=checkFirst?ranges.splice(4):[];
 let cursor=0;
 async function worker(){
  while(cursor<ranges.length){
   const [a,b]=ranges[cursor++];
   const url=new URL('https://site.api.espn.com/apis/site/v2/sports/'+path+'/scoreboard');
   const limit=league==='NCAAB'?1000:daily||league==='NCAAF'?200:1000;
   url.searchParams.set('dates',a===b?day(a):day(a)+'-'+day(b));
   url.searchParams.set('limit',String(limit));
   if(league==='NCAAB')url.searchParams.set('groups','50');
   if(league==='NCAAF')url.searchParams.set('groups','80');
   if(deadline.aborted)throw Error('Scoreboard timeout');
   let events;
   try{
    const response=await fetch(url,{signal:AbortSignal.any([deadline,AbortSignal.timeout(5000)]),headers:{accept:'application/json'}});
    if(!response.ok)throw Error('Scoreboard unavailable');
    ({events}=await response.json());
    if(!Array.isArray(events)||events.length>=limit)throw Error('Incomplete scoreboard');
   }catch(error){
    // Never skip a date in the historical sample. An absent future date
    // cannot match any event, so other scheduled games remain usable.
    if(a!==b||a<=0&&!bowls)throw error;
    missing++;continue;
   }
   for(const event of events){
    const g=extractGame(event,league,now);if(!g)continue;
    if(games.has(g.id)&&JSON.stringify(games.get(g.id))!==JSON.stringify(g))bad.add(g.id);
    games.set(g.id,g);
   }
  }
 }
 await Promise.all(Array.from({length:daily?6:4},worker));
 if(past.length&&[...games.values()].some(g=>g.time>now)){
  ranges.push(...past);await Promise.all(Array.from({length:6},worker));
 }
 if(bowls){
  if(missing===ranges.length)throw Error('College slate unavailable');
  await bowlHistory(games,bad,now,deadline);
 }
 const valid=[...games.values()].filter(g=>!bad.has(g.id));
 const result=schedule?confirmNhlStarts(valid,await schedule,now):valid;
 return {league,generatedAt:new Date(now).toISOString(),missingUpcomingDates:missing,
  games:scheduleOnly?result.filter(g=>g.time>now):result,productionEligible:false};
}
export async function recentScores(req,res){
 const league=req.query.recentScores;
 const scheduleOnly=req.query.scheduleOnly==='1';
 const key=scheduleOnly?league+'-schedule':league;
 if(req.method!=='GET'||typeof league!=='string'||!Object.hasOwn(leagues,league)||Object.keys(req.query).length!==(scheduleOnly?2:1))
  return res.status(400).json({error:'Expected a supported league only'});
 let entry=cache.get(key);
 const now=Date.now();
 if(!entry||entry.until<=now){
  entry={until:now+240000,promise:collect(league,now,scheduleOnly)};cache.set(key,entry);
 }
 try{
  const data=await entry.promise;
  res.setHeader('Cache-Control','public, max-age=0, s-maxage=90');
  return res.status(200).json(data);
 }catch{
  entry.until=Math.min(entry.until,Date.now()+30000);
  return res.status(503).json({error:'Recent scores unavailable'});
 }
}
