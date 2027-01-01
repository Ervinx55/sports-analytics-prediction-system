import {guardPreview} from '../lib/nba-study-feeds.js';
import {buildTeamScoringContext} from '../lib/team-scoring-context.js';
import {reviewedProp} from '../lib/prop-opportunity.js';
import {activeDrafts} from '../lib/active-drafts.js';
// The recommendation journal is service-only. This endpoint publishes only
// explicitly opted-in card fields; it never publishes conversation evidence,
// tickets, model approvals, or a claim that a recorded price is still available.
import {reviewedDateWindow,reviewedDay} from '../reviewed-picks-contract.js';
import {contextForSelection,explanationSnapshot} from '../lib/nba-explanation-snapshot.js';
import {getTeamIdentity,getMatchupTeams} from '../team-identity.js';

const CONTRACT='edge-reviewed-picks-v1';
const LIMIT=500;
const sports=new Set(['NBA','NFL','NHL','MLB','CFB','NCAAF']);
const decisions=new Set(['BUY','AVOID','PASS','WATCH','REVERSED','SELECT_RESEARCH','SELECT_RESEARCH_PRICE_CONDITIONAL','RETAIN','REPORTED_SELECTION']);
const props=new Set(['points','rebounds','assists','threes','points_assists','points_rebounds','rebounds_assists','points_rebounds_assists','pra','rushing_yards','receiving_yards','passing_yards','receptions','passing_attempts','rushing_attempts']);
const teams=new Set(['moneyline','spread','total']);
const scopes=new Set(['FULL_GAME','FIRST_HALF','SECOND_HALF','FIRST_QUARTER','SECOND_QUARTER','THIRD_QUARTER','FOURTH_QUARTER']);
const reportedDecisions=new Set(['BUY','AVOID','WATCH','PASS']);
const updateDecisions=new Set(['AVOID','WATCH','PASS','REVERSED']);
const text=(value,max=160)=>typeof value==='string'&&value.trim()&&value.length<=max?value.trim():null;
const id=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?String(value):typeof value==='string'&&/^[1-9]\d{0,19}$/.test(value)?value:null;
const timestamp=value=>typeof value==='string'&&reviewedDay(value)!==null?new Date(value).toISOString():null;
const odds=value=>Number.isInteger(value)&&Math.abs(value)>=100&&Math.abs(value)<=100000?value:null;
const historyOnly=row=>row?.sport==='NFL'&&row.decision==='REPORTED_SELECTION'&&row.publication?.historyOnly===true;
const identity=row=>JSON.stringify([row.sport,row.event_id,timestamp(row.starts_at),row.player_id??null,row.market_type,row.market_scope]);
const newer=(a,b)=>Date.parse(a.recorded_at)-Date.parse(b.recorded_at)||(BigInt(id(a.id))-BigInt(id(b.id))>0n?1:BigInt(id(a.id))===BigInt(id(b.id))?0:-1);

function validRow(row,sport,dateWindow,now){
 const p=row?.publication,issued=timestamp(row?.issued_at),recorded=timestamp(row?.recorded_at),start=timestamp(row?.starts_at);
 const history=historyOnly(row),gameDate=reviewedDay(start);
 if(!id(row?.id)||row.sport!==sport||row.record_kind!=='recommendation'||row.provenance!=='conversation'||
   p?.surface!==CONTRACT||p?.visibility!=='public'||(p.historyOnly===true&&!history)||(history&&!reportedDecisions.has(p.reportedDecision))||(!issued&&!(history&&row.issued_at==null))||!recorded||!start||Date.parse(issued)>now||Date.parse(recorded)>now||Date.parse(issued)>Date.parse(recorded)||gameDate<dateWindow.fromDate||gameDate>dateWindow.toDate||
   !text(row.event_id)||!scopes.has(row.market_scope)||!decisions.has(row.decision)||(!text(row.book)&&!(history&&row.book==null))||(!odds(row.odds)&&!(history&&row.odds==null)))return false;
 if(props.has(row.market_type))return Boolean(text(row.player_id)&&text(row.player_name)&&['OVER','UNDER'].includes(row.side)&&typeof row.line==='number'&&Number.isFinite(row.line)&&row.line>=0);
 if(!teams.has(row.market_type)||row.player_id)return false;
 if(row.market_type==='moneyline')return ['HOME','AWAY'].includes(row.side)&&row.line==null;
 if(row.market_type==='spread')return ['HOME','AWAY'].includes(row.side)&&typeof row.line==='number'&&Number.isFinite(row.line);
 return ['OVER','UNDER'].includes(row.side)&&typeof row.line==='number'&&Number.isFinite(row.line)&&row.line>=0;
}

