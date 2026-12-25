import {loadNflSchedule,loadWeatherContext} from '../lib/nfl-model.js';
import {kickoff,dueCheckpoint} from '../lib/nfl-kickoff.js';
import {weatherRisk} from '../lib/nfl-weather.js';
import {nflWeatherStore} from '../lib/provider-protection.js';

// Independent of the paid odds feed. The five-minute tick gives each window
// a second attempt. Only scheduled games can generate a snapshot.
export async function checkWeather(schedule,store,now=Date.now(),load=loadWeatherContext){
 const day=new Date(now).toISOString().slice(0,10);
 const yesterday=new Date(now-86400000).toISOString().slice(0,10);
 const due=schedule.flatMap(game=>{
  if(![day,yesterday].includes(game.gameday)||!game.game_id)return [];
  const startsAt=kickoff(game),minute=dueCheckpoint(startsAt,now);
  return minute?[{game,startsAt,minute}]:[];
 });
 const outcomes=await Promise.allSettled(due.map(async({game,startsAt,minute})=>{
  const key=[game.game_id,startsAt,minute].join('|');
  const prior=await store.read(key);
  if(prior?.complete)return prior;
  const event={startsAt,matchup:{away:{name:game.away_team},home:{name:game.home_team}}};
  const weather=await load({scheduled:true,event,schedule,season:Number(game.season),homeTeam:game.home_team});
  const complete=!!(weather?.controlledEnvironment||weather?.window);
  const snapshot={gameId:game.game_id,startsAt,minute,checkedAt:new Date(now).toISOString(),
    complete,weather,risk:weatherRisk(weather)};
  await store.save(key,snapshot);
  return snapshot;
 }));
 return {due:due.length,complete:outcomes.filter(x=>x.value?.complete).length,
   errors:outcomes.filter(x=>x.status==='rejected').length};
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).end();
 const secret=process.env.CRON_SECRET;
 if(secret?req.headers.authorization!=='Bearer '+secret:req.headers['user-agent']!=='vercel-cron/1.0')
   return res.status(401).end();
 const store=nflWeatherStore();
 if(!store)return res.status(503).json({error:'Weather storage unavailable'});
 const result=await checkWeather(await loadNflSchedule(),store);
 return res.status(result.complete===result.due?200:503).json(result);
}
