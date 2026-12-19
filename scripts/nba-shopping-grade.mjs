import {readFileSync} from 'node:fs';
import {anchorProjection} from '../sharp-service/lib/nba-spread-anchor.js';
import {contextProjection} from '../sharp-service/lib/nba-spread-context.js';
import {compareOffers,settleOffer} from '../sharp-service/lib/nba-spread-shopping.js';
import {grade,validQuote} from './nba-spread-grade.mjs';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const codes='ATL BOS CLE NOP CHI DAL DEN GSW HOU LAC LAL MIA MIL MIN BKN NYK ORL IND PHI PHX POR SAC SAS OKC TOR UTA MEM WAS DET CHA'.split(' ');
const code=id=>codes[Number(id)-1610612737];
const numeric=x=>typeof x==='string'&&x.trim()!==''?Number(x):x;
const pin=read(process.argv[3]).map(q=>({...q,line:numeric(q.line),opposite:numeric(q.opposite)}));
const shops=read(process.argv[4]);
const seen=new Set(),rows=[],closing=[],control=[];
for(const r of read(process.argv[2])){
 if(r.season!==2027)continue;
 if(!validQuote(r)||seen.has(r.eventId))throw Error('Invalid game');
 seen.add(r.eventId);
 const independent=contextProjection(r.x,r.z,r.context).margin;
 const game={home:code(r.home),away:code(r.away),start:r.start,open:r.open,independent,published:r.published};
 const p=anchorProjection(game,pin);
 if(!p)throw Error('Invalid forecast');
 closing.push({...r,margin:p.margin});
 const matches=shops.filter(s=>s.h===game.home&&s.a===game.away&&Date.parse(s.tip)===Date.parse(r.start));
 if(matches.length>1)throw Error('Duplicate snapshot');
 if(!matches.length)continue;
 // Also pick sides without using Pinnacle movement to separate the signal
 // from the model's built-in dependence on that movement.
 const before=compareOffers({...game,margin:p.anchored},matches[0]);
 if(before)control.push({movement:p.covered?Math.sign(before.sign*p.move):null,
  net:settleOffer(before.best,before.sign,r.actual)});
 const choice=compareOffers({...game,margin:p.margin},matches[0]);
 if(!choice)continue;
 const net=key=>settleOffer(choice[key],choice.sign,r.actual);
 rows.push({...choice,date:r.date,baseNet:net('base'),sameNet:net('same'),bestNet:net('best'),
  movement:p.covered?Math.sign(choice.sign*p.move):null,
  clv:choice.best.points-choice.sign*r.close});
}
if(!rows.length)throw Error('No paired execution quotes');
const round=x=>+x.toFixed(3);
function stats(a){
 const n=a.length,w=a.filter(x=>x>0).length,l=a.filter(x=>x<0).length;
 const units=a.reduce((s,x)=>s+x,0);
 return {n,w,l,p:n-w-l,units:round(units),roi:n?round(100*units/n):null};
}
function report(g){
 return {dk:stats(g.map(x=>x.baseNet)),same:stats(g.map(x=>x.sameNet)),best:stats(g.map(x=>x.bestNet)),
  clv:g.length?round(g.reduce((s,r)=>s+r.clv,0)/g.length):null};
}
// Resample entire slates for the unfiltered paired difference and shopped ROI.
const days=[...Map.groupBy(rows,r=>r.date).values()];
let seed=179;
const roi=[],delta=[];
for(let i=0;i<5000;i++){
 let n=0,net=0,diff=0;
 for(let j=0;j<days.length;j++){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  for(const row of days[Math.floor(days.length*seed/4294967296)]){
   n++;net+=row.bestNet;diff+=row.bestNet-row.baseNet;
  }
 }
 roi.push(net*100/n);delta.push(diff*100/n);
}
function interval(a){a.sort((x,y)=>x-y);return [round(a[125]),round(a[4874])];}
const joint=rows.filter(r=>r.movement===1&&r.pinnacle===1);
const dates=[...new Set(rows.map(r=>r.date))].sort();
const midpoint=dates[Math.floor(dates.length/2)];
const thresholds=[0,1,2,3,4,5].map(gap=>({gap,joint:report(joint.filter(r=>r.gap>=gap)),aligned:report(rows.filter(r=>r.movement===1&&r.gap>=gap)),...report(rows.filter(r=>r.gap>=gap)),
 offered:stats(rows.filter(r=>r.bestGap>=gap).map(r=>r.bestNet)),
 close:stats(closing.map(r=>grade(r,r.margin,gap)).filter(Boolean).map(b=>b.units))}));
const groups=key=>Object.fromEntries([...Map.groupBy(rows,r=>String(r[key]))].map(([k,g])=>[k,report(g)]));
console.log(JSON.stringify({snapshots:shops.length,days:days.length,thresholds,midpoint,
 halves:[rows.filter(r=>r.date<midpoint),rows.filter(r=>r.date>=midpoint)].map(g=>({
  all:report(g),aligned:report(g.filter(r=>r.movement===1)),joint:report(g.filter(r=>r.movement===1&&r.pinnacle===1))})),
 withoutMovement:Object.fromEntries([...Map.groupBy(control,r=>String(r.movement))].map(([k,g])=>[k,stats(g.map(r=>r.net))])),
 betterPoints:rows.filter(r=>r.best.points>r.base.points).length,
 betterPrice:rows.filter(r=>r.same.price>r.base.price).length,
 roi95:interval(roi),delta95:interval(delta),pinnacle:groups('pinnacle'),
 consensus:groups('consensus'),movement:groups('movement')},null,2));