function reviewUpdate(row,now){
 const update=row.publication.reviewUpdate,issuedAt=timestamp(update?.issuedAt),note=text(update?.note,500);
 const original=timestamp(row.issued_at);
 if(!updateDecisions.has(update?.decision)||!issuedAt||!note||Date.parse(issuedAt)>now||Date.parse(issuedAt)>Date.parse(row.recorded_at)||(original&&Date.parse(issuedAt)<Date.parse(original)))return null;
 return {decision:update.decision,issuedAt,note};
}

// A published event-roster link supplies only the teams for this exact future
// NFL prop. Current public roster data resolves position independently; neither
// this link nor the current roster asserts that the player will participate.
function publishedNFLBinding(row,now){
 const binding=row.publication?.explanationBinding,start=timestamp(row.starts_at);
 if(row.sport!=='NFL'||!props.has(row.market_type)||!(Date.parse(start)>now)||
   binding?.contract!=='sgo-event-roster-v1'||(binding.sport!=null&&binding.sport!=='NFL')||
   binding.eventID!==row.event_id||binding.playerID!==row.player_id||timestamp(binding.startsAt)!==start)return null;
 const teamId=text(binding.teamId),opponentTeamId=text(binding.opponentTeamId);
 if(!teamId||!opponentTeamId||!teamId.endsWith('_NFL')||!opponentTeamId.endsWith('_NFL'))return null;
 const own=getTeamIdentity('NFL',{id:teamId}).canonicalName,opponent=getTeamIdentity('NFL',{id:opponentTeamId}).canonicalName;
 const matchup=getMatchupTeams(text(row.publication.matchup));
 const away=matchup&&getTeamIdentity('NFL',matchup.away).canonicalName,home=matchup&&getTeamIdentity('NFL',matchup.home).canonicalName;
 if(!own||!opponent||own===opponent||!away||!home||away===home||![away,home].includes(own)||![away,home].includes(opponent))return null;
 return {contract:'sgo-event-roster-v1',sport:'NFL',eventID:row.event_id,playerID:row.player_id,startsAt:start,teamId,opponentTeamId,position:null,positionSource:null};
}

export function projectReviewedPicks(rows,{sport='NBA',now=Date.now(),amendments=[]}={}){
 const date=reviewedDay(now),dateWindow=reviewedDateWindow(sport,now),candidates=rows.filter(row=>validRow(row,sport,dateWindow,now));
 const byId=new Map(candidates.map(row=>[id(row.id),row])),removed=new Set(),invalid=new Set();
 for(const row of [...candidates,...amendments]){
  const previous=id(row?.previous_decision_id);if(!previous)continue;
  const prior=byId.get(previous);if(!prior)continue;
  const stamp=timestamp(row.recorded_at);
  if(!id(row.id)||!stamp||Date.parse(stamp)>now||row.record_kind!=='recommendation'||row.provenance!=='conversation'||identity(row)!==identity(prior)||newer(row,prior)<=0){invalid.add(id(row.id));continue;}
  removed.add(previous);
 }
 const latest=new Map();
 for(const row of candidates){
  if(invalid.has(id(row.id)))continue;
  const key=JSON.stringify([identity(row),row.side,row.line??null,row.book]);
  if(!latest.has(key)||newer(row,latest.get(key))>0)latest.set(key,row);
 }
 // Select the newest capture before suppressing withdrawals. Otherwise an old
 // duplicate BUY could reappear when its latest capture was withdrawn.
 const picks=[...latest.values()].filter(row=>!removed.has(id(row.id))).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||newer(b,a)).map(row=>reviewedProp({
  id:id(row.id),sport:row.sport,eventId:row.event_id,startsAt:timestamp(row.starts_at),playerId:row.player_id??null,playerName:row.player_name??null,
  marketType:row.market_type,marketScope:row.market_scope,side:row.side,line:row.line??null,book:row.book??null,odds:row.odds??null,decision:row.decision,
  issuedAt:timestamp(row.issued_at),recordedAt:timestamp(row.recorded_at),sourceLabel:historyOnly(row)?'Reported selection':'Manual review',
  historyOnly:historyOnly(row),reportedDecision:historyOnly(row)&&reportedDecisions.has(row.publication.reportedDecision)?row.publication.reportedDecision:null,
  matchup:text(row.publication.matchup),priceLimit:odds(row.publication.priceLimit),reviewNote:text(row.publication.reviewNote,500),reviewUpdate:reviewUpdate(row,now),
  ...(publishedNFLBinding(row,now)?{explanationBinding:publishedNFLBinding(row,now)}:{})
 },row.publication.opportunityReview,now));
 return {contract:CONTRACT,generatedAt:new Date(now).toISOString(),date,dateWindow,timezone:'America/Chicago',sport,picks};
}

