// Descriptive matchup evidence only. Nothing in this module changes a price,
// forecast, model approval, selection identity, or recorded decision.
import {getTeamIdentity,getMatchupTeams} from './team-identity.js';
import {formatCentralTime} from './ui-format.js';

const CONTRACT='edge-public-matchups-v1',CACHE_MS=30*60*1000;
const ROSTER_CONTRACT='edge-public-roster-v1',ROSTER_CACHE_MS=60*60*1000;
const PUBLIC_SPORTS=['NBA','NFL','NHL','MLB','CFB'];
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const text=v=>typeof v==='string'?v.trim():'';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=v=>finite(v)?new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(v):'—';
const sportOf=(row,options)=>text(options.sport||row.sport||row.league).toUpperCase().replace(/^NCAAF$/,'CFB');
const metricNames={points:'Points',rebounds:'Rebounds',assists:'Assists',threesMade:'Threes made',steals:'Steals',blocks:'Blocks',turnovers:'Turnovers',passingYards:'Passing yards',passingTouchdowns:'Passing TDs',interceptions:'Interceptions',rushingAttempts:'Rush attempts',rushingYards:'Rushing yards',rushingTouchdowns:'Rushing TDs',receptions:'Receptions',receivingYards:'Receiving yards',receivingTouchdowns:'Receiving TDs',targets:'Targets'};
const metricAliases={pts:['points'],points:['points'],reb:['rebounds'],rebounds:['rebounds'],ast:['assists'],assists:['assists'],threes:['threesMade'],three_pointers:['threesMade'],three_pointers_made:['threesMade'],threes_made:['threesMade'],threesMade:['threesMade'],steals:['steals'],blocks:['blocks'],turnovers:['turnovers'],points_assists:['points','assists'],points_rebounds:['points','rebounds'],rebounds_assists:['rebounds','assists'],points_rebounds_assists:['points','rebounds','assists'],pra:['points','rebounds','assists'],passing_yards:['passingYards'],passing_touchdowns:['passingTouchdowns'],passing_interceptions:['interceptions'],interceptions:['interceptions'],rushing_attempts:['rushingAttempts'],rushing_yards:['rushingYards'],rushing_touchdowns:['rushingTouchdowns'],receptions:['receptions'],receiving_receptions:['receptions'],receiving_yards:['receivingYards'],receiving_touchdowns:['receivingTouchdowns'],receiving_targets:['targets'],targets:['targets']};
const providerMetricAliases={threePointersMade:['threesMade'],'points+rebounds':['points','rebounds'],'points+assists':['points','assists'],'rebounds+assists':['rebounds','assists'],'points+rebounds+assists':['points','rebounds','assists']};
const sourceGuides={
 NBA:{name:'FantasyPros NBA defense vs position',url:'https://www.fantasypros.com/daily-fantasy/nba/fanduel-defense-vs-position.php',missing:'Position allowance is not linked to this selection yet.'},
 NFL:{name:'nflverse weekly player statistics',url:'https://nflreadr.nflverse.com/articles/dictionary_player_stats.html',missing:'Position allowance is not linked to this selection yet.'},
 CFB:{name:'NCAA team defense',url:'https://www.ncaa.com/stats/football/fbs/current/team/24',missing:'Passing and rushing defense splits are not linked to this play.'},
 NCAAB:{name:'NCAA basketball defense',url:'https://www.ncaa.com/stats/basketball-men/d1',missing:'Opponent scoring, rebounding and pace splits are not linked to this play.'},
 WNBA:{name:'WNBA opponent stats',url:'https://stats.wnba.com/teams/opponent/',missing:'Opponent scoring, rebounding and assist splits are not linked to this play.'},
 NHL:{name:'NHL team statistics',url:'https://www.nhl.com/stats/teams',missing:'Opponent shots, goals, special teams and goalie context are not linked to this play.'},
 MLB:{name:'Baseball Savant matchup statistics',url:'https://baseballsavant.mlb.com/statcast_search',missing:'Pitcher, lineup and handedness splits are not linked to this play.'},
 SOCCER:{name:'League match statistics',url:'https://www.premierleague.com/en/stats',missing:'Opponent shots, xG and confirmed lineup context are not linked to this play.'},
 TENNIS:{name:'WTA serve and return statistics',url:'https://www.wtatennis.com/stats',missing:'Opponent serve, return and surface splits are not linked to this play.'}
};
const sourceUrl=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}};
const marketOf=row=>text(row.marketType||row.market_type||row.statID||row.stat_id||(typeof row.market==='string'?row.market:''));
const playerOf=row=>text(row.playerID||row.playerId||row.player_id);
const eventOf=row=>text(row.eventID||row.eventId||row.event_id);
const startsOf=row=>row.startsAt||row.starts_at;
const sameStart=(a,b)=>Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
const keyTeam=(sport,value)=>{
 const input=typeof value==='string'&&/_(NBA|NFL|NHL|MLB|CFB|NCAAF)$/.test(value)?{id:value}:value;
 return getTeamIdentity(sport,input).canonicalName;
};
const datasetIndexes=new WeakMap();
function indexedRows(data,sport){
 if(datasetIndexes.has(data))return datasetIndexes.get(data);
 const index=new Map();
 for(const row of data.rows){
  const signedYardage=sport==='NFL'&&row.classification==='POSITION_ALLOWED'&&['passingYards','rushingYards','receivingYards'].includes(row.metric);
  if(row.sport!==sport||!finite(row.value)||row.value<0&&!signedYardage||!text(row.unitLabel)||!sourceUrl(row.sourceUrl))continue;
  const team=keyTeam(sport,{name:row.teamName,id:row.teamId});if(!team)continue;
  const key=JSON.stringify([row.classification,team,row.position,row.metric]);
  if(!index.has(key))index.set(key,[]);index.get(key).push(row);
 }
 datasetIndexes.set(data,index);return index;
}
function publicFact(item,label){
 const rank=Number.isInteger(item.rank)&&Number.isInteger(item.rankOutOf)&&item.rank>0&&item.rank<=item.rankOutOf&&item.rankDirection==='MOST_ALLOWED_FIRST'?`#${item.rank} of ${item.rankOutOf} · 1 = most allowed`:null;
 const diff=finite(item.leagueAverage)&&item.leagueAverage>0?100*(item.value/item.leagueAverage-1):null;
 const comparison=diff===null?null:`${number(Math.abs(diff))}% ${diff>=0?'above':'below'} league ${item.position==='TEAM'?'team':item.position} average`;
 return {label,value:item.value,unit:item.unitLabel,detail:[rank,comparison,item.sampleSize!=null?`${item.sampleSize} ${item.sampleUnit||'observations'}`:null].filter(Boolean).join(' · '),metric:item.metric,position:item.position,diff,rank,sourceName:item.sourceName,sourceUrl:sourceUrl(item.sourceUrl),windowLabel:item.windowLabel,cutoff:item.cutoffLabel||item.cutoff||'Results cutoff not published',season:item.season,sampleSize:item.sampleSize,sampleUnit:item.sampleUnit,kind:'public'};
}

