import {appendGameInjuries,estimateSummary} from './game-injuries.js';
import {rankGamePicks,card as edgeCard} from './board-edges.js';
import {playContext} from './play-context.js';
import {createReturnMonitor,statusFor,adjustedReturn} from './return-monitor.js';
import {offeredPrice,hasComparison} from './prop-comparisons.js';
import {supplementalEstimate,reconcileStart} from './research-estimates.js';
import {dueCheckpoint} from './lib/nfl-kickoff.js';
import {nflGameResearch,appendNflForecast} from './nfl-game-research.js';
import {houPhi,renderStudy} from './nfl-scenarios.js';
import {addLeg,readDrafts} from './slip-store.js';
import {getTeamIdentity} from './team-identity.js';
import {mountNbaForecast,nbaForecastSnapshot} from './nba-forecast-view.js';
import {withGameEstimate,nbaGameHold} from './nba-game-lines.js';
import {currentCfbForecasts} from './cfb-research.js';
import {appendTeamScoring} from './team-scoring-view.js';
import {appendDeepDive,preserveDeepDives} from './deep-dive.js';
import {appendMatchupEvidence} from './matchup-evidence.js';

import {filterResearch,refreshResearchRow,latestResearchObservations,groupResearchRows,sortResearchGroups} from './research-data.js';
import {formatCentralTime,formatProbability,displayPlayerName,shortReason} from './ui-format.js';
import {applyPlayerPortrait,appendSummaryPortrait} from './player-portraits.js';
import {appendGameMatchup} from './game-card-view.js';

import {createResearchLoader} from './research-loader.js';
import {RESEARCH_PROP_MARKETS,RESEARCH_GAME_MARKETS,FIRST_HALF_LEAGUES,researchScopeQuery,researchMarketLabel,researchPeriodLabel} from './research-scope.js';
import {mountReviewedGames} from './reviewed-picks.js';

import {bookLabel,platformType} from './prop-price-checks.js';

import {appendDfsWorksheet} from './dfs-payout-worksheet.js';

import {compareResearchPrices} from './research-comparison.js';

import {summarizeShortlist} from './shortlist-summary.js';
const $=id=>document.getElementById(id);

const add=(parent,tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(className)node.className=className;parent.append(node);return node;};

const label=value=>String(value??'').replaceAll('_',' ');
const quoteScope=row=>researchPeriodLabel(row.period)+' · '+(row.lineType==='ALTERNATE'?'Alternate line':'Main line');

const pct=formatProbability;

const date=formatCentralTime;

const centralClock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'});
const centralDay=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric'});
const centralCalendar=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'numeric',day:'numeric'});
function tipoff(value,now=Date.now()){
 if(date(value)==='N/A')return 'N/A';
 const at=new Date(value),time=centralClock.format(at)+' CT';
 return centralCalendar.format(at)===centralCalendar.format(now)?time:centralDay.format(at)+' · '+time;
}

function icon(parent,name,className){const node=add(parent,'img',undefined,className);node.src='/assets/icons/'+name+'.svg';node.alt='';node.setAttribute('aria-hidden','true');node.width=20;node.height=20;return node;}

const odds=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)>=100?`${value>0?'+':''}${value}`:'N/A';

const priceLabel=row=>row.available===false?'Quote unavailable':row.platformType==='dfs'?'Entry payout required':row.platformType==='exchange'?'Executable contract price unverified':odds(row.odds);

function quoteMetrics(row,comparison){
 if(row.available===false||row.quoteConflict)return [];
 const metrics=[];
 const valid=p=>Number.isFinite(p)&&p>=0&&p<=1;
 if(row.freshness==='CURRENT'&&valid(row.nflForecast?.conditional)&&valid(row.priceCheck?.conditionalMarketProbability)){
  const model=row.nflForecast.conditional,market=row.priceCheck.conditionalMarketProbability;
  return [['Model',pct(model)],['No-vig market',pct(market)],['Edge',((model-market)*100).toFixed(1)+' pp']];
 }
 const archive=row.supplemental&&!row.returnLabel&&row.historyMatch?.season;
 if(valid(row.model))metrics.push([archive?archive+' model':'Model',pct(row.model)]);
 if(valid(row.market)&&row.freshness==='CURRENT'){
  metrics.push(['No-vig market',pct(row.market)]);
  if(valid(row.model))metrics.push([archive?'Historical gap':'Edge',((row.model-row.market)*100).toFixed(1)+' pp']);
  else if(valid(comparison?.referenceProbability)&&row.matchupIdentityStatus!=='CONFLICT'&&(row.kind==='games'||row.playerID)){
   metrics.unshift(['Other books',pct(comparison.referenceProbability)]);
   metrics.push(['Price gap',((comparison.referenceProbability-row.market)*100).toFixed(1)+' pp']);
  }
 }else if(valid(row.model)&&offeredPrice(row)!==null){
  const implied=offeredPrice(row);
  metrics.push(['Market (break-even)',pct(implied)],[archive?'Historical gap':'Edge vs price',((row.model-implied)*100).toFixed(1)+' pp']);
 }else if(row.freshness==='CURRENT'&&row.platformType==='sportsbook'&&Number.isFinite(row.odds)&&Math.abs(row.odds)>=100){
  const price=row.odds;
  metrics.push(['Break-even',pct(price>0?100/(100+price):-price/(100-price))]);
 }
 return metrics;
}

function withinOpenDisclosures(node,root){for(let parent=node.parentElement;parent&&parent!==root;parent=parent.parentElement)if(parent.hidden||(parent.tagName==='DETAILS'&&!parent.open))return false;return true;}

const collapsed=new Set(),saved=new Map(),expandedGroups=new Set(),viewedQuotes=new Set();let shortlist=false,shown=24,selected=null;
const gameReviews=new Map();
let rankingRows=[];
const reviewedGames=mountReviewedGames({onGameReviews(sport,picks,current){
 gameReviews.set(sport,{picks,current});
 drawRankings();
}});
function drawRankings(){
 const panel=$('game-ranks'),{kind,sport}=loader.state;
 panel.hidden=kind!=='games'||!['NBA','NFL'].includes(sport)||shortlist;
 panel.replaceChildren();
 if(panel.hidden)return;
 const reviews=gameReviews.get(sport);
 const ranked=rankGamePicks(rankingRows.filter(r=>r.sport===sport),reviews?.picks).slice(0,5);
 add(panel,'h3',sport+' game rankings');
 if(reviews?.current&&!reviews.picks.length){
  add(panel,'p','No reviewed BUY or WATCH picks published '+(sport==='NBA'?'for today.':'for upcoming games.')+' Model rankings are research only.','board-note');
 }
 if(!ranked.length){
  if(sport==='NBA'&&rankingRows.some(r=>r.sport===sport&&r.rankHold)){
   add(panel,'p','No eligible NBA game edges. Open a market below to see the forecast decision and injury checks.','muted');
   return;
  }
  add(panel,'p',loader.state.status==='loading'?'Checking game prices…':loader.state.status!=='ready'?'Game prices unavailable. Refresh to try again.':'No additional current model edges for these filters.','muted');
  return;
 }
 add(panel,'p','Research only · Top five by model probability minus no-vig market probability. One main line per game.','muted');
 ranked.forEach((entry,i)=>edgeCard(panel,entry,i+1));
}
// Keep published picks first. Empty reviews remain available below the markets.
const reviewPanel=$('reviewed-games'),shortcuts=$('game-ranks');
new MutationObserver(()=>{
 const anchor=reviewPanel.querySelector('[data-reviewed-pick]')?shortcuts:$('other-league');
 if(reviewPanel.nextElementSibling!==anchor)anchor.before(reviewPanel);
}).observe(reviewPanel,{childList:true,subtree:true});

let nbaSnapshot=null;
const refreshNba=$('nba-lines')&&mountNbaForecast({tempo:true,
 list:$('nba-lines-list'),status:$('nba-lines-status'),button:$('load-nba-lines'),document,
 onChange:snapshot=>{
  nbaSnapshot=snapshot;
  if(!$('nba-lines').hidden){render();if($('detail').open)drawDetail();}
 }
});

