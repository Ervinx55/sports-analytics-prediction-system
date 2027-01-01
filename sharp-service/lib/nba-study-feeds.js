// Shadow inputs only. No journal, model, approval or order writes.
const labels={PG:'point guards',SG:'shooting guards',SF:'small forwards',PF:'power forwards',C:'centers'};
const stats={points:'Points',rebounds:'Rebounds',assists:'Assists',threes:'3-PT Made'};
const windows=[['season',0],['last10',10],['last5',5]];
const clean=s=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const requireData=(ok,why)=>{if(!ok)throw Error(why)};
export function readDefense(html,team,position,season,now){
 const published=Date.parse(html.match(/<time datetime="([^"]+)"/i)?.[1]);
 requireData(published<=now&&now-published<86400000&&html.includes(season+' numbers')&&
  html.includes('1st = toughest')&&Object.hasOwn(labels,position),'Stale or ambiguous defense page');
 const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
  .filter(m=>clean(m[1]).startsWith('What '+team+' allow to opposing '+labels[position]+' per game'));
 requireData(tables.length===1&&clean(tables[0][1]).includes('Rank 1 allows the least'),'Wrong opponent or position');
 const rows=[...tables[0][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>
  [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x=>clean(x[1])));
 const result={};
 for(const [stat,label] of Object.entries(stats)){
  const matches=rows.filter(row=>row[0]===label);
  requireData(matches.length===1&&matches[0].length===6,'Missing or duplicate defense stat');
  const row=matches[0],leagueAverage=Number(row[4]);
  requireData(leagueAverage>0&&Number.isFinite(leagueAverage),'Invalid league average');
  result[stat]={leagueAverage};
  windows.forEach(([key],i)=>{
   const match=row[i+1].match(/^(\d+(?:\.\d+)?) (\d+)(?:st|nd|rd|th)$/);
   requireData(match&&+match[2]>=1&&+match[2]<=30,'Invalid rank');
   result[stat][key]={rank:+match[2],allowed:+match[1]};
  });
 }
 return {publishedAt:new Date(published).toISOString(),stats:result};
}
const cache=new Map();
async function get(url){
 const old=cache.get(url);
 if(old&&Date.now()-old.at<240000)return old.request;
 const request=(async()=>{
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(18000),
   headers:url.startsWith('https://stats.nba.com/')?{Origin:'https://www.nba.com',Referer:'https://www.nba.com/'}:{}});
  requireData(r.ok,'Provider HTTP '+r.status);
  return {text:await r.text(),at:Date.now()};
 })();
 cache.set(url,{at:Date.now(),request});
 try{return await request}catch(err){cache.delete(url);throw err}
}
async function nba(url,season,metric,n,from){
 const {text,at}=await get('https://stats.nba.com/stats/'+url);
 const {parameters:p,resultSets}=JSON.parse(text);
 requireData(p.Season===season&&p.SeasonType==='Regular Season'&&(!metric||
  (p.PerMode==='PerGame'&&(metric==='Advanced'?p.MeasureType==='Advanced'&&p.LastNGames===n:p.PtMeasureType===metric&&p.PlayerOrTeam==='Player'))),'NBA filter mismatch');
 if(from)requireData(p.DateFrom===from,'NBA date mismatch');
 const {headers,rowSet}=resultSets[0];
 return {at,rows:rowSet.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])))};
}
const mean=(a,k)=>a.reduce((s,x)=>s+x[k],0)/a.length;
export function trackingSample(games,feeds){
 const sample={games:games.length,minutes:mean(games,'MIN'),fieldGoalAttempts:mean(games,'FGA'),
  freeThrowAttempts:mean(games,'FTA'),threeAttempts:mean(games,'FG3A')};
 const checks={Passing:['AST','AST'],Possessions:['POINTS','PTS'],Rebounding:['REB','REB']};
 for(const [metric,rows] of Object.entries(feeds)){
  const matches=rows.filter(r=>r.PLAYER_ID===games[0].PLAYER_ID&&r.TEAM_ID===games[0].TEAM_ID);
  if(metric==='Advanced'){
   const row=matches[0];
   if(matches.length===1&&row.GP===games.length&&Number.isFinite(row.USG_PCT)&&row.USG_PCT>=0&&row.USG_PCT<=1)
    sample.usageRate=row.USG_PCT;
   continue;
  }
  const [field,stat]=checks[metric],r=matches[0];
  if(matches.length!==1||r.GP!==games.length||!Number.isFinite(r[field])||
     Math.abs(r[field]-mean(games,stat))>.051)continue;
  if(metric==='Passing')sample.potentialAssists=r.POTENTIAL_AST;
  if(metric==='Possessions')Object.assign(sample,{touches:r.TOUCHES,possessionMinutes:r.TIME_OF_POSS});
  if(metric==='Rebounding')Object.assign(sample,{reboundChances:r.REB_CHANCES,conversionRate:r.REB_CHANCE_PCT});
 }
 return sample;
}
// LastNGames uses team games. Use an explicit date for a player who missed a game.
export function windowStart(logs,games,n){
 if(!n)return null;
 const start=games[n-1].GAME_DATE;
 const ids=new Set(logs.filter(g=>g.TEAM_ID===games[0].TEAM_ID&&g.GAME_DATE>=start).map(g=>g.GAME_ID));
 if(ids.size===n)return null;
 requireData(/^\d{4}-\d{2}-\d{2}$/.test(start),'Invalid appearance date');
 const [y,m,d]=start.split('-');
 return m+'/'+d+'/'+y;
}
export async function collectStudy({playerId,team,opponent,position,season}){
 requireData(Number.isInteger(playerId)&&/^[A-Z]{3}$/.test(team)&&/^[A-Z]{3}$/.test(opponent)&&
  team!==opponent&&/^\d{4}-\d{2}$/.test(season)&&Object.hasOwn(labels,position),'Invalid study target');
 const logs=await nba('leaguegamelog?Counter=0&DateFrom=&DateTo=&Direction=DESC&LeagueID=00&PlayerOrTeam=P&Season='+season+'&SeasonType=Regular%20Season&Sorter=DATE',season);
 const games=logs.rows.filter(x=>x.PLAYER_ID===playerId&&x.MIN>0).sort((a,b)=>b.GAME_DATE.localeCompare(a.GAME_DATE));
 const names=new Set(logs.rows.filter(x=>x.TEAM_ABBREVIATION===opponent).map(x=>x.TEAM_NAME));
 requireData(names.size===1&&games.length>=10&&games.every(x=>x.TEAM_ABBREVIATION===team&&['W','L'].includes(x.WL))&&
  new Set(games.map(x=>x.GAME_ID)).size===games.length,'Incomplete or mixed team history');
 const name=[...names][0],slug=name.toLowerCase().replaceAll(' ','-');
 requireData(/^[a-z-]+$/.test(slug),'Invalid opponent');
 const url='https://www.pickfinder.app/leagues/nba/team-defense/'+slug;
 const page=await get(url);
 const defense=readDefense(page.text,name,position,season,page.at);
 const errors=[],samples={},times=[logs.at,page.at];
 await Promise.all(windows.map(async ([key,n])=>{
  const feeds={},from=windowStart(logs.rows,games,n);
  await Promise.all(['Passing','Possessions','Rebounding','Advanced'].map(async metric=>{
   const path=metric==='Advanced'?
    'leaguedashplayerstats?College=&Conference=&Country=&DateFrom=&DateTo=&Division=&DraftPick=&DraftYear=&GameScope=&GameSegment=&Height=&LastNGames='+n+'&LeagueID=00&Location=&MeasureType=Advanced&Month=0&OpponentTeamID=0&Outcome=&PORound=0&PaceAdjust=N&PerMode=PerGame&Period=0&PlayerExperience=&PlayerPosition=&PlusMinus=N&Rank=N&Season='+season+'&SeasonSegment=&SeasonType=Regular%20Season&ShotClockRange=&StarterBench=&TeamID=0&TwoWay=0&VsConference=&VsDivision=&Weight=':
    'leaguedashptstats?College=&Conference=&Country=&DateFrom=&DateTo=&Division=&DraftPick=&DraftYear=&GameScope=&Height=&LastNGames='+n+'&LeagueID=00&Location=&Month=0&OpponentTeamID=0&Outcome=&PORound=0&PaceAdjust=N&PerMode=PerGame&Period=0&PlayerExperience=&PlayerOrTeam=Player&PlayerPosition=&PtMeasureType='+metric+'&Season='+season+'&SeasonSegment=&SeasonType=Regular%20Season&StarterBench=&TeamID=0&VsConference=&VsDivision=&Weight=';
   try{
    const query=from?path.replace('DateFrom=','DateFrom='+encodeURIComponent(from)).replace('LastNGames='+n,'LastNGames=0'):path;
    const data=await nba(query,season,metric,from?0:n,from);
    feeds[metric]=data.rows;
    times.push(data.at);
   }
   catch{errors.push(key+' '+metric+' unavailable')}
  }));
  samples[key]=trackingSample(games.slice(0,n||games.length),feeds);
 }));
 const meetings=games.filter(g=>g.MATCHUP.split(' ').at(-1)===opponent).map(g=>({
  date:g.GAME_DATE,minutes:g.MIN,points:g.PTS,assists:g.AST,rebounds:g.REB,threes:g.FG3M}));
 return {teamName:games[0].TEAM_NAME,opponentName:name,player:games[0].PLAYER_NAME,playerId,team,opponent,position,season,source:url,
  observedAt:new Date(Math.min(...times)).toISOString(),defense,samples,meetings,errors,productionEligible:false};
}

