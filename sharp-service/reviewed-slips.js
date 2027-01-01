// Published manual drafts are separate from model-cleared parlays and wagers.
import {bookLabel} from './book-catalog.js';
import {formatCentralTime} from './ui-format.js';
import {reviewedDay} from './reviewed-picks-contract.js';
import {appendMatchupEvidence,availableMeetings} from './matchup-evidence.js';

const CONTRACT='edge-reviewed-slips-v1',QUOTE_AGE_MS=5*60*1000;
const sports=new Set(['NBA','NFL','NHL','MLB','CFB','NCAAF']);
const teamMarkets=new Set(['moneyline','spread','total']);
const propMarkets=new Set(['points','rebounds','assists','threes','points_assists','points_rebounds','rebounds_assists','points_rebounds_assists','pra','rushing_yards','receiving_yards','passing_yards','receptions','passing_attempts','rushing_attempts']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max=160)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const stamp=value=>typeof value==='string'&&reviewedDay(value)!==null?Date.parse(value):NaN;
const validOdds=value=>Number.isInteger(value)&&Math.abs(value)>=100&&Math.abs(value)<=100000;
const odds=value=>(value>0?'+':'')+value;
const safeUrl=value=>{try{const url=new URL(value);return text(value,1500)&&url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}};
const marketLabel=value=>String(value).replaceAll('_',' + ').replaceAll(' + yards',' yards').replaceAll(' + attempts',' attempts');

/** Validate an explicitly public snapshot, never private journal context. */
export function validateReviewedSlips(body,now=Date.now()){
 if(!object(body)||JSON.stringify(body).length>131072||body.contract!==CONTRACT||!/^\d{4}-\d{2}-\d{2}$/.test(body.date)||!Number.isFinite(stamp(body.publishedAt))||stamp(body.publishedAt)>now||reviewedDay(body.publishedAt)!==body.date||!Array.isArray(body.slips)||body.slips.length>12)throw Error('Invalid published draft snapshot');
 const ids=new Set();
 for(const slip of body.slips){
  if(!object(slip)||!text(slip.id,100)||ids.has(slip.id)||!text(slip.title,120)||slip.status!=='DRAFT'||!['draftkings','fanduel','prizepicks'].includes(slip.book)||!['sportsbook','dfs'].includes(slip.platformType)||(slip.book==='prizepicks')!==(slip.platformType==='dfs')||!Number.isFinite(stamp(slip.reviewedAt))||stamp(slip.reviewedAt)>stamp(body.publishedAt)||!text(slip.note,1200)||!Array.isArray(slip.legs)||slip.legs.length<2||slip.legs.length>8||!Array.isArray(slip.sources)||slip.sources.length>16)throw Error('Invalid published draft');
  ids.add(slip.id);
  const selections=new Set();
  for(const leg of slip.legs){
   if(!object(leg)||!sports.has(leg.sport)||!text(leg.eventID)||!Number.isFinite(stamp(leg.startsAt))||reviewedDay(leg.startsAt)!==body.date||stamp(leg.startsAt)<=stamp(slip.reviewedAt)||leg.marketScope!=='FULL_GAME'||leg.book!==slip.book||!text(leg.away)||!text(leg.home)||leg.away===leg.home||!Number.isFinite(stamp(leg.quoteUpdatedAt))||stamp(leg.quoteUpdatedAt)>stamp(body.publishedAt)||!text(leg.reviewNote,1000)||(leg.priceLimit!=null&&!validOdds(leg.priceLimit))||(leg.journalId!=null&&!/^[1-9]\d{0,19}$/.test(String(leg.journalId))))throw Error('Invalid draft leg identity');
   if(slip.platformType==='sportsbook'?!validOdds(leg.odds):leg.odds!==null)throw Error('Invalid draft price');
   const isGame=teamMarkets.has(leg.marketType);
   if(isGame){
    if(leg.playerID!=null||leg.playerName!=null||!(['moneyline','spread'].includes(leg.marketType)?['HOME','AWAY']:['OVER','UNDER']).includes(leg.side))throw Error('Invalid draft game selection');
    if(leg.marketType==='moneyline'?leg.line!==null:typeof leg.line!=='number'||!Number.isFinite(leg.line)||(leg.marketType==='total'&&leg.line<0))throw Error('Invalid draft game line');
   }else if(!propMarkets.has(leg.marketType)||!text(leg.playerID)||!text(leg.playerName)||!['OVER','UNDER'].includes(leg.side)||typeof leg.line!=='number'||!Number.isFinite(leg.line)||leg.line<0||!object(leg.explanationBinding))throw Error('Invalid draft player selection');
   const key=JSON.stringify([leg.sport,leg.eventID,leg.playerID,leg.marketType,leg.marketScope,leg.side,leg.line]);
   if(selections.has(key))throw Error('Duplicate draft leg');
   selections.add(key);
  }
  for(const source of slip.sources)if(!object(source)||!text(source.label,180)||!safeUrl(source.url))throw Error('Invalid draft source');
 }
 return body;
}