function boundIdentity(row,sport){
 if(row.matchupIdentityStatus==='CONFLICT'||!eventOf(row)||!playerOf(row))return null;
 const candidates=[row.matchupIdentity,row.context?.matchupIdentity,row.explanationBinding].filter(Boolean);
 const matches=candidates.filter(b=>['edge-matchup-identity-v1','sgo-event-roster-v1'].includes(b.contract)&&(!b.sport||b.sport===sport)&&b.eventID===eventOf(row)&&b.playerID===playerOf(row)&&sameStart(b.startsAt,startsOf(row))&&text(b.teamId)&&text(b.opponentTeamId)&&b.teamId!==b.opponentTeamId);
 if(!matches.length)return null;
 const teams=new Set(matches.map(b=>JSON.stringify([keyTeam(sport,b.teamId),keyTeam(sport,b.opponentTeamId)])));
 const rosterPositions=matches.filter(b=>b.contract==='sgo-event-roster-v1'||/SportsGameOdds event roster/.test(b.positionSource||b.source||'')).map(b=>text(b.position).toUpperCase()).filter(Boolean);
 const positions=new Set(rosterPositions.length?rosterPositions:matches.map(b=>text(b.position).toUpperCase()).filter(Boolean));
 if(teams.size!==1||positions.size>1)return null;
 const match=matches[0],own=keyTeam(sport,match.teamId),opponent=keyTeam(sport,match.opponentTeamId);
 if(!own||!opponent||own===opponent)return null;
 const explicit=text(row.position||row.context?.position).toUpperCase(),position=[...positions][0]||explicit;
 return {...match,own,opponent,position};
}

// A unique two-roster match is display evidence only. Never override provider bindings.
function displayRoster(row,sport,now){
 const label=row.rosterLabel;
 if(!['NBA','NFL'].includes(sport)||!label||!(Date.parse(label.expiresAt)>now)||
    !(Date.parse(startsOf(row))>now)||!eventOf(row)||!text(row.player)||row.scheduleConflict||
    row.matchupIdentityStatus!=='UNVERIFIED'||row.matchupIdentity||row.context?.matchupIdentity||row.explanationBinding)return null;
 const home=keyTeam(sport,row.home),away=keyTeam(sport,row.away),own=keyTeam(sport,label.team);
 if(!home||!away||home===away||!own||![home,away].includes(own)||!text(label.position)||
    [row.verifiedTeam,row.historyMatch?.team].some(t=>t&&keyTeam(sport,t)!==own)||
    (row.position&&positionScope(sport,row.position).label!==positionScope(sport,label.position).label))return null;
 return {own,opponent:own===home?away:home,position:label.position,tentative:true};
}

function positionScope(sport,value){
 const raw=text(value).toUpperCase().replace(/\s+/g,' ');
 const names={'POINT GUARD':'PG','SHOOTING GUARD':'SG','SMALL FORWARD':'SF','POWER FORWARD':'PF',CENTER:'C',GUARD:'G',FORWARD:'F',QUARTERBACK:'QB','RUNNING BACK':'RB','WIDE RECEIVER':'WR','TIGHT END':'TE'};
 const label=names[raw]||raw;
 const allowed=sport==='NBA'?['PG','SG','SF','PF','C']:['QB','RB','WR','TE'];
 if(allowed.includes(label))return {label,positions:[label],exact:true};
 if(sport==='NBA'){
  const groups={G:['PG','SG'],F:['SF','PF'],C:['C']};
  const parts=label.split(/[-/]/).map(v=>v.trim());
  if(label&&parts.every(p=>groups[p]||allowed.includes(p)))return {label,positions:[...new Set(parts.flatMap(p=>groups[p]||[p]))],exact:false};
  return {label:label||'Position not supplied',positions:allowed,exact:false};
 }
 return {label:label||'Position not supplied',positions:[],exact:false};
}

const normalizedPlayerName=value=>text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const suppliedPlayerName=row=>text(row.playerName||row.player_name)||(row.nameSource==='supplied'?text(row.player):'');
function rosterNeeded(row,sport){
 const binding=boundIdentity(row,sport),position=text(binding?.position).toUpperCase();
 // A broad NBA G/F label is not an exact matchup position. Check the
 // verified current roster for a more precise PG/SG/SF/PF assignment.
 const needsPosition=!position||sport==='NBA'&&['G','F'].includes(position);
 return ['NBA','NFL'].includes(sport)&&binding&&needsPosition&&(suppliedPlayerName(row)||text(row.espnPlayerID))?binding:null;
}

/** A current roster can supply a missing display position only after the event
 * already binds the player and both teams. It never establishes participation. */
export function resolveRosterPosition(row,roster,{sport=sportOf(row,{}),now=Date.now()}={}){
 const time=typeof now==='function'?now():now,binding=rosterNeeded(row,sport);
 if(!binding||!(Date.parse(startsOf(row))>time)||roster?.contract!==ROSTER_CONTRACT||roster.sport!==sport||roster.status!=='AVAILABLE'||!Array.isArray(roster.players)||roster.players.length>150)return null;
 const stamp=Date.parse(roster.fetchedAt),expires=Date.parse(roster.expiresAt);
 if(!Number.isFinite(stamp)||stamp>time+5000||time-stamp>ROSTER_CACHE_MS+60000||!(expires>time)||keyTeam(sport,{name:roster.teamName,id:roster.teamId})!==binding.own||!sourceUrl(roster.sourceUrl))return null;
 const name=normalizedPlayerName(suppliedPlayerName(row)),espnID=text(row.espnPlayerID);
 const named=player=>name&&[player.name,player.displayName].some(value=>normalizedPlayerName(value)===name);
 const matches=roster.players.filter(player=>espnID?text(player.espnPlayerID)===espnID:named(player));
 if(matches.length!==1||espnID&&name&&!named(matches[0]))return null;
 const player=matches[0],position=text(player.position).toUpperCase(),scope=positionScope(sport,position);
 if(!/^\d+$/.test(text(player.espnPlayerID))||!position||!scope.positions.length||sport==='NBA'&&!/^(PG|SG|SF|PF|C|G|F)([-/](PG|SG|SF|PF|C|G|F))?$/.test(position))return null;
 return {position,espnPlayerID:player.espnPlayerID,sourceName:roster.sourceName||'ESPN current team roster',sourceUrl:roster.sourceUrl,fetchedAt:roster.fetchedAt,teamName:binding.own,matchMethod:espnID?'ESPN athlete ID':'Exact name on verified event team'};
}

function gameTeams(row,sport){
 const parsed=getMatchupTeams(row.matchup);
 const away=row.away||row.awayTeam||row.away_team||parsed?.away,home=row.home||row.homeTeam||row.home_team||parsed?.home;
 const a=keyTeam(sport,away),h=keyTeam(sport,home);
 if(!a||!h||a===h)return [];
 // Team totals/ML/spreads need both sides. A display-only "vs" label never
 // establishes the selected team or a home advantage.
 return [a,h];
}