// A second, read-only veto. Live observations cannot backdate or clear a review.
const missing=reason=>({status:'PASS',reason});
export function studyVeto(p,s,now){
 const time=Date.parse(s?.observedAt);
 if(!(time<=now&&now-time<600000&&now<Date.parse(p.startsAt))||
    s.playerId!==p.nbaId||s.team!==p.team||s.opponent!==p.opponent||
    s.position!==p.position||s.season!==p.season||s.errors?.length)
  return missing('Fresh matching live tracking and defense required.');
 const parts=p.marketType==='pra'?['points','rebounds','assists']:p.marketType.split('_');
 if(!['OVER','UNDER'].includes(p.side)||!parts.every(k=>Object.hasOwn(stats,k)))
  return missing('Unsupported side or market.');
 for(const stat of parts){
  for(const [window,n] of windows){
   const rank=s.defense?.stats?.[stat]?.[window]?.rank;
   if(!Number.isInteger(rank)||rank<1||rank>30)return missing('Incomplete live defense.');
   if(p.side==='OVER'?rank<=5:rank>=26)
    return {status:'AVOID',reason:'Live '+p.position+' '+stat+' defense ranks '+rank+' ('+window+').'};
   const a=s.samples?.[window];
   const fields={points:['usageRate','fieldGoalAttempts','freeThrowAttempts'],assists:['potentialAssists','touches','possessionMinutes'],
    rebounds:['reboundChances','conversionRate'],threes:['threeAttempts']}[stat];
   if(!Number.isInteger(a?.games)||(n?a.games!==n:a.games<10)||
      !fields.every(k=>Number.isFinite(a[k])&&a[k]>=0))
    return missing('Incomplete live opportunities for '+stat+'.');
  }
 }
 return null;
}

