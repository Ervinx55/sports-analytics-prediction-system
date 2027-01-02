import {canonicalBookmaker, platformType} from './book-catalog.js';
import {assessPropQuote} from './prop-price-checks.js';
import {TEAM_REGISTRY} from './team-registry.js';

export const teams = TEAM_REGISTRY.filter(t => t.sport === 'NBA');
export const markets = ['PTS','REB','AST','PRA','3PT'];
const teamName = code => teams.find(t => t.abbreviation === code)?.name;
const clean = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const price = s => /^[+-]?\d{3,5}$/.test(s) && Math.abs(+s) >= 100;
const stamp = s => /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s.slice(0,10)+'T00:00Z').toISOString().startsWith(s.slice(0,10));

export function parseLines(input, now=Date.now()) {
  if (input.length > 20000) throw Error('Import up to 20 KB at a time.');
  const lines = input.trim().split(/\r?\n/);
  if (lines.length > 50) throw Error('Import up to 50 lines at a time.');
  const seen = new Set();
  return lines.map((line,i) => {
    const fail = msg => { throw Error('Row '+(i+1)+' — '+msg); };
    const fields = line.split(line.includes('|')?'|':',').map(s=>s.trim());
    if (fields.length !== 10) fail('Expected 10 fields.');
    const [player,club,game,start,stat,value,provider,over,under,observed] = fields;
    const team=club.toUpperCase(), matchup=game.toUpperCase(), market=stat.toUpperCase();
    const sides=matchup.split('@'), book=canonicalBookmaker(provider);
    if (!/^[\p{L}][\p{L} .’'-]{1,79}$/u.test(player) || !clean(player)) fail('Use the full player name.');
    if (sides.length!==2 || !sides.every(teamName) || sides[0]===sides[1] || !sides.includes(team)) fail('Use team codes and AWAY@HOME.');
    if (!stamp(start) || !(Date.parse(start)>now) || Date.parse(start)>now+48*3600000 || Date.parse(start)%60000) fail('Enter tipoff within 48 hours, with a timezone.');
    if (!stamp(observed) || Date.parse(observed)>now || now-Date.parse(observed)>=300000) fail('Use prices observed within five minutes.');
    if (!markets.includes(market) || !/^\d{1,3}(\.[05])?$/.test(value) || +value<=0) fail('Check market and line.');
    if (platformType(book)!=='sportsbook' || !price(over) || !price(under)) fail('Use one sportsbook and both American prices.');
    const id=JSON.stringify([clean(player),team,matchup,Date.parse(start),market,+value,book]);
    if (seen.has(id)) fail('Duplicate player, market, line and book.');
    seen.add(id);
    return {id,player,team,matchup,opponent:sides.find(s=>s!==team),start,market,line:+value,book,
      over:+over,under:+under,observed,productionEligible:false};
  });
}

export function compare(row,now=Date.now()) {
  if (Date.parse(row.start)<=now || now-Date.parse(row.observed)>=300000) return null;
  const quote = odds => ({odds,line:row.line,updatedAt:row.observed,available:true});
  return assessPropQuote({book:row.book,quote:quote(row.over),opposite:quote(row.under),generatedAt:row.observed,now});
}

// User-entered fixture. Only report an exact team, game and player match.
function validReport(report,now) {
  const published=Date.parse(report?.publishedAt), retrieved=Date.parse(report?.retrievedAt);
  if (!(published<=retrieved && retrieved<=now && now-published<=5400000 && now-retrieved<=600000)
    || !/^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[\w.-]+\.pdf$/.test(report?.url)
    || !/^[a-f0-9]{64}$/.test(report.sha256) || !Array.isArray(report.rows) || report.rows.length>1000)
    return false;
  return true;
}

export function injury(row,report,now=Date.now()) {
  if(!validReport(report,now))return 'Unknown · missing or stale NBA report';
  return matchReportRows(row,report.rows);
}

// Historical replay supplies already time-filtered rows, never a live receipt.
function teamRows(row,entries){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',
    month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true})
    .formatToParts(new Date(row.start)).map(p=>[p.type,p.value]));
  const alias=s=>({NY:'NYK',GS:'GSW',SA:'SAS',NO:'NOP',WSH:'WAS',UTAH:'UTA',PHO:'PHX'}[s]??s);
  const rows=entries.filter(r=>r?.gameDate===parts.month+'/'+parts.day+'/'+parts.year &&
    String(r.matchup).split('@').map(alias).join('@')===row.matchup &&
    clean(r.team).replace('losangelesclippers','laclippers')===clean(teamName(row.team)) &&
    String(r.gameTime).replace(/\s/g,'')===parts.hour+':'+parts.minute+'(ET)');
  return rows;
}

// Use the same report receipt and game identity for every listed player,
// including long absences outside the recent box scores.
export function teamAbsences(row,report,now){
  if(!validReport(report,now))return null;
  const entries=teamRows(row,report.rows);
  if(!entries.length||entries.some(r=>r.submission!=='SUBMITTED'))return null;
  return entries.filter(r=>r.player&&r.status!=="Available").map(r=>{
    const name=String(r.player).split(",").reverse().map(x=>x.trim()).join(" ");
    const status=matchReportRows({...row,player:name},entries).split(" · ")[0];
    return {team:row.team,name,status,reason:String(r.reason||"").slice(0,180),portraitId:null};
  });
}

export function matchReportRows(row,entries){
  const rows=teamRows(row,entries);
  if (!rows.length) return 'Unknown · game or team missing';
  if (rows.some(r=>r.submission!=='SUBMITTED')) return 'Unknown · incomplete team report';
  const matches=rows.filter(r=>{
    const pair=String(r.player).split(',');
    return pair.length===2 && clean(pair[1]+pair[0])===clean(row.player);
  });
  if (!matches.length) return 'Not listed · participation unconfirmed';
  if (matches.length!==1 || !['Out','Doubtful','Questionable','Probable','Available'].includes(matches[0].status))
    return 'Unknown · ambiguous report';
  return matches[0].status+(matches[0].reason?' · '+String(matches[0].reason).slice(0,180):'');
}

export function reportCache(fetcher=fetch,clock=Date.now) {
  let pending,until=0,cached=null;
  return async () => {
    if (pending) return pending;
    if (clock()<until) return cached;
    pending=(async()=>{
      const response=await fetcher('/api/nbaavailability',{signal:AbortSignal.timeout(12000),cache:'no-store'});
      return response.ok ? response.json() : null;
    })().catch(()=>null).then(value=>{
      cached=value;
      until=clock()+(value?60000:15000);
      pending=null;
      return cached;
    });
    return pending;
  };
}