function addFact(target,label,fact,unit){
 if(!finite(fact?.value))return;
 target.push({label,value:fact.value,unit,detail:[finite(fact.gameCount)?`${fact.gameCount} games`:finite(fact.sampleCount)?`${fact.sampleCount} observations`:null,fact.method].filter(Boolean).join(' · '),sourceName:text(fact.source)||'Recorded game evidence',sourceUrl:sourceUrl(fact.sourceUrl),cutoff:text(fact.cutoff),observedAt:text(fact.observedAt),kind:'historical'});
}

function eligibleEvidence(fact,row,now){
 const start=Date.parse(startsOf(row)),limit=Math.min(now,Number.isFinite(start)?start:now),cutoff=Date.parse(fact?.cutoff),observed=Date.parse(fact?.observedAt);
 if(text(fact?.cutoff)&&!Number.isFinite(cutoff)||text(fact?.observedAt)&&!Number.isFinite(observed))return false;
 if(Number.isFinite(cutoff)&&cutoff>limit||Number.isFinite(observed)&&observed>limit)return false;
 if(Number.isFinite(observed)&&Number.isFinite(cutoff)&&observed>cutoff)return false;
 if(Number.isFinite(start)&&start<=now&&!Number.isFinite(cutoff))return false;
 return true;
}

function historicalEvidence(row,isGame,now,sport){
 if(row.matchupIdentityStatus==='CONFLICT')return [];
 const facts=[],context=row.context||{},features=context.features||{};
 const eligible=f=>eligibleEvidence(f,row,now);
 if(eligible(features.opponentDefensiveRating))addFact(facts,'Opponent defense',features.opponentDefensiveRating,'points allowed / 100 estimated possessions');
 if(eligible(context.opponentDefense))addFact(facts,'Opponent efficiency',context.opponentDefense,'scoring value allowed / play');
 if(!isGame&&eligible(features.defenseVsPosition))addFact(facts,'Recent position sample',features.defenseVsPosition,'allowed / opposing player appearance');
 const allowance=context.opponentAllowanceByPosition?.[row.position||context.position]?.[marketOf(row)];
 if(eligible(allowance))addFact(facts,'Recent position sample',allowance,'allowed / position group / game');
 const scoring=row.teamScoringContext||row.nflForecast?.game?.teamScoringContext||row.cfbForecast?.teamScoringContext;
 if(isGame&&scoring?.contract==='team-scoring-context-v1'&&scoring.purpose==='EXPLANATION_ONLY'&&scoring.adjustmentApplied===false&&eligible({cutoff:scoring.cutoffAt})){
  for(const side of ['away','home']){
   const team=scoring[side],window=team?.windows?.find(w=>w.key==='history');
   if(finite(window?.pointsAgainst)&&window.gameCount>0)facts.push({label:`${team.teamName||side} defense`,value:window.pointsAgainst,unit:'points allowed / game',detail:`${window.label||'Available history'} · ${window.gameCount} games`,sourceName:scoring.source||'Recorded scoring evidence',sourceUrl:null,cutoff:text(scoring.cutoffAt),observedAt:text(scoring.observedAt),kind:'historical'});
  }
 }
 if(sport==='MLB'){
  const input=row.raw?.projection?.inputs||{},stats=row.raw?.explanationStats||{},cutoff=text(row.forecastAt||row.forecast_at||row.observed_at||row.created_at);
  const recorded=(label,value,unit)=>{if(finite(value)&&eligible({cutoff}))facts.push({label,value,unit,detail:'Recorded model input · source sample not supplied',sourceName:'Edge Lab stored model observation',sourceUrl:null,cutoff,kind:'recorded'});};
  if(!isGame&&marketOf(row)==='pitching_strikeouts'&&finite(input.opponentKRate)&&input.opponentKRate>=0&&input.opponentKRate<=1)recorded('Opponent lineup strikeouts',input.opponentKRate*100,'% of plate appearances');
  if(!isGame&&['batting_hits','batting_totalBases','batting_total_bases'].includes(marketOf(row))&&input.opponentStarterHitsPer9>=0)recorded('Opposing starter hits allowed',input.opponentStarterHitsPer9,'hits / 9 innings');
  if(isGame){
   recorded('Opponent lineup OPS',stats.lineup?.opponentWeightedOps,'weighted OPS');
   recorded('Opponent bullpen',stats.bullpen?.opponentQualityIndex,'model quality index');
   recorded('Park scoring factor',stats.runEnvironment?.parkFactor,'recorded factor');
  }
 }
 return facts;
}

function providerFailure(source){
 const name=text(source.name)||'The public provider',reason=text(source.reason);
 if(reason==='SOURCE_TIMEOUT')return `${name} timed out while fetching this snapshot.`;
 if(reason==='SOURCE_HTTP_403'||reason==='SOURCE_HTTP_401')return `${name} declined the automated request.`;
 if(reason==='SOURCE_HTTP_429')return `${name} is temporarily limiting requests.`;
 if(reason.startsWith('SOURCE_HTTP_'))return `${name} returned a source error (${reason.slice(-3)}).`;
 if(reason)return `${name} did not return a usable statistics table.`;
 return `${name} has no matching position table in this snapshot.`;
}

function relevantGuide(sport){
 if(sourceGuides[sport])return sourceGuides[sport];
 if(['EPL','UEFA_CHAMPIONS_LEAGUE','MLS','LALIGA','BUNDESLIGA','SERIE_A','LIGUE_1'].includes(sport))return {missing:'Opponent shots, xG and confirmed lineup context are not linked to this play.'};
 if(['ATP','WTA'].includes(sport))return sport==='WTA'?sourceGuides.TENNIS:{name:'ATP serve and return statistics',url:'https://www.atptour.com/en/stats',missing:'Opponent serve, return and surface splits are not linked to this play.'};
 return {missing:'Sport-specific opponent evidence is not linked to this play.'};
}

