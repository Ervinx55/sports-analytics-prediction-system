import {manualHistory,previousNbaGames} from './nba-manual-history.js';
import {publicRosterService} from './public-rosters.js';
import {boundResearchResponse} from './research-response-budget.js';

const fields={points:'PTS',rebounds:'REB',assists:'AST',threePointersMade:'3PT'};
const name=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');

// A unique full name on the two rosters locates a game log for comparison.
// Never turn that name match into a provider ID or a participation clearance.
export async function addBackupHistory(result,{rosters=publicRosterService,history=manualHistory,previous=previousNbaGames,clock=Date.now}={}){
 const body=result?.body;
 if(result?.status!==200||!body?.partialCoverage||body.productionEligible!==false)return result;
 const deadline=clock()+12000,work=[];
 for(const event of body.events.slice(0,8)){
  if(!(Date.parse(event.startsAt)>clock()))continue;
  const clubs=await Promise.all(['home','away'].map(side=>rosters.get('NBA',event.matchup[side].name)));
  if(clubs.some(c=>c.status!=='AVAILABLE'||!(Date.parse(c.expiresAt)>clock()))||clubs[0].espnTeamId===clubs[1].espnTeamId)continue;
  const entries=clubs.flatMap(club=>club.players.map(p=>({club,p})));
  const grouped=new Map();
  for(const player of event.players){
   const target=name(player.prop.playerName);
   if(!target.includes(' ')||player.prop.period!=='game')continue;
   const matched=entries.filter(({p})=>[p.name,p.displayName].some(value=>{
    const full=name(value);
    // A feed may omit a suffix. Require a single candidate across both rosters.
    return full===target||full.replace(/ (?:jr|sr|ii|iii|iv)\.?$/,'')===target;
   }));
   if(matched.length!==1)continue;
   const {club,p}=matched[0];
   if(!grouped.has(p.espnPlayerID))grouped.set(p.espnPlayerID,{club,athlete:p.espnPlayerID,players:[]});
   grouped.get(p.espnPlayerID).players.push(player);
  }
  work.push(...grouped.values());
 }
 let cursor=0,priorReads=0;
 async function worker(){
  while(cursor<Math.min(work.length,64)&&clock()<deadline){
   const {club,athlete,players}=work[cursor++];
   const log=await history({team:club.teamName,athlete}).catch(()=>null);
   for(const player of players)player.historyCount=log?.games?.length??0;
   if(log?.productionEligible!==false||log.teamId!==club.espnTeamId||log.athlete!==athlete||
      !(log.asOf<=clock()&&clock()-log.asOf<=300000)||!Array.isArray(log.games))continue;
   const prior=!log.games.length&&priorReads++<4&&clock()<deadline?
    await previous(athlete,club,clock()).catch(()=>null):null;
   for(const player of players){
    const keys=player.prop.statID.split('+').map(k=>fields[k]);
    const games=(prior?.games??log.games).slice(0,12);
    if(games.length<6||games.some(g=>!(g.time<log.asOf&&g.minutes>0)||keys.some(k=>!Number.isSafeInteger(g[k])||g[k]<0)))continue;
    player.playerSample=games.map(g=>keys.reduce((sum,k)=>sum+g[k],0));
    player.historyMatch={minutesPlayed:games.map(g=>g.minutes),threes:games.map(g=>g['3PT']),source:'ESPN_GAME_LOG',athlete,season:prior?.season,team:club.teamName,asOf:log.asOf};
   }
  }
 }
 await Promise.all(Array.from({length:5},worker));
 return {...result,body:boundResearchResponse(body,{now:clock()})};
}
