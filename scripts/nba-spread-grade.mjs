import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {spreadProjection} from '../sharp-service/lib/nba-spread.js';

export function validQuote(row){
 const {close,homeOdds,awayOdds,actual}=row;
 return [actual,close].every(Number.isFinite)&&Number.isInteger(close*2)&&
   [homeOdds,awayOdds].every(n=>Number.isInteger(n)&&Math.abs(n)>=100);
}
export function grade(row,margin,minGap=0){
 if(!validQuote(row)||!Number.isFinite(margin))return null;
 const {close,homeOdds,awayOdds,actual}=row;
 const edge=margin+close;
 if(!edge||Math.abs(edge)<minGap)return null;
 const result=Math.sign(edge)*(actual+close);
 const price=edge>0?homeOdds:awayOdds;
 return {side:edge>0?'home':'away',win:Math.sign(result),
         units:result===0?0:result<0?-1:price<0?100/-price:price/100};
}
const round=x=>Number(x.toFixed(4));
const mean=a=>a.reduce((s,n)=>s+n,0)/a.length;
export function evaluate(rows){
 const out={n:rows.length};
 for(const key of ['baseline','newMargin','market']){
  const errors=rows.map(r=>Math.abs(r.actual-r[key]));
  out[key]={mae:round(mean(errors)),rmse:round(Math.sqrt(mean(errors.map(e=>e*e))))};
  if(key==='market')continue;
  for(const gap of [0,3]){
   const bets=rows.map(r=>grade(r,r[key],gap)).filter(Boolean);
   const w=bets.filter(b=>b.win>0).length,l=bets.filter(b=>b.win<0).length;
   const net=bets.reduce((s,b)=>s+b.units,0);
   out[key]['gap'+gap]={w,l,p:bets.length-w-l,units:round(net),roiPct:bets.length?round(net*100/bets.length):null};
  }
 }
 return out;
}
export function interval(rows){
 const dates=[...Map.groupBy(rows,r=>r.date).values()];
 const values=[];
 let seed=175;
 for(let i=0;i<5000;i++){
  let sum=0,n=0;
  for(let j=0;j<dates.length;j++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   for(const r of dates[Math.floor(seed*dates.length/4294967296)]){
    sum+=Math.abs(r.actual-r.newMargin)-Math.abs(r.actual-r.baseline);n++;
   }
  }
  values.push(sum/n);
 }
 values.sort((a,b)=>a-b);
 return [round(values[125]),round(values[4874])];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const eligible=JSON.parse(readFileSync(process.argv[2],'utf8')).filter(r=>r.season>=2026);
 const fallback=new Map();
 if(process.argv[3]){
  for(const r of JSON.parse(readFileSync(process.argv[3],'utf8'))){
   if(r.provider!=='58'||fallback.has(r.eventId))throw Error('Invalid fallback data');
   fallback.set(r.eventId,r);
  }
 }
 const rows=eligible.map(r=>{
  if(validQuote(r)||!fallback.has(r.eventId))return r;
  const other=fallback.get(r.eventId);
  if(r.provider!=='100'||['date','season','home','away','actual'].some(k=>r[k]!==other[k]))
   throw Error('Inconsistent game identity');
  return {...r,provider:other.provider,close:other.close,homeOdds:other.homeOdds,awayOdds:other.awayOdds};
 }).filter(validQuote).map(r=>({...r,newMargin:spreadProjection(r.x).margin,market:-r.close}));
 if(!rows.length)throw Error('No eligible closes');
 console.log(JSON.stringify({providers:Object.fromEntries([...Map.groupBy(rows,r=>r.provider)].map(([id,g])=>[id,g.length])),eligible:eligible.length,combined:evaluate(rows),pairedChange95:interval(rows),
  bySeason:[...Map.groupBy(rows,r=>r.season)].map(([season,games])=>({season,...evaluate(games)}))},null,2));
}

