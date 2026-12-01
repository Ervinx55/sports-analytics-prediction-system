import {createWinnerLineupCollector} from './winner-lineup-evidence.js';
import {createPublicRosterService,resolvePublicRosterTeam,PUBLIC_ROSTER_CONTRACT} from './public-rosters.js';
import {TEAM_REGISTRY} from '../team-registry.js';

// Current public evidence only. Neither source availability nor a confirmed
// starter supplies projected minutes, a hit probability, or betting approval.
export const NBA_PLAYER_EVIDENCE_CONTRACT='nba-player-evidence-snapshot-v1';
const CACHE_MS=60000,FAILURE_MS=30000,REPORT_MAX_AGE_MS=90*60000,LINEUP_MAX_AGE_MS=10*60000;
const PREGAME_CHECKPOINTS_MS=[30,10,2,0].map(minutes=>minutes*60_000);
const EXACT_POSITIONS=['PG','SG','SF','PF','C'];
const POSITIONS=[...EXACT_POSITIONS,'G','F'];
const normalize=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const nameKey=value=>typeof value==='string'&&value.length<=120?normalize(value):'';
const reportName=value=>{const parts=typeof value==='string'?value.split(','):[];return parts.length===2?nameKey(parts[1]+' '+parts[0]):'';};
const stamp=value=>typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
const fresh=(value,now,maximum)=>Number.isFinite(stamp(value))&&stamp(value)<=now&&now-stamp(value)<=maximum;
const officialAlias=value=>({NY:'NYK',GS:'GSW',SA:'SAS',NO:'NOP',WSH:'WAS',UTAH:'UTA',PHO:'PHX'}[value]??value);
const sourceUrl=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}};
const sourceHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const easternParts=value=>Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(part=>[part.type,part.value]));
const day=value=>{const p=easternParts(value);return `${p.year}-${p.month}-${p.day}`;};
const empty=(status='UNKNOWN',reason=null)=>({status,reason,sourceName:null,sourceUrl:null,publishedAt:null,retrievedAt:null,participationConfirmed:false});
const canonicalTeam=value=>resolvePublicRosterTeam('NBA',value);
function quoteTeam(value){
 const fromId=canonicalTeam(value?.id),fromName=value?.name?canonicalTeam(value.name):null;
 if(!fromId||value?.name&&fromName?.espnTeamId!==fromId.espnTeamId)return null;
 const entry=TEAM_REGISTRY.find(team=>team.sport==='NBA'&&team.espnTeamId===fromId.espnTeamId);
 return {...fromId,id:value.id,abbreviation:officialAlias(entry.abbreviation)};
}
export function nbaEvidenceEvent(event,now=Date.now()){
 if(event?.provider!=='SportsGameOdds'||typeof event.eventID!=='string'||!event.eventID.startsWith('sgo:')||!(stamp(event.startsAt)>now))return null;
 const home=quoteTeam(event.matchup?.home),away=quoteTeam(event.matchup?.away);
 if(!home||!away||home.espnTeamId===away.espnTeamId)return null;
 return {sport:'NBA',eventID:event.eventID,identityVerified:true,status:'SCHEDULED',startsAt:event.startsAt,home,away};
}
function boundPlayer(event,player,now){
 const matched=nbaEvidenceEvent(event,now),binding=player?.explanationBinding,prop=player?.prop;
 if(!matched||binding?.contract!=='sgo-event-roster-v1'||binding.eventID!==event.eventID||binding.playerID!==prop?.playerID||stamp(binding.startsAt)!==stamp(event.startsAt)||prop.identityStatus!=='PROVIDER_ROSTER_MATCHED')return null;
 const side=['home','away'].find(side=>matched[side].id===binding.teamId),other=side==='home'?'away':'home';
 if(!side||matched[other].id!==binding.opponentTeamId||!nameKey(prop.playerName)||prop.playerName===prop.playerID)return null;
 // Conflicting provider IDs sharing a name on one team cannot inherit a report.
 const siblings=(event.players??[]).filter(p=>p?.explanationBinding?.teamId===binding.teamId&&nameKey(p.prop?.playerName)===nameKey(prop.playerName));
 if(new Set(siblings.map(p=>p.prop?.playerID)).size!==1)return null;
 return {event:matched,side,team:matched[side],binding,name:nameKey(prop.playerName)};
}
function reportRowMatches(row,bound){
 const p=easternParts(bound.event.startsAt),clock=/^(\d{2}):(\d{2})\s*\(ET\)$/.exec(row?.gameTime??'');
 return row?.gameDate===`${p.month}/${p.day}/${p.year}`&&String(row.matchup).split('@').map(officialAlias).join('@')===`${bound.event.away.abbreviation}@${bound.event.home.abbreviation}`&&
  normalize(String(row.team).replace('LosAngelesClippers','LAClippers').replace('Los Angeles Clippers','LA Clippers'))===normalize(bound.team.teamName.replace('Los Angeles Clippers','LA Clippers'))&&
  clock&&Number(clock[1])>=1&&Number(clock[1])<=12&&Number(clock[2])<60&&Number(clock[1])%12===Number(p.hour)%12&&Number(clock[2])===Number(p.minute);
}
function availabilityFor(bound,snapshot,now){
 const reports=(snapshot.lineupEvidence??[]).filter(r=>r.eventID===bound.event.eventID&&r.kind==='OFFICIAL_INJURY_REPORT');
 if(reports.length!==1)return empty(!reports.length&&snapshot.reportStatus?.status==='STALE'?'STALE':'UNKNOWN',reports.length?'AMBIGUOUS_OFFICIAL_INJURY_REPORT':snapshot.reportStatus?.reason??'OFFICIAL_REPORT_GAME_NOT_FOUND');
 const report=reports[0],url=sourceUrl(report.sourceUrl);
 if(!url||!/^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[\w.-]+\.pdf$/.test(url)||!sourceHash(report.pdfSha256)||!Array.isArray(report.rows)||report.rows.length>100)return empty('UNKNOWN','OFFICIAL_REPORT_INVALID');
 if(!fresh(report.publishedAt,now,REPORT_MAX_AGE_MS)||!fresh(report.reportRetrievedAt,now,LINEUP_MAX_AGE_MS)||!fresh(report.fetchedAt,now,LINEUP_MAX_AGE_MS)||stamp(report.publishedAt)>stamp(report.reportRetrievedAt)||stamp(report.reportRetrievedAt)>stamp(report.fetchedAt))return empty('STALE','OFFICIAL_REPORT_STALE_OR_FUTURE');
 const base={sourceName:'NBA official injury report',sourceUrl:url,publishedAt:report.publishedAt,retrievedAt:report.reportRetrievedAt,participationConfirmed:false};
 const teamRows=report.rows.filter(row=>reportRowMatches(row,bound));
 if(!teamRows.length)return {...base,status:'UNKNOWN',reason:'TEAM_REPORT_GAME_NOT_FOUND'};
 const unsubmitted=teamRows.some(row=>row.submission==='NOT_YET_SUBMITTED');
 if(unsubmitted)return {...base,status:teamRows.some(row=>row.submission==='SUBMITTED')?'SOURCE_CONFLICT':'NOT_SUBMITTED',reason:'TEAM_REPORT_NOT_SUBMITTED'};
 if(!teamRows.every(row=>row.submission==='SUBMITTED'))return {...base,status:'UNKNOWN',reason:'TEAM_REPORT_SUBMISSION_UNVERIFIED'};
 const players=teamRows.filter(row=>row.submission==='SUBMITTED'&&reportName(row.player)===bound.name);
 if(players.length>1)return {...base,status:'SOURCE_CONFLICT',reason:'AMBIGUOUS_OFFICIAL_PLAYER_STATUS'};
 if(!players.length)return {...base,status:'NOT_LISTED',reason:'NOT_LISTED_DOES_NOT_CONFIRM_PARTICIPATION'};
 const row=players[0],status=String(row.status).toUpperCase();
 if(!['AVAILABLE','OUT','DOUBTFUL','QUESTIONABLE','PROBABLE'].includes(status))return {...base,status:'UNKNOWN',reason:'OFFICIAL_PLAYER_STATUS_UNRECOGNIZED'};
 return {...base,status,reason:typeof row.reason==='string'?row.reason.slice(0,600):null,matchMethod:'Unique full name on the exact game and team report'};
}
function currentRoster(roster,bound,now){
 if(roster?.contract!==PUBLIC_ROSTER_CONTRACT||roster.status!=='AVAILABLE'||roster.sport!=='NBA'||canonicalTeam(roster.teamId)?.espnTeamId!==bound.team.espnTeamId||!fresh(roster.fetchedAt,now,3600000)||!(stamp(roster.expiresAt)>now)||!fresh(roster.sourceUpdatedAt,now,86400000)||!Array.isArray(roster.players)||roster.players.length>150)return null;
 const endYear=new Date(now).getUTCFullYear()+Number(new Date(now).getUTCMonth()>=6),url=`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${bound.team.espnTeamId}/roster`;
 if(roster.season!==`${endYear-1}-${String(endYear).slice(2)}`||roster.sourceUrl!==url)return null;
 const matches=roster.players.filter(p=>nameKey(p.name)===bound.name||nameKey(p.displayName)===bound.name);
 return matches.length===1&&POSITIONS.includes(matches[0].position)?{player:matches[0],roster}:null;
}
function lineupFor(bound,snapshot,now){
 const relevant=(snapshot.lineupEvidence??[]).filter(r=>r.eventID===bound.event.eventID&&['CONFIRMED_STARTERS','EXPECTED_STARTERS'].includes(r.kind));
 const readiness=snapshot.coverage?.readiness?.find(r=>r.eventID===bound.event.eventID&&stamp(r.startsAt)===stamp(bound.event.startsAt));
 if(relevant.length!==1)return empty(readiness?.status==='NOT_DUE'?'NOT_DUE':'UNKNOWN',relevant.length?'AMBIGUOUS_OFFICIAL_LINEUP':readiness?.reason??'OFFICIAL_LINEUP_UNAVAILABLE');
 const lineup=relevant[0],sourceDate=day(bound.event.startsAt),proof=lineup.identityEvidence;
 if(lineup.receiptContract!=='NBA_OFFICIAL_DAILY_LINEUPS_V1'||lineup.sourceUrl!==`https://stats.nba.com/js/data/leaders/00_daily_lineups_${sourceDate.replaceAll('-','')}.json`||lineup.identitySource?.sourceUrl!==`https://www.nba.com/games?date=${sourceDate}`||!sourceHash(lineup.sourceHash)||!sourceHash(lineup.identitySource?.sourceHash)||!fresh(lineup.fetchedAt,now,LINEUP_MAX_AGE_MS)||!fresh(lineup.identitySource?.fetchedAt,now,LINEUP_MAX_AGE_MS)||stamp(lineup.startsAt)!==stamp(bound.event.startsAt)||stamp(proof?.startsAt)!==stamp(bound.event.startsAt)||lineup.homeTeamId!==bound.event.home.id||lineup.awayTeamId!==bound.event.away.id||proof?.home?.canonicalId!==bound.event.home.id||proof?.away?.canonicalId!==bound.event.away.id||proof?.gameStatus!==1||proof?.period!==0||!Array.isArray(lineup.rows)||lineup.rows.length>60)return empty('UNKNOWN','OFFICIAL_LINEUP_INVALID_OR_STALE');
 const base={...empty('UNKNOWN'),sourceName:'NBA official daily lineups',sourceUrl:lineup.sourceUrl,retrievedAt:lineup.fetchedAt,teamStatus:lineup.kind,position:null};
 const rows=lineup.rows.filter(p=>p.side===bound.side&&officialAlias(p.team)===bound.team.abbreviation&&String(p.officialTeamId)===String(proof[bound.side].officialId));
 let matches=rows.filter(p=>nameKey(p.playerName)===bound.name),identitySource=null;
 if(!matches.length){
  const roster=snapshot.officialRosters?.[bound.team.id];
  if(roster?.status==='AVAILABLE'&&roster.teamId===bound.team.id&&String(roster.officialTeamId)===String(proof[bound.side].officialId)&&fresh(roster.retrievedAt,now,3600000)&&Array.isArray(roster.players)){
   const players=roster.players.filter(p=>nameKey(p.name)===bound.name);
   if(players.length===1){matches=rows.filter(p=>String(p.playerId)===players[0].nbaPlayerID);identitySource={sourceName:'NBA official team roster',sourceUrl:roster.sourceUrl,retrievedAt:roster.retrievedAt};}
  }
 }
 if(matches.length!==1)return {...base,status:matches.length?'SOURCE_CONFLICT':'NOT_LISTED',reason:matches.length?'OFFICIAL_PLAYER_LINEUP_AMBIGUOUS':'PLAYER_STARTING_ROLE_NOT_CONFIRMED'};
 const row=matches[0];
 if(row.rosterStatus!=='Active'||!EXACT_POSITIONS.includes(row.position)||!['Expected','Confirmed'].includes(row.lineupStatus))return {...base,status:'UNKNOWN',reason:'PLAYER_STARTING_ROLE_NOT_CONFIRMED'};
 return {...base,status:row.lineupStatus==='Confirmed'?'CONFIRMED_STARTER':'EXPECTED_STARTER',reason:row.lineupStatus==='Confirmed'?null:'OFFICIAL_STARTERS_EXPECTED_NOT_CONFIRMED',position:row.position,identitySource,matchMethod:identitySource?'Exact full name on official team roster, joined to official NBA player ID':'Unique full name on exact official game and team'};
}
export function nbaPlayerEvidence(event,player,snapshot,now=Date.now()){
 const base={availability:empty('UNKNOWN','PLAYER_INJURY_CLEARANCE_UNVERIFIED'),lineup:empty('UNKNOWN','ROTATION_UNCONFIRMED'),positionEvidence:null};
 const bound=boundPlayer(event,player,now);
 if(!bound)return base;
 if(snapshot?.contract!==NBA_PLAYER_EVIDENCE_CONTRACT||!fresh(snapshot.fetchedAt,now,LINEUP_MAX_AGE_MS)||!(stamp(snapshot.expiresAt)>now))return {...base,availability:empty(snapshot?'STALE':'UNKNOWN',snapshot?'PLAYER_EVIDENCE_EXPIRED':'PLAYER_INJURY_CLEARANCE_UNVERIFIED')};
 let availability=availabilityFor(bound,snapshot,now);
 const lineup=lineupFor(bound,snapshot,now),matched=currentRoster(snapshot.rosters?.[bound.team.id],bound,now);
 if(availability.status==='OUT'&&lineup.status==='CONFIRMED_STARTER')availability.status='SOURCE_CONFLICT',availability.reason='OFFICIAL_INJURY_AND_LINEUP_CONFLICT';
 if(availability.status==='NOT_LISTED'&&lineup.status==='CONFIRMED_STARTER'){
  const evidence=snapshot.lineupEvidence.find(e=>e.eventID===bound.event.eventID&&e.kind==='CONFIRMED_STARTERS');
  const rows=evidence?.rows??[],starters=rows.filter(row=>EXACT_POSITIONS.includes(row.position));
  const complete=starters.length===10&&new Set(starters.map(row=>row.playerId)).size===10&&
   starters.every(row=>/^\d+$/.test(String(row.playerId)))&&['home','away'].every(side=>{
    const five=starters.filter(row=>row.side===side&&officialAlias(row.team)===bound.event[side].abbreviation&&String(row.officialTeamId)===String(evidence.identityEvidence?.[side]?.officialId));
    return five.length===5&&new Set(five.map(row=>row.position)).size===5&&five.every(row=>row.lineupStatus==='Confirmed'&&row.rosterStatus==='Active');
   });
  if(complete)availability={...availability,status:'STARTER_VERIFIED',reason:'CONFIRMED_STARTER_NO_INJURY_REPORT_CONFLICT',injuryReportStatus:'NOT_LISTED',lineupSourceUrl:lineup.sourceUrl,lineupRetrievedAt:lineup.retrievedAt};
 }
 let positionEvidence=matched?{position:matched.player.position,scope:EXACT_POSITIONS.includes(matched.player.position)?'EXACT':'BROAD',sourceName:matched.roster.sourceName,sourceUrl:matched.roster.sourceUrl,sourceUpdatedAt:matched.roster.sourceUpdatedAt,retrievedAt:matched.roster.fetchedAt,matchMethod:'Unique full name on current verified team roster'}:null;
 if(lineup.status==='CONFIRMED_STARTER')positionEvidence={position:lineup.position,scope:'EXACT',sourceName:'NBA official confirmed lineup',sourceUrl:lineup.sourceUrl,sourceUpdatedAt:null,retrievedAt:lineup.retrievedAt,matchMethod:lineup.matchMethod};
 return {availability,lineup,positionEvidence};
}

