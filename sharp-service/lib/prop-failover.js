import {fetchSharpApiOdds,nbaPropCatalog} from './sharpapi-provider.js';
import {canonicalBookmaker,platformType} from '../book-catalog.js';
import {providerPeriod} from '../period-evidence.js';
import {researchFreshness} from '../prop-price-checks.js';
import {researchWindowMs,RESEARCH_PROP_MARKETS} from '../research-scope.js';
import {boundResearchResponse} from './research-response-budget.js';
import {withNbaPropReadiness} from './nba-prop-readiness.js';

const stats={
 NBA:{player_points:'points',player_rebounds:'rebounds',player_assists:'assists',
  player_made_threes:'threePointersMade',
  player_points_rebounds:'points+rebounds',player_points_assists:'points+assists',
  player_rebounds_assists:'rebounds+assists',player_points_rebounds_assists:'points+rebounds+assists'},
 NFL:{player_passing_yards:'passing_yards',player_passing_touchdowns:'passing_touchdowns',
  player_rushing_yards:'rushing_yards',player_receptions:'receiving_receptions',
  player_receiving_yards:'receiving_yards'}
};
const clean=v=>typeof v==='string'&&v.trim().length<=120?v.trim():'';
const numeric=v=>typeof v==='number'||typeof v==='string'&&/^[+-]?\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;

// Accept exact player combinations only. Never construct a price from component bets.
export function comboKey(value){
 const tokens=clean(value).toLowerCase().replace(/^player[ _]+/,'').split(/[ +_&-]+/)
  .filter(word=>word!=='and'&&word!=='plus').map(word=>({pts:'points',reb:'rebounds',rebs:'rebounds',ast:'assists',asts:'assists'})[word]||word);
 if(tokens.length===1&&tokens[0]==='pra')return 'player_points_rebounds_assists';
 const order=['points','rebounds','assists'];
 if(tokens.length<2||tokens.some(t=>!order.includes(t))||new Set(tokens).size!==tokens.length)return null;
 return 'player_'+order.filter(t=>tokens.includes(t)).join('_');
}

