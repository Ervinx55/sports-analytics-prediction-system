import {bookLabel} from './book-catalog.js';
import {selection,validateReviewedSlips} from './reviewed-slips.js';

const markets=new Set(['moneyline','spread','total','points','rebounds','assists','threes','points_assists','points_rebounds','rebounds_assists','points_rebounds_assists','pra','rushing_yards','receiving_yards','passing_yards','receptions','passing_attempts','rushing_attempts']);
const paperMarkets=new Set(['first_quarter_rebounds','goals','passing_touchdowns','kicking_points','steals','blocks','nhl_points','sacks','double_doubles','first_quarter_receiving_yards','first_quarter_receptions','first_quarter_passing_touchdowns','first_half_rush_receiving_tds','player_touchdowns']);
const team=new Set(['moneyline','spread','total']);
const books=new Set(['draftkings','fanduel','prizepicks']);
const txt=(v,max=160)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const allowed=new Set(['www.nba.com','www.nfl.com','www.azcardinals.com','unlvrebels.com','www.espn.com','site.api.espn.com','statsdmz.nba.com','static.www.nfl.com','www.buccaneers.com','gopurpleaces.com','hcuhuskies.com','uconnhuskies.com','api-web.nhle.com','theamerican.org']);
function sourceURL(value){
 try{const u=new URL(value);return txt(value,500)&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&allowed.has(u.hostname)?u.href:null;}catch{return null;}
}
export function gradeLeg(leg){
 const r=leg.result;if(!r)return 'PENDING';
 if(r.didNotPlay)return 'DNP';
 if(r.possibleReboot)return 'REBOOT REVIEW';
 let delta;
 if(leg.market==='moneyline'||leg.market==='spread'){
  delta=(leg.side==='HOME'?r.home-r.away:r.away-r.home)+(leg.line??0);
 }else{
  const actual=leg.market==='total'?r.home+r.away:r.actual;
  delta=leg.side==='UNDER'?leg.line-actual:actual-leg.line;
 }
 return delta===0?'PUSH':delta>0?'WIN':'LOSS';
}
export function gradeDraft(draft){
 const grades=draft.legs.map(gradeLeg);
 if(grades.includes('PENDING'))return 'PENDING';
 if(grades.some(g=>g==='DNP'||g==='PUSH'||g==='REBOOT REVIEW'))return 'RULES NEEDED';
 return grades.includes('LOSS')?'LOSS':'WIN';
}
export function validateSlipReviews(body){
 const invalid=()=>{throw Error('Invalid historical draft review');};
 if(!body||body.contract!=='edge-slip-postgame-v1'||!Array.isArray(body.drafts)||body.drafts.length>1500||JSON.stringify(body).length>3000000)invalid();
 const ids=new Map();
 const dates=new Map();
 for(const s of body.drafts){
  if(!s||!txt(s.id,100)||ids.has(s.id)||!/^\d{4}-\d{2}-\d{2}$/.test(s.date)||!txt(s.title,120)||!(books.has(s.book)||(s.reviewSource==='chat-paper'&&(s.book===null||s.book==='underdog'||s.book==='kalshi')))||!(s.reviewSource==='chat-paper'?s.snapshotCommit===undefined:s.reviewSource===undefined&&/^[0-9a-f]{7,40}$/.test(s.snapshotCommit))||!Number.isFinite(Date.parse(s.reviewedAt))||!Array.isArray(s.legs)||s.legs.length<2||s.legs.length>(s.reviewSource==='chat-paper'?(s.book==='kalshi'?64:10):8))invalid();
  if(s.legs.length>30&&new Set(s.legs.map(leg=>leg?.eventId)).size!==s.legs.length)invalid();
  if(s.supersededBy!==undefined&&(s.reviewSource!=='chat-paper'||!txt(s.supersededBy,100)))invalid();
  if(s.conditionalLine!==undefined&&(s.conditionalLine!==true||s.reviewSource!=='chat-paper'||s.book!=='underdog'||!txt(s.includesDraft,100)))invalid();
  if(s.includesDraft!==undefined&&(s.reviewSource!=='chat-paper'||!(s.book==='kalshi'||s.conditionalLine===true)||!txt(s.includesDraft,100)))invalid();
  const day=dates.get(s.date)??{count:0,size:0};
  day.count++;
  day.size+=JSON.stringify(s).length;
  if(day.count>100||day.size>200000)invalid();
  dates.set(s.date,day);
  ids.set(s.id,s);
  for(const leg of s.legs){
   if(!leg||!txt(leg.eventId)||!txt(leg.selection)||!txt(leg.away)||!txt(leg.home)||!(markets.has(leg.market)||(s.reviewSource==='chat-paper'&&paperMarkets.has(leg.market)))||(team.has(leg.market)?leg.playerId!==null:!txt(leg.playerId))||!Number.isFinite(Date.parse(leg.startsAt))||Date.parse(leg.startsAt)<=Date.parse(s.reviewedAt))invalid();
   if(!(leg.market==='moneyline'?leg.line===null:Number.isFinite(leg.line))||!(['moneyline','spread'].includes(leg.market)?['HOME','AWAY']:['OVER','UNDER']).includes(leg.side))invalid();
   if(s.book===null||s.book==='prizepicks'||s.book==='underdog'||s.book==='kalshi'?leg.odds!==null:!Number.isInteger(leg.odds)||Math.abs(leg.odds)<100)invalid();
   const r=leg.result;
   if(r?.possibleReboot!==undefined&&(r.possibleReboot!==true||s.reviewSource!=='chat-paper'||s.book!=='prizepicks'||leg.market!=='threes'||leg.side!=='OVER'||!count(r.actual)||r.actual>=leg.line||r.didNotPlay!==undefined))invalid();
   if(r!==null&&(!r||!sourceURL(r.source)||(team.has(leg.market)?!count(r.away)||!count(r.home):r.didNotPlay===true?r.actual!=null:!count(r.actual))))invalid();
  }
 }
 for(const s of ids.values()){
  if(s.includesDraft!==undefined){
   const smaller=ids.get(s.includesDraft);
   const key=leg=>JSON.stringify([leg.eventId,leg.playerId,leg.market,leg.side,leg.line]);
   if(!smaller||smaller.reviewSource!=='chat-paper'||smaller.book!==s.book||smaller.date!==s.date||(s.conditionalLine?Date.parse(smaller.reviewedAt)>=Date.parse(s.reviewedAt):smaller.reviewedAt!==s.reviewedAt)||smaller.legs.length>=s.legs.length||!smaller.legs.every(l=>s.legs.some(k=>key(l)===key(k))))invalid();
  }
  if(s.supersededBy===undefined)continue;
  const next=ids.get(s.supersededBy);
  if(!next||next.reviewSource!=='chat-paper'||next.date!==s.date||next.book!==s.book||next.supersededBy!==undefined||Date.parse(next.reviewedAt)<=Date.parse(s.reviewedAt))invalid();
 }
 return body;
}
export function combineArchivedDrafts(archived,snapshot,now=Date.now()){
 const ids=new Set(archived.map(draft=>draft.id));
 const waiting=(snapshot?.slips??[]).filter(slip=>!ids.has(slip.id)&&
  slip.legs.some(leg=>Date.parse(leg.startsAt)<=now)).map(slip=>({
  id:slip.id,date:snapshot.date,title:slip.title,reviewedAt:slip.reviewedAt,book:slip.book,
  legs:slip.legs.map(leg=>({sport:leg.sport,selection:selection(leg,slip.platformType),
   market:leg.marketType,away:leg.away,home:leg.home,odds:leg.odds,result:null}))
 }));
 return [...archived,...waiting].sort((a,b)=>Date.parse(b.reviewedAt)-Date.parse(a.reviewedAt));
}

