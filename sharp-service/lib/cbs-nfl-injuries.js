// CBS is supplemental reporting. It never establishes official inactives,
// participation, numerical injury adjustments or production eligibility.
export const CBS_NFL_INJURIES_URL='https://www.cbssports.com/nfl/injuries/';
const CONTRACT='cbs-nfl-injury-evidence-v1';
const MAX_BYTES=2*1024*1024,MAX_ROWS=2000,CACHE_MS=5*60_000,FAILURE_CACHE_MS=60_000;
const MAX_RECEIPT_AGE_MS=30*60_000,MAX_ROW_AGE_DAYS=7;
const TEAMS=new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LA MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS'.split(' '));
const teamCode=value=>{const code=({JAC:'JAX',LAR:'LA',WSH:'WAS'})[value]||value;return TEAMS.has(code)?code:null;};
const validSeason=value=>Number.isInteger(value)&&value>=2000&&value<=2100;
const instant=value=>typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
const nameKey=value=>typeof value==='string'?value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''):'';
// Punctuation/accents may normalize; meaningful suffixes never disappear.
const fullName=value=>typeof value==='string'&&value.length<=120&&value.trim().split(/\s+/).length>=2&&nameKey(value.trim().split(/\s+/)[0]).length>=2;
const POSITIONS=new Set('QB RB FB WR TE K P LS C G OG LG RG T OT LT RT OL DE DT NT DL EDGE LB OLB ILB MLB CB DB S FS SS SAF'.split(' '));
const positionKey=value=>POSITIONS.has(value)?({SAF:'S',FS:'S',SS:'S',OLB:'LB',ILB:'LB',MLB:'LB',NT:'DT',OG:'G',LG:'G',RG:'G',OT:'T',LT:'T',RT:'T'})[value]||value:null;
const DESIGNATIONS=new Set(['Questionable','Doubtful','Out']);
const OPPONENTS=new Map(Object.entries({ARI:'Arizona',ATL:'Atlanta',BAL:'Baltimore',BUF:'Buffalo',CAR:'Carolina',CHI:'Chicago',CIN:'Cincinnati',CLE:'Cleveland',DAL:'Dallas',DEN:'Denver',DET:'Detroit',GB:'Green Bay',HOU:'Houston',IND:'Indianapolis',JAX:'Jacksonville',KC:'Kansas City',LV:'Las Vegas',LAC:'L.A. Chargers',LA:'L.A. Rams',MIA:'Miami',MIN:'Minnesota',NE:'New England',NO:'New Orleans',NYG:'N.Y. Giants',NYJ:'N.Y. Jets',PHI:'Philadelphia',PIT:'Pittsburgh',SF:'San Francisco',SEA:'Seattle',TB:'Tampa Bay',TEN:'Tennessee',WAS:'Washington'}).map(([code,name])=>[nameKey(name),code]));
for(const [name,code] of [['Los Angeles Chargers','LAC'],['Los Angeles Rams','LA'],['New York Giants','NYG'],['New York Jets','NYJ']])OPPONENTS.set(nameKey(name),code);
const safety=()=>({datePrecision:'day',publicationTimeKnown:false,participationConfirmed:false,finalInactivesVerified:false,adjustmentApplied:false,productionEligible:false,evidenceOnly:true});
const base=(season,fetchedAt=null)=>({contract:CONTRACT,source:'CBS_SPORTS',sourceUrl:CBS_NFL_INJURIES_URL,season,status:'UNAVAILABLE',reason:null,fetchedAt:Number.isFinite(instant(fetchedAt))?fetchedAt:null,sourceUpdatedAt:null,latestSourceUpdatedDate:null,dateYearBasis:'PAGE_SEASON',rows:[],rowCount:0,teamCount:0,...safety()});
const fail=reason=>{throw Error(reason);};