// Keep backup quotes separate from the SGO roster and frozen validation feeds.
export async function sharpPropBackup({league,requestedBooks=[],period='game',includeAltLines=false,
 markets=RESEARCH_PROP_MARKETS[league],apiKey=process.env.SHARPAPI_KEY,read=fetchSharpApiOdds,now=null,health={}}){
 if(!apiKey||!Object.hasOwn(stats,league)||period!=='game'||
    requestedBooks.length&&!requestedBooks.some(b=>platformType(b)==='sportsbook'))return null;
 health.stage="UPSTREAM";
 const options={league,apiKey,researchProps:true,market:Object.keys(stats[league]).join(','),live:'false',maxPages:league==='NBA'?6:7,
  freshMs:180000,staleMs:300000,timeoutMs:3500};
 const [main,extra]=await Promise.allSettled([read(options),includeAltLines?read({...options,alternates:true,maxPages:3}):null]);
 const secondary=extra.value;
 if(main.status==='rejected'&&!secondary?.payload?.data?.length)throw main.reason;
 const batch=main.value??{fetchedAt:secondary.fetchedAt,payload:{data:[]}};
 // Treat a capped cursor as incomplete. Give combo props their own bounded
 // request when the first pages were occupied by single-stat markets.
 const combo=Object.keys(stats.NBA).filter(k=>stats.NBA[k].includes('+')&&markets.includes(stats.NBA[k]));
 const missing=league==='NBA'&&(batch.payload?.pagination?.truncated||read===fetchSharpApiOdds)&&!batch.servedStale?
  combo.filter(k=>!batch.payload.data.some(r=>r?.market_type===k&&r.is_main_line===true)):[];
 let supplement=[];
 // Broaden only incomplete weekly slates. Preserve the original four-book
 // batch and never overwrite an existing price or resolve a conflict by order.
 const ids=new Set(batch.payload.data.map(r=>String(r?.event_id)));
 let expanded=false;
 if(league==='NFL'&&read===fetchSharpApiOdds&&!requestedBooks.length&&!includeAltLines&&
    ids.size<16&&!batch.servedStale&&!batch.payload.pagination?.truncated){
  try{
   const extra=await read({...options,allPropBooks:true,maxPages:9,timeoutMs:2200});
   const at=now??Date.now();
   if(!extra.servedStale&&extra.fetchedAt<=at&&at-extra.fetchedAt<180000){
    supplement=extra.payload.data.filter(r=>r?.is_main_line===true&&!ids.has(String(r.event_id)));
    expanded=true;
   }
  }catch{ /* Keep the usable primary batch on throttling. */ }
 }
 const comboCoverage=missing.length?{requested:missing.length,pricedIds:[],received:0}:null;
 if(missing.length){
  try{
   const catalog=read===fetchSharpApiOdds?await nbaPropCatalog(apiKey):[];
   // Public market identifiers only. Keep provider exceptions and raw rows private.
   comboCoverage.pricedIds=catalog.map(m=>m.id).filter(id=>missing.includes(comboKey(id))).slice(0,12);
   const aliases=new Map();
   for(const {id,name} of catalog){
    if(!/^[a-z0-9_+&-]{1,90}$/.test(id))continue;
    const key=comboKey(id)||(/^player[ _]/i.test(name)?comboKey(name):null);
    if(missing.includes(key))aliases.set(id,key);
   }
   for(const key of missing)if(![...aliases.values()].includes(key))aliases.set(key,key);
   const extra=await read({...options,market:[...aliases.keys()].slice(0,12).join(','),allPropBooks:true,maxPages:2,timeoutMs:1800});
   comboCoverage.received=extra.payload.data.length;
   comboCoverage.returnedTypes=[...new Set(extra.payload.data.map(r=>r?.market_type)
    .filter(id=>typeof id==='string'&&/^[a-z0-9_+& -]{1,90}$/i.test(id)))].slice(0,12);
   comboCoverage.truncated=Boolean(extra.payload.pagination?.truncated);
   const at=now??Date.now();
   if(!extra.servedStale&&Number.isFinite(extra.fetchedAt)&&extra.fetchedAt<=at&&at-extra.fetchedAt<300000)
    supplement=extra.payload.data.flatMap(r=>{
     if(r?.is_main_line!==true)return [];
     const key=aliases.get(r.market_type)||comboKey(r.market_type);
     return missing.includes(key)?[{...r,market_type:key}]:[];
    });
  }catch{comboCoverage.unavailable=true;}
 }
 const clock=now??Date.now();
 if(!Number.isFinite(batch?.fetchedAt)||!Array.isArray(batch.payload?.data))return null;
 const generatedAt=new Date(batch.fetchedAt).toISOString();
 health.stage='FILTERED';
 health.received=batch.payload.data.length;
 const events=new Map(),conflicts=new Set();
 const alternate=includeAltLines&&!secondary?.servedStale&&Number.isFinite(secondary?.fetchedAt)&&Array.isArray(secondary?.payload?.data)&&researchFreshness(new Date(secondary.fetchedAt).toISOString(),generatedAt,clock)==='CURRENT'?secondary.payload.data.filter(r=>r?.is_main_line===false&&r.is_alternate_line!==false):[];
 for(const r of [...batch.payload.data.filter(q=>q?.is_main_line===true),...supplement,...alternate]){
  const lineType=r.is_main_line?'MAIN':'ALTERNATE';
  const type=clean(r?.market_type).toLowerCase();
  const statID=stats[league][type];
  if(!r||!markets.includes(statID)||clean(r.league).toUpperCase()!==league||
     clean(r.sport).toLowerCase()!==(league==='NBA'?'basketball':'football')||
     r.is_live!==false||r.is_main_line&&r.is_alternate_line===true||r.is_suspended||r.available===false)continue;
  const ref=r.market_ref;
  if(providerPeriod(r.period,r.periodID,r.period_id,r.market_scope,ref?.period,ref?.period_id,ref?.periodID,ref?.market_scope,'game')!=='game'||
    (lineType==='MAIN'&&/alternate/i.test(ref?.label||''))||/half|quarter|period|regulation|\b(?:[1-4]q|q[1-4]|[12]h|h[12])\b/i.test(ref?.label||''))continue;
  const book=canonicalBookmaker(r.sportsbook),side=clean(r.selection_type).toLowerCase();
  const line=numeric(r.line),odds=numeric(r.odds_american),updatedAt=r.timestamp;
  const home=clean(r.home_team),away=clean(r.away_team),playerName=clean(r.player_name);
  const id=clean(String(r.event_id??'')),start=Date.parse(r.event_start_time);
  if(platformType(book)!=='sportsbook'||requestedBooks.length&&!requestedBooks.includes(book)||
     !['over','under'].includes(side)||!Number.isFinite(line)||line<0||!Number.isSafeInteger(odds)||Math.abs(odds)<100||
     !id||!playerName||!home||!away||home===away||!(start>clock&&start<clock+researchWindowMs(league))||
     researchFreshness(updatedAt,generatedAt,clock)!=='CURRENT')continue;
  const startsAt=new Date(start).toISOString(),eventID='sharpapi:'+id;
  if(!events.has(id))events.set(id,{eventID,startsAt,provider:'SharpAPI',matchup:{home:{name:home},away:{name:away}},props:new Map()});
  const e=events.get(id);
  if(e.startsAt!==startsAt||home!==e.matchup.home.name||away!==e.matchup.away.name){conflicts.add(id);continue;}
  const key=JSON.stringify([playerName,statID,line,lineType]);
  if(!e.props.has(key))e.props.set(key,{playerName,playerID:null,statID,identityStatus:'UNVERIFIED',
   period,lineType,over:{books:{}},under:{books:{}}});
  const quotes=e.props.get(key)[side].books;
  const quote={line,odds,updatedAt,available:true,period,lineType};
  if(quotes[book])Object.assign(quote,{available:false,odds:null,quoteConflict:true});
  quotes[book]=quote;
 }
 const rows=[];
 for(const [id,{props,...event}] of events){
  if(conflicts.has(id))continue;
  const players=[...props.values()].filter(p=>['over','under'].some(s=>Object.values(p[s].books).some(q=>q.available))).map(prop=>({prop}));
  if(players.length)rows.push({...event,players});
 }
 if(!rows.length)return null;
 rows.sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
 health.stage='NORMALIZATION';
 const body={contract:league.toLowerCase()+'-multibook-research-v1',events:rows,source:'SharpAPI',generatedAt,
  ...(league==='NFL'?{candidates:[]}:{}),productionEligible:false,productionWeight:0,partialCoverage:true,
  coverage:{...(league==='NFL'?{expanded}:{}),period,markets,includeAltLines,eventsComplete:false,...(comboCoverage?{comboCoverage}:{}),providerTruncated:Boolean(batch.payload.pagination?.truncated),reasons:['PRIMARY_UNAVAILABLE','LIMITED_BACKUP_COVERAGE']},
  bookCoverage:{requested:requestedBooks}};
 return {status:200,body:boundResearchResponse(league==='NBA'?withNbaPropReadiness(body,clock):body,{now:clock})};
}


export async function recoverPropQuotes(primary,options){
 const health={stage:'UNAVAILABLE'};
 try{
  const result=await sharpPropBackup({...options,health});
  if(result)return result;
 }catch(error){
  if([400,401,403,404,422,429,500,502,503,504].includes(error?.status))health.status=error.status;
  if(error?.status===429&&Number.isFinite(error.retryAfter)&&error.retryAfter>0)health.retryAfterSeconds=Math.ceil(error.retryAfter);
 }
 return {...primary,body:{...primary.body,backupCoverage:health}};
}