// A verified journal identity must explicitly map to the NBA identifier.
// Do not guess the position from a player's name or a generic G/F label.
export async function checkPreview(p,review,load=collectStudy){
 const r=review?.roster;
 const seasonStart=Number(String(p.startsAt).slice(0,4))-(Number(String(p.startsAt).slice(5,7))<10?1:0);
 const season=seasonStart+'-'+String(seasonStart+1).slice(-2);
 if(!r||!Number.isInteger(r.nbaId)||r.eventId!==p.eventId||r.playerId!==p.playerId||
    !r.team||!r.opponent||!r.teamId||!r.opponentTeamId||r.teamId===r.opponentTeamId||
    !Object.hasOwn(labels,r.position)||p.marketScope!=='FULL_GAME')
  return missing('Missing full-game NBA player and opponent mapping.');
 try{
  const target={playerId:r.nbaId,position:r.position,team:r.team,opponent:r.opponent,season};
  const s=await load(target);
  const leagueId=name=>name.toUpperCase().replaceAll(' ','_')+'_NBA';
  if(leagueId(s.teamName)!==r.teamId||leagueId(s.opponentName)!==r.opponentTeamId||
     !p.playerName||s.player!==p.playerName)return missing('NBA team or player identity conflict.');
  const veto=studyVeto({...target,nbaId:r.nbaId,side:p.side,marketType:p.marketType,startsAt:p.startsAt},s,Date.now());
  if(veto)return veto;
  for(const [w] of windows){
   for(const [k,v] of Object.entries(s.samples[w])){
    if(k==='minutes'||review[w]?.[k]===undefined)continue;
    if(!Number.isFinite(v)||Math.abs(review[w][k]-v)>.051)return missing('Live workload differs from the reviewed sample.');
   }
  }
  if(!Array.isArray(review.headToHead?.games)||!s.meetings.every(g=>review.headToHead.games.some(h=>{
   const stats=p.marketType==='pra'?['points','rebounds','assists']:p.marketType.split('_');
   return new Date(h.startsAt).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})===g.date&&
    Math.abs(h.minutes-g.minutes)<=1&&h.value===stats.reduce((v,k)=>v+g[k],0);
  })))return missing('Prior meeting does not match the live game log.');
  return null;
 }catch{return missing('Live tracking or defense unavailable.');}
}
export async function guardPreview(p,review){
 if(p.sport!=='NBA'||!p.playerId||p.opportunityCheck?.status!=='VERIFIED')return p;
 const block=await checkPreview(p,review);
 const result=block??(Date.parse(p.opportunityCheck.expiresAt)>Date.now()?null:missing('Review expired during verification.'));
 return result?{...p,opportunityCheck:result,decision:result.status,reviewNote:result.reason}:p;
}
