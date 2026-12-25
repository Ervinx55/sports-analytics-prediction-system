import {fetchSharpApiOdds} from './sharpapi-provider.js';
import {canonicalBookmaker,platformType} from '../book-catalog.js';
import {providerPeriod} from '../period-evidence.js';
import {researchFreshness} from '../prop-price-checks.js';
import {RESEARCH_PROP_MARKETS} from '../research-scope.js';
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

// Keep backup quotes separate from the SGO roster and frozen validation feeds.
export async function sharpPropBackup({league,requestedBooks=[],period='game',includeAltLines=false,
 markets=RESEARCH_PROP_MARKETS[league],apiKey=process.env.SHARPAPI_KEY,read=fetchSharpApiOdds,now=null,health={}}){
 if(!apiKey||!Object.hasOwn(stats,league)||period!=='game'||includeAltLines||
    requestedBooks.length&&!requestedBooks.some(b=>platformType(b)==='sportsbook'))return null;
 health.stage="UPSTREAM";
 const batch=await read({league,apiKey,researchProps:true,market:Object.keys(stats[league]).join(','),live:'false',maxPages:4,
  freshMs:120000,staleMs:300000,timeoutMs:3500});
 const clock=now??Date.now();
 if(!Number.isFinite(batch?.fetchedAt)||!Array.isArray(batch.payload?.data))return null;
 const generatedAt=new Date(batch.fetchedAt).toISOString();
 health.stage='FILTERED';
 health.received=batch.payload.data.length;
 health.types=[...new Set(batch.payload.data.map(r=>r?.market_type).filter(t=>/^player_[a-z_]{2,42}$/.test(t)))].slice(0,15);
 health.supported=0;health.scoped=0;health.fresh=0;health.main=0;health.names=0;health.sides=0;health.books=0;health.lines=0;health.upcoming=0;
 const events=new Map(),conflicts=new Set();
 for(const r of batch.payload.data){
  const type=clean(r?.market_type).toLowerCase();
  const statID=stats[league][type];
  if(markets.includes(statID))health.supported++;
  if(r?.is_main_line===true)health.main++;
  if(researchFreshness(r?.timestamp,generatedAt,clock)==='CURRENT')health.fresh++;
  if(!markets.includes(statID)||clean(r.league).toUpperCase()!==league||
     clean(r.sport).toLowerCase()!==(league==='NBA'?'basketball':'football')||
     r.is_live!==false||r.is_main_line===false||r.is_suspended||r.available===false)continue;
  const ref=r.market_ref;
  if(providerPeriod(r.period,r.periodID,r.period_id,r.market_scope,ref?.period,ref?.period_id,ref?.periodID,ref?.market_scope,'game')!=='game'||
    /half|quarter|period|regulation|alternate|\b(?:[1-4]q|q[1-4]|[12]h|h[12])\b/i.test(ref?.label||''))continue;
  health.scoped++;
  const book=canonicalBookmaker(r.sportsbook),side=clean(r.selection_type).toLowerCase();
  const line=numeric(r.line),odds=numeric(r.odds_american),updatedAt=r.timestamp;
  const home=clean(r.home_team),away=clean(r.away_team),playerName=clean(r.player_name);
  const id=clean(String(r.event_id??'')),start=Date.parse(r.event_start_time);
  if(playerName)health.names++;
  if(['over','under'].includes(side))health.sides++;
  if(platformType(book)==='sportsbook')health.books++;
  if(Number.isFinite(line)&&Number.isSafeInteger(odds))health.lines++;
  if(start>clock&&start<clock+48*3600000)health.upcoming++;
  if(platformType(book)!=='sportsbook'||requestedBooks.length&&!requestedBooks.includes(book)||
     !['over','under'].includes(side)||!Number.isFinite(line)||line<0||!Number.isSafeInteger(odds)||Math.abs(odds)<100||
     !id||!playerName||!home||!away||home===away||!(start>clock&&start<clock+48*3600000)||
     researchFreshness(updatedAt,generatedAt,clock)!=='CURRENT')continue;
  const startsAt=new Date(start).toISOString(),eventID='sharpapi:'+id;
  if(!events.has(id))events.set(id,{eventID,startsAt,provider:'SharpAPI',matchup:{home:{name:home},away:{name:away}},props:new Map()});
  const e=events.get(id);
  if(e.startsAt!==startsAt||home!==e.matchup.home.name||away!==e.matchup.away.name){conflicts.add(id);continue;}
  const key=JSON.stringify([playerName,statID,line]);
  if(!e.props.has(key))e.props.set(key,{playerName,playerID:null,statID,identityStatus:'UNVERIFIED',
   period,lineType:'MAIN',over:{books:{}},under:{books:{}}});
  const quotes=e.props.get(key)[side].books;
  const quote={line,odds,updatedAt,available:true,period,lineType:'MAIN'};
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
 health.stage='NORMALIZATION';
 const body={contract:league.toLowerCase()+'-multibook-research-v1',events:rows,source:'SharpAPI',generatedAt,
  ...(league==='NFL'?{candidates:[]}:{}),productionEligible:false,productionWeight:0,partialCoverage:true,
  coverage:{period,markets,includeAltLines:false,eventsComplete:false,reasons:['PRIMARY_UNAVAILABLE','LIMITED_BACKUP_COVERAGE']},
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
 }
 return {...primary,body:{...primary.body,backupCoverage:health}};
}
