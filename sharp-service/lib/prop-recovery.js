import {independentProbability} from './nfl-player-props.js';
import {publicRosterService} from './public-rosters.js';

// Unpaired prices never enter gradePropMarket. Collect the independent
// forecast separately for comparison to the quoted break-even price.
export function singlePriceEstimates(prop,opportunity){
 const rows=[];
 for(const side of ['over','under']){
  const opposite=prop[side==='over'?'under':'over']?.books;
  for(const [book,q] of Object.entries(prop[side]?.books??{})){
   if(opposite?.[book]||q.available!==true||q.quoteConflict||q.period!=='game'||q.lineType!=='MAIN'||
      !Number.isFinite(q.line)||q.line%1!==.5||!Number.isSafeInteger(q.odds)||Math.abs(q.odds)<100)continue;
   const rawIndependentProbability=independentProbability(opportunity.projections?.[prop.statID],q.line,side,prop.statID);
   if(Number.isFinite(rawIndependentProbability))rows.push({playerName:prop.playerName,playerID:prop.playerID,
    statID:prop.statID,book,line:q.line,side,odds:q.odds,updatedAt:q.updatedAt,rawIndependentProbability,
    productionEligible:false,productionWeight:0});
  }
 }
 return rows;
}

const statNames={receiving_receptions:'receptions',receiving_yards:'receivingYards',rushing_yards:'rushingYards',
 passing_yards:'passingYards',passing_touchdowns:'passingTouchdowns'};
const clean=v=>String(v||'').toLowerCase().trim().replace(/\s+/g,' ');
export function nflSample(log,club,stat,season,now){
 const key=statNames[stat],names=log?.names;
 if(!key||!Array.isArray(names)||!names.includes(key)||names.indexOf(key)!==names.lastIndexOf(key)||
   !log.filters?.some(f=>f.name==='season'&&Number(f.value)===season))return [];
 const rows=new Map();
 for(const split of log.seasonTypes??[]){
  if(split.displayName!==season+' Regular Season')continue;
  for(const part of split.categories??[])for(const game of part.events??[]){
   const event=log.events?.[game.eventId],time=Date.parse(event?.gameDate);
   if(!event||event.id!==game.eventId||event.team?.id!==club||!['W','L','T'].includes(event.gameResult)||
      event.leagueAbbreviation!=='NFL'||!(time<now)||game.stats?.length!==names.length)continue;
   const raw=game.stats[names.indexOf(key)];
   if(!/^-?\d{1,3}$/.test(String(raw))||rows.has(event.id))return [];
   rows.set(event.id,{time,value:Number(raw)});
  }
 }
 return [...rows.values()].sort((a,b)=>b.time-a.time).slice(0,12).map(g=>g.value);
}
export async function recoverNflHistory(events,candidates,season,{stats=[],rosters=publicRosterService,read=fetch,now=Date.now()}={}){
 const key=(eventID,name,stat)=>JSON.stringify([eventID,name,stat]);
 const covered=new Set(candidates.map(c=>key(c.eventID,c.playerName,c.statID)));
 const jobs=[];
 for(const event of events){
  const missing=event.players.filter(({prop:p})=>!covered.has(key(event.eventID,p.playerName,p.statID)));
  if(!missing.length||jobs.length>=8)continue;
  const teams=await Promise.all(['home','away'].map(side=>rosters.get('NFL',event.matchup[side].name)));
  if(teams.some(t=>t.status!=='AVAILABLE'||Date.parse(t.expiresAt)<=now)||teams[0].espnTeamId===teams[1].espnTeamId)continue;
  for(const name of new Set(missing.map(p=>p.prop.playerName))){
   const matches=teams.flatMap(t=>t.players.filter(p=>[p.name,p.displayName].some(n=>clean(n)===clean(name))||
    (clean(name)==='chigoziem okonkwo'&&p.espnPlayerID==='4360635'&&p.displayName==='Chig Okonkwo')).map(p=>({p,t})));
   if(matches.length!==1||jobs.length>=8)continue;
   const [{p,t}]=matches;
   if(!/^\d+$/.test(p.espnPlayerID))continue;
   jobs.push(async()=>{
    for(const year of [season,season-1,season-2]){
    const response=await read('https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/'+p.espnPlayerID+'/gamelog'+(year===season?'':'?season='+year),
     {redirect:'error',signal:AbortSignal.timeout(4500)});
    if(!response.ok)continue;
    const log=await response.json();
    const archive=year!==season;
    const clubs=new Set(Object.values(log.events??{}).map(e=>e.team?.id).filter(Boolean));
    if(archive&&clubs.size!==1)continue;
    const club=archive?[...clubs][0]:t.espnTeamId;
    const players=missing.filter(item=>item.prop.playerName===name);
    for(const player of players){
     const sample=nflSample(log,club,player.prop.statID,year,now);
     player.historyCount=sample.length;
     if(sample.length<6)continue;
     player.playerSample=sample;
     player.historyMatch={rosterTeam:t.teamName,roles:archive&&season===2026&&p.espnPlayerID==='3116385'?backfieldRoles(stats,player.prop.statID):undefined,source:'ESPN_GAME_LOG',team:club===t.espnTeamId?t.teamName:"Previous team",season:archive?year:undefined,athlete:p.espnPlayerID,asOf:now};
    }
    if(players.some(p=>p.historyCount>0))break;
    }
   });
  }
 }
 await Promise.allSettled(jobs.map(run=>run()));
}

// Each completed team game contributes once. Require two active backs
// so the comparison covers a shared backfield in both samples.
export function backfieldRoles(stats,stat){
 const field={receiving_receptions:'receptions',receiving_yards:'receiving_yards',rushing_yards:'rushing_yards'}[stat];
 if(!field)return;
 const games=new Map();
 for(const r of stats){
  if(+r.season!==2026||r.season_type!=='REG'||!(+r.week>=1&&+r.week<16)||r.position!=='RB'||
    !(r.team==='SEA'||['LA','LAR'].includes(r.opponent_team))||!r.game_id||!r.player_id)continue;
  const volume=Number(r.carries)+Number(r.targets);
  if(!Number.isSafeInteger(volume)||volume<=0||r[field]==null||r[field]===''||!Number.isSafeInteger(+r[field]))continue;
  if(!games.has(r.game_id))games.set(r.game_id,new Map());
  const game=games.get(r.game_id);
  if(game.has(r.player_id))return;
  game.set(r.player_id,{volume,value:+r[field],team:r.team});
 }
 const lead=[],secondary=[],sources=new Set();
 for(const game of games.values()){
  const [a,b]=[...game.values()].sort((x,y)=>y.volume-x.volume);
  if(!b||a.volume===b.volume)continue;
  lead.push(a.value);secondary.push(b.value);sources.add(a.team==='SEA'?'team':'opponent');
 }
 if(lead.length>=6&&sources.size===2)return {lead,secondary,stat};
}