/** Build auditable display facts; never produce a new bet probability. */
export function buildMatchupEvidence(row={},options={}){
 const now=typeof options.now==='function'?options.now():options.now??Date.now(),sport=sportOf(row,options),market=marketOf(row);
 const firstHalf=['1h','first_half'].includes(text(row.period||row.periodID||row.marketScope||row.market_scope).toLowerCase());
 const isGame=row.kind==='games'||['moneyline','spread','total','threeWay','ml','sp','ou'].includes(market)&&!playerOf(row);
 const binding=boundIdentity(row,sport)||(!isGame&&displayRoster(row,sport,now)),rosterPosition=isGame?null:resolveRosterPosition(row,options.roster,{sport,now}),providerPosition=text(binding?.position).toUpperCase(),rosterCanRefine=sport==='NBA'&&['G','F'].includes(providerPosition)&&positionScope(sport,rosterPosition?.position).exact,position=positionScope(sport,rosterCanRefine?rosterPosition.position:providerPosition||rosterPosition?.position),teams=isGame?gameTeams(row,sport):binding?[binding.opponent]:[];
 const metrics=metricAliases[market]||providerMetricAliases[market]||[],start=Date.parse(startsOf(row)),upcoming=Number.isFinite(start)&&start>now;
 const data=options.dataset,validData=data?.contract===CONTRACT&&data.sport===sport&&Array.isArray(data.rows)&&data.rows.length<=6000;
 const retrieved=validData?Date.parse(data.fetchedAt):NaN,expires=validData?Date.parse(data.expiresAt):NaN;
 const currentData=validData&&retrieved<=now+5000&&now-retrieved<=CACHE_MS+60000&&expires>now;
 const available=[],missing=[],sources=new Map();
 const addSource=(name,url,note='')=>{const safe=sourceUrl(url);if(safe)sources.set(safe,{name,url:safe,note});};
 const addPublic=(item,label)=>{available.push(publicFact(item,label));addSource(item.sourceName,item.sourceUrl,[item.season,item.windowLabel,item.cutoffLabel||item.cutoff||'Results cutoff not published'].filter(Boolean).join(' · '));};
 if(rosterPosition)addSource(rosterPosition.sourceName,rosterPosition.sourceUrl,`${rosterPosition.teamName} · Position ${rosterPosition.position} · ${rosterPosition.matchMethod} · Retrieved ${formatCentralTime(rosterPosition.fetchedAt)}`);
 let identity=isGame?teams.join(' vs '):binding?`${binding.opponent} · ${position.label}`:'Opponent not linked to this play';
 if(binding?.tentative)identity+=' · Roster match only · Participation unverified';
 if(!isGame&&binding&&!position.exact&&position.positions.length)identity+=position.label==='Position not supplied'?' · all position splits shown':' · position splits shown separately';
 if(upcoming&&currentData&&!isGame&&binding&&metrics.length){
  for(const metric of metrics)for(const pos of position.positions){
   const candidates=indexedRows(data,sport).get(JSON.stringify(['POSITION_ALLOWED',binding.opponent,pos,metric]))||[];
   if(candidates.length!==1)continue;
   addPublic(candidates[0],`${metricNames[metric]||metric} to ${pos}`);
  }
 }
 if(upcoming&&currentData&&isGame){
  const metric=sport==='NHL'?'goalsAllowed':sport==='MLB'?'runsAllowed':'pointsAllowed';
  for(const team of teams){const candidates=indexedRows(data,sport).get(JSON.stringify(['TEAM_ALLOWED',team,'TEAM',metric]))||[];if(candidates.length===1)addPublic(candidates[0],team+' defense');}
 }
 const history=historicalEvidence(row,isGame,now,sport);
 if(sport==='MLB'&&!isGame&&!binding&&history.length)identity='Opponent context from this recorded model observation';
 for(const fact of history){available.push(fact);addSource(fact.sourceName,fact.sourceUrl);}
 const expected=isGame?0:metrics.length*position.positions.length,publicCount=available.filter(f=>f.kind==='public').length;
 if(['NBA','NFL'].includes(sport)&&!isGame){
  if(!upcoming)missing.push(Number.isFinite(start)?'A pregame public matchup snapshot was not retained for this past play.':'Game time is needed to attach a current matchup snapshot.');
  else if(!binding)missing.push('The player’s team and opponent need an event-matched roster link.');
  else if(!position.positions.length)missing.push(`Position-specific data needs a supported position (${sport==='NFL'?'QB, RB, WR or TE':'PG, SG, SF, PF or C'}).`);
  else if(!metrics.length)missing.push('This market does not yet have a matching raw-stat allowance.');
  else if(options.loading&&!currentData)missing.push('Loading public position stats…');
  else if(!currentData)missing.push('The public feed has not returned a current snapshot for this card.');
  else if(publicCount<expected){
   const gaps=metrics.flatMap(metric=>position.positions.filter(pos=>!available.some(f=>f.kind==='public'&&f.metric===metric&&f.position===pos)).map(pos=>`${metricNames[metric]||metric} to ${pos}`));
   const failures=(data.sources||[]).filter(s=>s.status==='UNAVAILABLE');
   if(!publicCount&&failures.length)missing.push([...new Set(failures.map(providerFailure))].slice(0,2).join(' '));
   missing.push(`${expected-publicCount} relevant position/stat ${expected-publicCount===1?'split is':'splits are'} missing: ${gaps.join(', ')}.`);
  }
 }
 if(isGame&&PUBLIC_SPORTS.includes(sport)&&publicCount<teams.length){
  if(options.loading&&!currentData)missing.push('Loading team defensive averages…');
  else if(!upcoming)missing.push('A pregame team-defense snapshot was not retained for this past play.');
  else{
   const failures=(data?.sources||[]).filter(s=>s.status==='UNAVAILABLE'&&/ESPN/i.test(s.name));
   if(failures.length)missing.push(providerFailure(failures[0]));
   if(!history.length)missing.push('Team defensive totals are not linked to this game yet. Position averages are not team totals.');
  }
 }
 const guide=relevantGuide(sport);
 if(!available.length&&!missing.length)missing.push(isGame&&['NBA','NFL'].includes(sport)?'Team defensive totals are not linked to this game yet. Position averages are not team totals.':guide.missing);
 if(!publicCount){
  const teamSource=isGame?(data?.sources||[]).find(s=>/ESPN/i.test(s.name)&&sourceUrl(s.url)):null;
  if(teamSource)addSource(teamSource.name,teamSource.url,'Source page · values not linked to this card');
  else if(isGame&&PUBLIC_SPORTS.includes(sport))addSource('ESPN team standings','https://www.espn.com/'+({NBA:'nba',NFL:'nfl',NHL:'nhl',MLB:'mlb',CFB:'college-football'}[sport])+'/standings','Source page · team defensive values not linked to this card');
  else if(guide.url)addSource(guide.name,guide.url,'Source page · values not linked to this card');
 }
 if(publicCount&&!isGame&&position.exact&&history.every(f=>f.label!=='Recent position sample'))missing.push('Recent position split not supplied; season allowance is shown.');
 const comparisons=available.filter(f=>f.kind==='public'&&f.diff!==null),side=text(row.side||row.market_side||row.side_key).toUpperCase();
 let read='Historical matchup context',tone='neutral';
 if(!isGame&&position.exact&&comparisons.length===metrics.length&&comparisons.length&&sport==='NBA'){
  if(comparisons.every(f=>f.diff>0))read='Opponent allows above-average production to this position in the listed stat(s)';
  else if(comparisons.every(f=>f.diff<0))read='Opponent allows below-average production to this position in the listed stat(s)';
  else read=comparisons.every(f=>f.diff===0)?'Opponent allowance matches the league position average':'Mixed opponent allowance versus the league position average';
 }else if(!isGame&&position.exact&&comparisons.length===metrics.length&&comparisons.length&&['OVER','UNDER'].includes(side)){
  const directions=comparisons.map(f=>Math.sign(f.diff)*(side==='OVER'?1:-1));
  if(directions.every(d=>d>0)){read=`Allowance supports the ${side.toLowerCase()}`;tone='support';}
  else if(directions.every(d=>d<0)){read=`Allowance works against the ${side.toLowerCase()}`;tone='against';}
  else read=directions.every(d=>d===0)?'Allowance matches the league position average':'Mixed allowance signals';
 }else if(publicCount&&!isGame&&!position.exact)read=position.label==='Position not supplied'?'Confirm the player’s position to interpret these splits':'Separate position profiles; no combined allowance';
 else if(isGame&&publicCount)read='Team allowance context; no automatic side or total adjustment';
 else if(history.length&&history.every(f=>f.kind==='recorded'))read='Recorded matchup inputs';
 else if(isGame&&history.length)read='Team scoring context; no automatic side or total adjustment';
 if(firstHalf){
  read='Full-game matchup context; no first-half directional assessment';tone='neutral';
  missing.push('First-half defensive splits are unavailable; any displayed defense and usage statistics are full-game context.');
 }
 const usage=[];
 const f=row.context?.features||{};
 if(row.matchupIdentityStatus!=='CONFLICT'){
  if(!firstHalf&&finite(row.evidence?.projectedMinutes)&&eligibleEvidence({cutoff:row.forecastAt},row,now))usage.push(`${number(row.evidence.projectedMinutes)} projected minutes`);
  else if(finite(f.expectedMinutes?.value)&&eligibleEvidence(f.expectedMinutes,row,now))usage.push(`${number(f.expectedMinutes.value)} ${firstHalf?'full-game ':''}historical minutes${finite(f.expectedMinutes.gameCount)?` · ${f.expectedMinutes.gameCount} games`:''}`);
  if(finite(f.historicalUsage?.value)&&eligibleEvidence(f.historicalUsage,row,now))usage.push(`${number(f.historicalUsage.value)}% ${firstHalf?'full-game ':''}historical usage`);
 }
 const headToHead=availableMeetings(row,now,sport)||
  (sport==='NBA'&&upcoming&&!isGame&&playerOf(row)&&finite(row.line)?headToHeadText(row,now):null);
 return {headToHead,sport,isGame,title:isGame||!['NBA','NFL'].includes(sport)?'Opponent matchup':'Defense vs position',identity:identity||'Matchup teams not linked',metrics:available,missing,sources:[...sources.values()],read,tone,usage,publicCount,retrievedAt:publicCount?data.fetchedAt:null,explanationOnly:true};
}

