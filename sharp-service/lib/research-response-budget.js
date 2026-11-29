import {bookCoverage} from './bookmakers.js';
import {assessPropQuote} from '../prop-price-checks.js';
import {canonicalBookmaker} from '../book-catalog.js';

// Below the hosting response ceiling, including UTF-8 JSON and enrichment.
// Research only: never use this to change a frozen validation collection.
export const RESEARCH_RESPONSE_MAX_BYTES=3_200_000;
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');
function bookEntries(books={}){
 const counts=new Map();for(const id of Object.keys(books)){const book=canonicalBookmaker(id);counts.set(book,(counts.get(book)||0)+1);}
 return Object.entries(books).map(([id,price])=>{const book=canonicalBookmaker(id);return {book,price,ambiguous:counts.get(book)>1};});
}
function pairQuotes(event,games){
 if(games)return Object.entries(event.markets??{}).flatMap(([market,sides])=>Object.values(sides??{}).flatMap(side=>bookEntries(side?.books).flatMap(({book,price,ambiguous})=>[price,...(price.altLines??[])].map(q=>({book,market,price:ambiguous||q.quoteConflict?{...q,available:false}:q})))));
 return (event.players??[]).flatMap(player=>['over','under'].flatMap(side=>bookEntries(player.prop?.[side]?.books).map(({book,price,ambiguous})=>({book,market:player.prop?.statID,price:ambiguous||price.quoteConflict?{...price,available:false}:price,opposite:player.prop?.[side==='over'?'under':'over']?.books?.[book]}))));
}

function returnedMetadata(body,events,previousCount,removed,maxBytes,now,games){
 const coverageKey=games?'researchCoverage':'coverage',prior=body[coverageKey]??{},quotes=events.flatMap(event=>pairQuotes(event,games));
 const markets=new Set(quotes.filter(q=>q.price.available===true).map(q=>q.market));
 const count=events.reduce((n,event)=>n+(games?Object.keys(event.markets??{}).length:(event.players??[]).length),0);
 const truncated=(prior.responseTruncatedMarketRecords??0)+removed;
 const coverage={...prior,responseLimitBytes:maxBytes,responseBytes:0,responseComplete:truncated===0,responseTruncatedMarketRecords:truncated,returnedMarketRecords:count,collectedMarketRecords:prior.collectedMarketRecords??previousCount,returnedEvents:events.length,
  reasons:[...new Set([...(prior.reasons??[]),...(truncated?['RESPONSE_SIZE_LIMIT_REACHED']:[])])],
  ...(Array.isArray(prior.markets)?{marketsWithoutQuotes:prior.markets.filter(market=>!markets.has(market))}:{}),
  alternateQuoteSides:quotes.filter(q=>q.price.lineType==='ALTERNATE'&&q.price.available===true).length};
 const counts=bookCoverage({requestedBooks:body.bookCoverage?.requested??[],quotes,now});
 if(!games)for(const row of counts.books){const lines=quotes.filter(q=>q.book===row.id&&q.price.available===true&&Number.isFinite(q.price.line));row.availableQuoteSides=lines.length;row.freshQuoteSides=lines.filter(q=>assessPropQuote({book:q.book,quote:q.price,opposite:q.opposite,generatedAt:body.generatedAt,now}).freshness==='CURRENT').length;row.comparablePriceSides=lines.filter(q=>assessPropQuote({book:q.book,quote:q.price,opposite:q.opposite,generatedAt:body.generatedAt,now}).status==='COMPARABLE').length;}
 const out={...body,events,[coverageKey]:coverage,bookCoverage:{...body.bookCoverage,...counts,configured:body.bookCoverage?.configured??counts.observed,scope:'Returned research quotes after response-size limits. Missing lines do not establish missing entitlement or clear a play.'},...(games?{eventCount:events.length}:{})};
 if(body.propReadiness){
  const reasonCounts={},availabilityCounts={},lineupCounts={};
  for(const event of events)for(const player of event.players??[]){const r=player.propReadiness;for(const reason of r?.reasons??[])reasonCounts[reason]=(reasonCounts[reason]??0)+1;for(const [counter,status] of [[availabilityCounts,r?.availability?.status],[lineupCounts,r?.lineup?.status]])if(status)counter[status]=(counter[status]??0)+1;}
  out.propReadiness={...body.propReadiness,evaluatedPlayerMarkets:count,eligiblePlayerMarkets:0,reasonCounts,availabilityCounts,lineupCounts};
 }
 // The byte count includes itself; repeat until the digit length is stable.
 for(let i=0;i<4;i++){const size=bytes(out);if(size===coverage.responseBytes)break;coverage.responseBytes=size;}
 return out;
}

