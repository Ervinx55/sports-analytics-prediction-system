import './play-stake.js';
import {reviewedRisk,reviewedPlayerTeam,appendReviewedPlayerTeam} from './ink-mint-display.js';
import {displayPlayerName,formatCentralTime} from './ui-format.js';
import {bookLabel} from './book-catalog.js';
import {applyPlayerPortrait,appendSummaryPortrait} from './player-portraits.js';
import {appendGameMatchup} from './game-card-view.js';
import {getMatchupTeams} from './team-identity.js';
import {appendMatchupEvidence} from './matchup-evidence.js';
import {reviewedDateWindow,reviewedDay as day} from './reviewed-picks-contract.js';

const CONTRACT='edge-reviewed-picks-v1',STALE_MS=120000;
const centralTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'});
const calendarDate=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'});
const sports=new Set(['NBA','NFL','NHL','MLB','CFB','NCAAF']);
const reportedDecisions=new Set(['BUY','AVOID','WATCH','PASS']);
const updateDecisions=new Set(['AVOID','WATCH','PASS','REVERSED']);
const text=value=>typeof value==='string'&&value.trim()?value.trim():null;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const timestamp=value=>typeof value==='string'&&day(value)!==null?Date.parse(value):null;
const validOdds=value=>Number.isInteger(value)&&Math.abs(value)>=100&&Math.abs(value)<=100000;
const odds=value=>validOdds(value)?(value>0?'+':'')+value:'N/A';
const marketLabel=value=>({points_assists:'points + assists',points_rebounds:'points + rebounds',rebounds_assists:'rebounds + assists',points_rebounds_assists:'points + rebounds + assists',pra:'points + rebounds + assists'}[value]||String(value??'').replaceAll('_',' '));
const decisionLabel=value=>({SELECT_RESEARCH:'RESEARCH',SELECT_RESEARCH_PRICE_CONDITIONAL:'CONDITIONAL RESEARCH',RETAIN:'RETAINED',REPORTED_SELECTION:'REPORTED SELECTION'}[value]||value);
const title=value=>String(value??'').toLowerCase().replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
const teamMarket=pick=>['moneyline','spread','total'].includes(pick.marketType)&&pick.playerId==null;
const matchupLabel=pick=>typeof pick.matchup==='string'?text(pick.matchup):pick.matchup?.away&&pick.matchup?.home?`${pick.matchup.away} vs ${pick.matchup.home}`:null;
function selectedTeam(pick){
 // Only "at"/@ establishes away then home; an arbitrary "vs" label does not.
 const teams=typeof pick.matchup==='string'?pick.matchup.split(/\s+(?:at|@)\s+/i):[pick.matchup?.away,pick.matchup?.home];
 return teams.length===2&&teams.every(text)?text(teams[pick.side==='AWAY'?0:1]):title(pick.side);
}
function selection(pick){
 if(teamMarket(pick)){
  const period=' · '+title(pick.marketScope);
  if(pick.marketType==='moneyline')return selectedTeam(pick)+' moneyline'+period;
  if(pick.marketType==='spread')return `${selectedTeam(pick)} ${pick.line>0?'+':''}${pick.line}${period}`;
  return `${title(pick.side)} ${pick.line} total${period}`;
 }
 return `${title(pick.side)}${finite(pick.line)?' '+pick.line:''} ${marketLabel(pick.marketType)}${pick.marketScope==='FULL_GAME'?'':' · '+title(pick.marketScope)}`;
}
const recordedPrice=pick=>pick.historyOnly===true&&!text(pick.book)&&pick.odds===null?'Original book and price unavailable':
 pick.historyOnly===true?`${text(pick.book)?bookLabel(pick.book):'Original book unavailable'} · ${pick.odds===null?'Original price unavailable':'Recorded '+odds(pick.odds)}`:
 `${bookLabel(pick.book)} · Recorded ${odds(pick.odds)}`;

