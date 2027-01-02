import {reviewedDay} from '../reviewed-picks-contract.js';
import {validateReviewedSlips} from '../reviewed-slips.js';

// Derive the public snapshot on read. Never publish a private journal row,
// a saved builder slip, or an unpriced research quote.
export function activeDrafts(feeds,now=Date.now()){
 const date=reviewedDay(now),publishedAt=new Date(now).toISOString();
 const snapshot={contract:'edge-reviewed-slips-v1',date,publishedAt,slips:[]};
 const books=new Map();
 for(const feed of feeds){
  if(feed.contract!=='edge-reviewed-picks-v1'||feed.date!==date||!Array.isArray(feed.picks))throw Error('Invalid public feed');
  for(const p of feed.picks){
   const age=now-Date.parse(p.issuedAt);
   if(p.playerId&&!(p.opportunityCheck?.status==='VERIFIED'&&Date.parse(p.opportunityCheck.expiresAt)>now))continue;
   if(p.sport!==feed.sport||p.decision!=='BUY'||p.historyOnly||p.reviewUpdate||p.marketScope!=='FULL_GAME'||
      !(age>=0&&age<=300000)||reviewedDay(p.startsAt)!==date||!(Date.parse(p.startsAt)>now)||
      !['draftkings','fanduel'].includes(p.book)||!Number.isInteger(p.odds)||Math.abs(p.odds)<100||
      (p.priceLimit!=null&&p.odds<p.priceLimit))continue;
   const teams=p.matchup?.split(/\s+(?:at|@)\s+/i).map(s=>s.trim());
   if(teams?.length!==2||!teams.every(Boolean)||teams[0]===teams[1])continue;
   if(!books.has(p.book))books.set(p.book,[]);
   books.get(p.book).push({...p,away:teams[0],home:teams[1]});
  }
 }
 for(const [book,picks] of books){
  const events=new Set(),legs=[];
  for(const p of picks.sort((a,b)=>Date.parse(b.issuedAt)-Date.parse(a.issuedAt)||String(a.id).localeCompare(String(b.id)))){
   const match=JSON.stringify([p.sport,p.away,p.home,Date.parse(p.startsAt)]);
   if(events.has(p.eventId)||events.has(match))continue;
   events.add(p.eventId);events.add(match);
   legs.push({sport:p.sport,eventID:p.eventId,startsAt:p.startsAt,playerID:p.playerId,playerName:p.playerName,
    marketType:p.marketType,marketScope:p.marketScope,side:p.side,line:p.line,book,odds:p.odds,away:p.away,home:p.home,
    journalId:p.id,quoteUpdatedAt:p.issuedAt,reviewNote:p.reviewNote||'Check the exact reviewed terms.',
    ...(p.playerId?{explanationBinding:p.explanationBinding||{}}:{})});
   if(legs.length===3)break;
  }
  if(legs.length<2)continue;
  snapshot.slips.push({id:'auto-'+legs.map(l=>l.journalId).join('-'),title:legs.length+' legs · automatic paper draft',
   status:'DRAFT',book,platformType:'sportsbook',reviewedAt:publishedAt,legs,sources:[],
   note:'From individual public BUY reviews. Review times stand in for recorded prices. Verify each price and the combined payout. No combined edge has been verified.'});
 }
 return validateReviewedSlips(snapshot,now);
}