export function boundResearchResponse(body,{maxBytes=RESEARCH_RESPONSE_MAX_BYTES,now=Date.now()}={}){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<4096)throw Error('Research response budget must be at least 4096 bytes.');
 if(!body||!Array.isArray(body.events))return body;
 const games=Boolean(body.researchCoverage),source=body.events;
 const count=source.reduce((n,event)=>n+(games?Object.keys(event.markets??{}).length:(event.players??[]).length),0);
 let result=returnedMetadata(body,source,count,0,maxBytes,now,games);
 if(bytes(result)<=maxBytes)return result;
 const queues=source.map(event=>games?Object.entries(event.markets??{}):(event.players??[]).map((player,index)=>({player,index})).sort((a,b)=>(a.player.prop?.lineType==='ALTERNATE'?1:0)-(b.player.prop?.lineType==='ALTERNATE'?1:0)||a.index-b.index).map(({player})=>player));
 const selected=source.map(event=>games?{...event,markets:{}}:{...event,players:[]});
 const overhead=selected.map(event=>bytes(event)+1),trace=[],positions=queues.map(()=>0);
 // Reserve room for recomputed counts and diagnostics; the final byte check
 // below is authoritative and can remove another whole market if necessary.
 let remaining=maxBytes-bytes({...body,events:[]})-Math.min(65536,Math.floor(maxBytes/4));
 for(let pending=true;pending;){pending=false;for(let i=0;i<queues.length;i++){
  if(positions[i]>=queues[i].length)continue;pending=true;const item=queues[i][positions[i]++];
  const empty=games?Object.keys(selected[i].markets).length===0:selected[i].players.length===0;
  const cost=bytes(item)+1+(empty?overhead[i]:0);
  if(cost>remaining)continue;
  if(games)selected[i].markets[item[0]]=item[1];else selected[i].players.push(item);
  remaining-=cost;trace.push({i,item});
 }}
 const retained=()=>selected.filter(event=>games?Object.keys(event.markets).length:event.players.length);
 for(;;){
  result=returnedMetadata(body,retained(),count,count-trace.length,maxBytes,now,games);
  if(bytes(result)<=maxBytes)return result;
  const last=trace.pop();
  if(!last){
   // Provider/event metadata should be compact, but never send an oversized
   // failure if an unexpected upstream field alone exceeds the budget.
   return {contract:body.contract,source:body.source,generatedAt:body.generatedAt??body.fetchedAt,events:[],...(games?{eventCount:0}:{candidates:[]}),productionEligible:false,productionWeight:0,status:'UNAVAILABLE',error:'RESEARCH_RESPONSE_METADATA_LIMIT',reason:'RESEARCH_RESPONSE_METADATA_LIMIT',
    [games?'researchCoverage':'coverage']:{responseComplete:false,responseLimitBytes:maxBytes,responseTruncatedMarketRecords:count+(body[games?'researchCoverage':'coverage']?.responseTruncatedMarketRecords??0),reasons:['RESPONSE_SIZE_LIMIT_REACHED']}};
  }
  if(games)delete selected[last.i].markets[last.item[0]];else selected[last.i].players.pop();
 }
}
