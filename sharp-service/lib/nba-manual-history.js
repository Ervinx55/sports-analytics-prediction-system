import {publicRosterService,resolvePublicRosterTeam} from './public-rosters.js';

const numeric=s=>/^\d{1,3}$/.test(String(s)) ? Number(s) : NaN;
const day=86400000;
export function parseGameLog(data,team,now){
  const date=new Date(now),year=date.getUTCFullYear()+Number(date.getUTCMonth()>=6);
  const season=(year-1)+'-'+String(year).slice(-2)+' Regular Season';
  if(!data.filters?.some(f=>f.name==='season'&&+f.value===year) ||
     !data.filters.some(f=>f.name==='league'&&f.value==='nba'))return [];
  const labels=data.labels;
  if(!Array.isArray(labels)||new Set(labels).size!==labels.length)return [];
  const rows=new Map(),conflicts=new Set();
  for(const split of data.seasonTypes??[]){
    if(split.displayName!==season)continue;
    for(const month of split.categories??[])for(const game of month.events??[]){
      const id=game.eventId,event=data.events?.[id],time=Date.parse(event?.gameDate);
      if(!/^\d+$/.test(id)||event?.id!==id||event.team?.id!==team.espnTeamId||
        event.leagueAbbreviation!=='NBA'||!['W','L'].includes(event.gameResult)||
        !(time<now&&now-time<=90*day)||!Array.isArray(game.stats)||game.stats.length!==labels.length)continue;
      const get=k=>game.stats[labels.indexOf(k)];
      const minutes=numeric(get('MIN')),PTS=numeric(get('PTS')),REB=numeric(get('REB')),AST=numeric(get('AST'));
      const shot=/^(\d+)-(\d+)$/.exec(get('3PT'));
      if(!(minutes>0&&minutes<=80&&PTS<=120&&REB<=60&&AST<=40))continue;
      const threes=shot&&+shot[1]<=+shot[2]&&+shot[1]*3<=PTS?+shot[1]:null;
      const row={time,minutes,PTS,REB,AST,PRA:PTS+REB+AST,'3PT':threes,attempts:threes===null?null:+shot[2]};
      if(rows.has(id)&&JSON.stringify(rows.get(id))!==JSON.stringify(row))conflicts.add(id);
      rows.set(id,row);
    }
  }
  return [...rows].filter(([id])=>!conflicts.has(id)).map(([,row])=>row)
    .sort((a,b)=>b.time-a.time).slice(0,20);
}

async function readLog(id,fetcher,season){
  const url='https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/'+id+'/gamelog'+(season?'?season='+season:'');
  const res=await fetcher(url,{signal:AbortSignal.timeout(7000),redirect:'error',headers:{Accept:'application/json'}});
  if(!res.ok)throw Error('Log unavailable');
  const decoder=new TextDecoder();
  let text='',size=0;
  for await(const chunk of res.body){
    size+=chunk.length;
    if(size>2500000)throw Error('Oversize log');
    text+=decoder.decode(chunk,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}

export function historyService({fetcher=(...args)=>fetch(...args),rosters=publicRosterService,clock=Date.now}={}){
  const cache=new Map();
  return async ({team,athlete})=>{
    const club=resolvePublicRosterTeam('NBA',team);
    if(!club||typeof athlete!=='string'||!/^\d{1,12}$/.test(athlete))return null;
    const roster=await rosters.get('NBA',team);
    if(roster.status!=='AVAILABLE'||!(Date.parse(roster.expiresAt)>clock())||
       roster.players.filter(p=>p.espnPlayerID===athlete).length!==1)return null;
    const key=club.espnTeamId+':'+athlete,old=cache.get(key);
    if(old?.until>clock())return old.promise;
    if(cache.size>=600)cache.delete(cache.keys().next().value);
    const entry={until:Infinity};
    entry.promise=readLog(athlete,fetcher).then(data=>{
      const asOf=clock(),games=parseGameLog(data,club,asOf);
      entry.until=asOf+(games.length?300000:30000);
      return {athlete,teamId:club.espnTeamId,asOf,games,productionEligible:false};
    }).catch(()=>{entry.until=clock()+30000;return null;});
    cache.set(key,entry);
    return entry.promise;
  };
}
export const manualHistory=historyService();

// A separate historical benchmark for rostered players without current games.
// Restrict it to the previous regular season and the same team.
export async function previousNbaGames(athlete,club,now,fetcher=fetch){
  if(!/^\d{1,12}$/.test(athlete))return null;
  const date=new Date(now),season=date.getUTCFullYear()-Number(date.getUTCMonth()<6);
  const data=await readLog(athlete,fetcher,season);
  const games=parseGameLog(data,club,Date.UTC(season,5,1));
  return {games,season:(season-1)+'-'+String(season).slice(-2)};
}
