import {normalizeTeam} from './nfl-model.js';
import {independentProbability,pointInTimeRows} from './nfl-player-props.js';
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
export async function recoverNflHistory(events,candidates,season,{stats=[],schedule=[],rosters=publicRosterService,read=fetch,now=Date.now()}={}){
 const key=(eventID,name,stat)=>JSON.stringify([eventID,name,stat]);
 const covered=new Set(candidates.map(c=>key(c.eventID,c.playerName,c.statID)));
 const jobs=[];
 const eligible=pointInTimeRows(stats,{schedule,cutoff:new Date(now).toISOString()});
 for(const event of events){
  const missing=event.players.filter(({prop:p})=>!covered.has(key(event.eventID,p.playerName,p.statID)));
  if(!missing.length||jobs.length>=8)continue;
  const teams=await Promise.all(['home','away'].map(side=>rosters.get('NFL',event.matchup[side].name)));
  if(teams.some(t=>t.status!=='AVAILABLE'||!(Date.parse(t.expiresAt)>now))||teams[0].espnTeamId===teams[1].espnTeamId)continue;
  for(const name of new Set(missing.map(p=>p.prop.playerName))){
   const matches=teams.flatMap(t=>t.players.filter(p=>[p.name,p.displayName].some(n=>clean(n)===clean(name))||
    (clean(name)==='cameron skattebo'&&p.espnPlayerID==='4696981'&&clean(p.displayName)==='cam skattebo')||
    (clean(name)==='cameron ward'&&p.espnPlayerID==='4688380'&&clean(p.displayName)==='cam ward')||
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
    const team=normalizeTeam(t.teamName),opponent=normalizeTeam(teams.find(c=>c!==t).teamName);
    const players=missing.filter(item=>item.prop.playerName===name);
    for(const player of players){
     const sample=nflSample(log,club,player.prop.statID,year,now);
     player.historyCount=sample.length;
     if(sample.length<6)continue;
     player.playerSample=sample;
     player.historyMatch={rosterTeam:t.teamName,roles:archive&&p.position==='RB'&&team&&opponent?backfieldRoles(eligible,player.prop.statID,{team,opponent,season}):undefined,source:'ESPN_GAME_LOG',team:club===t.espnTeamId?t.teamName:"Previous team",season:archive?year:undefined,athlete:p.espnPlayerID,asOf:now};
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
export function backfieldRoles(stats,stat,{team,opponent,season}){
 const field={receiving_receptions:'receptions',receiving_yards:'receiving_yards',rushing_yards:'rushing_yards'}[stat];
 if(!field)return;
 const games=new Map();
 for(const r of stats){
  if(+r.season!==season||r.season_type!=='REG'||!(+r.week>=1&&+r.week<=18)||r.position!=='RB'||
    !(r.team===team||normalizeTeam(r.opponent_team)===opponent)||!r.game_id||!r.player_id)continue;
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
  lead.push(a.value);secondary.push(b.value);sources.add(a.team===team?'team':'opponent');
 }
 if(lead.length>=6&&sources.size===2)return {lead,secondary,stat};
}

// Pair each box score to its offensive snaps by team, athlete and game.
// Only include past weeks whose publication window has elapsed.
export function snapProfiles(data,schedule,cutoff){
 const snaps=new Map(),groups=new Map();
 const key=r=>JSON.stringify([r.game_id,r.team,clean(r.player??r.player_display_name)]);
 for(const r of pointInTimeRows(data.snapCounts,{schedule,cutoff,source:'snap_counts'})){
  if(!r.game_id||!r.team||!r.player)continue;
  const k=key(r);
  snaps.set(k,snaps.has(k)?null:Number(r.offense_snaps));
 }
 for(const r of pointInTimeRows(data.playerStats,{schedule,cutoff})){
  if(!r.player_display_name||!r.player_id||!r.game_id||r.season_type!=='REG')continue;
  const n=snaps.get(key(r));
  if(!Number.isInteger(n)||n<=0||n>120)continue;
  const name=clean(r.player_display_name);
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push({r,n});
 }
 const fields={receiving_receptions:'receptions',receiving_yards:'receiving_yards',rushing_yards:'rushing_yards',passing_yards:'passing_yards',passing_touchdowns:'passing_tds'};
 return (event,prop)=>{
  const field=fields[prop.statID];
  if(!field)return;
  const teams=[event.matchup.home.name,event.matchup.away.name];
  const rows=(groups.get(clean(prop.playerName))??[]).filter(({r})=>teams.some(t=>normalizeTeam(t)===r.team)&&r[field]!=null&&r[field]!==''&&Number.isInteger(+r[field]));
  if(rows.length<6||new Set(rows.map(x=>x.r.player_id)).size!==1||new Set(rows.map(x=>x.r.team)).size!==1||new Set(rows.map(x=>x.r.game_id)).size!==rows.length)return;
  const sample=rows.sort((a,b)=>b.r.season-a.r.season||b.r.week-a.r.week).slice(0,12);
  return {team:teams.find(t=>normalizeTeam(t)===sample[0].r.team),units:sample.map(x=>x.n),values:sample.map(x=>+x.r[field])};
 };
}
