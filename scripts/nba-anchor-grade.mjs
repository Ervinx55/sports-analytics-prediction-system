import {readFileSync} from 'node:fs';
import {anchorProjection} from '../sharp-service/lib/nba-spread-anchor.js';
import {contextProjection} from '../sharp-service/lib/nba-spread-context.js';
import {evaluate,validQuote,interval,grade} from './nba-spread-grade.mjs';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const codes='ATL BOS CLE NOP CHI DAL DEN GSW HOU LAC LAL MIA MIL MIN BKN NYK ORL IND PHI PHX POR SAC SAS OKC TOR UTA MEM WAS DET CHA'.split(' ');
const code=id=>codes[Number(id)-1610612737];
const line=x=>typeof x==='string'&&x.trim()!==''?Number(x):x;
const quotes=read(process.argv[3]).map(q=>({...q,line:line(q.line),opposite:line(q.opposite)}));
const seen=new Set(),rows=[];
for(const r of read(process.argv[2])){
 if(r.season!==2027)continue;
 if(!validQuote(r)||seen.has(r.eventId)||!['100','58'].includes(r.provider))throw Error('Invalid grade');
 seen.add(r.eventId);
 const independent=contextProjection(r.x,r.z,r.context).margin;
 const p=anchorProjection({home:code(r.home),away:code(r.away),start:r.start,
  open:r.open,independent,published:r.published},quotes);
 if(!p)throw Error('Invalid pregame inputs '+r.eventId);
 rows.push({...r,...p,independent,opener:-r.open,market:-r.close,baseline:independent,newMargin:p.margin});
}
// Resample whole slate dates to preserve dependence within each day.
function roiInterval(group){
 const days=[...Map.groupBy(group,r=>r.date).values()].map(g=>g.map(r=>grade(r,r.margin)?.units).filter(Number.isFinite));
 const samples=[];
 let seed=178;
 for(let i=0;i<5000;i++){
  let net=0,n=0;
  for(let j=0;j<days.length;j++){
   seed=(Math.imul(1664525,seed)+1013904223)>>>0;
   for(const units of days[Math.floor(days.length*seed/4294967296)]){net+=units;n++;}
  }
  if(n)samples.push(100*net/n);
 }
 samples.sort((a,b)=>a-b);
 return [.025,.975].map(p=>Number(samples[Math.floor(p*samples.length)]?.toFixed(2)));
}
function summary(group){
 if(!group.length)return null;
 const {n,baseline,newMargin,market}=evaluate(group);
 const model=key=>evaluate(group.map(r=>({...r,newMargin:r[key]}))).newMargin;
 const switches=group.filter(r=>grade(r,r.anchored)?.side!==grade(r,r.margin)?.side);
 const changed=switches.length;
 const switchedWins=switches.filter(r=>grade(r,r.margin)?.win===1).length;
 return {n,changed,switchedWins,roi95:roiInterval(group),vsClose95:interval(group.map(r=>({...r,baseline:r.market}))),independent:baseline,opener:model('opener'),anchored:model('anchored'),
  withMovement:newMargin,market,maeDelta95:interval(group),
  movementDelta95:interval(group.map(r=>({...r,baseline:r.anchored})))};
}
if(!rows.length)throw Error('No evaluation games');
console.log(JSON.stringify({all:summary(rows),paired:summary(rows.filter(r=>r.covered)),
 moved:summary(rows.filter(r=>r.move)),fallback:summary(rows.filter(r=>!r.covered))},null,2));