export function performanceBySport(drafts){
 const stats=new Map();
 const aliases={nba:'NBA',nfl:'NFL',nhl:'NHL',mlb:'MLB','college-football':'CFB','mens-college-basketball':'CBB','womens-college-basketball':'WCBB'};
 for(const slip of drafts){
  if(slip.supersededBy||slip.conditionalLine)continue;
  const seen=new Set();
  for(const leg of slip.legs){
   const key=JSON.stringify([leg.eventId,leg.playerId,leg.market,leg.line,leg.side,leg.selection]);
   if(seen.has(key))continue;
   seen.add(key);
   const source=sourceURL(leg.result?.source);
   const url=source?new URL(source):null;
   const direct={'www.azcardinals.com':'NFL','www.buccaneers.com':'NFL','www.nba.com':'NBA','www.nfl.com':'NFL','static.www.nfl.com':'NFL','statsdmz.nba.com':'NBA','api-web.nhle.com':'NHL'};
   const league=url?.pathname.split('/').find(part=>Object.hasOwn(aliases,part));
   const college=url?.hostname==='unlvrebels.com'&&url.pathname.startsWith('/sports/football/')||
     url?.hostname==='theamerican.org'&&url.searchParams.get('path')==='football'?'CFB':
     url?.hostname==='gopurpleaces.com'&&url.pathname.startsWith('/sports/mens-basketball/')||
     url?.hostname==='hcuhuskies.com'&&url.searchParams.get('path')==='mbball'?'CBB':null;
   const sport=leg.sport==='NCAAF'?'CFB':leg.sport||direct[url?.hostname]||aliases[league]||college||'Unclassified';
   if(!stats.has(sport))stats.set(sport,{sport,WIN:0,LOSS:0,PUSH:0,PENDING:0,review:0});
   const grade=gradeLeg(leg);
   stats.get(sport)[['WIN','LOSS','PUSH','PENDING'].includes(grade)?grade:'review']++;
  }
 }
 return [...stats.values()].sort((a,b)=>a.sport.localeCompare(b.sport));
}

