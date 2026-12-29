import {protectedSportsGameOddsFetch,optimizeSportsGameOddsObjectLimit} from './provider-protection.js';
import {bookCoverage,bookmakerIds} from './bookmakers.js';
import {PROP_BOOKS,platformType,assessPropQuote} from '../prop-price-checks.js';
import {canonicalBookmaker} from '../book-catalog.js';
import {withNbaPropReadiness} from './nba-prop-readiness.js';
import {researchWindowMs,researchScopeQuery,RESEARCH_PROP_MARKETS} from '../research-scope.js';
import {boundResearchResponse} from './research-response-budget.js';
export {researchScopeQuery} from '../research-scope.js';
const PAGE_SIZE=16,MAX_PAGES=2,MAX_ALTERNATES_PER_BOOK=40;
const rosterPosition=(player,league)=>{
 const values=[player?.position,player?.playerPosition].filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim().toUpperCase());
 const pattern=league==='NBA'?/^(?:PG|SG|SF|PF|C|G|F)(?:[-/](?:PG|SG|SF|PF|C|G|F))?$/:/^(?:QB|RB|FB|WR|TE|K|P|OL|DL|DE|DT|LB|CB|S|DB)$/;
 return values.length&&new Set(values).size===1&&pattern.test(values[0])?values[0]:null;
};
const number=value=>{
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value!=='string'||!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
};
function researchCoverage(books,quotes,now){
 const coverage=bookCoverage({requestedBooks:books,quotes,now});
 return {...coverage,books:coverage.books.map(row=>{
  const lines=quotes.filter(q=>q.book===row.id&&q.price.available===true&&Number.isFinite(q.price.line));
  return {...row,availableQuoteSides:lines.length,freshQuoteSides:lines.filter(q=>q.price.priceCheck.freshness==='CURRENT').length,comparablePriceSides:lines.filter(q=>q.price.priceCheck.status==='COMPARABLE').length};
 }),availabilityBasis:'Provider line availability; comparablePriceSides is separate from line freshness.'};
}

function normalizeEvent(e,now,books,league,{markets,period,includeAltLines},diagnostics){
 const startsAt=e?.status?.startsAt;
 if(e?.leagueID!==league||e.type!=='match'||!e.eventID||!(Date.parse(startsAt)>now)||['started','live','completed','finalized','cancelled','canceled','ended'].some(k=>e.status?.[k]))return null;
 const teams=[e.teams?.home?.teamID,e.teams?.away?.teamID];
 if(!teams.every(t=>typeof t==='string'&&t.endsWith('_'+league))||teams[0]===teams[1])return null;
 const props=new Map();
 for(const [nativeOddID,o] of Object.entries(e.odds??{})){
  if(!o)continue;
  const playerID=o.playerID||o.statEntityID,side=o.sideID,market=o.statID,player=e.players?.[playerID];
  if(typeof playerID!=='string'||!playerID.endsWith('_'+league)||player?.playerID!==playerID||!teams.includes(player.teamID)||!markets.includes(market)||!['over','under'].includes(side)||o.periodID!==period||o.betTypeID!=='ou'||o.oddID!==`${market}-${playerID}-${period}-ou-${side}`||nativeOddID!==o.oddID||(o.statEntityID!==undefined&&o.statEntityID!==playerID)||['started','ended','cancelled','canceled'].some(k=>o[k]===true))continue;
  const entries=Object.entries(o.byBookmaker??{}),counts=new Map();
  for(const [id] of entries){const book=canonicalBookmaker(id);counts.set(book,(counts.get(book)||0)+1);}
  for(const [native,b] of entries){
   const book=canonicalBookmaker(native);
   if(!book||counts.get(book)!==1||(books.length&&!books.includes(book)))continue;
   const alternatives=includeAltLines&&Array.isArray(b?.altLines)?b.altLines:[];
   if(alternatives.length>MAX_ALTERNATES_PER_BOOK)diagnostics.alternateRowsTruncated+=alternatives.length-MAX_ALTERNATES_PER_BOOK;
   for(const [quote,lineType] of [[b,'MAIN'],...alternatives.slice(0,MAX_ALTERNATES_PER_BOOK).map(q=>[q,'ALTERNATE'])]){
    const line=number(quote?.overUnder);
    if(!quote||line===null||line<0||['periodID','statID','playerID','oddID','sideID'].some(k=>quote[k]!==undefined&&quote[k]!==({periodID:period,statID:market,playerID,oddID:o.oddID,sideID:side})[k]))continue;
    const key=JSON.stringify([playerID,market,period,lineType,line]),type=platformType(book),nativeOdds=number(quote.odds);
    if(!props.has(key))props.set(key,{playerID,playerName:player.name||playerID,statID:market,periodID:period,period,marketScope:period==='1h'?'FIRST_HALF':'FULL_GAME',lineType,identityStatus:'PROVIDER_ROSTER_MATCHED'});
    const prop=props.get(key);prop[side]??={books:{}};
    const observation={line,period,lineType,odds:type==='sportsbook'?nativeOdds:null,indicativeOdds:type==='sportsbook'?null:nativeOdds,available:quote.available===true,updatedAt:quote.lastUpdatedAt??null,platformType:type};
    const prior=prop[side].books[book];
    // Conflicting duplicate offers cannot be resolved by array order. Keep an
    // unavailable marker so a matching opposite cannot create a probability.
    if(prior&&JSON.stringify(prior)!==JSON.stringify(observation)){
     const stamps=[prior.updatedAt,observation.updatedAt].map(Date.parse).filter(Number.isFinite);
     prop[side].books[book]={...prior,available:false,quoteConflict:true,odds:null,updatedAt:stamps.length?new Date(Math.max(...stamps)).toISOString():null};
    }else prop[side].books[book]=observation;
   }
  }
 }
 if(!props.size)return null;
 const eventID=league==='NBA'?'sgo:'+e.eventID:e.eventID;
 return {eventID,provider:'SportsGameOdds',startsAt,matchup:{home:{id:e.teams.home.teamID,name:e.teams.home.names?.long??e.teams.home.names?.medium??null},away:{id:e.teams.away.teamID,name:e.teams.away.names?.long??e.teams.away.names?.medium??null}},players:[...props.values()].map(prop=>{
  const teamId=e.players[prop.playerID].teamID;
  const position=rosterPosition(e.players[prop.playerID],league);
  return {prop,explanationBinding:{contract:'sgo-event-roster-v1',eventID,playerID:prop.playerID,startsAt,teamId,opponentTeamId:teams.find(t=>t!==teamId),position,positionSource:position?'SportsGameOdds event roster':null}};
 })};
}