function evidenceContent(model){
 return `<div class="matchup-heading"><h4>${esc(model.title)}</h4><span class="matchup-context-label">MATCHUP CONTEXT</span></div><p class="matchup-identity">${esc(model.identity)}</p>${model.headToHead?`<p class="matchup-usage">${esc(model.headToHead)}</p>`:''}${model.metrics.length?`<dl class="matchup-metrics">${model.metrics.map(f=>`<div><dt>${esc(f.label)}</dt><dd><strong>${esc(number(f.value))}</strong> <span>${esc(f.unit)}</span></dd>${f.detail?`<p class="matchup-metric-detail">${esc(f.detail)}</p>`:''}${f.kind!=='public'?`<p class="matchup-metric-detail">${esc(f.sourceName)} · Cutoff ${esc(f.cutoff?formatCentralTime(f.cutoff):'not recorded')}</p>`:''}</div>`).join('')}</dl><p class="matchup-read ${esc(model.tone)}">${esc(model.read)}</p>`:''}${model.usage.length?`<p class="matchup-usage">${esc(model.usage.join(' · '))}</p>`:''}${model.missing.length?`<p class="matchup-missing">${esc(model.missing.join(' '))}</p>`:''}${model.sources.length?`<div class="matchup-sources">${model.sources.map(s=>`<p><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>${s.note?` · ${esc(s.note)}`:''}</p>`).join('')}</div>`:''}${model.retrievedAt?`<p class="matchup-updated">Retrieved ${esc(formatCentralTime(model.retrievedAt))}</p>`:''}<p class="matchup-note">${model.publicCount&&!model.isGame?'Position totals/averages describe the opponent, not this player’s projection. ':''}Matchup context does not change the recorded decision.</p>`;
}

// Keep only display evidence in HTML payloads; never serialize a decision's
// arbitrary metadata, account data, provider credentials, or private notes.
function payloadRow(row){
 const keys=['sport','league','kind','eventID','eventId','event_id','playerID','playerId','player_id','playerName','player_name','player','nameSource','espnPlayerID','startsAt','starts_at','marketType','market_type','statID','stat_id','side','market_side','side_key','position','away','home','awayTeam','homeTeam','away_team','home_team','matchupIdentityStatus','period','periodID','marketScope','market_scope'];
 const scalar=v=>typeof v==='string'||finite(v)||typeof v==='boolean';
 const clean=(value,fields)=>Object.fromEntries(fields.filter(k=>scalar(value?.[k])).map(k=>[k,typeof value[k]==='string'?value[k].slice(0,1800):value[k]]));
 const result=clean(row,keys);if(finite(row.line))result.line=row.line;
 for(const key of ['away','home','awayTeam','homeTeam','away_team','home_team'])if(row[key]&&typeof row[key]==='object')result[key]=clean(row[key],['name','id','teamId','teamID']);
 if(typeof row.market==='string')result.market=row.market;
 const identity=v=>v?clean(v,['contract','sport','eventID','playerID','startsAt','teamId','opponentTeamId','position','source','positionSource']):undefined;
 result.matchupIdentity=identity(row.matchupIdentity);result.explanationBinding=identity(row.explanationBinding);
 const fact=v=>v?clean(v,['value','gameCount','sampleCount','source','sourceUrl','cutoff','observedAt','method']):undefined;
 if(row.context){const c=row.context;result.context={position:text(c.position),matchupIdentity:identity(c.matchupIdentity),features:Object.fromEntries(['opponentDefensiveRating','defenseVsPosition','expectedMinutes','historicalUsage'].filter(k=>c.features?.[k]).map(k=>[k,fact(c.features[k])])),opponentDefense:fact(c.opponentDefense)};const allowance=c.opponentAllowanceByPosition?.[row.position||c.position]?.[marketOf(row)];if(allowance)result.context.opponentAllowanceByPosition={[text(row.position||c.position)]:{[marketOf(row)]:fact(allowance)}};}
 const h=row.context?.headToHead;
 if(Array.isArray(h?.games)&&h.games.length<=5)result.context.headToHead={market:text(h.market),games:h.games.map(g=>clean(g,['startsAt','minutes','value']))};
 const scoring=row.teamScoringContext||row.nflForecast?.game?.teamScoringContext||row.cfbForecast?.teamScoringContext;
 if(scoring?.contract==='team-scoring-context-v1')result.teamScoringContext={...clean(scoring,['contract','sport','purpose','adjustmentApplied','source','cutoffAt','observedAt']),...Object.fromEntries(['home','away'].map(s=>[s,{teamName:text(scoring[s]?.teamName),windows:scoring[s]?.windows?.filter(w=>w.key==='history').map(w=>clean(w,['key','label','pointsAgainst','gameCount']))}]))};
 const meetings=scoring?.headToHead;
 if(result.teamScoringContext&&Array.isArray(meetings?.games)&&meetings.games.length<=5)
  result.teamScoringContext.headToHead={...clean(meetings,['eventId','startsAt']),games:meetings.games.map(g=>clean(g,['startsAt','homeScore','awayScore']))};
 if(typeof row.matchup==='string')result.matchup=row.matchup.slice(0,240);
 else if(row.matchup)result.matchup=Object.fromEntries(['home','away'].map(k=>[k,{name:text(row.matchup[k]?.name),id:text(row.matchup[k]?.id)}]));
 if(finite(row.evidence?.projectedMinutes)){result.evidence={projectedMinutes:row.evidence.projectedMinutes};if(text(row.forecastAt))result.forecastAt=row.forecastAt;}
 if(row.raw){const inputs=row.raw.projection?.inputs,stats=row.raw.explanationStats;result.raw={...(inputs?{projection:{inputs:clean(inputs,['opponentKRate','opponentStarterHitsPer9'])}}:{}),...(stats?{explanationStats:{lineup:clean(stats.lineup,['opponentWeightedOps']),bullpen:clean(stats.bullpen,['opponentQualityIndex']),runEnvironment:clean(stats.runEnvironment,['parkFactor'])}}:{})};for(const key of ['forecastAt','forecast_at','observed_at','created_at'])if(text(row[key]))result[key]=row[key];}
 return result;
}