function validateFeed(body,now,sport){
 const generated=timestamp(body?.generatedAt),window=generated===null?null:reviewedDateWindow(sport,generated);
 if(body?.contract!==CONTRACT||body.sport!==sport||body.timezone!=='America/Chicago'||!Array.isArray(body.picks)||
    generated===null||generated>now||body.date!==day(generated)||body.dateWindow?.fromDate!==window?.fromDate||body.dateWindow?.toDate!==window?.toDate)throw Error('Invalid review feed');
 const ids=new Set();
 for(const pick of body.picks){
  const issued=timestamp(pick?.issuedAt),recorded=timestamp(pick?.recordedAt),history=pick?.historyOnly===true,update=pick?.reviewUpdate;
  const originalValid=history?
   sport==='NFL'&&pick.decision==='REPORTED_SELECTION'&&reportedDecisions.has(pick.reportedDecision)&&pick.sourceLabel==='Reported selection'&&
    (pick.book===null||Boolean(text(pick.book)))&&(pick.odds===null||validOdds(pick.odds))&&(pick.issuedAt===null||issued!==null):
   pick.reportedDecision==null&&pick.sourceLabel==='Manual review'&&Boolean(text(pick.book))&&validOdds(pick.odds)&&issued!==null;
  if(!text(pick?.id)||ids.has(pick.id)||pick.sport!==sport||!text(pick.eventId)||timestamp(pick.startsAt)===null||
     !text(pick.marketType)||!text(pick.marketScope)||!text(pick.side)||!text(pick.decision)||!originalValid||
     (pick.historyOnly!==undefined&&typeof pick.historyOnly!=='boolean')||
     (!finite(pick.line)&&pick.marketType!=='moneyline')||(!text(pick.playerId)&&!teamMarket(pick))||
     recorded===null||(issued!==null&&issued>recorded)||recorded>now||
     (pick.priceLimit!==null&&pick.priceLimit!==undefined&&!validOdds(pick.priceLimit)))throw Error('Invalid review record');
  if(update!=null&&(!updateDecisions.has(update.decision)||timestamp(update.issuedAt)===null||timestamp(update.issuedAt)>recorded||(issued!==null&&timestamp(update.issuedAt)<issued)||!text(update.note)||update.note.length>500))throw Error('Invalid review update');
  ids.add(pick.id);
 }
 return body;
}

