import {attachRosterLabels} from '../lib/public-rosters.js';
import {addBackupHistory} from '../lib/backup-player-history.js';
import {recoverPropQuotes} from '../lib/prop-failover.js';
import {propSamples} from '../lib/nba-prop-samples.js';
import {nbaBackup} from '../lib/nba-odds-backup.js';
import {enrichQuoteExplanations,explanationSnapshot} from '../lib/nba-explanation-snapshot.js';
import {protectedSportsGameOddsFetch} from '../lib/provider-protection.js';
import {directSgoProps,NBA_PROP_PAGE_SIZE} from '../lib/nba-direct-props.js';
import {bookCoverage,bookmakerQuery} from '../lib/bookmakers.js';
import {researchPropsResponse,researchScopeQuery} from '../lib/nba-research-props.js';
import {withNbaPropReadiness} from '../lib/nba-prop-readiness.js';
import {nbaPlayerEvidenceService} from '../lib/nba-player-evidence.js';
import {boundResearchResponse} from '../lib/research-response-budget.js';
import {prizePicksDiagnosticHandler} from '../lib/prizepicks-diagnostic.js';
function propsBookCoverage(events,requestedBooks,now){
 const quotes=[];
 for(const event of events)for(const player of event.players??[])for(const side of ['over','under'])for(const [book,price] of Object.entries(player.prop?.[side]?.books??{}))quotes.push({book,price});
 const coverage=bookCoverage({requestedBooks,quotes,now});
 return {...coverage,configured:['draftkings'],unsupportedRequested:coverage.requested.filter(id=>id!=='draftkings'),scope:'Frozen NBA validation feed: DraftKings points/rebounds/assists only. Other requested books are not collected by this endpoint. Quote coverage does not authorize a play.'};
}
export async function propsResponse({now=null,key=process.env.SPORTS_ODDS_API_KEY||process.env.Sports_Game_Odds_API||'',fetchPage=protectedSportsGameOddsFetch,requestedBooks=[]}={}){
 const unavailable=()=>({status:503,body:{status:'UNAVAILABLE',reason:'NBA_QUOTE_PROVIDER_UNAVAILABLE',events:[],bookCoverage:propsBookCoverage([],requestedBooks,now??Date.now()),productionEligible:false,productionWeight:0}});
 if(!key)return unavailable();
 try{
  let cache;
  const body=await directSgoProps({clock:()=>new Date(now??Date.now()).toISOString(),page:async params=>{
   const bucket=Math.floor((now??Date.now())/3600000)*3600000;
   params={...params,startsAfter:new Date(bucket).toISOString(),startsBefore:new Date(bucket+48*3600000).toISOString()};
   const result=await fetchPage({url:'https://api.sportsgameodds.com/v2/events?'+new URLSearchParams(params),apiKey:key,consumer:'nba-prospective-quotes',priority:'critical',freshMs:60000,staleMs:600000,timeoutMs:8000});
   const checkedAt=now??Date.now();
   if(result.payload?.success!==true||!Array.isArray(result.payload.data)||result.payload.data.length>NBA_PROP_PAGE_SIZE||!Number.isFinite(result.fetchedAt)||result.fetchedAt>checkedAt||checkedAt-result.fetchedAt>600000)throw Error('Invalid or stale quote feed');
   cache={status:result.cacheStatus,fetchedAt:new Date(result.fetchedAt).toISOString()};
   return {events:result.payload.data,observedAt:cache.fetchedAt,nextCursor:result.payload.nextCursor??null};
  }});
  const evaluatedAt=now??Date.now();
  return {status:200,body:withNbaPropReadiness({...body,bookCoverage:propsBookCoverage(body.events,requestedBooks,evaluatedAt),source:'SportsGameOdds',scope:'NBA DraftKings points/rebounds/assists; up to 32 events within 48 hours; pagination coverage reported',cache:{...cache,fetchedAt:body.generatedAt},productionEligible:false,productionWeight:0},evaluatedAt)};
 }catch{return unavailable();}
}
// A backup stays a partial research contract. Never relabel it as a validation feed.
export async function quoteFallback(result,options,loadBackup=nbaBackup,recover=recoverPropQuotes){
 let backup;
 try{backup=await loadBackup(options);}catch{}
 backup??=await recover(result,{...options,league:'NBA'});
 if(backup.status!==200)return backup;
 if(!backup.body?.events?.length)return result;
 return {...backup,body:{...backup.body,partialCoverage:true,productionEligible:false,productionWeight:0}};
}
export async function nbaResearchResponse({loadBackup=nbaBackup,loadQuotes=researchPropsResponse,loadExplanation=explanationSnapshot,loadPlayerEvidence=body=>nbaPlayerEvidenceService.get(body),...options}={}){
 // Start both reads together and handle context failure immediately, including
 // when quote collection fails before the historical read finishes.
 const explanation=Promise.resolve().then(()=>loadExplanation()).catch(()=>null);
 const result=await loadQuotes(options);
 if(result.status===503 && result.body?.reason==="NBA_RESEARCH_QUOTES_UNAVAILABLE"){
  const backup=await quoteFallback(result,options,loadBackup);
  try{return await addBackupHistory(backup);}catch{return backup;}
 }
 if(result.status!==200)return result;
 const evidence=Promise.resolve().then(()=>loadPlayerEvidence(result.body)).catch(()=>null);
 const [enriched,snapshot]=await Promise.all([enrichQuoteExplanations(result.body,explanation),evidence]);
 const evaluatedAt=options.now??Date.now();
 const sample=propSamples(await explanation,evaluatedAt);
 for(const event of enriched.events)for(const player of event.players){
  const sampleData=sample(event,player,true);
  if(sampleData){player.playerSample=sampleData.values;player.workloadSample=sampleData;}
 }
 return {...result,body:boundResearchResponse(withNbaPropReadiness(enriched,evaluatedAt,snapshot),{now:evaluatedAt})};
}
export default async function handler(req,res){
 if(req.query?.view==='prizepicks')return prizePicksDiagnosticHandler(req,res);
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'GET required'});}
 if(req.query?.view==='nba-capture'){
  const {scheduled}=await import('../lib/nba-pair-tracker.js');
  return scheduled(req,res,()=>nbaResearchResponse({requestedBooks:[],period:'game',includeAltLines:false,markets:['points','rebounds','assists','threePointersMade']}));
 }
 if(req.query?.view==='nba-grade'){
  const {scheduled}=await import('../lib/nba-pair-tracker.js');
  return scheduled(req,res);
 }
 if(req.query?.view==='nba-comparison'){
  const {comparison}=await import('../lib/nba-pair-tracker.js');
  return comparison(req,res);
 }
 if(req.query?.view==='research'){
  let scope;try{scope=researchScopeQuery(req.query,'NBA');}catch(error){res.setHeader('Cache-Control','no-store');return res.status(400).json({error:'INVALID_RESEARCH_SCOPE',reason:error.message});}
  const {status,body}=await nbaResearchResponse({requestedBooks:bookmakerQuery(req.query?.books),...scope});
  if(status===200&&body.events?.length)await attachRosterLabels(body.events,'NBA');
  if(status===200&&body.events?.length&&process.env.VERCEL){
   try{
    const {waitUntil}=await import('@vercel/functions');
    waitUntil(import('../lib/nba-pair-tracker.js').then(m=>m.capture(body)).catch(()=>console.warn('NBA research capture unavailable')));
   }catch{console.warn('NBA research background unavailable');}
  }
  if(status===200&&body.source==='SharpAPI'&&body.events.length)res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=45, must-revalidate');
  res.setHeader('Cache-Control','no-store');
  return res.status(status).json(body);
 }
 const explanation=explanationSnapshot();
 const requestedBooks=bookmakerQuery(req.query?.books);
 const primary=await propsResponse({requestedBooks});
 const {status,body}=primary;
 if(status===503&&body.reason==='NBA_QUOTE_PROVIDER_UNAVAILABLE'&&!req.query?.view){
  const recovered=await quoteFallback(primary,{requestedBooks,period:'game',includeAltLines:false,markets:['points','rebounds','assists']});
  res.setHeader('Cache-Control','no-store');
  return res.status(recovered.status).json(recovered.body);
 }
 let enriched=body;
 if(status===200){
  const [historical,snapshot]=await Promise.all([enrichQuoteExplanations(body,explanation),nbaPlayerEvidenceService.get(body).catch(()=>null)]);
  enriched=withNbaPropReadiness(historical,Date.now(),snapshot);
 }
 // The shared services cache source reads. Do not extend a player's pregame
 // report or lineup receipt through a separate response cache at its deadline.
 res.setHeader('Cache-Control','no-store');return res.status(status).json(enriched);
}