export function matchupEvidenceHtml(row={},options={}){
 const payload={row:payloadRow(row),sport:sportOf(row,options)};
 const model=buildMatchupEvidence(row,{...options,loading:PUBLIC_SPORTS.includes(payload.sport)&&!options.dataset});
 return `<section class="matchup-evidence" aria-label="${esc(model.title)}" data-matchup-evidence="${esc(JSON.stringify(payload))}">${evidenceContent(model)}</section>`;
}

const caches=new WeakMap();
const rosterCaches=new WeakMap();
export function loadPublicRoster(sport,team,{fetchImpl=globalThis.fetch,now=Date.now}={}){
 const canonical=keyTeam(sport,team);
 if(!['NBA','NFL'].includes(sport)||!canonical||typeof fetchImpl!=='function')return Promise.resolve(null);
 let cache=rosterCaches.get(fetchImpl);if(!cache){cache=new Map();rosterCaches.set(fetchImpl,cache);}
 const time=typeof now==='function'?now():now,key=JSON.stringify([sport,canonical]),old=cache.get(key);
 if(old&&old.until>time)return old.pending;
 const state={until:time+60000,pending:null};cache.set(key,state);
 state.pending=(async()=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetchImpl('/api/matchups?sport='+encodeURIComponent(sport)+'&roster='+encodeURIComponent(canonical),{signal:controller.signal});
   if(!response.ok)return null;
   const data=await response.json(),checkedAt=typeof now==='function'?now():now,stamp=Date.parse(data?.fetchedAt),expires=Date.parse(data?.expiresAt);
   if(data?.contract!==ROSTER_CONTRACT||data.sport!==sport||keyTeam(sport,{name:data.teamName,id:data.teamId})!==canonical||!Array.isArray(data.players)||data.players.length>150||!Number.isFinite(stamp)||stamp>checkedAt+5000||checkedAt-stamp>ROSTER_CACHE_MS+60000||!Number.isFinite(expires)||expires<=checkedAt)return null;
   state.until=Math.min(checkedAt+ROSTER_CACHE_MS,expires);return data;
  }catch{return null;}finally{clearTimeout(timeout);}
 })();return state.pending;
}
export function loadPublicMatchups(sport,{fetchImpl=globalThis.fetch,now=Date.now}={}){
 if(!PUBLIC_SPORTS.includes(sport)||typeof fetchImpl!=='function')return Promise.resolve(null);
 let cache=caches.get(fetchImpl);if(!cache){cache=new Map();caches.set(fetchImpl,cache);}
 const time=typeof now==='function'?now():now,old=cache.get(sport);
 if(old&&old.until>time)return old.pending;
 const state={until:time+60000,pending:null};cache.set(sport,state);
 state.pending=(async()=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),22000);
  try{
   const response=await fetchImpl('/api/matchups?sport='+encodeURIComponent(sport),{signal:controller.signal});
   if(!response.ok)return null;
   const data=await response.json();
   if(data?.contract!==CONTRACT||data.sport!==sport||!Array.isArray(data.rows)||data.rows.length>6000)return null;
   const checkedAt=typeof now==='function'?now():now,stamp=Date.parse(data.fetchedAt),expires=Date.parse(data.expiresAt);
   if(!Number.isFinite(stamp)||stamp>checkedAt+5000||checkedAt-stamp>CACHE_MS+60000||!Number.isFinite(expires)||expires<=checkedAt)return null;
   state.until=Math.min(checkedAt+CACHE_MS,expires);return data;
  }catch{return null;}finally{clearTimeout(timeout);}
 })();return state.pending;
}

function installStyle(doc){
 if(!doc?.head||doc.getElementById?.('matchup-evidence-style'))return;
 const style=doc.createElement('style');style.id='matchup-evidence-style';
 style.textContent='.matchup-evidence{margin:14px 0;padding:14px;border:1px solid #394447;border-radius:12px;background:#172023;color:#e8eff0;overflow-wrap:anywhere;min-width:0}.matchup-heading{display:flex;align-items:center;justify-content:space-between;gap:10px}.matchup-evidence h4{font-size:14px;line-height:1.4;margin:0;color:#eaf8f5}.matchup-context-label{font-size:9px;letter-spacing:.09em;color:#a5beb9}.matchup-evidence .matchup-identity{font-size:12px;color:#bdcecf;margin:6px 0 10px}.matchup-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:9px;margin:0}.matchup-metrics>div{padding:10px;background:#1e2a2e;border-radius:8px;min-width:0}.matchup-metrics dt{font-size:11px;color:#c7d6d7}.matchup-metrics dd{margin:4px 0 0;font-size:10px;color:#bfd0d1;line-height:1.45}.matchup-metrics strong{font-size:20px;font-weight:700;color:#f2fffc;font-variant-numeric:tabular-nums}.matchup-evidence .matchup-metric-detail{font-size:10px;line-height:1.45;color:#abbfc1;margin:5px 0 0}.matchup-evidence .matchup-read{font-size:12px;font-weight:600;margin:11px 0 7px;color:#cfdddd}.matchup-read.support{color:#94dfc2}.matchup-read.against{color:#edc18d}.matchup-evidence .matchup-usage{font-size:11px;line-height:1.5;margin:7px 0;color:#cfdbde}.matchup-evidence .matchup-missing{font-size:11px;line-height:1.5;color:#bdc9cc;margin:7px 0}.matchup-sources{border-top:1px solid #354246;margin-top:10px;padding-top:7px}.matchup-sources p,.matchup-evidence .matchup-updated,.matchup-evidence .matchup-note{font-size:10px;line-height:1.5;color:#a9bbbe;margin:4px 0}.matchup-sources a{color:#acdbd5;text-decoration:underline;text-underline-offset:3px}.matchup-sources a:focus-visible{outline:2px solid #a6dcd3;outline-offset:3px}.matchup-evidence .matchup-note{margin-top:8px}@media(max-width:420px){.matchup-heading{align-items:flex-start}.matchup-context-label{max-width:70px;text-align:right}.matchup-metrics{grid-template-columns:1fr}.matchup-evidence{padding:12px}}';
 doc.head.append(style);
}