let scores=null,scoreRequest,scoreFailure=false,nextSchedule=Infinity;
function loadScores(state,background=false){
 scoreRequest?.abort();
 if(!background)scores=null;
 nextSchedule=Infinity;scoreFailure=false;
 const league=state.sport;
 if(!['NHL','MLB','NCAAB','NCAAF','NBA','NFL','WNBA','MLS','EPL'].includes(league))return;
 nextSchedule=Date.now()+240000;
 const only=state.kind==='props'||league==='NFL'&&state.scope.period==='game';
 const controller=scoreRequest=new AbortController();
 const read=async scheduleOnly=>{
  const r=await fetch('/api/dashboard?recentScores='+league+(scheduleOnly?'&scheduleOnly=1':''),
   {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
  if(!r.ok)throw Error('No scores');
  return r.json();
 };
 read(only).catch(async error=>{
  if(only||controller.signal.aborted)throw error;
  // A history outage must not prevent verification of upcoming fixtures.
  return {...await read(true),historyUnavailable:true};
 }).then(data=>{
   if(controller!==scoreRequest||controller.signal.aborted)return;
   if(data?.league!==league||!Array.isArray(data.games))throw Error('No scores');
   scores=data;
   if(data.historyUnavailable||data.missingUpcomingDates){scoreFailure=!!data.historyUnavailable;nextSchedule=Date.now()+60000;}
   if(loader.state.status==='ready'){render();if($('detail').open)drawDetail();}
  }).catch(()=>{ if(controller===scoreRequest&&!controller.signal.aborted){
   scoreFailure=true;nextSchedule=Date.now()+60000;
   if(loader.state.status==='ready')render();
  } });
}
function showReports(index){
 const watch=$('return-watch');
 if(!watch||index?.sport!==loader.state.sport)return;
 watch.hidden=false;
 const list=$('return-list'),rows=loader.state.rows;
 const teams=new Set(rows.flatMap(r=>[r.home,r.away]).map(t=>String(t).toLowerCase().replace(/[^a-z0-9]/g,'')));
 const records=[...index.official,...index.recent].filter(r=>!teams.size||teams.has(r.team.toLowerCase().replace(/[^a-z0-9]/g,'')));
 const items=new Map();
 for(const r of records){
  const key=(r.team+r.player).toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!items.has(key))items.set(key,r);
 }
 $('return-summary').textContent='Injury updates · '+(items.size?items.size+' player reports':index.recent.length||index.official.length?'No matching reports':'No fresh reports')+' · '+centralClock.format(index.checked)+' CT';
 $('return-info').textContent='Checks every 30 seconds while this page is visible. Missing reports do not establish availability. '+(loader.state.kind==='games'?'Game context only.':'Workload changes require a matching player and an explicit report.');
 list.replaceChildren();
 for(const r of items.values()){
  add(list,'strong',r.player+' · '+r.team+' · '+r.status);
  add(list,'p',(r.official?'NBA official':'ESPN')+' · '+date(new Date(r.reportedAt).toISOString())+' · '+(r.note||r.reason||'No workload details'),'muted');
 }
}
const monitor=createReturnMonitor({onChange:index=>{
 if(loader.state.sport!==index.sport)return;
 showReports(index);
 if(loader.state.status==='ready'){render();if($('detail').open)drawDetail();}
}});
let requestedEvent=null,requestedQuote=null;
const loader=createResearchLoader({onChange:state=>{

 if($('nba-lines'))$('nba-lines').hidden=state.sport!=='NBA'||state.kind!=='games'||state.scope?.period!=='game';
 if(state.status==='loading'){
  loadScores(state);
  if($('return-watch'))$('return-watch').hidden=true;
  monitor.check(state.sport);
 }
 if(monitor.index)showReports(monitor.index);
 if(state.status==='loading'&&$('nba-lines')&&!$('nba-lines').hidden)refreshNba(true);
 if(state.status==='loading'){$('detail').close();selected=null;}else {
  populate();
  if(requestedEvent&&state.status==='ready'){
   if([...$('game').options].some(o=>o.value===requestedEvent)){
    $('game').value=requestedEvent;
    $('research-filters').hidden=false;
    $('research-filter-toggle').setAttribute('aria-expanded','true');
   }
   requestedEvent=null;
  }
 }

 render();

 if(state.status==='ready'&&requestedQuote){
  const match=liveRows().find(r=>r.id===requestedQuote&&r.eventID===new URLSearchParams(location.search).get('event'));
  requestedQuote=null;
  if(match?.available&&match.freshness==='CURRENT'&&!match.quoteConflict&&Date.parse(match.startsAt)>Date.now())openDetail(match);
  else {
   const notice=document.createElement('p');
   notice.className='play-risk';
   notice.setAttribute('role','status');
   notice.textContent='That Board line is no longer current. Check the latest prices below.';
   $('research-board').before(notice);
   notice.scrollIntoView({block:'center'});
  }
 }else if(state.status==='ready'&&selected&&$('detail').open){
  const updated=state.rows.find(row=>row.id===selected.id);
  if(updated){selected=updated;drawDetail();}else $('detail').close();
 }

}});

function button(parent,text,handler){const node=add(parent,'button',text);node.type='button';node.onclick=handler;return node;}

function current(row){
 if(row.liveStatus||row.scheduleSource||row.scheduleConflict){
  const original=loader.state.rows.find(r=>r.id===row.id);
  if(!original)return {...row,available:false,model:null,market:null,nflForecast:null,status:'UNAVAILABLE'};
  row=original;
 }
 const base=row.supplemental?{...row,model:null,status:'QUOTE ONLY',reason:row.originalReason,supplemental:false,returnLabel:null}:row;
 const now=Date.now(),resolved=reconcileStart(base,scores,now);
 if(resolved.scheduleConflict)return {...refreshResearchRow(resolved),model:null,nflForecast:null,
  status:'QUOTE ONLY',reason:'Schedule conflict. Awaiting a unique upcoming game.'};
 const fresh=primaryEstimate(resolved);
 const status=statusFor(fresh,monitor.index,now);
 const ready=fresh.propReadiness;
 // Only a newer official report for this game can supersede a cached NBA designation.
 if(status?.official&&status.active&&ready?.availability&&ready.availability.status!=='SOURCE_CONFLICT'&&
    status.reportedAt>Date.parse(ready.availability.publishedAt)){
  fresh.propReadiness={...ready,availability:{...ready.availability,status:'AVAILABLE',publishedAt:new Date(status.reportedAt).toISOString(),sourceUrl:null,reason:null},
   summary:'Updated official availability · Available. Workload and participation remain separate.'};
 }
 return adjustedReturn(supplementalEstimate(fresh,scores,now),status);
}
function primaryEstimate(row){
 // Recompute on each render, including saved quotes and expired snapshots.
 const base=row.nbaLineEstimate?{...row,model:null,fullGameLine:null,projectedScore:null,nbaLineEstimate:false,rankHold:null,forecastDecision:null,availability:null,status:'QUOTE ONLY',reason:'Refresh forecasts and prices for a current estimate.'}:row;
 const fresh=refreshResearchRow(base);
 if(fresh.sport==='NFL'&&fresh.kind==='games'&&loader.state.scope?.period==='game'&&fresh.period!=='1h'){
  const result=nflGameResearch(fresh,loader.state.nflSnapshot);
  const model=result.probability??null;
  return {...fresh,nflForecast:result,model,productionEligible:false,
   status:fresh.status==='UNAVAILABLE'?'UNAVAILABLE':model===null?'QUOTE ONLY':'SHADOW',reason:result.reason};
 }
 if(fresh.sport!=='NBA'||fresh.kind!=='games'||!['game','unverified'].includes(fresh.period)||fresh.available!==true||fresh.quoteConflict)return fresh;
 const snapshot=nbaForecastSnapshot(nbaSnapshot);
 const estimate=withGameEstimate(fresh,snapshot.rows);
 const hold=nbaGameHold(estimate);
 if(hold&&estimate.period==='game')return {...estimate,nbaLineEstimate:true,model:null,fullGameLine:null,projectedScore:null,
  status:'QUOTE ONLY',productionEligible:false,rankHold:hold,reason:'Unranked · '+hold};
 if(estimate.nbaLineEstimate||estimate.model!=null)return estimate;
 return {...fresh,reason:snapshot.state==='fresh'?'No matching forecast for these teams, tipoff and market.':$('nba-lines-status').textContent};
}

function liveRows(){return latestResearchObservations(loader.state.rows).map(current);}
function savedCurrent(row,live){
 const latest=live.get(row.id);if(latest)return latest;
 const scope=loader.state.scope,inScope=!scope||(row.period||'game')===scope.period&&scope.markets.includes(row.marketType)&&(row.lineType!=='ALTERNATE'||scope.includeAltLines);
 if(inScope&&row.sport===loader.state.sport&&(row.kind||'props')===loader.state.kind&&loader.state.status==='ready')return {...row,available:false,model:null,market:null,status:'UNAVAILABLE',reason:'This saved quote is no longer present in the current response.',priceQuote:row.priceQuote?{...row.priceQuote,available:false}:null};
 return row;
}
function sourceRows(){const rows=liveRows(),live=new Map(rows.map(r=>[r.id,r]));return (shortlist?[...saved.values()].filter(r=>r.sport===loader.state.sport&&(r.kind||'props')===loader.state.kind).map(r=>savedCurrent(r,live)):rows).map(current).filter(r=>Date.parse(r.startsAt)>Date.now());}
function comparisonIndex(){return compareResearchPrices(liveRows());}
function appendComparison(parent,row,comparison){

 const block=add(parent,'div',undefined,'price-comparison');

 if(!comparison||comparison.eligibleBooks<2){add(block,'strong',comparison?.eligibleBooks===1?'Only one comparable book':'Price comparison unavailable');add(block,'p','Needs fresh, complete sportsbook prices for this exact selection.');return;}

 add(block,'strong',comparison.best?'BEST OBSERVED PRICE':'Compare the exact price');

 add(block,'p',`${comparison.eligibleBooks} comparable books · best observed ${odds(comparison.bestOdds)}`);

 add(block,'p',comparison.referenceProbability===null?'Market reference needs more other-book coverage.':`Market reference: ${pct(comparison.referenceProbability)} · ${comparison.referenceBooks.length} other ${comparison.referenceKind==='sharp'?'sharp ':''}books`);

 add(block,'small','Verify your account access and current price. This is a market comparison, not a forecast or a cleared play.');

}

function populate(){for(const [id,key,title] of [['book','book','All platforms'],['market','marketType','All markets'],['game','eventID','All games']]){const select=$(id),previous=select.value;select.replaceChildren();const first=add(select,'option',title);first.value='';const rows=sourceRows(),configured=id==='book'?(loader.state.bookCoverage?.configured??[]):[];for(const value of [...new Set([...rows.map(r=>r[key]),...configured])].filter(Boolean).sort()){const row=rows.find(r=>r[key]===value);const name=id==='game'?`${row?.away||'Away'} @ ${row?.home||'Home'}`:id==='book'?bookLabel(value):researchMarketLabel(value);const opt=add(select,'option',name);opt.value=value;}if([...select.options].some(o=>o.value===previous))select.value=previous;}}
function renderCoverage(state,rows){

 const target=$('platform-coverage'),expanded=target.querySelector('details')?.open||false;target.replaceChildren();

 const books=state.bookCoverage?.configured;if(!Array.isArray(books)||state.status!=='ready'){target.hidden=true;return;}target.hidden=false;

 add(target,'h2','Platform coverage & payout checks');add(target,'p',`${researchPeriodLabel(state.scope?.period||'game')} · ${state.scope?.includeAltLines?'main and alternate lines':'main lines'}. Available books and lines depend on current provider coverage. This refresh may omit games or markets. A fresh line or complete price pair does not clear a play.`,'muted');

 const details=add(target,'details');details.open=expanded;add(details,'summary',books.length+' monitored or observed platforms · view coverage');const grid=add(details,'div',undefined,'platform-grid');

 for(const book of books){const subset=rows.filter(r=>r.book===book),card=add(grid,'article',undefined,'platform-item');add(card,'h3',bookLabel(book));add(card,'strong',`${subset.length} observations · ${subset.filter(r=>r.freshness==='CURRENT'&&r.available!==false).length} fresh`);const type=platformType(book);add(card,'p',!subset.length?'No available '+state.sport+' '+(state.kind==='games'?'game':'prop')+' lines returned for this platform.':type==='dfs'?'Entry payout and pick rules still required.':type==='exchange'?'Contract identity, executable price, depth and fees still required.':`${subset.filter(r=>r.priceCheck?.status==='COMPARABLE').length} prices have a fresh matching opposite side.`);}

}

function renderShortlist(){
 const target=$('shortlist-review');target.replaceChildren();target.hidden=!saved.size;if(target.hidden)return;
 const live=new Map(liveRows().map(row=>[row.id,row]));
 const summary=summarizeShortlist([...saved.values()].map(row=>savedCurrent(row,live)));
 add(target,'h2','Shortlist overlap');
 add(target,'p',`${summary.quoteCount} upcoming quote${summary.quoteCount===1?'':'s'} · ${summary.selectionCount} selection${summary.selectionCount===1?'':'s'} across ${summary.gameCount} game${summary.gameCount===1?'':'s'}`);
 add(target,'p','Current page shortlist only, across all saved sports and views; not linked tickets or accounts. Filters do not change these counts.','muted');
 if(summary.repeatedSelections.length){
  add(target,'h3','Repeated selections across platforms');const list=add(target,'ul');
  for(const row of summary.repeatedSelections)add(list,'li',`${row.player} · ${label(row.marketType)} · ${row.side} ${row.line??''} · ${label(row.period)}: ${row.books.length} platforms (${row.books.map(bookLabel).join(', ')}). These quotes repeat one selection; they do not diversify it.`,'duplicate-selection');
  add(target,'p','Matching selection details do not verify identical platform settlement rules.','muted');
 }
 if(summary.sharedGames.length){
  add(target,'h3','Multiple selections from the same game');const list=add(target,'ul');
  for(const game of summary.sharedGames)add(list,'li',`${game.sport} · ${game.away||'Away unavailable'} @ ${game.home||'Home unavailable'}: ${game.selectionCount} selections share this game. One game can affect several selections.`,'shared-game');
 }
 if(summary.excludedCount)add(target,'p',`${summary.excludedCount} saved quotes have started and are excluded from these counts.`,'muted');
 if(summary.unidentifiedCount)add(target,'p',`${summary.unidentifiedCount} saved quotes have incomplete game or selection identity and are not counted. Overlap may be missing.`,'muted');
 add(target,'p','These are counts, not joint win probabilities or money at risk. Selections from different games are not proven independent.','muted');
}

function conditionalPrice(row){
 const value=row.priceCheck?.conditionalMarketProbability;
 if(!Number.isFinite(value)||row.available!==true||row.quoteConflict||row.freshness!=='CURRENT')return null;
 if(Number.isFinite(row.nflForecast?.conditional))return row.marketType==='moneyline'?'All percentages exclude ties':'All percentages exclude pushes';
 return 'No-vig market '+pct(value)+(row.marketType==='moneyline'?' excluding ties':' excluding pushes');
}
function scheduleNote(row){
 const other=row.scoreboardTime===Date.parse(row.startsAt)?row.quotedStartsAt:new Date(row.scoreboardTime).toISOString();
 return row.scheduleSource+' schedule confirmed · '+tipoff(row.startsAt)+' · '+(row.scheduleSource==='NHL'&&row.scoreboardTime!==Date.parse(row.startsAt)?'Scoreboard':'Quote')+' listed '+tipoff(other);
}
function gameLabel(row,side){
 return row.kind==='games'?side:[row.player,side].join(' · ');
}
function quoteOption(parent,row,comparisons){
 const isGame=row.kind==='games';
 const option=add(parent,'article',undefined,'target-player-card quote-option'+(isGame?' game-quote-card':''));option.dataset.quoteId=row.id;
 const unavailable=row.available===false||row.quoteConflict;
 const meta=add(option,'div',undefined,'target-card-meta');
 const match=add(meta,'span',[row.sport==='NCAAF'?'CFB':row.sport,isGame?null:`${row.away||'Away unavailable'} vs ${row.home||'Home unavailable'}`,tipoff(row.startsAt)].filter(Boolean).join(' · '),'target-card-game');match.title=date(row.startsAt);
 add(meta,'span',unavailable?'UNAVAILABLE':'NOT CLEARED','badge '+(unavailable?'unavailable':'neutral'));
 const identity=add(option,'div',undefined,'target-player-identity'+(isGame?' is-game':''));
 if(!isGame){const portrait=add(identity,'img',undefined,'target-player-portrait');applyPlayerPortrait(portrait,row.playerID,null,row);}
 const copy=add(identity,'div',undefined,'target-player-copy');
 if(isGame)appendGameMatchup(copy,{sport:row.sport,away:{name:row.away||'Away unavailable',id:row.awayID},home:{name:row.home||'Home unavailable',id:row.homeID}});
 else add(copy,'h3',displayPlayerName(row.player,row.playerID).name,'player-name');
 const side=row.kind==='games'&&['HOME','AWAY'].includes(row.side)?row.player:label(row.side).toLowerCase().replace(/^./,c=>c.toUpperCase());
 add(copy,'p',`${side} ${row.line??(row.kind==='games'?'':'N/A')} ${researchMarketLabel(row.marketType)}`.replace(/\s+/g,' ').trim(),'selection target-card-selection');
 add(copy,'p',quoteScope(row),'quote-scope');
 add(copy,'p',`${bookLabel(row.book)} · ${unavailable?'Quote unavailable':priceLabel(row)}`,'quote target-card-book');
 if(row.weatherRisk?.label)add(option,'p',row.weatherRisk.label,row.weatherRisk.hold?'market-risk':'market-meta');
 const compare=add(option,'div',undefined,'comparison target-card-metrics');
 for(const [name,value] of quoteMetrics(row,comparisons.get(row.id))){
  const cell=add(compare,'div');const label=add(cell,'small',name);
  if(name==='No-vig market')label.title='Market probability with bookmaker margin removed (no vig)';
  add(cell,'strong',value);
 }
 if(!compare.childElementCount)compare.remove();
 if(!unavailable&&row.model==null&&Number.isFinite(comparisons.get(row.id)?.referenceProbability))
  add(option,'p','Median of '+comparisons.get(row.id).referenceBooks.length+' other books at this line. Price gap only, no independent edge.','market-meta');
 if(conditionalPrice(row))add(option,'p',conditionalPrice(row),'market-meta');
 if(!unavailable&&row.market==null&&!conditionalPrice(row)&&row.priceCheck?.summary)add(option,'p',row.priceCheck.summary,'market-meta');
 if(row.fullGameLine&&!unavailable){
  const title=row.marketType==='moneyline'?'Full-game model':row.marketType==='total'?'Full-game total':'Full-game spread';
  if(row.marketType!=='moneyline'||row.model==null)add(option,'p',title+' · '+row.fullGameLine,'muted');
  if(row.model==null)add(option,'p','Price comparison withheld','muted');
 }
 add(option,'p',unavailable?(row.quoteConflict?'Conflicting observations; current price withheld.':'Latest quote unavailable.'):isGame||row.supplemental||row.liveStatus?(row.reason||'Game quote comparison. Model approval and availability unverified.'):shortReason(row.reason,'Model approval and availability unverified.'),'target-card-reason');
 appendMatchupEvidence(option,row,{sport:row.sport||loader.state.sport});
 const research=add(option,'details',undefined,'target-research-details');research.dataset.researchGroup='quote:'+row.id;research.open=expandedGroups.has(research.dataset.researchGroup);
 const summary=add(research,'summary');summary.dataset.focusKey='research:'+row.id;add(summary,'span','Research & matchup details');icon(summary,'chevron-down','target-research-chevron');
 const content=add(research,'div',undefined,'target-research-content');
 if(row.reason)add(content,'p',row.reason,'research-decision-reason');
 add(content,'p',`${date(row.startsAt)} · ${quoteScope(row)} · Quote observed ${date(row.updatedAt)}`,'quote-state');
 if(unavailable)add(content,'p',row.quoteConflict?'Conflicting observations · price withheld':'Latest quote unavailable','quote-state');
 else{
  const comparison=comparisons.get(row.id);
  if(comparison?.best){const detail=add(content,'details',undefined,'price-comparison');detail.dataset.researchGroup='compare:'+row.id;detail.open=expandedGroups.has(detail.dataset.researchGroup);const bestSummary=add(detail,'summary','Best observed price');bestSummary.dataset.focusKey='compare:'+row.id;add(detail,'p',`${comparison.eligibleBooks} comparable books · best observed ${odds(comparison.bestOdds)}`);add(detail,'p',comparison.referenceProbability===null?'Market reference needs more other-book coverage.':`Market reference: ${pct(comparison.referenceProbability)} · ${comparison.referenceBooks.length} other ${comparison.referenceKind==='sharp'?'sharp ':''}books`);}
  if(['dfs','exchange'].includes(row.platformType))add(content,'small',row.platformType==='dfs'?'Entry payout required · indicative odds are not a bet price.':'Executable contract price and fees unverified.','quote-state');
  else if(row.freshness!=='CURRENT')add(content,'small',`${row.freshness} quote · ${date(row.updatedAt)}`,'quote-state');
 }
 const actions=add(content,'div',undefined,'actions');
 const detail=button(actions,'Why isn’t this cleared?',()=>openDetail(row));detail.dataset.focusKey='detail:'+row.id;
 const builder=button(option,'Add to builder',()=>{
  const caption=[row.sport,row.away+' @ '+row.home,gameLabel(row,side),row.line,researchMarketLabel(row.marketType),quoteScope(row),bookLabel(row.book),priceLabel(row)].filter(x=>x!=null).join(' · ');
  const latest=current(row);
  const figures=quoteMetrics(latest,comparisonIndex().get(row.id)).map(([name,value])=>name+' '+value);
  if(conditionalPrice(latest))figures.push(conditionalPrice(latest));
  const snapshot=figures.length?' · Research snapshot '+date(new Date().toISOString())+' · '+figures.join(' · '):'';
  builder.textContent=addLeg({...latest,...playContext(latest)},caption+snapshot+(latest.scheduleSource?' · '+scheduleNote(latest):''));
  updateBuilder();
  if(!option.querySelector('.open-builder')&&readDrafts().legs.length){
   add(option,'a','Open '+$('builder-link').textContent,'open-builder').href=$('builder-link').href;
  }
 });
 builder.disabled=row.scheduleConflict||unavailable||row.freshness!=='CURRENT'||!['game','reg','1h'].includes(row.period);
 if(builder.disabled)builder.title='Requires a current quote with a verified period';
 const save=button(actions,saved.has(row.id)?'Remove saved':'Shortlist +',()=>{if(saved.has(row.id))saved.delete(row.id);else if(row.available!==false&&!row.quoteConflict)saved.set(row.id,structuredClone(row));render();});save.dataset.focusKey='save:'+row.id;save.disabled=row.available===false&&!saved.has(row.id);save.setAttribute('title',`${saved.has(row.id)?'Remove saved':'Shortlist'} ${row.player} ${row.side} ${row.line??''} ${label(row.marketType)} at ${bookLabel(row.book)}`);
}
// Use only quotes surviving the active filters. Never synthesize a missing price.
function nbaOpposite(row,sorted){
 if(row.kind!=='games'||row.sport!=='NBA'||row.period!=='game'||!row.eventID)return;
 const opposite={HOME:'AWAY',AWAY:'HOME',OVER:'UNDER',UNDER:'OVER'}[row.side];
 if(!opposite||!['moneyline','spread','total'].includes(row.marketType))return;
 if(row.marketType!=='moneyline'&&!Number.isFinite(row.line))return;
 const line=row.marketType==='spread'?-row.line:row.line;
 return sorted.find(q=>q.side===opposite&&q.line===line&&q.lineType===row.lineType&&
  q.away===row.away&&q.home===row.home&&q.eventID===row.eventID&&q.period===row.period&&
  q.marketType===row.marketType&&q.available===true&&!q.quoteConflict&&q.freshness==='CURRENT');
}

function nbaGameNotes(parent,first,markets,index){
 const estimate=markets.flatMap(g=>g.rows).find(r=>r.nbaLineEstimate&&r.rotationNote);
 if(estimate)add(parent,'p','Research only · '+estimate.rotationNote,'market-meta');
 if(index?.sport!=='NBA')return;
 const normalize=t=>String(t).toLowerCase().replace(/[^a-z0-9]/g,'');
 const teams=new Set([first.home,first.away].filter(Boolean).map(normalize));
 const seen=new Set();
 for(const r of [...index.official,...index.recent]){
  const key=normalize(r.team)+'/'+normalize(r.player);
  if(!teams.has(normalize(r.team))||seen.has(key)||!r.player)continue;
  seen.add(key);
  if(!/questionable|doubtful|game.time decision|^gtd$/i.test(r.status))continue;
  add(parent,'p',[r.player,r.status,r.team,r.official?'NBA official':'ESPN',date(new Date(r.reportedAt).toISOString())].join(' · '),'market-risk');
 }
}

function updateBuilder(){
 const link=$('builder-link');
 link.href='/slips.html?sport='+encodeURIComponent(loader.state.sport)+'#builder';
 link.textContent='Builder · '+readDrafts().legs.length+'/8';
}
window.addEventListener('storage',updateBuilder);
window.addEventListener('pageshow',updateBuilder);
$('forecast-link').onclick=event=>{
 event.preventDefault();
 $('nba-lines').open=true;
 $('nba-lines').scrollIntoView();
};
function render(){
 updateBuilder();
 $('forecast-link').hidden=$('nba-lines').hidden;
 const state=loader.state;reviewedGames.update(state);
 $('leagues-link').hidden=state.kind!=='games';
 $('leagues-link').onclick=()=>{$('other-league').querySelector('details').open=true;};
 $('review-link').hidden=state.kind!=='games'||!['NBA','NFL','NHL','NCAAF','MLB'].includes(state.sport);
 $('review-link').textContent=state.sport==='NCAAF'?'Reviews + CFB ↓':'Reviews ↓';
 $('apply-scope').disabled=state.status==='loading';
 $('scope-note').hidden=state.scope?.period==='game'&&!state.scope.includeAltLines;
 $('scope-note').textContent=`${researchPeriodLabel(state.scope?.period||'game')} · ${state.scope?.includeAltLines?'main and alternate quotes':'main quotes'} loaded separately. ${state.scope?.period==='1h'?'First-half estimates are not validated. ':state.kind==='games'?'Full-game and regulation quotes retain their exact period on each selection. ':''}Available markets depend on the quotes returned by each platform.`;
 const all=sourceRows(),comparisons=comparisonIndex();
 const rows=filterResearch(all,{query:$('query').value,book:$('book').value,market:$('market').value,freshness:$('freshness').value,side:$('side').value,game:$('game').value,status:$('research-status').value}).filter(row=>!$('best-prices').checked||comparisons.get(row.id)?.best);
 rankingRows=rows;drawRankings();
 const allGroups=groupResearchRows(all),groups=sortResearchGroups(groupResearchRows(rows),$('sort').value);
 $('refresh').disabled=state.status==='loading';$('count').textContent=state.status==='ready'?allGroups.length:'—';$('modeled').textContent=state.status==='ready'?allGroups.filter(g=>g.rows.some(r=>(r.model!=null||Number.isFinite(r.nflForecast?.conditional))&&r.available!==false)).length:'—';$('fresh').textContent=state.status==='ready'?allGroups.filter(g=>g.rows.some(r=>r.freshness==='CURRENT'&&r.available!==false)).length:'—';$('saved-count').textContent=saved.size;
 const coverage=$('metric-coverage');
 coverage.hidden=!groups.length;
 if(groups.length){
  const complete=groups.filter(g=>g.rows.some(hasComparison)).length;
  const priced=groups.filter(g=>g.rows.some(r=>r.available!==false&&r.freshness==='CURRENT'&&(Number.isFinite(r.market)||Number.isFinite(r.priceCheck?.conditionalMarketProbability)))).length;
  coverage.textContent=state.nflSnapshot?.loading?'Loading NFL forecasts · '+groups.length+' markets · Prices available':complete+' of '+groups.length+' markets with model and edge · '+priced+' with no-vig prices · Research only';
  const single=groups.filter(g=>g.rows.some(r=>hasComparison(r)&&offeredPrice(r)!==null)&&!g.rows.some(r=>hasComparison(r)&&Number.isFinite(r.market))).length;
  if(single)coverage.textContent+=' · '+single+' use break-even odds including the book margin';
  const archived=groups.filter(g=>g.rows.some(hasComparison)&&g.rows.every(r=>!hasComparison(r)||r.supplemental&&!r.returnLabel&&r.historyMatch?.season)).length;
  const scenarios=groups.filter(g=>g.rows.some(r=>hasComparison(r)&&r.returnLabel)).length;
   const held=groups.filter(g=>g.rows.some(r=>r.liveStatus)&&g.rows.every(r=>r.model==null)).length;
  if(held)coverage.textContent+=' · '+held+' awaiting player evidence';
  if(scenarios)coverage.textContent+=' · '+scenarios+' return scenarios';
  if(archived)coverage.textContent=coverage.textContent.replace('markets with model and edge','markets with comparisons')+' · '+(complete-archived)+' with model and edge · '+archived+' historical only';
  if(state.scope.includeAltLines){
   const alts=rows.filter(r=>r.lineType==='ALTERNATE'&&r.available&&r.freshness==='CURRENT');
   coverage.textContent+=alts.length?' · '+alts.length+' alternate prices':' · No current alternates returned. Main lines only.';
  }
  coverage.textContent+=' · Auto-refresh on';
  if(complete<groups.length&&scoreFailure)coverage.textContent+=state.kind==='props'?' · Schedule unavailable':' · Recent score history unavailable';
 }
 const study=$('nfl-study');
 if(study){
  study.hidden=state.sport!=='NFL'||state.kind!=='games'||state.scope?.period!=='game'||shortlist;
  if(!study.hidden){
   renderStudy(study,add,pct);
   if(!study.dataset.initialized){
    study.open=all.some(r=>r.away===houPhi.away&&r.home===houPhi.home&&Date.parse(r.startsAt)===Date.parse(houPhi.kickoff));
    if(state.status==='ready')study.dataset.initialized='true';
   }
  }
 }
 renderCfbSummary(state,all);renderShortlist();
 const isCfb=state.sport==='NCAAF'&&state.kind==='games';$('play-readiness').textContent=isCfb?'CFB predictions · research only':state.kind==='games'?'Game quotes · research only':'Player props · research only';for(const p of $('play-readiness').parentElement.querySelectorAll('p'))p.hidden=state.kind==='games';
 $('research-board').textContent=`${state.sport==='NCAAF'?'CFB':state.sport} ${state.kind==='games'?'Game Markets':'Player Props'}`;
 const home={NBA:'/nba.html',NFL:'/nfl.html',MLB:'/dashboard'}[state.sport];
 $('research-home').hidden=false;
 $('research-home').href=home||'/nba.html';
 $('research-home').textContent=home?'Board':'NBA Board';
 $('mlb-props').hidden=state.sport!=='MLB';
 document.querySelector('[data-kind="props"]').hidden=!RESEARCH_PROP_MARKETS[state.sport];
 const shell=document.querySelector('[data-edge-shell]');if(shell){
  shell.dataset.edgeSport=state.sport;
  shell.querySelector('.edge-view-nav a:last-child').href='/slips.html?sport='+encodeURIComponent(state.sport);
 }
 $('shortlist-toggle').textContent=shortlist?'Back to board':'View shortlist';$('shortlist-toggle').setAttribute('aria-pressed',String(shortlist));
 for(const tab of document.querySelectorAll('[data-sport]')){tab.setAttribute('aria-pressed',String(tab.dataset.sport===state.sport));}
 for(const tab of document.querySelectorAll('[data-kind]'))tab.setAttribute('aria-pressed',String(tab.dataset.kind===state.kind));$('other-league').hidden=state.kind!=='games';
 renderCoverage(state,liveRows().filter(r=>Date.parse(r.startsAt)>Date.now()));
 $('status').textContent=(state.message?`${state.message} `:'')+(state.status==='ready'||shortlist?`${groups.length} matching ${shortlist?'shortlisted':'research'} markets · ${rows.length} quote sides · ${state.sport} · Last refresh ${date(state.generatedAt)}`:'');
 const target=$('cards'),active=document.activeElement,focused=active?.dataset?.focusKey;
 const priorQuotes=target.querySelectorAll('.quote-option');
 // Retain the last visible reading position through the loader's empty state.
 // Closed ancestors do not qualify, even if a child disclosure retains `open`.
 if(priorQuotes.length){viewedQuotes.clear();for(const option of priorQuotes){const research=option.querySelector('.target-research-details');if(withinOpenDisclosures(option,target)&&(research?.open||option.contains(active)))viewedQuotes.add(option.dataset.quoteId);}}
 for(const detail of target.querySelectorAll('[data-research-group]')){if(detail.open)expandedGroups.add(detail.dataset.researchGroup);else expandedGroups.delete(detail.dataset.researchGroup);}
 preserveDeepDives(target);target.replaceChildren();$('more').hidden=groups.length<=shown;
 if(state.emptySchedule&&!shortlist){
  add(target,'div','No '+state.sport+' games scheduled in the next 48 hours.','empty');
  return;
 }
 if(!groups.length){add(target,'div',state.status==='loading'&&!shortlist?'Fetching quotes and research estimates…':state.status==='error'&&!shortlist?'Quotes could not be loaded. This does not mean every market is AVOID.':shortlist?'No upcoming shortlisted markets match these filters. Shortlists are kept only for this page session.':all.length?'No markets match these filters.':'No upcoming quotes were returned. Coverage may be unavailable or outside the provider window.','empty');return;}
 const fixtures=new Map();
 for(const group of groups){
  const r=group.rows[0];
  const player=r.playerID||r.participant||r.player;
  const key=r.eventID&&(r.kind==='games'||player&&r.player!=='Player unavailable')?
   JSON.stringify([r.provider,r.sport,r.eventID,r.quotedStartsAt??r.startsAt,r.away,r.home,r.kind==='games'?null:player]):group.key;
  if(!fixtures.has(key))fixtures.set(key,[]);
  fixtures.get(key).push(group);
 }
 $('more').hidden=fixtures.size<=shown;
 const sections=[...fixtures.values()];
 if(state.kind==='props'&&$('sort').value==='time'){
  const rank=markets=>markets.some(g=>g.rows.some(r=>hasComparison(r)&&r.matchupIdentityStatus==='VERIFIED'))?0:
   markets.some(g=>g.rows.some(hasComparison))?1:2;
  sections.sort((a,b)=>Date.parse(a[0].startsAt)-Date.parse(b[0].startsAt)||rank(a)-rank(b));
 }
 for(const markets of sections.slice(0,shown)){
  const first=markets[0].rows[0],game=first.kind==='games';
  const items=[];
  const parent=game?add(target,'article',undefined,'fixture-card'):target;
  if(!game&&markets.length>1){
   const head=add(target,'h3',displayPlayerName(first.player,first.playerID).name+' · '+markets.length+' markets','prop-section');
   const toggle=button(head,'Hide',()=>{
    const hide=toggle.getAttribute('aria-expanded')==='true';
    for(const item of items)item.hidden=hide;
    toggle.textContent=hide?'Show':'Hide';
    toggle.setAttribute('aria-expanded',String(!hide));
    if(hide)collapsed.add(markets[0].key);else collapsed.delete(markets[0].key);
   });
   toggle.setAttribute('aria-expanded',String(!collapsed.has(markets[0].key)));
   if(collapsed.has(markets[0].key))toggle.textContent='Show';
  }
  if(game){
   const title=add(parent,'div',undefined,'fixture-title');
   appendGameMatchup(title,{sport:first.sport,away:{name:first.away,id:first.awayID},home:{name:first.home,id:first.homeID},separator:'at',compact:true});
   add(title,'span',tipoff(first.startsAt)+' · Research only','fixture-time');
   if(first.scheduleSource)add(parent,'p',scheduleNote(first),'market-meta');
   if(first.scheduleConflict)
    add(parent,'p','Start times differ between the scoreboard and the quote. Model and edge withheld.','market-risk');
   if(first.nflForecast?.game)appendNflForecast(parent,first,first.nflForecast.game,add);
   else if(first.nflForecast)add(parent,'p',first.nflForecast.reason,'market-meta');
   const projection=markets.flatMap(g=>g.rows).find(r=>r.projectedScore&&r.period==='game');
   if(projection)add(parent,'p','Projected score · '+projection.projectedScore);
   if(first.sport==='NBA')nbaGameNotes(parent,first,markets,monitor.index);
  }
  for(const group of markets){
  const priority=r=>r.available===false||r.quoteConflict?20:r.freshness!=='CURRENT'?19:
   ((Number.isFinite(r.model)&&Number.isFinite(r.market)||Number.isFinite(r.nflForecast?.conditional))?0:hasComparison(r)?2:Number.isFinite(comparisons.get(r.id)?.referenceProbability)?4:Number.isFinite(r.market)?8:12)+
   (r.lineType==='ALTERNATE'?2:0)+(comparisons.get(r.id)?.best?0:1);
  const gap=r=>hasComparison(r)&&Number.isFinite(r.model)&&Number.isFinite(r.market)?r.model-r.market:-Infinity;
  const sorted=[...group.rows].sort((a,b)=>($('sort').value==='gap'?gap(b)-gap(a):0)||priority(a)-priority(b)||(a.line??0)-(b.line??0)||bookLabel(a.book).localeCompare(bookLabel(b.book))||(['OVER','HOME'].includes(a.side)?0:1)-(['OVER','HOME'].includes(b.side)?0:1));
  const row=sorted[0],card=add(parent,'details',undefined,'player-market-row research-market');card.dataset.marketKey=group.key;card.dataset.researchGroup='market:'+group.key;card.open=expandedGroups.has(card.dataset.researchGroup);
  if(!game&&markets.length>1){
   items.push(card);
   card.hidden=collapsed.has(markets[0].key);
   card.classList.add('grouped-market');
  }
  const head=add(card,'summary',undefined,'player-row-summary');head.dataset.focusKey='market:'+group.key;
  const heading=add(head,'span',undefined,'player-row-copy');
  const identity=game?heading:add(heading,'span',undefined,'ink-summary-identity');
  if(!game)appendSummaryPortrait(identity,row.playerID,row);
  const name=add(identity,'span',game?researchMarketLabel(row.marketType):displayPlayerName(row.player,row.playerID).name,'player-row-heading');
  name.setAttribute('role','heading');name.setAttribute('aria-level','3');
  if(!game){
   const team=row.matchupIdentity?.teamId;
   const club=team?getTeamIdentity(row.sport,{id:team}).canonicalName:null;
   const label=row.matchupIdentityStatus!=='CONFLICT'&&Date.parse(row.rosterLabel?.expiresAt)>Date.now()&&(!club||club===row.rosterLabel.team)?row.rosterLabel:null;
   const position=row.matchupIdentity?.position||label?.position;
   add(heading,'span',[row.matchupIdentityStatus==='CONFLICT'?'Team unverified':club||row.verifiedTeam||label?.team,position||'Position unverified',tipoff(row.startsAt)].filter(Boolean).join(' · '),'market-meta');
  }
  if(game&&row.rankHold)add(heading,'span','Unranked · '+row.rankHold,'market-meta');
  const opposite=nbaOpposite(row,sorted);
  for(const selection of opposite?[row,opposite]:[row]){
   const row=selection;
   if(selection===opposite){
    const rule=add(heading,'span',undefined,'market-divider');
    rule.style.cssText='display:block;border-top:1px solid currentColor;opacity:.2;margin:8px 0';
   }
   const side=game&&['HOME','AWAY'].includes(row.side)?row.player:label(row.side);
   const available=row.available!==false&&!row.quoteConflict&&row.freshness==='CURRENT';
   const best=comparisons.get(row.id)?.best&&available;
   add(heading,'span',[game?null:researchMarketLabel(row.marketType),researchPeriodLabel(group.period),side,game&&row.marketType==='spread'&&row.line>0?'+'+row.line:row.line].filter(x=>x!=null).join(' · '),'player-row-market');
   add(heading,'span',(best?'Best same-line price · ':'')+bookLabel(row.book)+' · '+(available?priceLabel(row):'Recheck quote'),'market-price');
   const metrics=quoteMetrics(row,comparisons.get(row.id)).map(([name,value])=>name+' '+(name==='Edge'&&parseFloat(value)>0?'+':'')+value);
   if(conditionalPrice(row))metrics.push(conditionalPrice(row));
   if(!metrics.length)metrics.push(row.freshness!=='CURRENT'?'Refresh quote':row.priceCheck?.summary||row.reason||'No verified price pair');
   if(metrics.length===1&&metrics[0].startsWith('No-vig market'))metrics.push(state.nflSnapshot?.loading?'Forecast loading…':'No matched model');
   if(offeredPrice(row)!==null&&Number.isFinite(row.model))metrics.push('One side only · Includes book margin');
   if(row.nflForecast?.historyOnly)metrics.push('Team history only · QB conflict');
   if(row.model!=null&&(row.supplemental||row.returnLabel))metrics.push(row.kind==='games'?'Recent results':row.returnLabel?row.returnLabel:row.historyMatch?.season?'Historical only · Current role unknown':'Player history');
   if(metrics.length)add(heading,'span',metrics.join(' · '),'market-meta');
  }
  if(Number.isFinite(row.model)&&row.available&&row.freshness==='CURRENT'){
   const {why,risk}=playContext(row);
   add(heading,'span','Research only · '+why,'play-why');
   if(game)add(heading,'span','Main risk · '+risk,'play-risk');
  }
  if(!game){
   if(row.scheduleSource)add(heading,'span',scheduleNote(row),'market-meta');
   if(row.scheduleConflict)add(heading,'span','Schedule conflict · Model and edge withheld','market-risk');
   if(row.weatherRisk?.label)add(heading,'span',row.weatherRisk.label,row.weatherRisk.hold?'market-risk':'market-meta');
   const f=row.context?.features;
   const dvp=f?.defenseVsPosition?.value??row.context?.opponentAllowanceByPosition?.[row.position]?.[row.marketType]?.value;
   const evidence=[];
   if(row.period==='game'&&Number.isFinite(dvp)&&row.matchupIdentity?.position)evidence.push('Opponent vs '+row.matchupIdentity.position+' · '+dvp.toFixed(1)+' '+researchMarketLabel(row.marketType));
   if(row.period==='game'&&Number.isFinite(f?.expectedMinutes?.value))evidence.push(f.expectedMinutes.value.toFixed(1)+' recent min');
   if(row.period==='game'&&Number.isFinite(f?.usageRate?.value))evidence.push('Usage '+pct(f.usageRate.value));
   if(row.period==='game'&&Number.isFinite(row.propReadiness?.projectedMinutes)&&row.propReadiness.projectedMinutes>=0)evidence.push(row.propReadiness.projectedMinutes+' projected min');
   if(evidence.length)add(heading,'span',evidence.join(' · '),'market-meta');
   const risk=row.liveStatus|| (row.returnLabel?'Workload uncertain · Participation unverified':row.historyMatch&&row.supplemental?'ESPN game log · '+row.historyMatch.team+' · Roster name match only. Availability unverified.':row.propReadiness?.summary||(!row.matchupIdentity?'Matchup unverified':'Research only · Check availability'));
   const shortRisk=!row.matchupIdentity&&risk.length>180&&!row.liveStatus?'Identity or role unverified · Open for details':risk;
   add(heading,'span',shortRisk,'market-risk');
  }
  add(head,'span',row.kind==='games'?'Back to markets':'Back to players','player-row-back');icon(head,'chevron-right','player-row-chevron');
  const content=add(card,'div',undefined,'player-market-content');
  const fill=()=>{
   if(content.childElementCount)return;
   quoteOption(content,row,comparisons);
  if(sorted.length>1){const more=add(content,'details',undefined,'more-quotes');more.dataset.researchGroup='quotes:'+group.key;more.open=expandedGroups.has(more.dataset.researchGroup)||sorted.slice(1).some(quote=>viewedQuotes.has(quote.id));const summary=add(more,'summary',`${sorted.length-1} more quote${sorted.length===2?'':'s'} · books & alternate lines`);summary.dataset.focusKey='quotes:'+group.key;const lines=new Set(sorted.map(r=>r.line)),books=new Set(sorted.map(r=>r.book));add(more,'p',`${books.size} platform${books.size===1?'':'s'} · ${lines.size} line${lines.size===1?'':'s'} · ${row.kind==='games'?'All outcomes and alternate lines':'Over/Under and alternate lines'} grouped together`,'group-summary');const rest=add(more,'div',undefined,'group-quotes');for(const quote of sorted.slice(1))quoteOption(rest,quote,comparisons);}
  };
  if(card.open)fill();
  head.addEventListener('click',fill,{once:true});
  card.addEventListener('toggle',()=>{if(card.open)fill();});
 }
 }
 if(focused)for(const action of target.querySelectorAll('[data-focus-key]'))if(action.dataset.focusKey===focused){action.focus({preventScroll:true});break;}
 $('more').textContent=`Show more · ${Math.min(shown,fixtures.size)} of ${fixtures.size} ${state.kind==='games'?'games':'players'}`;
}
function openDetail(row){selected=row;drawDetail();$('detail').showModal();}

function appendCfbExplanation(parent,f){
 const detail=add(parent,'details');add(detail,'summary','Why this winner estimate');
 const rating=n=>Number.isFinite(n)?n.toFixed(0):'unavailable';
 add(detail,'p',`${f.homeName} rating ${rating(f.homeRating)} versus ${f.awayName} rating ${rating(f.awayRating)}. ${f.neutralSite?'Neutral site; no home-field adjustment.':`Verified home venue; ${f.homeAdvantage} rating points for home field.`}`);
 add(detail,'p',`Ratings reflect past wins and opponent strength. Verified games in the last 18 months: home ${f.homeCount??'unavailable'}, away ${f.awayCount??'unavailable'}. Inputs through ${date(f.inputCutoff)}; latest included result ${date(f.latestResultAt)}.`);
 add(detail,'p',`No quarterback, injury, weather or separate defensive-efficiency adjustment. Model ${f.modelVersion}. Prospective testing and review must earn PLAY approval.`);
 return detail;
}
function renderCfbSummary(state,rows){

 const target=$('cfb-summary');target.replaceChildren();target.hidden=state.sport!=='NCAAF'||state.kind!=='games'||state.status!=='ready';if(target.hidden)return;

 add(target,'h2','CFB winner forecasts');

 const unique=currentCfbForecasts(state.cfbSummary?.forecastPayload).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||Math.max(b.homeProbability,b.awayProbability)-Math.max(a.homeProbability,a.awayProbability));
 const evaluated=state.cfbSummary?.evaluation?.holdout;

 add(target,'p',`${unique.length} games with independent estimates · research only, not cleared plays. ${evaluated?`Historical holdout: ${evaluated.n} games, ${(evaluated.accuracy*100).toFixed(1)}% winner accuracy, Brier ${evaluated.brier.toFixed(3)}. This does not establish a sportsbook edge.`:''}`,'muted');

 const tracked=state.cfbSummary?.prospective,coverage=state.cfbSummary?.coverage;
 if(tracked)add(target,'p',`Prospective tracking: ${tracked.captured??0} saved pregame forecasts · ${tracked.n??0} final results · ${coverage?.missedClosedCaptureWindows??0} missed capture windows · ${coverage?.pendingScopeGames??0} games still awaiting capture. This tracks predictions, not placed bets.`,'muted');
 if(!unique.length){add(target,'p','No current verified CFB forecast matches this quote refresh. Book comparisons remain below.');return;}

 const grid=add(target,'div',undefined,'cards');for(const f of unique){const card=add(grid,'article',undefined,'card');add(card,'h3',`${f.awayName} @ ${f.homeName}`);add(card,'p',date(f.startsAt),'match');add(card,'strong',`${f.homeName}: ${pct(f.homeProbability)} · ${f.awayName}: ${pct(f.awayProbability)}`);add(card,'p','Forecast '+date(f.generatedAt)+' · NOT CLEARED','muted');appendTeamScoring(card,f.teamScoringContext);appendCfbExplanation(card,f);if(rows.some(r=>r.eventID===f.eventID&&r.cfbForecast&&r.model!==null))button(card,'Compare prices',()=>{$('query').value=f.homeName;$('market').value='moneyline';shown=24;render();$('research-board').scrollIntoView({behavior:'smooth'});});else add(card,'p','Book comparison unavailable: '+(f.quoteComparisonEligible===false?'the provider kickoff conflicts with the verified schedule.':'no exact matching quotes in this refresh.'),'muted');if(f.scheduleVerification){const detail=add(card,'details');add(detail,'summary','Verified schedule and price restriction');add(detail,'p',f.scheduleVerification.explanation);add(detail,'p','Provider kickoff: '+date(f.providerStartsAt)+'. Verified schedule: '+date(f.startsAt)+'. Reviewed: '+date(f.scheduleVerification.reviewedAt));for(const url of f.scheduleVerification.sources||[]){if(typeof url==='string'&&url.startsWith('https://')){const link=add(detail,'a',new URL(url).hostname);link.href=url;link.target='_blank';link.rel='noopener noreferrer';add(detail,'br');}}}}
}

