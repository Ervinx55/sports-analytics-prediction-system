// Research only: deterministic, frozen per-quote policies. No production gate,
// provider request, settlement update, or approval is performed in this module.
export const BUY_SHADOW_VERSION='nba-buy-shadow-v1';
export const BUY_SHADOW_POLICIES=Object.freeze({
 strict:Object.freeze({edge:.06,ev:.06}),
 ev4:Object.freeze({edge:.025,ev:.04}),
 ev3:Object.freeze({edge:.025,ev:.03}),
 ev2:Object.freeze({edge:.015,ev:.02}),
 weighted:Object.freeze({edge:.025,ev:.03})
});
const statTypes=['PTS','REB','AST','3PT'];
const validProbability=p=>Number.isFinite(p)&&p>=0&&p<=1;
const validPrice=o=>Number.isSafeInteger(o)&&Math.abs(o)>=100;
const implied=o=>o>0?100/(100+o):-o/(100-o);
const payout=o=>o>0?o/100:-100/o;
const stamp=x=>typeof x==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(x)?Date.parse(x):NaN;
const age=(x,now,max)=>Number.isFinite(stamp(x))&&stamp(x)<=now&&now-stamp(x)<=max;
const identity=f=>JSON.stringify([f.game,f.athlete,f.team,f.market,f.type,f.line,f.book,f.over,f.under,f.baseline,f.fair,f.v3,f.v3Side,f.start,f.espnTip]);
const tipOf=f=>Math.min(stamp(f.start),stamp(f.espnTip));
const holdStatuses=new Set(['OUT','DOUBTFUL','QUESTIONABLE','SOURCE_CONFLICT']);
const validForecast=f=>f&&typeof f.game==='string'&&f.game&&typeof f.athlete==='string'&&f.athlete&&
 typeof f.book==='string'&&f.book&&typeof f.team==='string'&&f.team&&
 statTypes.includes(f.market)&&['MAIN','ALTERNATE'].includes(f.type)&&
 Number.isFinite(f.line)&&f.line>0&&f.line%1===.5&&validPrice(f.over)&&validPrice(f.under)&&
 validProbability(f.baseline)&&validProbability(f.fair)&&
 Math.abs(f.fair-implied(f.over)/(implied(f.over)+implied(f.under)))<1e-6&&
 implied(f.over)+implied(f.under)>=.98&&implied(f.over)+implied(f.under)<=1.18&&Number.isFinite(tipOf(f));