// Public statistical evidence is fetched independently of the private journal.
// Current evidence is attached only to exact, still-upcoming selections. It is
// never represented as what was known at an older manual review's issuedAt.
function reviewedGameHistory(pick,snapshot,now){
 const teams=getMatchupTeams(pick.matchup);
 if(!teams||teams.separator==='vs')return pick;
 const target=(snapshot.targets||[]).filter(t=>t.eventID===pick.eventId&&Date.parse(t.startsAt)===Date.parse(pick.startsAt));
 const ids=[...new Set(target.flatMap(t=>[t.teamId,t.opponentTeamId]))];
 if(ids.length!==2)return pick;
 const side=name=>{
  const teamName=getTeamIdentity('NBA',teams[name]).canonicalName;
  const teamId=teamName&&ids.find(id=>getTeamIdentity('NBA',{id}).canonicalName===teamName);
  return {teamName,teamId};
 };
 const event={eventId:pick.eventId,startsAt:pick.startsAt,home:side('home'),away:side('away')};
 if(!event.home.teamId||!event.away.teamId||event.home.teamId===event.away.teamId)return pick;
 const games=[];
 for(const item of snapshot.history||[]){
  const s=item?.summary,b=s?.backupEvidence;
  if(!s?.id||s.id==='sgo:'+pick.eventId||s.teams?.length!==2||!b?.sourceSha256||b.sourceSha256!==item.archiveSha256||
     item.raw?.status!=='Final'||item.raw.id!==b.bdlGameID||!(Date.parse(b.retrievedAt)<=now&&Date.parse(s.observedAt)<=now))continue;
  const [a,z]=s.teams;
  games.push({eventId:s.id,startsAt:s.startsAt,observedAt:s.observedAt,home:a?.id,away:z?.id,
   homeScore:a?.points,awayScore:z?.points,completed:true});
 }
 const teamScoringContext=buildTeamScoringContext({sport:'NBA',event,games,cutoffAt:new Date(now).toISOString()});
 return teamScoringContext.headToHead?{...pick,teamScoringContext}:pick;
}