function drawDetail(){

 if(!selected)return;

 const expanded=$('detail-body').querySelector('details')?.open||false;

 const row=current(selected),context=row.context,body=$('detail-body');

 const priorWorksheet=body.querySelector('.payout-worksheet');
 if(row.available===false)selected=row;

 $('detail-title').textContent=row.player;preserveDeepDives(body);body.replaceChildren();

 const section=(heading,copy,className='detail-section')=>{const block=add(body,'section',undefined,className);add(block,'h3',heading);if(copy)add(block,'p',copy);return block;};

 const number=v=>typeof v==='number'&&Number.isFinite(v)?v.toFixed(1):null;

 const unit=researchMarketLabel(row.marketType).toLowerCase().replace('receiving receptions','receptions');

 add(body,'p',(row.kind==='games'?researchMarketLabel(row.marketType)+' · '+row.side+' '+(row.line??''):(row.side==='OVER'?'More than':'Less than')+' '+(row.line??'?')+' '+unit)+' · '+quoteScope(row),'selection');

 add(body,'p',bookLabel(row.book)+' · '+priceLabel(row)+' · '+date(row.startsAt),'muted');

 if(row.kind==='games')add(body,'p',row.away+' at '+row.home,'muted');
 if(row.rankHold){
  section('Why this game is unranked',row.rankHold);
  appendGameInjuries(body,row.availability,add);
 }
 if(row.available&&row.freshness==='CURRENT'&&Number.isFinite(row.model)){
  const {why,risk}=playContext(row);
  section('Why this estimate',estimateSummary(row,why));
  if(row.nbaLineEstimate)appendGameInjuries(body,row.availability,add);
  section('Main risk',risk,'play-risk');
  appendMatchupEvidence(body,row,{sport:row.sport});
 }
 if(row.available===false)section('Quote unavailable',row.reason||'The latest observation is unavailable. An earlier price is not current.');
 if(row.liveStatus)section('Injury and workload update',row.liveStatus+' · '+row.reason);
 section('NOT CLEARED — research only',row.model===null&&!Number.isFinite(row.nflForecast?.conditional)?'This line has no validated prediction attached. Platform checks and player availability still matter.':'The model is still being tested. Its estimated chance has not earned approval for live plays.','decision-summary');

 appendComparison(body,row,comparisonIndex().get(row.id));

 if(row.priceCheck){const block=section('Price and payout checks',row.priceCheck.summary);const list=add(block,'ul');for(const reason of row.priceCheck.reasons)add(list,'li',reason);}

 if(row.platformType==='dfs'&&row.available!==false){

  section('Why there is no book percentage','The provider’s indicative odds are not the payout for this DFS entry. Check the actual lineup type, every payout tier, pick multipliers, promotions, correlations and settlement rules. No 50% probability is inferred from +100.');

  if(priorWorksheet?.dataset.quoteId===row.id&&priorWorksheet.dataset.observedAt===row.generatedAt)body.append(priorWorksheet);

  else {appendDfsWorksheet(body,row);const sheet=body.querySelector('.payout-worksheet');sheet.dataset.quoteId=row.id;sheet.dataset.observedAt=row.generatedAt;}

 }else if(row.platformType==='exchange')section('Why the exchange cost is unverified','This provider record does not identify the exact contract and executable order book. Americanized indicative odds cannot substitute for an ask price, size, fees and settlement terms. No cost-based probability or expected profit is shown.');

 else if(row.nflForecast){
  const figures=quoteMetrics(row,comparisonIndex().get(row.id)).map(([name,value])=>name+' '+value);
  if(conditionalPrice(row))figures.push(conditionalPrice(row));
  if(figures.length)section('Price comparison',figures.join(' · '));
  if(row.nflForecast.game)appendNflForecast(body,row,row.nflForecast.game,add);
  section('NFL forecast',row.nflForecast.reason);
 }else{
  const figures=quoteMetrics(row,comparisonIndex().get(row.id)).map(([name,value])=>name+' '+value);
  if(row.fullGameLine&&row.model==null)figures.push('Full-game model '+row.fullGameLine);
  if(figures.length)section('What the percentages mean',figures.join(' · ')+'. Break-even uses the listed price including margin. No-vig uses all matching outcomes. Edge is model minus no-vig in percentage points, not expected profit.');
 }
 if(row.freshness!=='CURRENT')section('Quotes need refreshing',row.freshness==='STALE'?'These quotes exceed the freshness limit. The market comparison is hidden until fresh prices arrive.':'We cannot verify when these quotes were updated. The market comparison is hidden.');

 if(row.cfbForecast){appendTeamScoring(body,row.cfbForecast.teamScoringContext);appendCfbExplanation(body,row.cfbForecast);}
 if(row.kind==='games'){section('Game market rules','Compare only the same period, outcome structure and line. Regulation and full-game markets can settle differently. Provider prices do not confirm identical house rules, limits or account eligibility.');section('Sources and decision status','Source: '+(row.provider||'Unknown')+'. Quote updated '+date(row.updatedAt)+'. Provider fetched '+date(row.generatedAt)+(row.nflForecast?'. NFL research only. Check reviewed picks for cleared decisions.':row.cfbForecast?'. Independent CFB research estimate attached; not approved for PLAY.':row.supplemental?'. '+row.reason:row.nbaLineEstimate?'. Experimental NBA full-game forecast. Research only.':'. No game model is attached to these quotes; check the cleared team plays page for current decisions.'));section('Market reference','The reference excludes this book. It uses the median no-vig chance from at least two other sharp books, or at least three other sportsbooks. Books may share information; this is not a validated probability or a count of independent samples.');const technical=add(body,'details',undefined,'source-details');technical.open=expanded;add(technical,'summary','Source identity & quote history');add(technical,'p',`Event ID: ${row.eventID||'N/A'} · Period: ${row.period||'N/A'} · Quote observed ${date(row.updatedAt)}`);if(row.observationHistory?.length)for(const old of row.observationHistory)add(technical,'p',`Historical observation · ${date(old.updatedAt)} · ${bookLabel(old.book)} · ${old.side} ${old.line??''} · ${old.available===false?'unavailable':odds(old.odds)}`);else add(technical,'p','No older observations returned in this response.');return;}

 const evidence=[];
 if(row.propReadiness){
  const block=section('Player availability and lineup',row.propReadiness.summary);
  if(row.propReadiness.evidenceCheckedAt)add(block,'small','Last evidence check: '+date(row.propReadiness.evidenceCheckedAt)+'. Official sources may publish later.');
  for(const [heading,record] of [['Availability',row.propReadiness.availability],['Lineup',row.propReadiness.lineup]]){
   if(!record)continue;add(block,'h4',heading+' · '+label(record.status||'UNKNOWN'));if(record.reason)add(block,'p',record.reason);
   if(record.sourceName)add(block,'p',record.sourceName);
   if(record.publishedAt||record.retrievedAt)add(block,'small',(record.publishedAt?'Published '+date(record.publishedAt)+'. ':'')+(record.retrievedAt?'Checked '+date(record.retrievedAt)+'.':''));
   if(typeof record.sourceUrl==='string'&&record.sourceUrl.startsWith('https://')){const link=add(block,'a','View '+heading.toLowerCase()+' source');link.href=record.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';}
  }
 }
 if(row.period==='1h'&&context)section('Full-game historical context','The history below covers full games. It is not a first-half projection and is not scaled into a first-half probability.');

 const fact=(title,value,explanation,feature)=>{

  const block=add(body,'section',undefined,'context-fact');

  add(block,'h3',title);add(block,'strong',value??'Not enough data');

  add(block,'p',value===null?'We do not have enough verified history for this measure.':explanation);

  if(feature){const games=feature.gameCount??feature.sampleCount;add(block,'small','Based on '+(games??0)+' '+(feature.gameCount!=null?'games':context?.features&&title==='Opponent vs this position'?'player appearances':'games'));evidence.push({title,feature});}

 };

 if(context?.features){

  const f=context.features;

  fact('Recent player average',number(f.recentPlayerAverage?.value)===null?null:number(f.recentPlayerAverage.value)+' '+unit,'Average over the most recent available games, up to 5. This is history, not a prediction.',f.recentPlayerAverage);

  fact('Usual playing time',number(f.expectedMinutes?.value)===null?null:number(f.expectedMinutes.value)+' minutes','Average minutes played in the available sample, up to 10 games. Minutes for the next game are not confirmed.',f.expectedMinutes);

  if(row.period==='game')fact('History-based estimate',number(context.baselineProjection)===null?null:number(context.baselineProjection)+' '+unit,'Uses past minutes and production per minute. It does not yet account for confirmed injuries or a validated matchup adjustment.');

  fact('Team recent results',number(f.winRate?.value)===null?null:Math.round(f.winRate.value*100)+'% wins','Win percentage in the available team sample. This is not the chance of winning the next game.',f.winRate);

  fact('Team scoring',number(f.offensiveRating?.value)===null?null:number(f.offensiveRating.value)+' points','Points scored per 100 estimated possessions. A possession is one team’s chance to score.',f.offensiveRating);

  fact('Team defense',number(f.defensiveRating?.value)===null?null:number(f.defensiveRating.value)+' points allowed','Points allowed per 100 estimated possessions. Lower means fewer points conceded in this sample; no league rank is verified.',f.defensiveRating);

  fact('Opponent defense',number(f.opponentDefensiveRating?.value)===null?null:number(f.opponentDefensiveRating.value)+' points allowed','Points conceded per 100 estimated possessions. Higher means this opponent allowed more scoring in the sample. No league rank or automatic PLAY boost is implied.',f.opponentDefensiveRating);

  fact('Opponent vs this position',number(f.defenseVsPosition?.value)===null?null:number(f.defenseVsPosition.value)+' '+unit,'Average allowed per opposing player appearance at this historical position. Playing time varies, so this is not a prediction for this player.',f.defenseVsPosition);

 }else if(context?.teamForm){

  fact('Team recent results',number(context.teamForm.value)===null?null:Math.round(context.teamForm.value*100)+'% result rate','Last available games, up to 5. A win counts as 1 and a tie as half. This is not next game’s win probability.',context.teamForm);

  const efficiency=(title,f,defense)=>fact(title,number(f?.value)===null?null:(f.value>0?'+':'')+f.value.toFixed(2)+' scoring value per play',defense?'Estimates how much opponents gained from passes and runs. Lower is better for this defense. This measure excludes sacks and some other plays.':'Estimates how much the offense gained from passes and runs. Higher is better for this offense. This measure excludes sacks and some other plays.',f);

  efficiency('Team offense',context.offense,false);

  efficiency('Team defense',context.defense,true);

  efficiency('Opponent defense',context.opponentDefense,true);

  const allowance=context.opponentAllowanceByPosition?.[row.position]?.[row.marketType];

  const position={QB:'quarterbacks',RB:'running backs',WR:'wide receivers',TE:'tight ends'}[row.position]||'this position';

  fact('Opponent vs '+position,number(allowance?.value)===null?null:number(allowance.value)+' '+unit+' per game','Combined total allowed to all opposing '+position+' in each observed game. This is not an individual player projection.',allowance);

 }else section('Player and matchup history','Not available for this quote yet.');

 section('What is still missing',row.propReadiness?.summary?row.propReadiness.summary+' A verified minutes projection and evidence that these adjustments improve new-game predictions are still required.': 'Current injury and playing-time evidence, a verified minutes projection, and proof that these matchup adjustments improve predictions on new games. These context numbers do not change PLAY decisions yet.');

 const details=add(body,'details',undefined,'source-details');details.open=expanded;

 add(details,'summary','Sources, timestamps & calculation notes');

 add(details,'p','Odds: '+(row.provider||'Unknown source')+'. Updated '+date(row.updatedAt)+'. Response '+date(row.generatedAt)+'.');

 add(details,'p',row.identityStatus==='ROSTER_MATCHED'?'Player matched to current ESPN roster: '+row.verifiedTeam+'. Participation is not confirmed.':row.identityStatus==='PROVIDER_ROSTER_MATCHED'?'Player ID and team match the provider’s event roster. This is not independent confirmation of participation.':'Current roster identity has not been independently verified.');

 add(details,'p','Model status: '+row.status+'. '+row.reason);
 add(details,'p','Provider player ID: '+(row.playerID||'N/A')+' · Event ID: '+(row.eventID||'N/A')+' · Period: '+(row.period||'N/A'));
 if(row.nameSource==='provider-id')add(details,'p','Display name was formatted from the provider ID. This is not verified roster identity.');
 if(row.observationHistory?.length){const history=add(details,'details',undefined,'observation-history');add(history,'summary',row.observationHistory.length+' previous observations');for(const old of row.observationHistory){add(history,'p',`${date(old.updatedAt)} · ${bookLabel(old.book)} · ${old.side} ${old.line??'N/A'} · ${old.available===false?'unavailable':odds(old.odds)}`);}}

 for(const {title,feature:f} of evidence){add(details,'h4',title);add(details,'p','Source: '+(f.source||'Unknown')+'. Observed: '+date(f.observedAt)+'. Data cutoff: '+date(f.cutoff)+'. '+(f.method||f.coverageReason||f.missingReason||'Exploratory sample')+'.');}

 add(details,'p','EPA means expected points added: estimated scoring value created by a play. Historical publication times are not verified. Context influence remains zero.');

 if(row.period==='game')appendDeepDive(details,row,{scope:'research',presentation:{title:'NOT CLEARED — research only',reason:'This estimate has not earned live approval.'}});
 else add(details,'p','A first-half model and playing-time projection are not verified. Full-game model analysis is not attached to this selection.');
 section('Saving this prop','Shortlist saves it only while this page stays open. It does not place a bet or record a model prediction.');

}

function configureScopeControls(sport,kind){
 const select=$('scope-market'),previous=select.value,markets=kind==='games'?RESEARCH_GAME_MARKETS:RESEARCH_PROP_MARKETS[sport]||[];
 select.replaceChildren();add(select,'option','All markets').value='';for(const market of markets)add(select,'option',researchMarketLabel(market)).value=market;
 if(markets.includes(previous))select.value=previous;
 const firstHalf=$('scope-period').querySelector('option[value="1h"]');firstHalf.disabled=!FIRST_HALF_LEAGUES.includes(sport);if(firstHalf.disabled)$('scope-period').value='game';
 $('scope-period').querySelector('option[value="game"]').textContent=kind==='games'?'Game / reg':'Full game';
}
function scopeOptions(){const options={period:$('scope-period').value,includeAltLines:$('scope-lines').value==='all'};if($('scope-market').value)options.markets=[$('scope-market').value];return options;}
function changeView(sport,kind,record=true){
 if(kind==='props'&&!RESEARCH_PROP_MARKETS[sport])kind='games';
 shown=24;shortlist=false;for(const id of ['query','book','market','game','side','research-status','freshness'])$(id).value='';$('best-prices').checked=false;configureScopeControls(sport,kind);
 const options=scopeOptions();
 if(record){
  requestedEvent=null;
  const url=new URL(location.href);
  url.searchParams.delete('event');requestedQuote=null;url.searchParams.delete('quote');
  url.searchParams.set('sport',sport);
  url.searchParams.set('kind',kind);
  for(const key of ['period','includeAltLines','markets'])url.searchParams.delete(key);
  if(options.period!=='game')url.searchParams.set('period',options.period);
  if(options.includeAltLines)url.searchParams.set('includeAltLines','true');
  if(options.markets)url.searchParams.set('markets',options.markets.join(','));
  if(url.href!==location.href)history.pushState(null,'',url);
 }
 loader.load(sport,kind,options);
}

for(const tab of document.querySelectorAll('[data-sport]'))tab.onclick=()=>changeView(tab.dataset.sport,loader.state.kind);

for(const tab of document.querySelectorAll('[data-kind]'))tab.onclick=()=>changeView(loader.state.sport,tab.dataset.kind);

$('league-form').onsubmit=e=>{e.preventDefault();const league=$('league-code').value.trim().toUpperCase();if(/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(league))changeView(league,'games');};
$('scope-form').onsubmit=e=>{e.preventDefault();changeView(loader.state.sport,loader.state.kind);};

for(const id of ['query','book','market','freshness','best-prices','side','game','research-status','sort'])$(id).addEventListener(id==='query'?'input':'change',()=>{shown=24;render();});

$('research-filter-toggle').addEventListener('click',()=>{const panel=$('research-filters');panel.hidden=!panel.hidden;$('research-filter-toggle').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)$('query').focus();});