function decode(text){
 return text.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|nbsp|lt|gt);/gi,(whole,code)=>{
  if(code[0]!=='#')return ({amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>'})[code.toLowerCase()];
  const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1));
  return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):fail('CBS_HTML_ENTITY_INVALID');
 });
}
const text=html=>decode(html.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
const attr=(attrs,name)=>{const values=[...attrs.matchAll(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(["\'])([\\s\\S]*?)\\1','gi'))];return values.length===1?decode(values[0][2]):null;};
const hasClass=(attrs,name)=>(attr(attrs,'class')||'').split(/\s+/).includes(name);

function sourceDate(value,season){
 const match=/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})(?:, (\d{4}))?$/.exec(value);
 if(!match)fail('CBS_ROW_DATE_INVALID');
 const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(match[2]),year=month<2?season+1:season,day=Number(match[3]);
 const calendar=new Date(Date.UTC(year,month,day));
 if(match[4]&&Number(match[4])!==year||calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month||calendar.getUTCDate()!==day||'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[calendar.getUTCDay()]!==match[1])fail('CBS_ROW_DATE_INVALID');
 return `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
function statusFields(value){
 const references=[...value.matchAll(/\b(Questionable|Doubtful|Out|Inactive|NFI-R) for Week (\d{1,2}) (vs\.|at) (.+?)(?=\. Expected Return|$)/gi)];
 if(references.length===1){
  const m=references[0],week=Number(m[2]),cbsStatus=({questionable:'Questionable',doubtful:'Doubtful',out:'Out',inactive:'Inactive','nfi-r':'NFI-R'})[m[1].toLowerCase()];
  if(week<1||week>22)fail('CBS_ROW_WEEK_INVALID');
  return {cbsStatus,week,opponent:OPPONENTS.get(nameKey(m[4]))||null,venue:m[3].toLowerCase()==='at'?'away':'home'};
 }
 const cbsStatus=/^IR\. Injured Reserve(?:\.|$)/.test(value)?'Injured Reserve':/^Physically Unable to Perform(?:\.|$)/.test(value)?'Physically Unable to Perform':/^Suspended\b/.test(value)?'Suspended':'Unknown';
 return {cbsStatus,week:null,opponent:null,venue:null};
}

export function parseCbsNflInjuries(html,{season,fetchedAt}={}){
 const result=base(season,fetchedAt);
 try{
  if(!validSeason(season))fail('CBS_SEASON_INVALID');
  if(!Number.isFinite(instant(fetchedAt)))fail('CBS_RECEIPT_INVALID');
  if(typeof html!=='string'||Buffer.byteLength(html)>MAX_BYTES||html.includes('\0'))fail('CBS_HTML_SIZE_INVALID');
  // Ignore executable/template content. Only the observed team-table schema is
  // parsed; short-name responsive duplicates never authorize a player match.
  const clean=html.replace(/<!--([\s\S]*?)-->/g,'').replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const documentHeads=[...clean.matchAll(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/gi)];
  if(documentHeads.length!==1)fail('CBS_DOCUMENT_HEAD_INVALID');
  const titles=[...documentHeads[0][1].matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)];
  if(titles.length!==1||text(titles[0][1])!==`NFL Injury Report and Status ${season}-${String(season+1).slice(-2)} - CBS Sports`)fail('CBS_SEASON_TITLE_MISMATCH');
  const headings=[...clean.matchAll(/<h4\b([^>]*)>([\s\S]*?)<\/h4\s*>/gi)].filter(m=>hasClass(m[1],'TableBase-title'));
  const openings=[...clean.matchAll(/<table\b([^>]*)>/gi)].filter(m=>hasClass(m[1],'TableBase-table'));
  if(!headings.length||headings.length>32||openings.length!==headings.length)fail('CBS_TABLE_SCHEMA_INVALID');
  const teams=new Set(),rows=new Map();
  for(let i=0;i<headings.length;i++){
   const heading=headings[i],teamLinks=[...heading[2].matchAll(/<a\b([^>]*)>/gi)].map(m=>attr(m[1],'href')).filter(Boolean);
   const codes=new Set(teamLinks.map(url=>/^(?:https:\/\/www\.cbssports\.com)?\/nfl\/teams\/([A-Z]{2,3})\/[a-z0-9-]+\/$/.exec(url)?.[1]).map(teamCode));
   if(codes.size!==1||codes.has(null))fail('CBS_TEAM_IDENTITY_INVALID');
   const team=[...codes][0];if(teams.has(team))fail('CBS_TEAM_TABLE_DUPLICATE');teams.add(team);
   const section=clean.slice(heading.index+heading[0].length,headings[i+1]?.index??clean.length);
   const tables=[...section.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table\s*>/gi)].filter(m=>hasClass(m[1],'TableBase-table'));
   if(tables.length!==1)fail('CBS_TABLE_SCHEMA_INVALID');
   const table=tables[0][2],head=[...table.matchAll(/<thead\b[^>]*>([\s\S]*?)<\/thead\s*>/gi)],body=[...table.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody\s*>/gi)];
   if(head.length!==1||body.length!==1)fail('CBS_TABLE_SCHEMA_INVALID');
   const labels=[...head[0][1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th\s*>/gi)].map(m=>text(m[1]));
   if(JSON.stringify(labels)!==JSON.stringify(['Player','Position','Updated','Injury','Injury Status']))fail('CBS_TABLE_HEADERS_INVALID');
   const entries=[...body[0][1].matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr\s*>/gi)];
   if(!entries.length||entries.length!==(body[0][1].match(/<tr\b/gi)||[]).length)fail('CBS_ROW_SCHEMA_INVALID');
   for(const entry of entries){
    if(!hasClass(entry[1],'TableBase-bodyTr'))fail('CBS_ROW_SCHEMA_INVALID');
    const cells=[...entry[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td\s*>/gi)].map(m=>m[1]);
    if(cells.length!==5||(entry[2].match(/<td\b/gi)||[]).length!==5)fail('CBS_ROW_SCHEMA_INVALID');
    const longNames=[...cells[0].matchAll(/<span\b([^>]*)>/gi)].filter(m=>hasClass(m[1],'CellPlayerName--long'));
    if(longNames.length!==1)fail('CBS_PLAYER_IDENTITY_INVALID');
    const anchors=[...cells[0].slice(longNames[0].index+longNames[0][0].length).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)];
    if(anchors.length!==1)fail('CBS_PLAYER_IDENTITY_INVALID');
    const href=attr(anchors[0][1],'href'),identity=/^(?:https:\/\/www\.cbssports\.com)?(\/nfl\/players\/([1-9]\d{0,9})\/[a-z0-9-]+\/)$/i.exec(href||'');
    const playerName=text(anchors[0][2]),position=text(cells[1]),sourceUpdatedDateText=text(cells[2]),injury=text(cells[3]),cbsStatusText=text(cells[4]);
    if(!identity||!fullName(playerName)||!positionKey(position)||!injury||!cbsStatusText||injury.length>300||cbsStatusText.length>500)fail('CBS_PLAYER_IDENTITY_INVALID');
    const otherIds=[...cells[0].matchAll(/<a\b([^>]*)>/gi)].map(m=>/\/nfl\/players\/([1-9]\d{0,9})\//.exec(attr(m[1],'href')||'')?.[1]);
    if(otherIds.some(id=>id!==identity[2]))fail('CBS_PLAYER_IDENTITY_INVALID');
    const row={team,playerName,cbsPlayerId:identity[2],cbsPlayerUrl:'https://www.cbssports.com'+identity[1],position,injury,cbsStatusText,...statusFields(cbsStatusText),hasGameReference:/\bfor Week\b/i.test(cbsStatusText),sourceUpdatedDate:sourceDate(sourceUpdatedDateText,season),sourceUpdatedDateText,datePrecision:'day',dateYearBasis:/, \d{4}$/.test(sourceUpdatedDateText)?'ROW_DATE':'PAGE_SEASON',sourceUpdatedAt:null,publishedAt:null};
    if(rows.has(row.cbsPlayerId)&&JSON.stringify(rows.get(row.cbsPlayerId))!==JSON.stringify(row))fail('CBS_PLAYER_REPORT_CONFLICT');
    rows.set(row.cbsPlayerId,row);if(rows.size>MAX_ROWS)fail('CBS_ROWS_LIMIT');
   }
  }
  return {...result,status:'AVAILABLE',rows:[...rows.values()],rowCount:rows.size,teamCount:teams.size,allTeamsPresent:teams.size===32,latestSourceUpdatedDate:[...rows.values()].map(row=>row.sourceUpdatedDate).sort().at(-1)||null};
 }catch(error){return {...result,reason:/^CBS_[A-Z0-9_]+$/.test(error?.message)?error.message:'CBS_HTML_INVALID'};}
}

async function boundedHtml(response){
 if(Number(response.headers?.get?.('content-length'))>MAX_BYTES)fail('CBS_HTML_SIZE_INVALID');
 if(!response.body?.getReader){const html=await response.text();if(Buffer.byteLength(html)>MAX_BYTES)fail('CBS_HTML_SIZE_INVALID');return html;}
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)fail('CBS_HTML_SIZE_INVALID');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}
export async function loadCbsNflInjuries(season){
 if(!validSeason(season))return {...base(season),reason:'CBS_SEASON_INVALID'};
 const cache=globalThis.__edgeLabCbsNflInjuryCache||=new Map(),at=Date.now(),hit=cache.get(season);
 if(hit?.pending)return hit.pending;
 if(hit&&at>=hit.at&&at-hit.at<(hit.result.status==='AVAILABLE'?CACHE_MS:FAILURE_CACHE_MS))return hit.result;
 const pending=(async()=>{
  try{
   const response=await fetch(CBS_NFL_INJURIES_URL,{headers:{accept:'text/html'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!response.ok)fail(`CBS_SOURCE_HTTP_${response.status}`);
   if(response.redirected||response.url&&response.url!==CBS_NFL_INJURIES_URL)fail('CBS_SOURCE_REDIRECT');
   if(!/^text\/html(?:;|$)/i.test(response.headers?.get?.('content-type')||''))fail('CBS_SOURCE_CONTENT_TYPE_INVALID');
   const html=await boundedHtml(response),fetchedAt=new Date(Date.now()).toISOString(),data=parseCbsNflInjuries(html,{season,fetchedAt});
   if(data.status==='AVAILABLE'&&!data.allTeamsPresent)return {...base(season,fetchedAt),reason:'CBS_TEAM_COVERAGE_INCOMPLETE',teamCount:data.teamCount,allTeamsPresent:false};
   return data;
  }catch(error){return {...base(season),reason:/^CBS_[A-Z0-9_]+$/.test(error?.message)?error.message:'CBS_SOURCE_FETCH_FAILED'};}
 })();
 cache.set(season,{pending});const result=await pending;cache.set(season,{at:Date.now(),result});return result;
}
export function cbsNflSourceHealth(data){const {rows,...health}=data||base(null);return health;}

const easternDate=ms=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;};
const calendarDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?Date.parse(value+'T00:00:00Z')/86400000:NaN;
const crosswalkKey=row=>JSON.stringify([teamCode(row.team),nameKey(row.playerName),positionKey(row.position)]);
export function reconcileCbsNflInjuries({data,reports=[],bindingReports=[],game,startsAt,asOf,targetPlayerId=null,targetPlayerName=null}={}){
 const result={source:'CBS_SPORTS',sourceUrl:CBS_NFL_INJURIES_URL,season:data?.season??null,status:'UNAVAILABLE',reason:data?.reason||'CBS_SOURCE_UNAVAILABLE',fetchedAt:data?.fetchedAt??null,sourceUpdatedAt:null,dateYearBasis:'PAGE_SEASON',comparisons:[],agreementCount:0,differenceCount:0,contextOnlyCount:0,unmatchedPrimaryCount:Array.isArray(reports)?reports.length:0,excludedReasons:{},...safety()};
 const unavailable=reason=>({...result,reason});
 if(data?.contract!==CONTRACT||data.source!=='CBS_SPORTS'||data.sourceUrl!==CBS_NFL_INJURIES_URL||data.status!=='AVAILABLE'||!Array.isArray(data.rows))return result;
 if(data.rows.some(row=>!row||!teamCode(row.team)||!fullName(row.playerName)||!positionKey(row.position)||!/^\d{1,10}$/.test(row.cbsPlayerId)||row.datePrecision!=='day'||!Number.isFinite(calendarDay(row.sourceUpdatedDate))))return unavailable('CBS_SOURCE_ROWS_INVALID');
 const cutoff=instant(asOf),start=instant(startsAt),receipt=instant(data.fetchedAt);
 if(![cutoff,start,receipt].every(Number.isFinite)||cutoff>=start)return unavailable('CBS_PREGAME_CUTOFF_INVALID');
 if(receipt>cutoff)return unavailable('CBS_NOT_OBSERVED_BEFORE_CUTOFF');
 if(cutoff-receipt>MAX_RECEIPT_AGE_MS)return unavailable('CBS_RECEIPT_STALE');
 const home=teamCode(game?.home_team),away=teamCode(game?.away_team),season=Number(game?.season),week=Number(game?.week);
 const seasonType=game?.game_type==='REG'?'REG':['POST','WC','DIV','CON','SB'].includes(game?.game_type)?'POST':null;
 if(!home||!away||home===away||season!==data.season||!Number.isInteger(week)||!seasonType||(seasonType==='REG'&&(week<1||week>18))||(seasonType==='POST'&&(week<19||week>22))||game.gameday!==easternDate(start)||game.game_id!==`${season}_${String(week).padStart(2,'0')}_${away}_${home}`||!Array.isArray(reports)||!Array.isArray(bindingReports))return unavailable('CBS_GAME_IDENTITY_UNVERIFIED');
 if(targetPlayerId!==null&&(!/^00-\d{7}$/.test(targetPlayerId)||!fullName(targetPlayerName)))return unavailable('CBS_TARGET_PLAYER_UNVERIFIED');
 const validPrimary=row=>row&&row.season===season&&row.seasonType===seasonType&&row.week===week&&[home,away].includes(teamCode(row.team))&&/^00-\d{7}$/.test(row.playerId)&&fullName(row.playerName)&&positionKey(row.position);
 const bindings=new Map(),cbs=new Map();
 for(const row of bindingReports.filter(validPrimary)){const key=crosswalkKey(row);if(!bindings.has(key))bindings.set(key,new Set());bindings.get(key).add(row.playerId);}
 for(const row of data.rows){const key=crosswalkKey(row);if(!cbs.has(key))cbs.set(key,[]);cbs.get(key).push(row);}
 const comparisons=[],excludedReasons={},exclude=reason=>{excludedReasons[reason]=(excludedReasons[reason]||0)+1;},seen=new Set();
 const cutoffDay=calendarDay(new Date(cutoff).toISOString().slice(0,10));
 for(const primary of reports){
  if(!validPrimary(primary)){exclude('CBS_PRIMARY_IDENTITY_UNVERIFIED');continue;}
  const selectedTeam=teamCode(primary.team),identity=JSON.stringify([selectedTeam,primary.playerId]);if(seen.has(identity))continue;seen.add(identity);
  if(targetPlayerId!==null&&(primary.playerId!==targetPlayerId||nameKey(primary.playerName)!==nameKey(targetPlayerName))){exclude('CBS_TARGET_PLAYER_MISMATCH');continue;}
  const key=crosswalkKey(primary),ids=bindings.get(key),matches=cbs.get(key)||[];
  if(ids?.size!==1||!ids.has(primary.playerId)||matches.length>1){exclude('CBS_PLAYER_IDENTITY_AMBIGUOUS');continue;}
  if(matches.length!==1){exclude('CBS_NO_MATCHING_PLAYER');continue;}
  const row=matches[0],age=cutoffDay-calendarDay(row.sourceUpdatedDate);
  if(!Number.isFinite(age)||age<0){exclude('CBS_ROW_DATE_FUTURE');continue;}
  if(age>MAX_ROW_AGE_DAYS){exclude('CBS_ROW_DATE_STALE');continue;}
  const expectedOpponent=selectedTeam===home?away:home,expectedVenue=selectedTeam===home?'home':'away';
  const exact=row.week===week&&row.opponent===expectedOpponent&&row.venue===expectedVenue;
  if((row.hasGameReference||row.week!==null||row.opponent!==null||row.venue!==null)&&!exact){exclude('CBS_GAME_REFERENCE_MISMATCH');continue;}
  const comparable=exact&&DESIGNATIONS.has(row.cbsStatus)&&DESIGNATIONS.has(primary.reportStatus);
  const comparison=comparable?(row.cbsStatus===primary.reportStatus?'AGREE':'DIFFERENT'):'NOT_COMPARABLE';
  comparisons.push({playerId:primary.playerId,playerName:primary.playerName,team:selectedTeam,cbsPlayerId:row.cbsPlayerId,cbsPlayerUrl:row.cbsPlayerUrl,sourceUrl:CBS_NFL_INJURIES_URL,sourceUpdatedDate:row.sourceUpdatedDate,sourceUpdatedDateText:row.sourceUpdatedDateText,datePrecision:'day',dateYearBasis:row.dateYearBasis,sourceUpdatedAt:null,publishedAt:null,cbsStatus:row.cbsStatus,cbsStatusText:row.cbsStatusText,primaryStatus:primary.reportStatus??null,comparison,gameBindingStatus:exact?'EXACT_WEEK_OPPONENT':'CONTEXT_ONLY',reason:!exact?'CBS_GAME_REFERENCE_NOT_EXACT':!comparable?'CBS_DESIGNATIONS_NOT_COMPARABLE':comparison==='DIFFERENT'?'CBS_GAME_DESIGNATION_DIFFERS':null,week:row.week,opponent:row.opponent,venue:row.venue,...safety()});
 }
 const differenceCount=comparisons.filter(row=>row.comparison==='DIFFERENT').length;
 return {...result,status:'AVAILABLE',reason:differenceCount?'CBS_GAME_DESIGNATION_DIFFERS':comparisons.length?null:'CBS_NO_MATCHING_REPORT',comparisons,agreementCount:comparisons.filter(row=>row.comparison==='AGREE').length,differenceCount,contextOnlyCount:comparisons.filter(row=>row.gameBindingStatus==='CONTEXT_ONLY').length,unmatchedPrimaryCount:reports.length-comparisons.length,excludedReasons};
}