/** Arithmetic from recorded same-book prices; never an executable offer. */
export function draftPriceEstimate(slip){
 if(slip.platformType!=='sportsbook'||!Array.isArray(slip.legs)||slip.legs.length<2||slip.legs.some(leg=>leg.book!==slip.book||!validOdds(leg.odds)))return null;
 const decimal=slip.legs.reduce((value,leg)=>value*(leg.odds>0?1+leg.odds/100:1+100/Math.abs(leg.odds)),1);
 if(!Number.isFinite(decimal)||decimal<=1)return null;
 return {decimal,american:Math.round(decimal>=2?(decimal-1)*100:-100/(decimal-1))};
}

export function reviewedSlipState(slip,{date,now=Date.now()}={}){
 if(date!==reviewedDay(now))return {status:'EXPIRED',quotesNeedRecheck:true};
 if(slip.legs.some(leg=>stamp(leg.startsAt)<=now))return {status:'STARTED',quotesNeedRecheck:true};
 return {status:'DRAFT',quotesNeedRecheck:slip.legs.some(leg=>now-stamp(leg.quoteUpdatedAt)>QUOTE_AGE_MS)};
}

export function selection(leg,platformType){
 const isGame=teamMarkets.has(leg.marketType),side=leg.side==='OVER'?(platformType==='dfs'?'More':'Over'):leg.side==='UNDER'?(platformType==='dfs'?'Less':'Under'):leg.side;
 if(!isGame)return `${leg.playerName} · ${side} ${leg.line} ${marketLabel(leg.marketType)}`;
 const team=leg.side==='HOME'?leg.home:leg.away;
 if(leg.marketType==='moneyline')return `${team} moneyline`;
 if(leg.marketType==='spread')return `${team} ${leg.line>0?'+':''}${leg.line}`;
 return `${side} ${leg.line} total`;
}