const ROSTER_SLUGS={ATL:'hawks',BOS:'celtics',BKN:'nets',CHA:'hornets',CHI:'bulls',CLE:'cavaliers',DAL:'mavericks',DEN:'nuggets',DET:'pistons',GSW:'warriors',HOU:'rockets',IND:'pacers',LAC:'clippers',LAL:'lakers',MEM:'grizzlies',MIA:'heat',MIL:'bucks',MIN:'timberwolves',NOP:'pelicans',NYK:'knicks',OKC:'thunder',ORL:'magic',PHI:'76ers',PHX:'suns',POR:'trail-blazers',SAC:'kings',SAS:'spurs',TOR:'raptors',UTA:'jazz',WAS:'wizards'};
export function parseOfficialNbaRoster(html,{team,officialTeamId,now=Date.now()}={}){
 const matches=[...String(html).matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/g)];
 if(matches.length!==1)throw Error('OFFICIAL_ROSTER_FORMAT_INVALID');
 const roster=JSON.parse(matches[0][1]).props?.pageProps?.team,info=roster?.info,endYear=new Date(now).getUTCFullYear()+Number(new Date(now).getUTCMonth()>=6);
 if(!info||String(info.TEAM_ID)!==String(officialTeamId)||officialAlias(info.TEAM_ABBREVIATION)!==team.abbreviation||canonicalTeam(`${info.TEAM_CITY} ${info.TEAM_NAME}`)?.espnTeamId!==team.espnTeamId||info.SEASON_YEAR!==`${endYear-1}-${String(endYear).slice(2)}`||!Array.isArray(roster.roster)||roster.roster.length>100)throw Error('OFFICIAL_ROSTER_IDENTITY_INVALID');
 const players=roster.roster.map(p=>({nbaPlayerID:String(p.PLAYER_ID),name:p.PLAYER}));
 if(!players.length||players.some(p=>!/^\d{1,12}$/.test(p.nbaPlayerID)||!nameKey(p.name))||new Set(players.map(p=>p.nbaPlayerID)).size!==players.length||new Set(players.map(p=>nameKey(p.name))).size!==players.length)throw Error('OFFICIAL_ROSTER_PLAYERS_INVALID');
 return players;
}
async function boundedText(response,limit=3*1024*1024){
 if(!response.ok||response.redirected||Number(response.headers?.get?.('content-length'))>limit||!response.body?.getReader)throw Error('OFFICIAL_ROSTER_SOURCE_UNAVAILABLE');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,result='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw Error('OFFICIAL_ROSTER_TOO_LARGE');result+=decoder.decode(value,{stream:true});}return result+decoder.decode();}finally{await reader.cancel().catch(()=>{});}
}
export function createNbaPlayerEvidenceService({fetchImpl=(...args)=>fetch(...args),now=Date.now,timeoutMs=8000,totalTimeoutMs=9000,collectLineups=null,rosterService=null}={}){
 const timeout=Math.max(50,Math.min(Number(timeoutMs)||8000,8000)),totalTimeout=Math.max(50,Math.min(Number(totalTimeoutMs)||9000,9000));
 const collect=collectLineups??createWinnerLineupCollector({fetchImpl,now,timeoutMs:timeout,maxSourceTimeoutMs:8000});
 const rosters=rosterService??createPublicRosterService({fetchImpl,now,timeoutMs:timeout});
 const cache=new Map(),pending=new Map(),officialCache=new Map(),officialPending=new Map();
 async function officialRoster(team,officialTeamId,{signal,remainingMs}){
  const slug=ROSTER_SLUGS[team.abbreviation],id=String(officialTeamId),key=team.id+'|'+id;
  if(!slug||!/^16106127\d{2}$/.test(id))return null;
  const existing=officialCache.get(key);if(existing&&existing.until>now())return existing.value;
  if(officialPending.has(key))return officialPending.get(key);
  const request=(async()=>{
   const sourceUrl=`https://www.nba.com/team/${id}/${slug}/roster`;
   try{const response=await fetchImpl(sourceUrl,{redirect:'error',headers:{Accept:'text/html'},signal:AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,Math.min(2500,remainingMs)))])});if(response.url&&response.url!==sourceUrl)throw Error('OFFICIAL_ROSTER_REDIRECT');const html=await boundedText(response),players=parseOfficialNbaRoster(html,{team,officialTeamId:id,now:now()});return {status:'AVAILABLE',teamId:team.id,officialTeamId:id,sourceUrl,retrievedAt:new Date(now()).toISOString(),players};}
   catch{return {status:'UNAVAILABLE',teamId:team.id,officialTeamId:id,sourceUrl,retrievedAt:new Date(now()).toISOString(),players:[]};}
  })().then(value=>{if(officialCache.size>=40)officialCache.delete(officialCache.keys().next().value);officialCache.set(key,{until:now()+(value.status==='AVAILABLE'?3600000:FAILURE_MS),value});return value;}).finally(()=>officialPending.delete(key));officialPending.set(key,request);return request;
 }
 async function refresh(events,started){
  const teams=[...new Map(events.flatMap(event=>[event.home,event.away]).map(team=>[team.id,team])).values()].slice(0,30);
  const controller=new AbortController(),began=performance.now(),rosterRows=new Map(teams.map(team=>[team.id,null])),official=new Map();
  let timer,result={lineupEvidence:[],sources:[],coverage:{readiness:[]}};
  const deadline=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve();},totalTimeout);});
  try{
   // The deadline is measured by elapsed time, independently of the source
   // evidence clock. Keep completed sources even when another optional read
   // stalls, and never let a second-stage roster extend the total budget.
   await Promise.race([deadline,Promise.all([
    Promise.resolve().then(()=>collect({events,signal:controller.signal})).then(value=>{if(value)result=value;}).catch(()=>{}),
    ...teams.map(team=>Promise.resolve().then(()=>rosters.get('NBA',team.id)).then(value=>rosterRows.set(team.id,value)).catch(()=>{}))
   ])]);
   const officialTeams=new Map();
   for(const observation of result.lineupEvidence??[]){if(!['CONFIRMED_STARTERS','EXPECTED_STARTERS'].includes(observation.kind))continue;const event=events.find(event=>event.eventID===observation.eventID&&stamp(event.startsAt)===stamp(observation.startsAt));if(!event)continue;for(const side of ['home','away'])if(observation.rows?.some(row=>row.side===side&&!nameKey(row.playerName)))officialTeams.set(event[side].id,{team:event[side],officialTeamId:observation.identityEvidence?.[side]?.officialId});}
   const remainingMs=Math.max(0,Math.floor(totalTimeout-(performance.now()-began)));
   if(!controller.signal.aborted&&remainingMs>0)await Promise.race([deadline,Promise.all([...officialTeams.values()].map(async item=>official.set(item.team.id,await officialRoster(item.team,item.officialTeamId,{signal:controller.signal,remainingMs}))))]);
   const fetched=now();
   // Preserve the original attempt's side of each checkpoint even if its
   // source requests finish later. Begin the next read on the next demand.
   const boundaries=events.flatMap(event=>PREGAME_CHECKPOINTS_MS.map(offset=>stamp(event.startsAt)-offset)).filter(at=>at>started);
   const expires=Math.min(fetched+CACHE_MS,...boundaries);
   let reportStatus={status:'UNKNOWN',reason:'OFFICIAL_REPORT_UNAVAILABLE'};
   for(const source of result.sources??[])if(source.source_url==='https://sports-analytics-prediction-system-tau.vercel.app/api/nbaavailability'){
    try{const report=JSON.parse(source.body.rawText);reportStatus=report.status==='UNAVAILABLE'?{status:'UNKNOWN',reason:'OFFICIAL_REPORT_UNAVAILABLE_OR_STALE'}:fresh(report.publishedAt,fetched,REPORT_MAX_AGE_MS)?{status:'AVAILABLE',reason:'OFFICIAL_REPORT_GAME_NOT_FOUND'}:{status:'STALE',reason:'OFFICIAL_REPORT_STALE_OR_FUTURE'};}catch{/* Invalid public context cannot erase provider quotes. */}
   }
   return {contract:NBA_PLAYER_EVIDENCE_CONTRACT,fetchedAt:new Date(fetched).toISOString(),expiresAt:new Date(expires).toISOString(),lineupEvidence:result.lineupEvidence??[],coverage:result.coverage??{readiness:[]},rosters:Object.fromEntries(rosterRows),officialRosters:Object.fromEntries(official),reportStatus};
  }finally{clearTimeout(timer);controller.abort();}
 }
 return {async get(body){
  const checked=now(),events=(body?.events??[]).slice(0,32).map(event=>nbaEvidenceEvent(event,checked)).filter(Boolean);
  if(!events.length)return null;
  const key=JSON.stringify(events.map(e=>[e.eventID,e.startsAt,e.home.id,e.away.id]).sort((a,b)=>a[0].localeCompare(b[0]))),old=cache.get(key);
  if(old&&stamp(old.expiresAt)>checked)return old;
  if(pending.has(key))return pending.get(key);
  const request=refresh(events,checked).then(result=>{if(cache.size>=8)cache.delete(cache.keys().next().value);cache.set(key,result);return result;}).finally(()=>pending.delete(key));pending.set(key,request);return request;
 }};
}
export const nbaPlayerEvidenceService=createNbaPlayerEvidenceService();