export function attachReviewedMatchups(body,snapshot,now=Date.now()){
 if(body.sport!=='NBA'||!snapshot)return body;
 return {...body,picks:body.picks.map(pick=>{
  if(!(Date.parse(pick.startsAt)>now))return pick;
  if(!pick.playerId)return reviewedGameHistory(pick,snapshot,now);
  const context=contextForSelection(snapshot,pick.eventId,pick.playerId,pick.marketType,new Date(now).toISOString(),null,pick.startsAt);
  if(!context?.matchupIdentity)return pick;
  return {...pick,context,matchupIdentity:context.matchupIdentity,matchupContextAsOf:new Date(now).toISOString()};
 })};
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'GET required',picks:[]});}
 const sport=String(req.query?.sport??'NBA').toUpperCase();
 if(!sports.has(sport))return res.status(400).json({error:'Unsupported sport',picks:[]});
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!key)return res.status(503).json({error:'Reviewed picks unavailable',picks:[]});
 const now=Date.now();
 try{
  if(req.query?.activeDrafts==='1'){
   const results=await Promise.allSettled(['NBA','NFL','MLB','NHL','NCAAF'].map(league=>publicReviews(league,key,now)));
   const feeds=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
   if(!feeds.length)throw Error('No public feeds');
   const drafts=activeDrafts(feeds,now);
   const nbaLegs=drafts.slips.flatMap(s=>s.legs).filter(l=>l.sport==='NBA');
   if(nbaLegs.length){
    const snapshot=await explanationSnapshot().catch(()=>null);
    const picks=nbaLegs.map(l=>({...l,eventId:l.eventID,playerId:l.playerID,matchup:{away:l.away,home:l.home}}));
    attachReviewedMatchups({sport:'NBA',picks},snapshot,now).picks.forEach((p,i)=>{
     if(p.context)nbaLegs[i].context=p.context;
     if(p.teamScoringContext)nbaLegs[i].teamScoringContext=p.teamScoringContext;
    });
   }
   return res.status(200).json({...drafts,partial:feeds.length!==results.length});
  }
  const body=await publicReviews(sport,key,now);
  const needsMatchups=sport==='NBA'&&body.picks.some(pick=>Date.parse(pick.startsAt)>now);
  const snapshot=needsMatchups?await explanationSnapshot().catch(()=>null):null;
  return res.status(200).json(attachReviewedMatchups(body,snapshot,now));
 }catch{return res.status(503).json({error:'Reviewed picks unavailable',picks:[]});}
}
async function publicReviews(sport,key,now){
 const dateWindow=reviewedDateWindow(sport,now);
 const firstMidnight=Date.parse(dateWindow.fromDate+'T00:00:00Z'),lastMidnight=Date.parse(dateWindow.toDate+'T00:00:00Z');
 const base=(process.env.SUPABASE_URL||'https://yeoxroijaptomomshdii.supabase.co').replace(/\/$/,'');
 const headers={accept:'application/json',apikey:key};if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
 const read=async parameters=>{
  const url=new URL(base+'/rest/v1/edge_decision_journal_v1');
  for(const [name,value] of Object.entries(parameters))url.searchParams.set(name,value);
  const response=await fetch(url,{headers,cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Read unavailable');
  const rows=await response.json();if(!Array.isArray(rows)||rows.length>LIMIT)throw Error('Incomplete read');return rows;
 };
  const common={sport:'eq.'+sport,record_kind:'eq.recommendation',provenance:'eq.conversation',limit:String(LIMIT+1)};
  const rows=await read({...common,
   select:'id,recorded_at,issued_at,sport,event_id,starts_at,player_id,player_name,market_type,market_scope,side,line,odds,book,decision,previous_decision_id,record_kind,provenance,publication:context->publication',
   'context->publication->>visibility':'eq.public','context->publication->>surface':'eq.'+CONTRACT,
   // Chicago midnight is UTC05 or UTC06; a narrow envelope covers both DST
   // boundaries. The projection applies the inclusive calendar dates exactly.
   and:`(starts_at.gte.${new Date(firstMidnight+5*3600000).toISOString()},starts_at.lt.${new Date(lastMidnight+30*3600000).toISOString()})`,
   order:'recorded_at.desc,id.desc'
  });
  const ids=rows.map(row=>id(row?.id)).filter(Boolean);
  // A later private amendment must still remove its public predecessor. Read
  // only the identity/link metadata needed for that removal, never its contents.
  const amendments=ids.length?await read({...common,select:'id,previous_decision_id,recorded_at,sport,event_id,starts_at,player_id,market_type,market_scope,record_kind,provenance',previous_decision_id:'in.('+ids.join(',')+')'}):[];
  const body=projectReviewedPicks(rows,{sport,now,amendments});
  if(sport!=='NBA'||process.env.VERCEL_ENV!=='preview')return body;
  const reviews=new Map(rows.map(row=>[id(row.id),row.publication?.opportunityReview]));
  return {...body,picks:await Promise.all(body.picks.map(p=>guardPreview(p,reviews.get(p.id))))};
}