export function mountReviewedSlips({document:doc=globalThis.document,mount=doc?.querySelector('[data-reviewed-slips-mount]'),now=()=>Date.now(),fetchImpl=globalThis.fetch,setIntervalImpl=globalThis.setInterval,clearIntervalImpl=globalThis.clearInterval,setTimeoutImpl=globalThis.setTimeout,clearTimeoutImpl=globalThis.clearTimeout}={}){
 if(!mount)return null;
 const add=(parent,tag,value,className)=>{const node=doc.createElement(tag);if(value!==undefined)node.textContent=value;if(className)node.className=className;parent.append(node);return node;};
 const board=mount.getAttribute('data-board-slips')!==null;
 mount.replaceChildren();mount.className='reviewed-slips-board';mount.setAttribute('aria-label',board?'Active slips':'Reviewed draft slips');
 const head=add(mount,'div',undefined,'reviewed-slips-head');const title=add(head,'h2',board?'Active slips':'Reviewed draft slips');
 const refreshButton=add(head,'button','Refresh drafts','reviewed-slips-refresh');refreshButton.type='button';
 if(!board){
 const archive=add(head,'a','Graded slip archive','reviewed-slips-archive-link');archive.href='/slip-archive.html';
 const paper=add(head,'a','Core + Add-on paper lab','reviewed-slips-archive-link');paper.href='/paper-compare.html';
 const watch=add(head,'a','Nov 30 Research Watchlist','reviewed-slips-archive-link');watch.href='/alt-watchlist-2026-11-30.html';
 }
 const caption=add(mount,'p',board?'All sports · Drafts only · No entry placed':'Manual review · Drafts, no entry placed · Recorded prices','reviewed-slips-caption');
 const status=add(mount,'p','Loading published drafts…','reviewed-slips-status');status.setAttribute('role','status');
 const list=add(mount,'div',undefined,'reviewed-slips-list');
 let data=null,partial=false,failed=false,disposed=false,pending=null,lastFingerprint='';
 const expanded=new Set();
 const hasMixed=()=>board&&(mount.getAttribute('data-dec29-active')||mount.getAttribute('data-dec28-active')||mount.getAttribute('data-dec27-active'))||'';
 const fingerprint=()=>JSON.stringify([hasMixed(),reviewedDay(now()),failed,data?.publishedAt,data?.slips.map(slip=>[slip.id,reviewedSlipState(slip,{date:data.date,now:now()})])]);
 function render(){
  const time=now();
  if(board)title.textContent=failed?'Slips · refresh needed':'Active slips';
  for(const details of list.querySelectorAll('[data-slip-details]')){const key=details.getAttribute('data-slip-details');if(details.open)expanded.add(key);else expanded.delete(key);}
  list.replaceChildren();
  const lengths=hasMixed().split(',').filter(Boolean).reverse();
  const mixed=lengths.length;
  const monday=lengths.includes('4')||lengths.includes('8');
  if(board)caption.textContent=monday?['All sports',lengths.includes('4')?'4-leg filled':'',lengths.includes('8')?'8-leg filled':''].filter(Boolean).join(' · '):mixed?'All sports · '+mixed+' filled Kalshi '+(mixed===1?'order':'orders'):'All sports · Drafts only · No entry placed';
  if(mixed){
   if(!failed&&!partial)title.textContent='Active slips · '+mixed;
   for(const length of lengths){
   const id=length==='5'?'dec29-5':monday?'dec28-'+length:length==='13'?'dec27-mixed':'dec27-'+length;
   const inline=doc.getElementById(id);
   const link=add(list,'a',(length==='5'?'Dec 29':monday?'Dec 28':'Dec 27')+' · Kalshi · '+(length==='5'||length==='11'||length==='12'?'NBA':'NBA + NFL')+' · '+length+' legs · Order filled →','reviewed-slip-link');
   const league=doc.querySelector('[data-edge-shell]')?.dataset.edgeSport||'NBA';
   link.href='/slips.html?sport='+(length==='5'||length==='11'||length==='12'?'NBA':league)+'#'+id;
   if(inline)link.addEventListener('click',event=>{
    event.preventDefault();
    const card=doc.getElementById(id);
    if(!card)return;
    card.open=true;
    card.scrollIntoView({block:'start'});
   });
  }
  }
  if(failed)status.textContent='Draft refresh failed. Saved details may be out of date; recheck lines and availability.';
  else if(partial)status.textContent='Some draft sources are unavailable. Coverage is incomplete.';
  else if(data&&data.date!==reviewedDay(time))status.textContent='';
  else if(data)status.textContent=`Draft snapshot ${formatCentralTime(data.publishedAt)} · Times in CT.`;
  else status.textContent='Loading published drafts…';
  if(!data){if(failed)add(list,'p','Published draft slips are unavailable. Try Refresh drafts.','reviewed-slips-empty');lastFingerprint=fingerprint();return;}
  if(data.date!==reviewedDay(time)){if(!mixed)add(list,'p',partial?'Current draft coverage is unavailable.':'No published draft slips for today. Earlier snapshots are no longer current.','reviewed-slips-empty');lastFingerprint=fingerprint();return;}
  const upcoming=data.slips.filter(slip=>(!slip.id.startsWith('auto-')||!failed&&!reviewedSlipState(slip,{date:data.date,now:time}).quotesNeedRecheck)&&reviewedSlipState(slip,{date:data.date,now:time}).status==='DRAFT');
  if(board&&!failed&&!partial)title.textContent='Active slips · '+(upcoming.length+Number(mixed));
  if(!upcoming.length&&!mixed)add(list,'p',partial||failed?'No upcoming draft could be verified from the available sources.':data.slips.some(s=>s.id.startsWith('auto-'))?'No current automatic drafts.':data.slips.length?'No upcoming draft slips. Started slips move to the graded archive.':'No published draft slips for today.','reviewed-slips-empty');
  for(const slip of upcoming){
   const state=reviewedSlipState(slip,{date:data.date,now:time}),card=add(list,'article',undefined,'reviewed-slip-card');card.setAttribute('data-reviewed-slip',slip.id);
   const top=add(card,'div',undefined,'reviewed-slip-heading');add(top,'h3',slip.title);add(top,'span',failed?'Saved draft':'Draft','reviewed-slip-badge');
   add(card,'p',bookLabel(slip.book),'reviewed-slip-book');
   if(failed||state.quotesNeedRecheck)add(card,'p','Recorded quotes are over 5 minutes old or need a refresh. Recheck the exact lines, prices, and availability.','reviewed-slip-recheck');
   else if(!slip.id.startsWith('auto-'))add(card,'p','Quotes recorded within 5 minutes. Confirm the exact lines and prices in the entry screen.','reviewed-slip-quote-note');
   const estimate=draftPriceEstimate(slip);
   add(card,'p',slip.platformType==='dfs'?'Payout: check PrizePicks entry screen':`Recorded-price estimate: ${odds(estimate.american)} (${estimate.decimal.toFixed(2)} decimal)`,'reviewed-slip-estimate');
   if(slip.id.startsWith('auto-'))add(card,'p','Individual review prices only · Combined value unverified','reviewed-slip-recheck');
   if(estimate)add(card,'p','Calculated from the individual recorded odds. The book’s actual parlay price may differ.','reviewed-slip-quote-note');
   const legs=add(card,'ol',undefined,'reviewed-slip-legs');
   for(const [index,leg] of slip.legs.entries()){
    const item=add(legs,'li',undefined,'reviewed-slip-leg');add(item,'h4',selection(leg,slip.platformType));
    add(item,'p',`${leg.away} at ${leg.home} · ${formatCentralTime(leg.startsAt)}`,'reviewed-slip-matchup');
    const meetings=availableMeetings(leg,time);
    if(meetings)add(item,'p',meetings,'reviewed-slip-matchup');
    add(item,'p',slip.platformType==='dfs'?`Recorded line: ${leg.line} · ${bookLabel(leg.book)}`:`Recorded ${odds(leg.odds)} · ${bookLabel(leg.book)}`,'reviewed-slip-price');
    add(item,'p',`${slip.id.startsWith('auto-')?'Review issued':'Quote observed'} ${formatCentralTime(leg.quoteUpdatedAt,{seconds:true})}${time-stamp(leg.quoteUpdatedAt)>QUOTE_AGE_MS?' · Recheck':''}`,'reviewed-slip-quote-time');
    if(validOdds(leg.priceLimit))add(item,'p',`Review price limit: ${odds(leg.priceLimit)} or better.`,'reviewed-slip-quote-note');
    const details=add(item,'details',undefined,'reviewed-slip-detail'),key=slip.id+':'+index;details.setAttribute('data-slip-details',key);details.open=expanded.has(key);add(details,'summary','Why this play? · Matchup and review');
    add(details,'p',leg.reviewNote,'reviewed-slip-review-note');
    appendMatchupEvidence(details,{...leg,kind:teamMarkets.has(leg.marketType)?'games':'props',matchup:{away:leg.away,home:leg.home}},{sport:leg.sport,document:doc,now,fetchImpl});
   }
   add(card,'p',slip.note,'reviewed-slip-note');
   add(card,'p',`Reviewed ${formatCentralTime(slip.reviewedAt)}`,'reviewed-slip-quote-time');
   if(slip.sources.length){const details=add(card,'details',undefined,'reviewed-slip-sources'),key=slip.id+':sources';details.setAttribute('data-slip-details',key);details.open=expanded.has(key);add(details,'summary','Review sources');const links=add(details,'ul');for(const source of slip.sources){const item=add(links,'li'),link=add(item,'a',source.label);link.href=safeUrl(source.url);link.target='_blank';link.rel='noopener noreferrer';}}
  }
  lastFingerprint=fingerprint();
 }
 async function refresh(){
  if(disposed)return;
  pending?.abort();const request=new AbortController();pending=request;const timeout=setTimeoutImpl(()=>request.abort(),20000);refreshButton.setAttribute('aria-busy','true');
  try{
   const urls=['/reviewed-slips.json'];
   if(mount.getAttribute('data-live-drafts')!==null)urls.push('/api/dashboard?reviewedPicks=1&activeDrafts=1');
   const results=await Promise.allSettled(urls.map(async url=>{
    const response=await fetchImpl(url,{cache:'no-store',signal:request.signal});
    if(!response.ok)throw Error('Unavailable');
    return validateReviewedSlips(await response.json(),now());
   }));
   const sources=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
   if(!sources.length)throw Error('No draft sources');
   const today=sources.filter(s=>s.date===reviewedDay(now()));
   const slips=new Map();
   for(const source of today)for(const slip of source.slips){
    const key=JSON.stringify(slip.legs.map(l=>[l.book,l.eventID,l.playerID,l.marketType,l.side,l.line]).sort());
    if(!slips.has(key))slips.set(key,slip);
   }
   if(pending===request&&!disposed){
    partial=sources.length<urls.length||sources.some(s=>s.partial);
    data=today.length?{...today.at(-1),slips:[...slips.values()]}:sources[0];
    failed=false;
   }
  }
  catch{if(pending===request&&!disposed)failed=true;}
  finally{clearTimeoutImpl(timeout);if(pending===request&&!disposed){refreshButton.setAttribute('aria-busy','false');render();}}
 }
 refreshButton.addEventListener('click',refresh);render();refresh();
 const poll=setIntervalImpl(refresh,60000),clock=setIntervalImpl(()=>{if(!disposed&&fingerprint()!==lastFingerprint)render();},1000);
 return {refresh,destroy(){disposed=true;pending?.abort();clearIntervalImpl(poll);clearIntervalImpl(clock);refreshButton.removeEventListener('click',refresh);}};
}

if(typeof document!=='undefined')for(const mount of document.querySelectorAll('[data-reviewed-slips-mount]'))mountReviewedSlips({mount});
