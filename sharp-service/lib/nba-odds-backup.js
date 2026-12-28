import {getTheOddsApiUsageSnapshot} from './the-odds-api-provider.js';
import {platformType} from '../book-catalog.js';
import {RESEARCH_PROP_MARKETS} from '../research-scope.js';
import {withNbaPropReadiness} from './nba-prop-readiness.js';
import {boundResearchResponse} from './research-response-budget.js';

const markets = new Map([
  ['player_points','points'], ['player_rebounds','rebounds'],
  ['player_assists','assists'], ['player_threes','threePointersMade'],
  ['player_points_rebounds','points+rebounds'], ['player_points_assists','points+assists'],
  ['player_rebounds_assists','rebounds+assists'],
  ['player_points_rebounds_assists','points+rebounds+assists']
]);
const supported = [...markets.values()];
const ttl = 300_000;
const sport = 'basketball_nba';

function normalize(event, books, wanted, now) {
  if (!(Date.parse(event.commence_time)>now)) return null;
  const rows = new Map();
  for (const b of event.bookmakers ?? []) {
    const book = b.key==='williamhill_us' ? 'caesars' : b.key;
    if (typeof book!=='string' || !/^[a-z0-9_]+$/.test(book) ||
        platformType(book)!=='sportsbook' || (books.length && !books.includes(book))) continue;
    for (const m of b.markets ?? []) {
      const statID = markets.get(m.key);
      const age = now-Date.parse(m.last_update);
      if (!statID || !wanted.includes(statID) || !(age>=0 && age<ttl)) continue;
      for (const q of m.outcomes ?? []) {
        const name = typeof q.description==='string' && q.description.trim();
        if (!name || name.length>128 || !['Over','Under'].includes(q.name) ||
            !Number.isFinite(q.point) || q.point<0 || !Number.isSafeInteger(q.price) ||
            Math.abs(q.price)<100) continue;
        const key = JSON.stringify([name,statID,q.point]);
        const side = q.name.toLowerCase();
        if (!rows.has(key)) rows.set(key,{playerName:name,playerID:'odds:'+event.id+':'+name,
          identityStatus:'UNVERIFIED',statID,period:'game',periodID:'game',
          lineType:'MAIN',marketScope:'FULL_GAME'});
        const prop = rows.get(key);
        prop[side] ??= {books:{}};
        const quotes = prop[side].books;
        if (quotes[book]) {
          quotes[book]={...quotes[book],available:false,quoteConflict:true,odds:null};
        } else quotes[book]={line:q.point,odds:q.price,updatedAt:m.last_update,
          period:'game',lineType:'MAIN',platformType:'sportsbook',available:true};
      }
    }
  }
  const players = [...rows.values()].filter(p=>['over','under'].some(side=>
    Object.values(p[side]?.books??{}).some(q=>q.available))).map(prop=>({prop,context:null}));
  if (!players.length) return null;
  return {eventID:'odds:'+event.id,provider:'The Odds API',startsAt:event.commence_time,
    matchup:{home:{name:event.home_team},away:{name:event.away_team}},players};
}

// One fixed US market bundle per warm instance. Query filters only narrow cached rows.
// Quota headers reflect account usage, but separate instances can spend concurrently.
export function createNbaBackup({fetcher=fetch,apiKey,reserve,cap}={}) {
  let pending, cached, expires=0;
  async function collect(key, limit, floor) {
    const signal=AbortSignal.timeout(6500);
    async function read(path,params={}) {
      const url=new URL('https://api.the-odds-api.com/v4/sports/'+sport+'/events'+path);
      url.search=new URLSearchParams({...params,apiKey:key});
      const response=await fetcher(url,{signal,cache:'no-store',redirect:'error'});
      if (!response.ok) throw Error('Backup unavailable');
      const raw=response.headers.get('x-requests-remaining');
      const remaining=/^\d+$/.test(raw??'') && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
      return {data:await response.json(),remaining};
    }
    const listing=await read('');
    const now=Date.now();
    // Only extend the cooldown for a confirmed low balance. Never extend a price.
    if (listing.remaining!==null && listing.remaining<floor+markets.size) {
      const date=new Date(now);
      const reset=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);
      return {events:[],now,retryAt:Math.min(now+30*60_000,reset)};
    }
    const candidates=listing.data.filter(e=>e?.sport_key===sport &&
      typeof e.id==='string' && /^[A-Za-z0-9_-]{1,100}$/.test(e.id) &&
      typeof e.home_team==='string' && typeof e.away_team==='string' &&
      e.home_team && e.away_team && e.home_team!==e.away_team &&
      Date.parse(e.commence_time)>now && Date.parse(e.commence_time)<now+48*3600000)
      .sort((a,b)=>Date.parse(a.commence_time)-Date.parse(b.commence_time));
    const events=[];
    let balance=listing.remaining??0;
    for (const e of candidates.slice(0,limit)) {
      if (balance<floor+markets.size) break;
      try {
        const {data,remaining}=await read('/'+e.id+'/odds',{
          regions:'us',markets:[...markets.keys()].join(','),oddsFormat:'american'
        });
        balance=Math.min(balance-markets.size,remaining);
        if (data?.id===e.id && data.sport_key===sport && data.home_team===e.home_team &&
            data.away_team===e.away_team && Date.parse(data.commence_time)===Date.parse(e.commence_time)
            && Array.isArray(data.bookmakers)) events.push(data);
      } catch { break; }
    }
    return {events,now};
  }
  return async function backup({period='game',includeAltLines=false,
      requestedBooks=[],markets:wanted=RESEARCH_PROP_MARKETS.NBA}={}) {
    const key=apiKey??process.env.THE_ODDS_API_KEY;
    const settings=getTheOddsApiUsageSnapshot();
    const limit=Math.min(2,cap??settings.maxPropEvents);
    if (!key || !limit || period!=='game' || includeAltLines ||
        !wanted.some(m=>supported.includes(m)) ||
        (requestedBooks.length && !requestedBooks.some(b=>platformType(b)==='sportsbook'))) return null;
    if (Date.now()>=expires && !pending) {
      pending=collect(key,limit,reserve??settings.reserve).catch(()=>null).then(result=>{
        cached=result;
        expires=result?.retryAt??(Date.now()+ttl);
        pending=null;
      });
    }
    if (pending) await pending;
    const now=Date.now();
    if (!cached || now-cached.now>=ttl) return null;
    const events=cached.events.map(e=>normalize(e,requestedBooks,wanted,now)).filter(Boolean);
    if (!events.length) return null;
    const body={contract:'nba-multibook-research-v1',events,source:'The Odds API',
      generatedAt:new Date(cached.now).toISOString(),partialCoverage:true,
      scope:'Backup US full-game main lines only. Player identity unverified. Research only.',
      coverage:{period,includeAltLines:false,markets:wanted,eventsComplete:false,
        reasons:['PRIMARY_UNAVAILABLE','LIMITED_BACKUP_COVERAGE']},
      bookCoverage:{requested:requestedBooks},productionEligible:false,productionWeight:0};
    const bounded=boundResearchResponse(withNbaPropReadiness(body,now),{now});
    return bounded.events.length ? {status:200,body:bounded} : null;
  };
}
export const nbaBackup=createNbaBackup();