export async function researchPropsResponse({now=null,key=process.env.SPORTS_ODDS_API_KEY||process.env.Sports_Game_Odds_API||'',fetchPage=protectedSportsGameOddsFetch,requestedBooks=[],league='NBA',period='game',includeAltLines=false,markets:requestedMarkets,optimize=optimizeSportsGameOddsObjectLimit}={}){
 const clock=()=>now??Date.now();
 const books=bookmakerIds(requestedBooks),unsupported=books.filter(b=>platformType(b)==='unknown');
 if(!RESEARCH_PROP_MARKETS[league])return {status:400,body:{error:'UNSUPPORTED_RESEARCH_LEAGUE',productionEligible:false,productionWeight:0}};
 const empty={contract:league.toLowerCase()+'-multibook-research-v1',events:[],...(league==='NFL'?{candidates:[]}:{}),productionEligible:false,productionWeight:0};
 let scope;
 try{scope=researchScopeQuery({period,includeAltLines,markets:requestedMarkets},league);}catch(error){return {status:400,body:{...empty,error:'INVALID_RESEARCH_SCOPE',reason:error.message}};}
 const {markets}=scope;
 if(unsupported.length)return {status:400,body:{...empty,error:'UNSUPPORTED_RESEARCH_BOOK',unsupportedRequested:unsupported}};
 const unavailable=()=>({status:503,body:{...empty,status:'UNAVAILABLE',reason:league+'_RESEARCH_QUOTES_UNAVAILABLE',bookCoverage:{...bookCoverage({requestedBooks:books,now:clock()}),configured:books}}});
 if(!key)return unavailable();
 let objectPolicy;
 const requestedPageSize=scope.includeAltLines?8:PAGE_SIZE;
 try{objectPolicy=await optimize({apiKey:key,requestedLimit:requestedPageSize,defaultLimit:requestedPageSize,priority:'background',fanout:MAX_PAGES});}catch{return unavailable();}
 if(objectPolicy.blocked)return {status:429,body:{...empty,status:'UNAVAILABLE',reason:league+'_RESEARCH_OBJECT_QUOTA_EXHAUSTED',providerFailures:[{objectBudgetBlocked:true}]}};
 const pageSize=Math.max(1,Math.min(requestedPageSize,Math.floor(objectPolicy.effectiveLimit)||requestedPageSize));
 const bucket=Math.floor(clock()/3600000)*3600000;
 const params={leagueID:league,type:'match',oddIDs:markets.flatMap(m=>['over','under'].map(s=>`${m}-PLAYER_ID-${scope.period}-ou-${s}`)).join(','),...(books.length?{bookmakerID:books.join(',')}:{}),oddsAvailable:'true',finalized:'false',includeAltLines:String(scope.includeAltLines),startsAfter:new Date(bucket).toISOString(),startsBefore:new Date(bucket+researchWindowMs(league)).toISOString(),limit:String(pageSize)};
 const raw=new Map(),times=[],reasons=[],seenCursors=new Set();let cursor=null,pagesFetched=0,eventsComplete=false;
 for(let i=0;i<MAX_PAGES;i++){
  try{
   const result=await fetchPage({url:'https://api.sportsgameodds.com/v2/events?'+new URLSearchParams({...params,...(cursor?{cursor}:{})}),apiKey:key,consumer:league.toLowerCase()+'-research-quotes',priority:'background',freshMs:league==='NFL'?150000:60000,staleMs:300000,timeoutMs:8000,objectPolicy});
   const checkedAt=clock();
   if(result.payload?.success!==true||!Array.isArray(result.payload.data)||result.payload.data.length>pageSize||!Number.isFinite(result.fetchedAt)||result.fetchedAt>checkedAt||checkedAt-result.fetchedAt>300000)throw Error('Invalid provider response');
   pagesFetched++;times.push(result.fetchedAt);
   for(const e of result.payload.data)if(e?.eventID&&!raw.has(e.eventID))raw.set(e.eventID,e);
   const next=result.payload.nextCursor;
   if(next===null||next===undefined||next===''){eventsComplete=true;break;}
   if(typeof next!=='string'||next.length>2048||seenCursors.has(next)){reasons.push('INVALID_CURSOR');break;}
   seenCursors.add(next);cursor=next;if(i===MAX_PAGES-1)reasons.push('PAGE_LIMIT_REACHED');
  }catch{if(!pagesFetched)return unavailable();reasons.push('PAGE_UNAVAILABLE');break;}
 }
 const diagnostics={alternateRowsTruncated:0},evaluatedAt=clock(),generatedAt=new Date(Math.min(...times)).toISOString(),events=[...raw.values()].map(e=>normalizeEvent(e,evaluatedAt,books,league,scope,diagnostics)).filter(Boolean),quotes=[];
 for(const e of events)for(const p of e.players)for(const side of ['over','under'])for(const [book,price] of Object.entries(p.prop[side]?.books??{})){
  price.priceCheck=assessPropQuote({book,quote:price,opposite:p.prop[side==='over'?'under':'over']?.books?.[book],generatedAt,now:evaluatedAt});quotes.push({book,price});
 }
 const configured=bookmakerIds([...books,...PROP_BOOKS,...quotes.map(q=>q.book)]);
 const coverage=researchCoverage(books,quotes,evaluatedAt);
 // The browser derives the same checks from these original observations. Avoid
 // repeating long diagnostic paragraphs for every book/side in large slates.
 for(const {price} of quotes)delete price.priceCheck;
 if(diagnostics.alternateRowsTruncated)reasons.push('ALTERNATE_ROW_LIMIT_REACHED');
 const observedMarkets=new Set(events.flatMap(e=>e.players.map(p=>p.prop.statID)));
 const body={...empty,events,generatedAt,source:'SportsGameOdds',scope:league+' all-book research; '+(scope.period==='1h'?'first half':'full game')+'; '+(scope.includeAltLines?'main and alternate lines':'main lines only')+'; '+researchWindowMs(league)/3600000+'-hour window. Frozen validation collection unchanged.',partialCoverage:true,coverage:{pagesFetched,eventsComplete,reasons,returnedEvents:events.length,providerEvents:raw.size,bookmakers:books.length?books:'account-entitled bookmakers',...scope,marketsWithoutQuotes:markets.filter(m=>!observedMarkets.has(m)),alternateQuoteSides:quotes.filter(q=>q.price.lineType==='ALTERNATE').length,alternateRowsTruncated:diagnostics.alternateRowsTruncated},capabilities:{periods:['game','1h'],markets:RESEARCH_PROP_MARKETS[league],alternateLines:true,modelCoverage:'No new model probabilities; observed quotes only.'},bookCoverage:{...coverage,configured,scope:'Returned research lines only. The displayed list includes monitored platforms and observed books; missing lines do not establish missing entitlement. DFS and exchange execution terms remain separate.'}};
 return {status:200,body:boundResearchResponse(league==='NBA'?withNbaPropReadiness(body,evaluatedAt):body,{now:evaluatedAt})};
}
