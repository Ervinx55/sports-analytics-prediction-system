// Offline NBA spread experiment. Inputs are available, paired quotes from
// a single snapshot. Pinnacle and other references never supply retail fills.
const retail=['draftkings','fanduel','caesars','betmgm','bovada'];
const sharp=['pinnacle','circa','bookmakereu'];
const ms=s=>typeof s==='string'?Date.parse(s):NaN;
const price=x=>Number.isInteger(x)&&Math.abs(x)>=100&&Math.abs(x)<=125;
const implied=o=>o<0?-o/(100-o):100/(100+o);
const payout=o=>o<0?-100/o:o/100;

function valid(pair,capture,cutoff){
 if(!Array.isArray(pair))return false;
 const [line,opposite,home,away,h,a]=pair;
 const ht=ms(h),at=ms(a);
 return Number.isFinite(line)&&Math.abs(line)<=60&&Number.isInteger(line*2)&&
  opposite===-line&&price(home)&&price(away)&&ht<=capture&&at<=capture&&
  cutoff-Math.min(ht,at)<=600000&&Math.abs(ht-at)<=120000;
}
function offer(book,pair,sign){
 const [line,,home,away]=pair;
 return {book,points:sign*line,price:sign===1?home:away,other:sign===1?away:home};
}
function support(reference,target){
 if(reference.points!==target.points)return Math.sign(target.points-reference.points);
 const a=implied(reference.price),b=implied(reference.other);
 return Math.sign(a/(a+b)-.5);
}
export function compareOffers(game,snapshot){
 const {home,away,start,margin}=game;
 const cutoff=ms(start)-300000,capture=ms(snapshot?.t);
 if(!Number.isFinite(margin)||!home||!away||home===away||
  snapshot?.h!==home||snapshot?.a!==away||ms(snapshot.tip)!==ms(start)||
  !(capture<=cutoff&&capture>=cutoff-600000))return null;
 const books=snapshot.books??{};
 const eligible=b=>valid(books[b],capture,cutoff);
 if(!eligible('draftkings'))return null;
 const edge=margin+books.draftkings[0];
 if(!edge)return null;
 const sign=Math.sign(edge);
 const pick=b=>offer(b,books[b],sign);
 const base=pick('draftkings');
 const offers=retail.filter(eligible).map(pick);
 if(offers.length<2)return null;
 // Keep the DraftKings side, then maximize handicap and break ties by payout.
 const sorted=offers.sort((a,b)=>b.points-a.points||payout(b.price)-payout(a.price));
 const best=sorted[0],same=sorted.find(o=>o.points===base.points);
 const refs=sharp.filter(eligible).map(pick);
 const votes=refs.map(r=>support(r,base));
 return {base,same,best,sign,gap:Math.abs(edge),bestGap:sign*margin+best.points,
  referenceCount:refs.length,consensus:refs.length>=2?votes.every(v=>v>0):null,
  pinnacle:refs.find(r=>r.book==='pinnacle')?support(refs.find(r=>r.book==='pinnacle'),base):null,
  productionEligible:false};
}

export function settleOffer(offer,sign,actual){
 if(!Number.isInteger(actual)||![1,-1].includes(sign)||!Number.isFinite(offer?.points)||!price(offer.price))
  throw Error('Invalid settlement');
 const result=sign*actual+offer.points;
 return result===0?0:result>0?payout(offer.price):-1;
}