function renderDom(node,model,doc){
 const add=(parent,tag,value,className)=>{const e=doc.createElement(tag);if(value!==undefined)e.textContent=value;if(className)e.className=className;parent.append(e);return e;};
 node.replaceChildren();
 const heading=add(node,'div',undefined,'matchup-heading');add(heading,'h4',model.title);add(heading,'span','MATCHUP CONTEXT','matchup-context-label');
 add(node,'p',model.identity,'matchup-identity');
 if(model.headToHead)add(node,'p',model.headToHead,'matchup-usage');
 if(model.metrics.length){const grid=add(node,'dl',undefined,'matchup-metrics');for(const f of model.metrics){const tile=add(grid,'div');add(tile,'dt',f.label);const value=add(tile,'dd');add(value,'strong',number(f.value));add(value,'span',' '+f.unit);if(f.detail)add(tile,'p',f.detail,'matchup-metric-detail');if(f.kind!=='public')add(tile,'p',f.sourceName+' · Cutoff '+(f.cutoff?formatCentralTime(f.cutoff):'not recorded'),'matchup-metric-detail');}add(node,'p',model.read,'matchup-read '+model.tone);}
 if(model.usage.length)add(node,'p',model.usage.join(' · '),'matchup-usage');
 if(model.missing.length)add(node,'p',model.missing.join(' '),'matchup-missing');
 if(model.sources.length){const footer=add(node,'div',undefined,'matchup-sources');for(const source of model.sources){const p=add(footer,'p'),link=add(p,'a',source.name);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';if(source.note)add(p,'span',' · '+source.note);}}
 if(model.retrievedAt)add(node,'p','Retrieved '+formatCentralTime(model.retrievedAt),'matchup-updated');
 add(node,'p',(model.publicCount&&!model.isGame?'Position totals/averages describe the opponent, not this player’s projection. ':'')+'Matchup context does not change the recorded decision.','matchup-note');
}

const panelClocks=new WeakMap();
function watchPanel(state){
 const {doc,node}=state;
 if(typeof doc?.defaultView?.setInterval!=='function')return;
 let clock=panelClocks.get(doc);
 if(!clock){
  clock={panels:new Map()};panelClocks.set(doc,clock);
  doc.defaultView.setInterval(()=>{
   for(const [panel,current] of clock.panels){
    if(panel.isConnected===false){clock.panels.delete(panel);continue;}
    const now=typeof current.options.now==='function'?current.options.now():current.options.now??Date.now();
    if(now<Date.parse(startsOf(current.row))){if(now>=current.nextAt&&!current.loading)refreshPanel(current);}
    else{renderDom(panel,buildMatchupEvidence(current.row,{...current.options,dataset:null,loading:false}),doc);clock.panels.delete(panel);}
   }
  },30000);
 }
 clock.panels.set(node,state);
}
function refreshPanel(state){
 state.loading=true;
 const rosterBinding=rosterNeeded(state.row,state.sport);
 Promise.all([loadPublicMatchups(state.sport,state.options),rosterBinding?loadPublicRoster(state.sport,rosterBinding.own,state.options):null]).then(([dataset,roster])=>{
  state.loading=false;if(state.node.isConnected===false)return;
  const now=typeof state.options.now==='function'?state.options.now():state.options.now??Date.now();
  state.nextAt=Math.min(Date.parse(state.row.rosterLabel?.expiresAt)>now?Date.parse(state.row.rosterLabel.expiresAt):Infinity,Date.parse(dataset?.expiresAt)||now+60000,rosterBinding?(Date.parse(roster?.expiresAt)||now+60000):Infinity,Date.parse(startsOf(state.row)));
  renderDom(state.node,buildMatchupEvidence(state.row,{...state.options,sport:state.sport,dataset,roster}),state.doc);
 });
}

function hydrateOne(node,row,options={}){
 const doc=options.document||node.ownerDocument||globalThis.document,sport=sportOf(row,options);
 installStyle(doc);
 const time=typeof options.now==='function'?options.now():options.now??Date.now();
 if(!PUBLIC_SPORTS.includes(sport)||!(Date.parse(startsOf(row))>time)||(options.autoLoad??Boolean(doc?.defaultView))===false||options.dataset)return;
 // Refresh only evidence, including after dataset expiry or kickoff. The
 // surrounding card's disclosure, price and decision remain untouched.
 const state={node,row,options,doc,sport,nextAt:time,loading:false};watchPanel(state);refreshPanel(state);
}

export function availableMeetings(row,now=Date.now(),sport=sportOf(row,{})){
 if(playerOf(row)){
  if(!row.context?.headToHead?.games?.length)return null;
  const summary=headToHeadText(row,now,sport);
  return summary.startsWith('Head-to-head vs ')?summary:null;
 }
 const c=row.teamScoringContext||row.nflForecast?.game?.teamScoringContext||row.cfbForecast?.teamScoringContext,h=c?.headToHead;
 if(!h||c.contract!=='team-scoring-context-v1'||c.sport!==sport||c.purpose!=='EXPLANATION_ONLY'||c.adjustmentApplied!==false||
    !eventOf(row)||h.eventId!==eventOf(row)||!sameStart(h.startsAt,startsOf(row))||
    !['FULL_GAME','game'].includes(row.marketScope??row.market_scope??row.periodID??row.period??'game'))return null;
 const cutoff=Date.parse(c.cutoffAt),[away,home]=gameTeams(row,sport);
 if(!(cutoff<=now&&cutoff<Date.parse(h.startsAt))||!home||!away||
    keyTeam(sport,c.home?.teamName)!==home||keyTeam(sport,c.away?.teamName)!==away)return null;
 const games=h.games;
 if(!Array.isArray(games)||!games.length||games.length>5||games.some(g=>!(Date.parse(g?.startsAt)<cutoff)||
    ![g.homeScore,g.awayScore].every(v=>Number.isSafeInteger(v)&&v>=0))||
    new Set(games.map(g=>Date.parse(g.startsAt))).size!==games.length)return null;
 const sorted=[...games].sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt));
 const n=games.length,total=g=>g.homeScore+g.awayScore;
 const scores=sorted.map(g=>g.awayScore+'–'+g.homeScore).join(', ');
 const side=text(row.side||row.market_side||row.side_key).toUpperCase(),market=marketOf(row);
 let margins;
 if(['total','ou'].includes(market)&&finite(row.line)&&['OVER','UNDER'].includes(side))
  margins=games.map(g=>(total(g)-row.line)*(side==='OVER'?1:-1));
 const ml=['moneyline','ml'].includes(market);
 if((ml||(['spread','sp'].includes(market)&&finite(row.line)))&&['HOME','AWAY'].includes(side)&&getMatchupTeams(row.matchup)?.separator!=='vs')
  margins=games.map(g=>(g.homeScore-g.awayScore)*(side==='HOME'?1:-1)+(ml?0:row.line));
 const record=margins?' · '+side+(ml?' ML':' '+row.line)+' · '+margins.filter(m=>m>0).length+' hit, '+margins.filter(m=>m<0).length+' missed, '+margins.filter(m=>m===0).length+(ml?' tied':' pushed'):'';
 return 'Head-to-head · '+away+' vs '+home+' · '+n+' archived game'+(n===1?'':'s')+(n<3?' (small sample)':'')+' · Latest first '+scores+' · Average total '+number(games.reduce((a,g)=>a+total(g),0)/n)+record;
}

