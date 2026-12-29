import {nflForecastRequest} from './nfl-forecast-request.js';
import {normalizeResearch} from './research-data.js';
import {normalizeGameResearch} from './research-comparison.js';
import {researchFreshness} from './prop-price-checks.js';
import {providerLeague} from './league-codes.js';
import {attachCfbForecasts} from './cfb-research.js';
import {researchWindowMs,researchScopeQuery,researchPeriodLabel,researchMarketLabel} from './research-scope.js';
export function createResearchLoader({fetchImpl=fetch,onChange=()=>{},now=Date.now}={}){
 let busy=false,loadedOptions={},nextRead=Infinity,failures=0;
 let state={sport:'NBA',kind:'props',status:'idle',rows:[],message:''},sequence=0,controller;
 return {get busy(){return busy;},get state(){return state;},
 async refreshDue(){
  if(busy||now()<nextRead)return;
  return this.load(state.sport,state.kind,loadedOptions,true);
 },
 async load(sport,kind='props',options={},background=false){
  sport=providerLeague(sport);
  if(!['props','games'].includes(kind)||(kind==='props'?!['NBA','NFL'].includes(sport):!(/^[A-Z0-9][A-Z0-9_-]{0,39}$/).test(sport)))throw Error('Unsupported sport or view');
  const scope=researchScopeQuery(options,sport,kind);
  const current=++sequence;controller?.abort();const request=new AbortController();controller=request;
  busy=true;nextRead=Infinity;loadedOptions=options;
  const prior=background&&state.status==='ready'?state:null;
  if(!background)failures=0;
  if(!prior){
   state={sport,kind,scope,status:'loading',rows:[],message:'Loading current research…'};onChange(state);
  }
  const timer=setTimeout(()=>request.abort(),sport==='NFL'?65000:45000);
  const get=async(url,signal=request.signal)=>{
   let response=await fetchImpl(url,{signal,cache:'no-store'});
   // One recovery read for a failed function invocation. Never retry rate
   // limits, quota errors, structured responses or delayed retries here.
   if(sport==='NFL'&&kind==='props'&&url.startsWith('/api/nflprops?view=research')&&
      [500,502,504].includes(response.status)&&!response.headers?.get('retry-after')&&
      response.headers?.get('content-type')?.startsWith('text/plain')&&!signal.aborted){
    response=await fetchImpl(url,{signal,cache:'no-store'});
   }
   return {response,data:await response.json()};
  };
  let estimateController,estimateTimer,abortEstimate,retryMs=0;
  try{
   const bucket=Math.floor(now()/3600000)*3600000;
   const gameParams=new URLSearchParams({view:'research',leagues:sport,limit:sport==='NCAAF'?'100':'16',startsAfter:new Date(bucket).toISOString(),startsBefore:new Date(bucket+researchWindowMs(sport)).toISOString()});
   const propParams=new URLSearchParams({view:'research'});
   for(const params of [gameParams,propParams]){
    if(scope.period!=='game')params.set('period',scope.period);
    if(scope.includeAltLines)params.set('includeAltLines','true');
    if(options.markets!==undefined)params.set('markets',scope.markets.join(','));
   }
   const quoteRequest=get(kind==='games'?'/api/board?'+gameParams:`/api/${sport==='NBA'?'nba':'nfl'}props?`+propParams);
   let modelRequest=Promise.resolve(null);
   const cfb=kind==='games'&&sport==='NCAAF'&&scope.period==='game';let cfbPayload=null;
   const nflEstimates=kind==='props'&&sport==='NFL'&&scope.period==='game'&&!scope.includeAltLines;
   const nflGames=kind==='games'&&sport==='NFL'&&scope.period==='game';
   let nflSnapshot=nflGames?{loading:true}:null;
   if(nflEstimates||cfb||nflGames){
    estimateController=new AbortController();abortEstimate=()=>estimateController.abort();request.signal.addEventListener('abort',abortEstimate,{once:true});
    estimateTimer=setTimeout(abortEstimate,cfb?8000:61000);
    if(!nflEstimates)modelRequest=(nflGames&&fetchImpl===globalThis.fetch?
     nflForecastRequest():get(nflGames?'/api/nflmodel':'/api/dashboard?cfb=1',estimateController.signal)).catch(()=>null);
   }
   const quoteResult=await quoteRequest;
   if(current!==sequence)return;
   const {response,data}=quoteResult;
   if(sport==='NFL'){
    const failures=[...(Array.isArray(data?.providerFailures)?data.providerFailures:[]),data?.backupCoverage];
    for(const f of failures)if(f?.status===429&&Number.isFinite(f.retryAfterSeconds))retryMs=Math.max(retryMs,f.retryAfterSeconds*1000);
   }
   if(!response.ok&&response.status===429&&Array.isArray(data?.providerFailures)&&data.providerFailures.some(f=>f?.objectBudgetBlocked===true)){
    state={sport,kind,scope,status:'error',rows:[],quota:true,message:'Provider quota is exhausted. Live quotes are unavailable until quota resets or another configured provider supplies data. Repeated refreshes will not restore the exhausted quota.'};return;
   }
   if(response.status===503||sport==='NFL'&&response.status===429){
    state={sport,kind,scope,status:'error',rows:[],limited:response.status===429||data?.backupCoverage?.status===429,message:sport+(kind==='props'?' player prop':' game')+' quotes are temporarily unavailable. Model comparisons require current prices. Please retry later.'};return;
   }
   if(!response.ok||request.signal.aborted)throw Error('Unavailable');
   if(kind==='games'&&data.emptySchedule===true&&(sport==='MLB'&&data.source==='MLB schedule'||['MLS','WNBA'].includes(sport)&&data.source==='ESPN schedule'&&data.league===sport)&&data.events?.length===0){
    state={sport,kind,scope,status:'ready',rows:[],emptySchedule:true,generatedAt:data.fetchedAt,message:sport+' schedule checked. '};
    return;
   }
   const identity=data.sourceHealth?.playerIdentity,count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
   let message=identity?count(identity.matched)+' roster-matched market records; '+count(identity.excluded)+' withheld for roster mismatch or ambiguity; '+count(identity.unverified)+' unverified. ':'';
   if(data.partialCoverage)message+=data.source+' backup · Limited full-game prices. Player identity and availability unverified. ';
   const coverage=data.coverage||data.researchCoverage;
   if(scope.period!=='game'||scope.includeAltLines)message+=researchPeriodLabel(scope.period)+' · '+(scope.includeAltLines?'main and alternate quotes':'main quotes')+'. This scope has no new validated model attached. ';
   if(coverage?.marketsWithoutQuotes?.length)message+='No quotes returned for '+coverage.marketsWithoutQuotes.map(researchMarketLabel).join(', ')+'. ';
   if(coverage?.alternateRowsTruncated)message+='Some alternate lines were omitted by the response limit. ';
   if(coverage?.responseTruncatedMarketRecords)message+=coverage.responseTruncatedMarketRecords+' whole markets were omitted to keep the response within its size limit. Choose one market to narrow the refresh. ';
   if(coverage?.eventsComplete===false||data.providerObservations?.some(p=>p.eventsComplete===false))message+='Partial provider coverage: some games could not be collected in this bounded refresh. ';
   if(kind==='games'&&data.unavailableLeagues?.some(p=>p.league===sport)){
    const limited=data.providerFailures?.some(p=>p.league===sport&&p.status===429);
    state={sport,kind,scope,status:'error',rows:[],limited,message:limited?
     sport+' game prices are temporarily rate limited. Wait for provider capacity before refreshing.':
     sport+' game prices are unavailable from the configured feeds. Please retry later.'};return;
   }
   const ready=message=>{
    let rows=kind==='games'?normalizeGameResearch(data,sport,now()):normalizeResearch(data,sport,now());
    if(cfb)rows=attachCfbForecasts(rows,cfbPayload,now());
    const bookCoverage=kind==='games'?{...data.bookCoverage,configured:[...new Set(rows.map(r=>r.book))].sort()}:data.bookCoverage??null;
    state={sport,kind,scope,status:'ready',rows,nflSnapshot,generatedAt:data.generatedAt||data.fetchedAt,provider:data.oddsProvider||data.source,bookCoverage,coverage:data.coverage||data.researchCoverage||null,message,cfbSummary:cfbPayload?{forecastPayload:cfbPayload,evaluation:cfbPayload.evaluation,coverage:cfbPayload.coverage,prospective:cfbPayload.prospective}:null};
   };
   if(nflGames){
    ready(message);
    onChange(state);
    const result=await modelRequest;
    if(current!==sequence)return;
    nflSnapshot=result?.response.ok?result.data:null;
   }
   if(nflEstimates&&data.source==='SharpAPI'&&data.partialCoverage&&data.sameBatchEstimates===true){
    const usable=Array.isArray(data.candidates)&&researchFreshness(data.generatedAt,data.generatedAt,now())==='CURRENT';
    data.candidates=usable?data.candidates.filter(c=>c?.productionEligible===false&&c.productionWeight===0):[];
    message+=data.candidates.length?'NFL research estimates use the displayed quote batch without spread or total adjustments. ':'Estimates unavailable for this batch. ';
   }else if(nflEstimates){
    modelRequest=get('/api/nflprops?view=estimates',estimateController.signal).catch(()=>null);
    data.candidates=[];
    if(!prior){ready(message+'Quotes loaded. Frozen NFL estimates are loading… ');onChange(state);}
    let modelResult=await modelRequest;
    // A transient gateway error should not discard a successful quote load.
    if(current===sequence&&data.partialCoverage&&data.source==='SharpAPI'&&
       !estimateController.signal.aborted&&(!modelResult||[502,504].includes(modelResult.response.status))){
     modelResult=await get('/api/nflprops?view=estimates',estimateController.signal).catch(()=>null);
    }
    if(current!==sequence)return;
    const model=modelResult?.data;
    const usable=modelResult?.response.ok&&Array.isArray(model?.candidates)&&model.oddsProvider===data.source&&researchFreshness(model.generatedAt,model.generatedAt,now())==='CURRENT';
    data.candidates=usable?model.candidates:[];
    if(usable&&model.workloads)data.candidates=data.candidates.map(c=>({...c,
     workloadSample:model.workloads[JSON.stringify([c.eventID,c.startsAt,c.playerName,c.statID])]}));
    if(!usable)message+='Frozen model estimates are unavailable; current quotes can still be researched. ';
   }
   if(cfb){
    ready(message+'Quotes loaded. CFB winner estimates are loading…');onChange(state);
    const result=await modelRequest;if(current!==sequence)return;
    if(result?.response.ok&&result.data?.contract==='cfb-research-v1')cfbPayload=result.data;
    if(!cfbPayload||cfbPayload.status!=='RESEARCH_NOT_CLEARED')message+='CFB winner estimates are unavailable or stale; book comparisons remain available. ';
    else message+='Independent CFB winner estimates are research only, not cleared plays. Historical holdout: '+(cfbPayload.evaluation?.holdout?.n??0)+' games. ';
   }
   ready(message);
   if(nflEstimates&&data.events?.length&&!data.candidates?.length)state.missingBatch=true;
  }catch{if(current!==sequence)return;state={sport,kind,scope,status:'error',rows:[],message:'Research unavailable. The provider request failed or timed out. Refresh to retry.'};}
  finally{clearTimeout(timer);clearTimeout(estimateTimer);if(abortEstimate)request.signal.removeEventListener('abort',abortEstimate);estimateController?.abort();if(current===sequence){
    busy=false;
    if(!state.emptySchedule){
     const failed=state.status==='error'||state.missingBatch;
     failures=failed?failures+1:0;
     const backoff=2**(failures-1);
     const retry=state.quota?1800000:kind==='games'?Math.min(1800000,300000*backoff):
      state.limited?300000:Math.min(240000,60000*backoff);
     const age=now()-Date.parse(state.generatedAt);
     const delay=failed?retry:Math.max(60000,210000-(Number.isFinite(age)?Math.max(0,age):0));
     nextRead=now()+Math.max(delay,failed?retryMs:0);
     if(prior&&state.status==='error')state={...prior,message:'Update unavailable. Only current prices are comparable.'};
     if(failed)state.message=state.message.replace(/(Please retry later\.|Refresh to retry\.)/g,'')+' Automatic retry scheduled.';
    }
    onChange(state);
   }}

 }};
}