export async function mountSlipPostgame({performance,document:doc=globalThis.document,mount,fetchImpl=globalThis.fetch,now=Date.now}={}){
 if(!mount)return;
 const add=(parent,tag,value,cl)=>{const x=doc.createElement(tag);if(value!=null)x.textContent=value;if(cl)x.className=cl;parent.append(x);return x;};
 mount.className='reviewed-slips-board';mount.setAttribute('aria-label','Postgame slip review');
 const head=add(mount,'div',null,'reviewed-slips-head');add(head,'h2','Slip grades');
 add(mount,'p','Paper drafts only. Drafts may share legs, and a hit does not establish profit. No wagers, payouts or account results are tracked here.','reviewed-slips-caption');
 const report=add(mount,'p','Loading draft grades…','reviewed-slips-status');report.setAttribute('role','status');
 const get=async url=>{
  const response=await fetchImpl(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Unavailable');
  return response.json();
 };
 const [history,latest]=await Promise.allSettled([
  get('/slip-postgame.json').then(validateSlipReviews),
  get('/reviewed-slips.json').then(body=>validateReviewedSlips(body,now()))
 ]);
 if(history.status!=='fulfilled'&&latest.status!=='fulfilled'){
  if(performance)performance.textContent='Grades unavailable.';
  report.textContent='Past slips are unavailable right now.';return;
 }
 const drafts=combineArchivedDrafts(history.value?.drafts??[],latest.value,now());
 if(history.status!=='fulfilled')add(mount,'p','Historical grades are unavailable. Showing only recent starts.','reviewed-slips-caption');
 else if(latest.status!=='fulfilled')add(mount,'p','Recent starts are unavailable. Showing saved grades.','reviewed-slips-caption');
 if(performance){
  performance.replaceChildren();
  const rows=performanceBySport(drafts);
  if(!rows.length)add(performance,'p','No graded records available.');
  for(const row of rows){
   const card=add(performance,'article',null,'result-tile');
   add(card,'strong',row.sport);
   add(card,'p',row.WIN+' hit · '+row.LOSS+' missed');
   add(card,'small',row.PUSH+' pushes · '+row.PENDING+' pending · '+row.review+' need review');
  }
 }
 const labels={WIN:'Hit',LOSS:'Miss',PENDING:'Pending',PUSH:'Push',DNP:'Did not play','REBOOT REVIEW':'Possible Reboot','RULES NEEDED':'Needs entry rules'};
 const counts=Object.fromEntries(Object.keys(labels).map(key=>[key,0]));
 const earlier=drafts.filter(draft=>draft.supersededBy).length;
 const conditional=drafts.filter(draft=>draft.conditionalLine).length;
 for(const draft of drafts)if(!draft.supersededBy&&!draft.conditionalLine)counts[gradeDraft(draft)]++;
 report.textContent=`${counts.WIN} hit · ${counts.LOSS} missed · ${counts.PENDING} pending${counts['RULES NEEDED']?` · ${counts['RULES NEEDED']} need entry rules`:''}${earlier?` · ${earlier} earlier ${earlier===1?'version':'versions'}`:''}`;
 if(!drafts.length)add(mount,'p','No past slips to show yet.','reviewed-slips-empty');
 const list=add(mount,'div',null,'reviewed-slips-list');
 if(conditional)report.textContent+=` · ${conditional} conditional ${conditional===1?'comparison':'comparisons'}`;
 const byId=new Map(drafts.map(draft=>[draft.id,draft]));
 const pageSize=24;
 let shown=0;
 function appendDraft(draft){
  const row=add(list,'details',null,'reviewed-slip-card');row.setAttribute('data-postgame-slip',draft.id);
  const legGrades=draft.legs.map(gradeLeg);
  const covered=legGrades.filter(grade=>grade==='WIN').length;
  const missed=legGrades.filter(grade=>grade==='LOSS').length;
  const ungraded=draft.legs.length-covered-missed;
  add(row,'summary',`${draft.supersededBy?'Earlier version · ':''}${labels[gradeDraft(draft)]} · ${draft.title}${legGrades.includes('PENDING')?'':` · ${covered}/${covered+missed} hit${ungraded?` · ${ungraded} not graded`:''}`}`,'slip-archive-summary');
  const origin=draft.reviewSource==='chat-paper'?'Chat paper draft':'Published paper draft';
  add(row,'p',`${draft.date} CT · ${draft.book===null?'Unpriced research draft':`${bookLabel(draft.book)} · ${origin}`}`,'reviewed-slip-book');
  if(draft.supersededBy)add(row,'p','Replaced before the first game. Not counted as a separate slip in the totals.','reviewed-slips-caption');
  if(draft.conditionalLine)add(row,'p','Conditional paper comparison. The added platform line was not verified. Not counted in headline totals; no entry or payout is implied.','reviewed-slips-caption');
  if(draft.includesDraft){
   const smaller=byId.get(draft.includesDraft);
   add(row,'p',`Includes all ${smaller.legs.length} legs of the shorter draft. These results are not independent.`,'reviewed-slips-caption');
  }
  const legs=add(row,'ol',null,'reviewed-slip-legs');
  for(const leg of draft.legs){
   const item=add(legs,'li',null,'reviewed-slip-leg');const r=leg.result;
   add(item,'h4',`${labels[gradeLeg(leg)]} · ${leg.selection}`);
   const price=leg.odds===null?(draft.book===null?'No verified line price':draft.book==='kalshi'?'No combo quote recorded':'No entry payout recorded'):`Recorded single price ${leg.odds>0?'+':''}${leg.odds}`;
   add(item,'p',`${leg.away} at ${leg.home} · ${price}`,'reviewed-slip-matchup');
   if(r){
    add(item,'p',r.didNotPlay?'No playing time recorded':team.has(leg.market)?`Final: ${leg.away} ${r.away}, ${leg.home} ${r.home}`:`Final stat: ${r.actual}`,'reviewed-slip-price');
    if(r.possibleReboot){
     add(item,'p','Played in the first half only. PrizePicks settlement was not verified.','reviewed-slip-price');
     const rule=add(item,'a','PrizePicks Reboot rules');rule.href='https://www.prizepicks.com/reboots';rule.rel='noopener noreferrer';rule.target='_blank';
    }
    const link=add(item,'a','Final result source');link.href=sourceURL(r.source);link.rel='noopener noreferrer';link.target='_blank';
   }
  }
 }
 const reveal=()=>{
  const end=Math.min(shown+pageSize,drafts.length);
  for(;shown<end;shown++)appendDraft(drafts[shown]);
 };
 reveal();
 if(shown<drafts.length){
  const pageStatus=add(mount,'p',null,'reviewed-slips-status');
  pageStatus.setAttribute('role','status');
  const more=add(mount,'button','Show older slips','reviewed-slips-refresh');
  more.setAttribute('data-slip-archive-more','');
  more.type='button';
  const update=()=>{
   pageStatus.textContent=`Showing ${shown} of ${drafts.length} slips and earlier versions`;
   if(shown===drafts.length){more.textContent='All slips shown';more.setAttribute('aria-disabled','true');}
  };
  more.addEventListener('click',()=>{
   if(shown===drafts.length)return;
   const preceding=shown;
   reveal();
   update();
   list.children[preceding]?.querySelector('summary')?.focus();
  });
  update();
 }
}
if(typeof document!=='undefined'){
 for(const mount of document.querySelectorAll('[data-slip-archive-mount]'))mountSlipPostgame({mount});
}
