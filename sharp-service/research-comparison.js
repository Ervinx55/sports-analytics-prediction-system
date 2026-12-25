import {providerPeriod} from './period-evidence.js';
import {platformType,canonicalBookmaker} from './book-catalog.js';
import {researchFreshness,assessPropQuote} from './prop-price-checks.js';
import {latestResearchObservations,researchQuoteKey} from './research-observations.js';
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v.trim())?Number(v):null;
const implied=o=>o>0?100/(o+100):-o/(-o+100);
const shapes={moneyline:{bet:'ml',sides:['home','away']},spread:{bet:'sp',sides:['home','away']},total:{bet:'ou',sides:['over','under']},threeWay:{bet:'ml3way',sides:['home','away','draw']}};
const validPrice=q=>q?.available===true&&typeof q.odds==='number'&&Number.isFinite(q.odds)&&Math.abs(q.odds)>=100;
export function assessGameQuote(row,now=Date.now()){
 const q=row.priceQuote,freshness=researchFreshness(q?.updatedAt,row.generatedAt,now),reasons=[];
 const result={platformType:platformType(row.book),freshness,marketProbability:null,breakEvenProbability:null,productionEligible:false,status:'NOT_COMPARABLE',reasons};
 if(result.platformType!=='sportsbook')reasons.push('Platform payout or execution terms are not verified sportsbook prices.');
 if(freshness!=='CURRENT')reasons.push('Quote or provider fetch time is stale, missing, invalid, or in the future.');
 if(!validPrice(q))reasons.push('Available American price is missing.');
 if(!['game','reg','1h'].includes(row.period))reasons.push('Provider market period is unverified; these quotes cannot enter an exact-market comparison.');
 const shape=shapes[row.marketType],pair=row.outcomeQuotes||[];
 if(!shape||pair.length!==shape.sides.length||!shape.sides.every(s=>pair.some(p=>p.side===s&&p.period===row.period&&(p.lineType||'MAIN')===(row.lineType||'MAIN')&&validPrice(p)&&researchFreshness(p.updatedAt,row.generatedAt,now)==='CURRENT')))reasons.push('Fresh same-book prices for every exact outcome, line scope and period are required.');
 if(row.marketType==='spread'&&(!pair.every(p=>number(p.line)!==null)||pair.reduce((sum,p)=>sum+p.line,0)!==0))reasons.push('Opposing spread lines must be exact negatives.');
 if(row.marketType==='total'&&(!pair.every(p=>number(p.line)!==null&&p.line>=0&&p.line===row.line)))reasons.push('Opposing total lines must match exactly.');
 // For refundable outcomes the two prices describe a conditional split only.
 if(!reasons.length && row.league==='NFL' && row.period==='game' &&
    (row.marketType==='moneyline' || (['spread','total'].includes(row.marketType)&&Number.isInteger(row.line)))){
  result.conditionalMarketProbability=implied(q.odds)/pair.reduce((sum,p)=>sum+implied(p.odds),0);
 }
 if(['spread','total'].includes(row.marketType)&&Number.isInteger(row.line))reasons.push('This integer line can push; an unconditional chance requires push modeling.');
 if(row.marketType==='moneyline'&&(row.period==='reg'||row.period==='1h'||row.league==='NFL'||row.sportID==='SOCCER'))reasons.push('A draw or tie can affect this two-way market; an unconditional chance requires settlement and push modeling.');
 if(reasons.length)return {...result,summary:reasons[0]};
 return {...result,status:'COMPARABLE',marketProbability:implied(q.odds)/pair.reduce((sum,p)=>sum+implied(p.odds),0),breakEvenProbability:implied(q.odds),summary:'Fresh complete same-book outcome prices for this exact line and period. Research only.'};
}
export function normalizeGameResearch(data,league,now=Date.now()){
 if(!data||data.error||!Array.isArray(data.events))throw Error('Game research unavailable.');
 const rows=[];
 for(const event of data.events){
  if(event?.league!==league||!event.eventID||!(Date.parse(event.startsAt)>now)||['started','live','completed','finalized','cancelled','canceled','ended'].some(k=>event.status?.[k]))continue;
  const home=event.matchup?.home,away=event.matchup?.away;
  const fallback=['SharpAPI','The Odds API'].includes(event.provider);
  if(!home?.name||!away?.name||home.name===away.name||(!fallback&&(!home.id||!away.id||home.id===away.id)))continue;
  const eventProvider=typeof event.provider==='string'&&event.provider.trim()?event.provider:null;
  const observation=data.providerObservations?.find(p=>p.league===league&&(!eventProvider||p.provider===eventProvider));
  for(const [marketType,shape] of Object.entries(shapes)){
   const market=event.markets?.[marketType];if(!market)continue;
   const parsed=new Map();
   for(const side of shape.sides){
    const raw=market[side],entity=side==='draw'||marketType==='total'?'all':side;
    if(!raw)continue;
    const prefix=`points-${entity}-`,suffix=`-${shape.bet}-${side}`,odd=raw?.oddID;
    let period;
    if(fallback&&odd==null)period='unverified';
    else {
     if(typeof odd!=='string'||!odd.startsWith(prefix)||!odd.endsWith(suffix))continue;
     period=odd.slice(prefix.length,-suffix.length);if(!['game','reg','1h'].includes(period))continue;
    }
    const books=new Map();
    const aliases=new Map();for(const native of Object.keys(raw.books??{})){const book=canonicalBookmaker(native);aliases.set(book,(aliases.get(book)||0)+1);}
    for(const [native,main] of Object.entries(raw.books??{})){
     const book=canonicalBookmaker(native);if(!book||!main)continue;
     const alternatives=['spread','total'].includes(marketType)&&Array.isArray(main.altLines)?main.altLines.slice(0,40):[];
     for(const [q,lineType] of [[main,'MAIN'],...alternatives.map(alt=>[alt,'ALTERNATE'])]){
      if(!q||typeof q!=='object'||Array.isArray(q))continue;
      const evidence=providerPeriod(market.period,market.periodID,raw.period,raw.periodID,main.period,main.periodID,q.period,q.periodID);
      const exact=period==='unverified'?(evidence||period):period;
      if((period!=='unverified'&&evidence&&evidence!==period)||
         (fallback&&odd==null&&exact==='1h'))continue;
      const line=['spread','total'].includes(marketType)?number(q.line):null,key=JSON.stringify([book,lineType,line]);
      if(lineType==='ALTERNATE'&&line===null)continue;
      if(books.has(key)){const prior=books.get(key);const stamps=[prior.updatedAt,q.updatedAt].map(Date.parse).filter(Number.isFinite);books.set(key,{...prior,available:false,odds:null,quoteConflict:true,updatedAt:stamps.length?new Date(Math.max(...stamps)).toISOString():null});continue;}
      const ambiguous=aliases.get(book)>1;
      books.set(key,{book,side,period:exact,lineType,line,odds:ambiguous?null:number(q.odds),available:ambiguous?false:q.available,updatedAt:q.updatedAt,...(ambiguous?{quoteConflict:true}:{})});
     }
    }
    // Preserve ambiguous aliases as unavailable observations so older snapshots cannot revive them.
    parsed.set(side,books);
   }
   for(const [side,books] of parsed)for(const q of books.values()){
    const book=q.book,type=platformType(book),outcomeQuotes=shape.sides.map(s=>parsed.get(s)?.get(JSON.stringify([book,q.lineType,marketType==='spread'&&s!==side?-q.line:q.line]))).filter(Boolean);
    const player=side==='home'?home.name:side==='away'?away.name:side==='draw'?'Draw':'Game total';
    const row={available:q.available===true,quoteConflict:q.quoteConflict===true,kind:'games',sport:league,sportID:event.sport,league,eventID:String(event.eventID),startsAt:event.startsAt,player,playerID:'',participant:side==='home'?home.id:side==='away'?away.id:side,away:away.name,home:home.name,marketType,period:q.period,lineType:q.lineType,outcomeStructure:shape.bet,side:side.toUpperCase(),line:q.line,book,platformType:type,odds:type==='sportsbook'?q.odds:null,indicativeOdds:type==='sportsbook'?null:q.odds,updatedAt:q.updatedAt,generatedAt:observation?.fetchedAt??null,provider:eventProvider??observation?.provider??data.source,priceQuote:q,outcomeQuotes,model:null,status:'QUOTE ONLY',reason:'Game quote comparison only. Use the cleared plays page for model decisions.',productionEligible:false};
    row.id=JSON.stringify(['games',league,row.provider||'',row.eventID,Date.parse(row.startsAt),marketType,row.period,row.lineType,row.side,row.line,book]);
    row.homeID=home.id;row.awayID=away.id;
    row.priceCheck=assessGameQuote(row,now);row.market=row.priceCheck.marketProbability;row.freshness=row.priceCheck.freshness;rows.push(row);
   }
  }
 }
 const latest=latestResearchObservations(rows,now),index=new Map(latest.map(row=>[researchQuoteKey(row),row]).filter(([key])=>key!==null));
 // Refresh every outcome from the latest snapshot, including withdrawn prices.
 // An old complete pair cannot outlive a newer unavailable side.
 return latest.map(row=>{
  const shape=shapes[row.marketType];
  const outcomes=shape.sides.map(side=>{
   const participant=side==='home'?row.homeID:side==='away'?row.awayID:side;
   const line=row.marketType==='spread'&&side!==row.side.toLowerCase()?-row.line:row.line;
   const match=index.get(researchQuoteKey({...row,side:side.toUpperCase(),participant,playerID:'',player:side==='home'?row.home:side==='away'?row.away:side==='draw'?'Draw':'Game total',line}));
   return match?.priceQuote?{...match.priceQuote,available:match.available===true&&!match.quoteConflict,side,period:match.period}:null;
  }).filter(Boolean);
  const updated={...row,outcomeQuotes:outcomes},priceCheck=assessGameQuote(updated,now);
  return {...updated,priceCheck,market:row.available===false||row.quoteConflict?null:priceCheck.marketProbability,freshness:priceCheck.freshness};
 });
}
const median=values=>{const a=[...values].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
// Counts are distinct sources, not statistically independent samples. No model or EV calculation.
export function compareResearchPrices(rows,now=Date.now()){
 const groups=new Map(),out=new Map(),sharp=new Set(['pinnacle','circa','bookmakereu']);
 for(const row of rows){
  const exact=researchQuoteKey(row);
  if(!exact){out.set(row?.id,{best:false,bestOdds:null,eligibleBooks:0,referenceProbability:null,referenceBooks:[],referenceKind:'broader',productionEligible:false});continue;}
  // Cross-book comparisons differ only by book. Reuse exact quote identity,
  // including provider namespace and scheduled start, to prevent combining
  // rescheduled events or identical provider IDs from different sources.
  const key=JSON.stringify(JSON.parse(exact).slice(0,-1));
  const group=groups.get(key)||[];group.push(row);groups.set(key,group);
 }
 for(const group of groups.values()){
  const eligible=new Map(),duplicates=new Set();
  for(const row of group){
   const check=row.kind==='games'?assessGameQuote(row,now):assessPropQuote({book:row.book,quote:row.priceQuote,opposite:row.oppositeQuote,generatedAt:row.generatedAt,now});
   if(check.status!=='COMPARABLE'||!(Date.parse(row.startsAt)>now))continue;
   const book=canonicalBookmaker(row.book);
   if(eligible.has(book)){const previous=eligible.get(book);if(previous.odds!==row.odds||previous.probability!==check.marketProbability)duplicates.add(book);continue;}
   eligible.set(book,{odds:row.odds,probability:check.marketProbability});
  }
  for(const book of duplicates)eligible.delete(book);
  const bestOdds=eligible.size?Math.max(...[...eligible.values()].map(q=>q.odds)):null;
  for(const row of group){
   const target=canonicalBookmaker(row.book),others=[...eligible].filter(([b])=>b!==target),sharpOthers=others.filter(([b])=>sharp.has(b));
   const reference=sharpOthers.length>=2?sharpOthers:others.length>=3?others:[];
   const isEligible=eligible.has(target);
   out.set(row.id,{best:isEligible&&eligible.size>=2&&row.odds===bestOdds,bestOdds,eligibleBooks:eligible.size,referenceProbability:isEligible&&reference.length?median(reference.map(([,q])=>q.probability)):null,referenceBooks:isEligible?reference.map(([b])=>b):[],referenceKind:sharpOthers.length>=2?'sharp':'broader',productionEligible:false});
  }
 }
 return out;
}