// This feed publishes recorded manual reviews. Its refresh clock says whether
// the review status was updated; it never verifies the availability of a price.
export function mountReviewedPicks({
 document:doc=globalThis.document,mount=doc?.querySelector('[data-reviewed-picks-mount]'),
 sport:requestedSport,kind='all',onGameReviews,
 now=()=>Date.now(),fetchImpl=globalThis.fetch,
 setIntervalImpl=globalThis.setInterval,clearIntervalImpl=globalThis.clearInterval,
 setTimeoutImpl=globalThis.setTimeout,clearTimeoutImpl=globalThis.clearTimeout
}={}){
 if(!mount)return null;
 const sport=(text(requestedSport)||text(mount.getAttribute('data-reviewed-sport'))||'NBA').toUpperCase();if(!sports.has(sport))return null;
 const gamesOnly=kind==='games',sportLabel=sport==='NCAAF'?'CFB':sport;
 const archived=sport==='NFL'&&mount.getAttribute('data-reviewed-view')==='history';
 const heading=archived?'NFL review history':gamesOnly?sportLabel+' reviewed games':sport==='NBA'?'Today’s reviewed picks':sport+' reviewed picks';
 const add=(parent,tag,value,className)=>{const node=doc.createElement(tag);if(value!==undefined)node.textContent=value;if(className)node.className=className;parent.append(node);return node;};
 const titleId=(mount.id||'reviewed-picks')+'-title';
 mount.className='reviewed-picks-board';mount.setAttribute('aria-labelledby',titleId);mount.replaceChildren();
 const head=add(mount,'div',undefined,'target-board-head reviewed-board-head');add(head,'h2',heading).id=titleId;
 const board=mount.hasAttribute('data-priority-board')&&!archived&&!gamesOnly;
 const other=board?doc.getElementById('other-review-list'):null;
 const ownRefresh=gamesOnly||sport==='NFL'||sport==='MLB',actions=ownRefresh?add(head,'div',undefined,'reviewed-board-actions'):head,count=add(actions,'span','Count unavailable','reviewed-active-count');
 if(board){
  count.hidden=true;
  const jump=add(actions,'button','Active slips ↓','board-jump');
  jump.type='button';
  jump.addEventListener('click',()=>{
   const target=doc.getElementById('reviewed-slips');
   target.setAttribute('tabindex','-1');
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'start'});
  });
 }
 const reviewRefresh=ownRefresh?add(actions,'button',undefined,'edge-icon-button'):null;
 if(reviewRefresh){reviewRefresh.type='button';reviewRefresh.setAttribute('data-reviewed-refresh','');reviewRefresh.setAttribute('aria-label',archived?'Refresh NFL review history':'Refresh '+sportLabel+' reviewed '+(gamesOnly?'games':'picks'));reviewRefresh.title=reviewRefresh.getAttribute('aria-label');const refreshIcon=add(reviewRefresh,'img');refreshIcon.src='/assets/icons/refresh.svg';refreshIcon.alt='';}
 if(sport==='NFL'&&!archived&&!board){const historyLink=add(head,'a','NFL review history','reviewed-slips-archive-link');historyLink.href='/nfl-review-history.html';}
 const windowNote=archived?add(mount,'p','','reviewed-window-note'):null;
 const list=add(mount,'div',undefined,'live-cards reviewed-picks-list');
 const status=add(mount,'p','Loading published reviews…','reviewed-feed-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 add(mount,'p',archived?'Recent saved NFL records, not current plays or settlement grades.':sport==='NFL'?'Only upcoming reviewed NFL games are shown. Past and reported-only records are in NFL review history.':'Manual review · Recorded prices; check the current price with the book.','board-note');
 if(board&&sport==='NFL'){
  const link=add(mount,'a','NFL review history','reviewed-slips-archive-link');
  link.href='/nfl-review-history.html';
 }
 let data=null,failed=false,pending=null,disposed=false,lastFingerprint='';
 const expanded=new Set();
 const windowPicks=time=>{
  const window=reviewedDateWindow(sport,time);
  return (data?.picks??[]).filter(pick=>{
   const start=timestamp(pick.startsAt),date=day(start);
   if((gamesOnly&&!teamMarket(pick))||!date||date<window.fromDate||date>window.toDate)return false;
   if(sport!=='NFL')return true;
   const historical=pick.historyOnly===true||start<=time;
   return archived?historical:!historical;
  }).sort((a,b)=>timestamp(a.startsAt)-timestamp(b.startsAt)||a.id.localeCompare(b.id));
 };
 const fresh=time=>Boolean(data&&!failed&&data.date===day(time)&&time-timestamp(data.generatedAt)>=0&&time-timestamp(data.generatedAt)<=STALE_MS);
 const fingerprint=time=>JSON.stringify([day(time),fresh(time),failed,windowPicks(time).map(pick=>[pick.id,timestamp(pick.startsAt)<=time])]);
 function disclosure(parent,key,className){const node=add(parent,'details',undefined,className);node.setAttribute('data-reviewed-disclosure',key);node.open=expanded.has(key);return node;}
 function summary(parent,label,key,className){const node=add(parent,'summary',label,className);node.setAttribute('data-reviewed-focus',key);return node;}
 function render(){
  const time=now(),picks=windowPicks(time),current=fresh(time),active=doc.activeElement;
  const roots=other?[list,other]:[list];
  const focusKey=roots.some(root=>root.contains(active))?active?.getAttribute?.('data-reviewed-focus'):null;
  for(const root of roots)for(const node of root.querySelectorAll('[data-reviewed-disclosure]')){const key=node.getAttribute('data-reviewed-disclosure');if(node.open)expanded.add(key);else expanded.delete(key);}
  for(const root of roots)root.replaceChildren();
  const destinations=new Map(),ranks=new Map();
  if(gamesOnly){
   onGameReviews?.(sport,picks,current);
   if(current){
    for(const decision of ['BUY','WATCH']){
     picks.filter(p=>!p.historyOnly&&!p.reviewUpdate&&timestamp(p.startsAt)>time&&p.decision===decision)
      .forEach((pick,i)=>ranks.set(pick,i+1));
    }
    if(ranks.size){
     // Stable sort retains chronological order within each decision.
     const priority=p=>!ranks.has(p)?2:p.decision==='BUY'?0:1;
     picks.sort((a,b)=>priority(a)-priority(b));
     add(list,'p','Upcoming game picks · BUY first, then WATCH. Ranked by start time within each group.','muted');
    }
   }
  }
  const noPriority=board&&current&&!picks.some(p=>!p.historyOnly&&!p.reviewUpdate&&timestamp(p.startsAt)>time&&['BUY','WATCH'].includes(p.decision));
  if(board){
   if(noPriority)add(list,'p',sport==='NFL'&&!picks.length?'No upcoming NFL reviews.':'No upcoming BUY or WATCH picks.','priority-empty');
   if(noPriority){
    add(list,'p','Tracked slips show results separately. They do not count as current recommendations.','priority-empty');
    if(['NBA','NFL'].includes(sport)&&doc.defaultView){
     const preview=add(list,'div','Checking games and player props…','edge-preview');
     import('./board-edges.js').then(m=>m.showEdges(preview,sport,picks)).catch(()=>{preview.textContent='Preview unavailable. Use the comparison links below.';});
    }
    const links=add(list,'nav',undefined,'flow-links');
    links.setAttribute('aria-label','Research by largest probability gap');
    for(const kind of sport==='MLB'?['games']:['games','props']){
     const link=add(links,'a',kind==='games'?'Compare game edges':'Compare prop edges');
     link.href='/research.html?kind='+kind+'&sport='+sport+'&sort=gap';
    }
   }
   if(current&&!noPriority)for(const decision of ['BUY','WATCH']){
    const picksForGroup=picks.filter(pick=>!pick.historyOnly&&!pick.reviewUpdate&&timestamp(pick.startsAt)>time&&pick.decision===decision);
    const group=add(list,'section',undefined,'priority-group');
    group.setAttribute('data-priority',decision);
    add(group,'h3',decision+' picks · '+picksForGroup.length,'priority-heading');
    const cards=add(group,'div',undefined,'live-cards');
    if(picksForGroup.length)add(group,'small','Earliest start first · Recorded prices');
    picksForGroup.forEach((pick,i)=>{destinations.set(pick,cards);ranks.set(pick,i+1);});
    if(!picksForGroup.length)add(group,'p','No upcoming '+decision+' picks.','priority-empty');
   }
   if(other){
    const remaining=picks.length-destinations.size;
    other.parentElement.hidden=!remaining;
    other.parentElement.querySelector('summary').textContent='Other reviews · '+remaining;
   }
  }
  const countLabel=current?`${picks.filter(pick=>pick.historyOnly!==true&&(!(board||gamesOnly)||!pick.reviewUpdate)&&pick.decision==='BUY'&&timestamp(pick.startsAt)>time).length} upcoming BUYs`:'Count unavailable';
  count.textContent=archived&&data?`${picks.length} archived review${picks.length===1?'':'s'}`:sport==='NFL'&&data?`${picks.length} upcoming review${picks.length===1?'':'s'} · ${countLabel}`:countLabel;
  if(windowNote){const window=reviewedDateWindow(sport,time);windowNote.textContent=`Game dates: ${calendarDate.format(Date.parse(window.fromDate+'T12:00:00Z'))} – ${calendarDate.format(Date.parse(window.toDate+'T12:00:00Z'))} · CT`;}
  if(failed)status.textContent='Review refresh failed. Saved reviews are shown; current review status is unavailable.';
  else if(data&&!current)status.textContent='Review status needs a refresh. Saved reviews are shown; current review status is unavailable.';
  else if(data)status.textContent='Review status updated '+formatCentralTime(data.generatedAt)+'.';
  else status.textContent='Loading published reviews…';
  if(!picks.length&&!(board&&current))add(list,'p',current?(archived?'No historical reviews in this date window.':gamesOnly?`No published ${sportLabel} game reviews ${sport==='NFL'?'for upcoming games':'for today'}.`:sport==='NFL'?'No upcoming NFL reviews.':'No published reviews for today.'):failed||data?heading+' are unavailable. Use refresh to try again.':'Loading published reviews…','empty');
  for(const pick of picks){
   const history=pick.historyOnly===true,started=timestamp(pick.startsAt)<=time,buy=(!(board||gamesOnly)||!pick.reviewUpdate)&&!history&&current&&!started&&pick.decision==='BUY';
   const badge=(board||gamesOnly)&&pick.reviewUpdate?'UPDATED · '+pick.reviewUpdate.decision:history?'Reported prior '+pick.reportedDecision:archived?'PAST REVIEW':started?'GAME STARTED':!current?'SAVED REVIEW':pick.decision==='BUY'?'REVIEWED BUY':'REVIEWED '+decisionLabel(pick.decision);
   const ownTeam=reviewedPlayerTeam(pick),risk=reviewedRisk(pick.reviewNote);
   const matchup=matchupLabel(pick),isTeam=teamMarket(pick),teams=isTeam?getMatchupTeams(pick.matchup):null,name=isTeam?matchup||sport+' game':displayPlayerName(pick.playerName,pick.playerId).name;
   const row=disclosure(destinations.get(pick)||other||list,pick.id,'player-market-row prop-card reviewed-pick-row');row.setAttribute('data-reviewed-pick',pick.id);
   const top=summary(row,undefined,pick.id,'player-row-summary'),copy=add(top,'span',undefined,'player-row-label');
   if(teams)appendGameMatchup(copy,{sport,...teams,compact:true,className:'player-row-heading'});
   else if(isTeam)add(copy,'h3',name,'player-row-heading');
   else {const strip=add(copy,'span',undefined,'ink-summary-identity');appendSummaryPortrait(strip,pick.playerId);const nameRow=add(strip,'span',undefined,'ink-player-heading');add(nameRow,'h3',name,'player-row-heading');appendReviewedPlayerTeam(nameRow,ownTeam);}
   add(copy,'span',selection(pick),'player-row-market');
   if(ranks.has(pick))add(copy,'span',pick.decision+' #'+ranks.get(pick)+' · '+formatCentralTime(pick.startsAt),'play-kicker');
   else if(sport==='NFL')add(copy,'span',formatCentralTime(pick.startsAt),'reviewed-row-date');
   add(copy,'span',recordedPrice(pick),'reviewed-row-price');
   add(copy,'span',badge,'reviewed-row-status '+(buy?'reviewed-buy':''));
   const why=(text(pick.reviewNote)||'').split(/(?:^|[.!?]\s+)risk:\s*/i)[0].trim().replace(/^why:\s*/i,'')||'No review explanation supplied.';
   const caution=risk||'The recorded price may have changed. Check the current line.';
   if(ranks.has(pick)){
    add(copy,'span','Why · '+why,'play-why');
    add(copy,'span','Main risk · '+caution,'play-risk');
   }
   if(history)add(copy,'span',[started?'Game started':null,!current?'Saved review':null,'Original review unverified'].filter(Boolean).join(' · '),'reviewed-row-context');
   if(pick.reviewUpdate)add(copy,'span','Later review: '+pick.reviewUpdate.decision+' at changed terms','reviewed-row-update');
   add(top,'span','Back to reviewed picks','player-row-back');const arrow=add(top,'img',undefined,'player-row-chevron');arrow.src='/assets/icons/chevron-right.svg';arrow.alt='';
   const contents=add(row,'div',undefined,'player-market-content'),card=add(contents,'article',undefined,'target-player-card prop-selection reviewed-pick-card'+(isTeam?' game-quote-card':''));
   const meta=add(card,'div',undefined,'target-card-meta');
   const game=add(meta,'span',[sport,isTeam?null:matchup,sport==='NFL'?formatCentralTime(pick.startsAt):centralTime.format(timestamp(pick.startsAt))+' CT'].filter(Boolean).join(' · '),'target-card-game');game.setAttribute('title',formatCentralTime(pick.startsAt));
   add(meta,'span',badge+(gamesOnly&&ranks.has(pick)?' #'+ranks.get(pick):''),'badge '+(buy?'good':'neutral'));
   const showPortrait=!isTeam,identity=add(card,'div',undefined,'target-player-identity'+(!showPortrait?' reviewed-game-identity':''));
   if(showPortrait){const portrait=add(identity,'img',undefined,'target-player-portrait');applyPlayerPortrait(portrait,pick.playerId);}
   const player=add(identity,'div',undefined,'target-player-copy');
   if(teams)appendGameMatchup(player,{sport,...teams});else {const nameRow=add(player,'div',undefined,'ink-player-heading');add(nameRow,'h3',name,'player-name');appendReviewedPlayerTeam(nameRow,ownTeam);}
   add(player,'p',selection(pick),'target-card-selection');add(player,'p',recordedPrice(pick),'target-card-book');
   add(card,'p',`${pick.sourceLabel}${history?' · History only; original review unverified':''}${!current?' · Saved review':''}${started?' · Game started':''}${validOdds(pick.priceLimit)?' · Price limit: '+odds(pick.priceLimit)+' or better':''}`,'target-card-reason');
   if(!archived&&!history&&current&&!started&&!pick.reviewUpdate){
    if(buy&&(!validOdds(pick.priceLimit)||pick.odds>=pick.priceLimit)){
     const stake=doc.createElement('play-stake');
     stake.setAttribute('start',pick.startsAt);
     stake.setAttribute('expires',String(timestamp(data.generatedAt)+STALE_MS));
     card.append(stake);
     add(card,'p','Only at the reviewed line and qualifying price. Verify both first.','target-card-reason');
    }else if(['WATCH','AVOID','PASS','BUY'].includes(pick.decision)){
     add(card,'p','Suggested stake · $0.00','target-card-reason');
    }
   }
   if(pick.reviewUpdate)add(card,'p','Later review: '+pick.reviewUpdate.decision+' at changed terms','reviewed-card-update');
   if(ranks.has(pick))add(card,'p','Why · '+why,'play-why');
   if(risk||ranks.has(pick)){const line=add(card,'div',undefined,'ink-risk');add(line,'strong','Main risk');add(line,'span',caution);}
   appendMatchupEvidence(card,pick,{sport,document:doc,now});
   const details=disclosure(card,pick.id+':details','target-research-details');summary(details,history?'Reported selection & later review':'Review & recorded price',pick.id+':details');
   add(details,'p',`${history?'Reported prior '+pick.reportedDecision:'Recorded decision: '+pick.decision} · Source: ${pick.sourceLabel}`);
   if(history){add(details,'p','Original recommendation unverified.');add(details,'p',recordedPrice(pick)+'.');}
   else add(details,'p',`Recorded price: ${bookLabel(pick.book)} ${odds(pick.odds)}. Current price availability is not verified by this review.`);
   if(validOdds(pick.priceLimit))add(details,'p',`Price limit: ${odds(pick.priceLimit)} or better. This is the original review condition.`);
   if(history){add(details,'p',pick.issuedAt===null?'Original review time unavailable.':'Original review time: '+formatCentralTime(pick.issuedAt));add(details,'p','Captured '+formatCentralTime(pick.recordedAt));}
   else add(details,'p',`Reviewed ${formatCentralTime(pick.issuedAt)} · Saved ${formatCentralTime(pick.recordedAt)}`);
   add(details,'p',`Game time: ${formatCentralTime(pick.startsAt)}`);
   if(text(pick.reviewNote))add(details,'p',pick.reviewNote);
   if(pick.reviewUpdate){add(details,'p',`Later review: ${pick.reviewUpdate.decision} at changed terms · ${formatCentralTime(pick.reviewUpdate.issuedAt)}`);add(details,'p',pick.reviewUpdate.note);}
  }
  // A focused summary is visible even when its own disclosure is closed.
  // Restore only enclosing disclosures so refresh never opens that summary.
  if(focusKey)for(const root of roots)for(const node of root.querySelectorAll('[data-reviewed-focus]'))if(node.getAttribute('data-reviewed-focus')===focusKey){for(let ancestor=node.parentElement?.parentElement;ancestor&&ancestor!==list;ancestor=ancestor.parentElement)if(ancestor.tagName==='DETAILS')ancestor.open=true;node.focus({preventScroll:true});break;}
  lastFingerprint=fingerprint(time);
 }
 async function refresh(){
  if(disposed)return;
  pending?.abort();const request=new AbortController();pending=request;const timeout=setTimeoutImpl(()=>request.abort(),20000);
  reviewRefresh?.setAttribute('aria-busy','true');
  try{
   const response=await fetchImpl('/api/dashboard?reviewedPicks=1&sport='+sport,{cache:'no-store',signal:request.signal});
   if(!response.ok)throw Error('Unavailable');
   const body=validateFeed(await response.json(),now(),sport);
   if(pending===request&&!disposed){data=body;failed=false;}
  }catch{if(pending===request&&!disposed)failed=true;}
  finally{clearTimeoutImpl(timeout);if(pending===request&&!disposed){reviewRefresh?.setAttribute('aria-busy','false');render();}}
 }
 const refreshButton=doc.getElementById('refresh');refreshButton?.addEventListener('click',refresh);
 reviewRefresh?.addEventListener('click',refresh);
 render();refresh();
 const poll=setIntervalImpl(refresh,60000),clock=setIntervalImpl(()=>{if(!disposed&&fingerprint(now())!==lastFingerprint)render();},1000);
 return {refresh,destroy(){disposed=true;pending?.abort();clearIntervalImpl(poll);clearIntervalImpl(clock);refreshButton?.removeEventListener('click',refresh);reviewRefresh?.removeEventListener('click',refresh);}};
}

// The research page controls this mount explicitly: importing the shared widget
// must not start an NBA request before the selected sport and view are known.
export function mountReviewedGames({document:doc=globalThis.document,mount=doc?.getElementById('reviewed-games'),mountPicks=mountReviewedPicks,...options}={}){
 let instance=null,currentSport=null,disposed=false;
 const clear=()=>{instance?.destroy();instance=null;currentSport=null;if(mount){mount.hidden=true;mount.replaceChildren();}};
 return {
  update(state={}){
   if(disposed||!mount)return;
   const sport=text(state.sport)?.toUpperCase();
   if(state.kind!=='games'||!sports.has(sport)){clear();return;}
   if(instance&&currentSport===sport)return;
   clear();mount.hidden=false;currentSport=sport;
   instance=mountPicks({...options,document:doc,mount,sport,kind:'games'});
  },
  destroy(){disposed=true;clear();}
 };
}

if(typeof document!=='undefined')mountReviewedPicks();