$('refresh').onclick=()=>loader.load(loader.state.sport,loader.state.kind,scopeOptions());$('more').onclick=()=>{shown+=24;render();};$('shortlist-toggle').onclick=()=>{shortlist=!shortlist;shown=24;populate();render();};$('close-detail').onclick=()=>{$('detail').close();selected=null;};$('detail').addEventListener('close',()=>{selected=null;});

const weatherRefreshes=new Set();
function refreshPregame(){
 const state=loader.state;
 if(state.sport!=='NFL'||state.status!=='ready'||document.hidden)return;
 const keys=new Set();
 for(const row of state.rows){
  const resolved=reconcileStart(row,scores);
  if(resolved.scheduleConflict)continue;
  const minute=dueCheckpoint(resolved.startsAt,Date.now());
  if(!minute)continue;
  const key=JSON.stringify([state.kind,row.eventID,resolved.startsAt,minute]);
  if(!weatherRefreshes.has(key)&&!(Date.parse(state.generatedAt)>=Date.parse(resolved.startsAt)-minute*60000))keys.add(key);
 }
 if(keys.size){
  for(const key of keys)weatherRefreshes.add(key);
  loader.load('NFL',state.kind,state.scope);
 }
}
function checkUpdates(){
 if(document.hidden)return;
 monitor.check(loader.state.sport);
 if(Date.now()>=nextSchedule)loadScores(loader.state,true);
 if(loader.busy)return;
 refreshPregame();
 loader.refreshDue();
}
document.addEventListener('visibilitychange',checkUpdates);
window.addEventListener('pageshow',checkUpdates);
window.addEventListener('online',checkUpdates);
setInterval(checkUpdates,15000);
setInterval(()=>{render();if($('detail').open)drawDetail();},60000);
function restoreBoard(){
 const params=new URLSearchParams(location.search);
 requestedEvent=params.get('event');requestedQuote=requestedEvent?params.get('quote'):null;
 const requestedSport=(params.get('sport')||'NBA').toUpperCase();
 const sport=/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(requestedSport)?requestedSport:'NBA';
 const kind=params.get('kind')==='games'||!RESEARCH_PROP_MARKETS[sport]?'games':'props';
 configureScopeControls(sport,kind);
 $('sort').value=params.get('sort')==='gap'?'gap':'time';
 const requested={};
 for(const key of ['period','includeAltLines','markets'])if(params.has(key))requested[key]=params.get(key);
 let scope;
 try{scope=researchScopeQuery(requested,sport,kind);}
 catch{scope=researchScopeQuery({},sport,kind);}
 $('scope-period').value=scope.period;
 $('scope-lines').value=scope.includeAltLines?'all':'main';
 $('scope-market').value=scope.markets.length===1?scope.markets[0]:'';
 changeView(sport,kind,false);
}
window.addEventListener('popstate',restoreBoard);
restoreBoard();
