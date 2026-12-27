// The league gives the actual UTC instant. Never derive it from arena offsets.
const normalize=s=>String(s??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const club=t=>normalize([t?.placeName?.default,t?.commonName?.default].join(' '));
const hour=3600000;
export function confirmNhlStarts(games,schedule,now){
 const official=(schedule?.gameWeek??[]).flatMap(day=>day.games??[]);
 return games.map(game=>{
  if(!(game.time>now)||!game.scheduleVerified)return game;
  const home=normalize(game.homeName),away=normalize(game.awayName);
  const nearby=g=>Math.abs(game.time-g.time)<=12*hour&&g.home===game.home&&g.away===game.away;
  if(!home||!away||home===away||games.filter(nearby).length!==1)return game;
  const matches=official.filter(g=>club(g.homeTeam)===home&&club(g.awayTeam)===away&&
   Math.abs(Date.parse(g.startTimeUTC)-game.time)<=12*hour);
  if(!matches.length)return game;
  if(matches.length!==1)return {...game,scheduleBlocked:true};
  const g=matches[0],time=Date.parse(g.startTimeUTC);
  if(!Number.isSafeInteger(g.id)||!g.homeTeam.id||!g.awayTeam.id||g.homeTeam.id===g.awayTeam.id||
     typeof g.startTimeUTC!=='string'||!g.startTimeUTC.endsWith('Z')||g.gameScheduleState!=='OK'||!['FUT','PRE'].includes(g.gameState)||
     !(time>now)||Math.abs(time-game.time)>2*hour)return {...game,scheduleBlocked:true};
  return {...game,time,scoreboardTime:game.time,nhlGameId:String(g.id)};
 });
}

export async function nhlSchedule(now,signal){
 const date=new Date(now-86400000).toISOString().slice(0,10);
 try{
  const res=await fetch(new URL('https://api-web.nhle.com/v1/schedule/'+date),
   {redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(4500)])});
  if(res.ok){
   const data=await res.json();
   if(Array.isArray(data?.gameWeek)&&data.gameWeek.every(d=>Array.isArray(d?.games)&&d.games.every(g=>g?.homeTeam&&g?.awayTeam)))return data;
  }
 }catch{/* Retain the unmodified scoreboard. No fuzzy NHL fallback. */}
 return null;
}