function availabilityEvidence(e,now){
 const a=e?.availability, unknown={status:'UNKNOWN',reason:'AVAILABILITY_UNVERIFIED',sourceUrl:null};
 if(e?.contract!=='nba-prop-readiness-v1'||e.identityStatus!=='PROVIDER_ROSTER_MATCHED'||!age(e.evidenceCheckedAt,now,600000)||!a)return unknown;
 // The upstream readiness contract already verifies player/game/team identity.
 // Recheck the evidence clock and official report URL at the actual freeze time.
 const official=typeof a.sourceUrl==='string'&&/^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[\w.-]+\.pdf$/.test(a.sourceUrl)&&
 age(a.publishedAt,now,5400000)&&age(a.retrievedAt,now,600000)&&stamp(a.publishedAt)<=stamp(a.retrievedAt)&&stamp(a.retrievedAt)<=stamp(e.evidenceCheckedAt);
 if(a.status==='SOURCE_CONFLICT')return {...unknown,status:a.status,reason:a.reason??'SOURCE_CONFLICT'};
 if(!official)return {...unknown,reason:a.status==='STARTER_VERIFIED'?'STARTER_VERIFIED_NOT_EXPLICIT_AVAILABLE':'AVAILABILITY_UNVERIFIED'};
 return {status:a.status??'UNKNOWN',reason:a.reason??null,sourceUrl:a.sourceUrl,publishedAt:a.publishedAt,retrievedAt:a.retrievedAt,checkedAt:e.evidenceCheckedAt};
}
function choose(f,p,policy,hold){
 const base={probability:p,side:'PASS',edge:null,ev:null,odds:null,reason:hold?'AVAILABILITY_HOLD':'BELOW_VALUE_THRESHOLDS'};
 if(hold)return base;
 const options=[{side:'OVER',p,market:f.fair,odds:f.over},{side:'UNDER',p:1-p,market:1-f.fair,odds:f.under}].map(o=>({...o,edge:o.p-o.market,ev:o.p*(1+payout(o.odds))-1}));
 const choice=options.filter(o=>o.edge+1e-12>=policy.edge&&o.ev+1e-12>=policy.ev).sort((a,b)=>b.ev-a.ev)[0];
 return choice?{...base,side:choice.side,edge:choice.edge,ev:choice.ev,odds:choice.odds,reason:'SHADOW_VALUE_SIGNAL'}:base;
}
export function freezeBuyShadow(f,evidence,now){
 if(!validForecast(f)||!Number.isFinite(now)||now>=tipOf(f))return null;
 const availability=availabilityEvidence(evidence,now),weight=availability.status==='AVAILABLE'?1:.5;
 const hold=holdStatuses.has(availability.status);
 const reasons=[...(weight<1?['EXPLICIT_AVAILABILITY_UNVERIFIED']:[]),...(availability.reason==='STARTER_VERIFIED_NOT_EXPLICIT_AVAILABLE'||availability.status==='STARTER_VERIFIED'?['STARTER_VERIFIED_NOT_EXPLICIT_AVAILABLE']:[]),...(hold?['AVAILABILITY_HOLD']:[]),
  ...(Array.isArray(f.flags)?f.flags.filter(x=>typeof x==='string'):[])];
 const decisions=Object.fromEntries(Object.entries(BUY_SHADOW_POLICIES).map(([key,policy])=>[key,
  choose(f,key==='weighted'?f.fair+weight*(f.baseline-f.fair):f.baseline,policy,hold)]));
 return {version:BUY_SHADOW_VERSION,identity:identity(f),issuedAt:new Date(now).toISOString(),availability,weight,reasons,decisions,productionEligible:false,productionWeight:0};
}