export function headToHeadText(row,now=Date.now(),sport=sportOf(row,{})||'NBA'){
 const side=text(row.side||row.market_side||row.side_key).toUpperCase();
 const binding=boundIdentity(row,sport),h=row.context?.headToHead,market=marketOf(row);
 const scope=row.marketScope??row.market_scope??row.periodID??row.period??'game';
 if(!['FULL_GAME','game'].includes(scope))return 'Head-to-head unavailable for this period.';
 const unavailable='Head-to-head · No verified same-team meetings available.';
 const cutoff=Math.min(now,Date.parse(startsOf(row)));
 if(!binding||!boundIdentity({...row,matchupIdentity:null,explanationBinding:null},sport)||h?.market!==market||!Array.isArray(h.games)||!h.games.length||
    !finite(row.line)||!['OVER','UNDER'].includes(side))return unavailable;
 const games=[...h.games].sort((a,b)=>Date.parse(b?.startsAt)-Date.parse(a?.startsAt));
 if(new Set(games.map(g=>Date.parse(g?.startsAt))).size!==games.length||games.length>5||games.some(g=>!(Date.parse(g?.startsAt)<cutoff)||(sport==='NBA'&&(!finite(g.minutes)||g.minutes<=0))||!Number.isSafeInteger(g.value)||g.value<0))return unavailable;
 const n=games.length,avg=k=>number(games.reduce((s,g)=>s+g[k],0)/n);
 const hits=games.filter(g=>side==='OVER'?g.value>row.line:g.value<row.line).length;
 const pushes=games.filter(g=>g.value===row.line).length;
 const results=games.map(g=>g.value).join(', ');
 return `Head-to-head vs ${binding.opponent} · ${n} verified same-team game${n===1?'':'s'}${n<3?' (small sample)':''} · ${avg('value')} ${market.replaceAll('_',' ')}${games.every(g=>finite(g.minutes)&&g.minutes>0)?' · '+avg('minutes')+' min/game':''} · ${side} ${row.line}: ${hits} hit, ${n-hits-pushes} missed, ${pushes} pushed · Latest first: ${results}. Archive only.`;
}

export function appendMatchupEvidence(parent,row={},options={}){
 const doc=options.document||parent.ownerDocument||globalThis.document,node=doc.createElement('section'),sport=sportOf(row,options);
 node.className='matchup-evidence';node.setAttribute('aria-label','Matchup evidence');
 renderDom(node,buildMatchupEvidence(row,{...options,sport,loading:!options.dataset&&PUBLIC_SPORTS.includes(sport)}),doc);parent.append(node);hydrateOne(node,row,{...options,sport,document:doc});return node;
}

export function hydrateMatchupEvidence(root,options={}){
 for(const node of root?.querySelectorAll?.('[data-matchup-evidence]')||[]){
  if(node.getAttribute('data-matchup-hydrated')==='true')continue;
  node.setAttribute('data-matchup-hydrated','true');
  try{const raw=node.getAttribute('data-matchup-evidence');if(!raw||raw.length>24000)continue;const payload=JSON.parse(raw);hydrateOne(node,payload.row,{...options,sport:payload.sport});}catch{/* A malformed card never replaces or clears its decision. */}
 }
}


// Manual fixtures stay separate from provider-bound event identities.
export function manualNbaDefense(row,roster,dataset,now=Date.now()){
 const own=keyTeam('NBA',row.team),opponent=keyTeam('NBA',row.opponent);
 const current=(source,contract,ttl)=>source?.contract===contract&&source.sport==='NBA'&&
  Date.parse(source.fetchedAt)<=now&&now-Date.parse(source.fetchedAt)<=ttl&&Date.parse(source.expiresAt)>now;
 if(!own||!opponent||own===opponent||!(Date.parse(row.start)>now)||
    !current(roster,ROSTER_CONTRACT,ROSTER_CACHE_MS)||roster.status!=='AVAILABLE'||
    keyTeam('NBA',{name:roster.teamName,id:roster.teamId})!==own||!sourceUrl(roster.sourceUrl)||
    !Array.isArray(roster.players)||roster.players.length>150)return null;
 const name=normalizedPlayerName(row.player);
 const matches=roster.players.filter(p=>name&&[p?.name,p?.displayName].some(n=>normalizedPlayerName(n)===name));
 if(matches.length!==1||!/^\d+$/.test(text(matches[0].espnPlayerID)))return null;
 const position=text(matches[0].position).toUpperCase();
 if(!/^(PG|SG|SF|PF|C|G|F)([-/](PG|SG|SF|PF|C|G|F))?$/.test(position))return null;
 const facts=[];
 const metrics=metricAliases[row.market==='3PT'?'threes':row.market.toLowerCase()]||[];
 const positions=positionScope('NBA',position).positions;
 if(current(dataset,CONTRACT,CACHE_MS)&&Array.isArray(dataset.rows)&&dataset.rows.length<=6000){
  const index=indexedRows(dataset,'NBA');
  for(const pos of positions)for(const metric of metrics){
   const items=index.get(JSON.stringify(['POSITION_ALLOWED',opponent,pos,metric]))||[];
   if(items.length===1)facts.push(publicFact(items[0],metricNames[metric]+' to '+pos));
  }
 }
 return {position,facts,complete:facts.length===positions.length*metrics.length};
}