function validFrozen(f,s,captured){
 if(s?.version!==BUY_SHADOW_VERSION||s.identity!==identity(f)||s.productionEligible!==false||s.productionWeight!==0||
    !age(s.issuedAt,captured,600000)||stamp(s.issuedAt)>=tipOf(f)||![.5,1].includes(s.weight)||!Array.isArray(s.reasons))return false;
 return Object.keys(BUY_SHADOW_POLICIES).every(k=>{
  const d=s.decisions?.[k];
  return d&&validProbability(d.probability)&&['OVER','UNDER','PASS'].includes(d.side)&&
   (d.side==='PASS'||(d.odds===(d.side==='OVER'?f.over:f.under)&&Number.isFinite(d.ev)&&Number.isFinite(d.edge)));
 });
}
const bucket=()=>({signals:0,pendingSignals:0,picks:0,wins:0,units:0,roi:null,drawdown:null,clv:null,clvN:0,profitByTip:new Map()});
function finish(b){
 let equity=0,peak=0,max=0;
 for(const [,profit] of [...b.profitByTip].sort((a,c)=>a[0]-c[0])){
  equity+=profit;peak=Math.max(peak,equity);max=Math.max(max,peak-equity);
 }
 const {profitByTip,...out}=b;
 return {...out,roi:b.picks?b.units/b.picks:null,drawdown:b.picks?max:null};
}
function result(rows){
 const variants={};
 for(const key of ['currentV3',...Object.keys(BUY_SHADOW_POLICIES)]){
  const total=bucket(),OVER=bucket(),UNDER=bucket();
  let n=0,squared=0,marketSquared=0,probSum=0,actualSum=0;
  const rejected={};
  for(const {f,s,grade,tip} of rows){
   const d=key==='currentV3'?
    (validProbability(f.v3)&&['OVER','UNDER','PASS'].includes(f.v3Side)?{probability:f.v3,side:f.v3Side,odds:f.v3Side==='OVER'?f.over:f.under,reason:'SAVED_V3_PASS'}:null):s.decisions[key];
   if(!d)continue;
   if(grade?.status==='FINAL'&&typeof grade.win==='boolean'){
    n++;squared+=(d.probability-Number(grade.win))**2;
    marketSquared+=(f.fair-Number(grade.win))**2;probSum+=d.probability;actualSum+=Number(grade.win);
   }
   if(d.side==='PASS'){rejected[d.reason]=(rejected[d.reason]??0)+1;continue;}
   if(grade?.status==='DNP')continue;
   for(const b of [total,d.side==='OVER'?OVER:UNDER]){
    b.signals++;
    if(!grade){b.pendingSignals++;continue;}
    if(grade.status!=='FINAL'||typeof grade.win!=='boolean')continue;
    b.picks++;const win=(d.side==='OVER')===grade.win,profit=win?payout(d.odds):-1;
    b.wins+=Number(win);b.units+=profit;b.profitByTip.set(tip,(b.profitByTip.get(tip)??0)+profit);
   }
  }
  variants[key]={...finish(total),OVER:finish(OVER),UNDER:finish(UNDER),n,brier:n?squared/n:null,
   marketBrier:n?marketSquared/n:null,calibrationGap:n?(probSum-actualSum)/n:null,rejected};
 }
 const reasons={},marketCounts={},availabilityCounts={};for(const {s,f} of rows){
  for(const reason of new Set(s.reasons))reasons[reason]=(reasons[reason]??0)+1;
  marketCounts[f.market]=(marketCounts[f.market]??0)+1;
  availabilityCounts[s.availability.status]=(availabilityCounts[s.availability.status]??0)+1;
 }
 return {captured:rows.length,pending:rows.filter(r=>!r.grade).length,graded:rows.filter(r=>r.grade?.status==='FINAL'&&typeof r.grade.win==='boolean').length,
  dnp:rows.filter(r=>r.grade?.status==='DNP').length,uniqueGames:new Set(rows.map(r=>r.f.game)).size,
  explicitAvailable:rows.filter(r=>r.s.availability.status==='AVAILABLE').length,marketCounts,availabilityCounts,reasons,variants};
}
export function buyShadowReport(rows){
 const accepted=[],seen=new Set();let invalid=0,duplicates=0;
 // Earliest immutable quote wins, independent of profit or result. Alternate
 // lines have separate keys and cohorts; never merge with main-line performance.
 const ordered=[...rows].sort((a,b)=>stamp(a.captured)-stamp(b.captured)||String(a.id??'').localeCompare(String(b.id??'')));
 for(const r of ordered){
  const f=r.forecast,captured=stamp(r.captured);
  if(!validForecast(f)||!Number.isFinite(captured)||captured>=tipOf(f)){invalid++;continue;}
  const key=JSON.stringify([f.game,f.athlete,f.market,f.type,f.type==='MAIN'?'first':f.line]);
  if(seen.has(key)){duplicates++;continue;}
  seen.add(key);
  const prospective=f.buyShadow!=null,s=prospective?f.buyShadow:freezeBuyShadow(f,null,captured);
  if(!s||!validFrozen(f,s,captured)){invalid++;continue;}
  accepted.push({f,s,grade:r.grade,tip:tipOf(f),cohort:prospective?'prospective':'replay'});
 }
 const groups=['prospective','replay'].flatMap(cohort=>['MAIN','ALTERNATE'].flatMap(type=>['all',...statTypes].map(market=>({
  cohort,type,market,...result(accepted.filter(r=>r.cohort===cohort&&r.f.type===type&&(market==='all'||r.f.market===market)))
 }))));
 return {version:BUY_SHADOW_VERSION,productionEligible:false,productionWeight:0,invalid,duplicates,groups,
  clvStatus:'UNAVAILABLE_NO_MATCHED_PROP_CLOSE',scope:'Stored paired prop forecasts only; not a count of all provider scans.'};
}
