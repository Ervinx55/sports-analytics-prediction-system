import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validProp,grade,trainAnchor,scoreAnchor,variants,implied} from '../../sharp-service/lib/nba-prop-anchor.js';

export const models={baseline:'31a5b080bdf88ff0ce6eb3b8c06c204e4bdd3e8693b1953cb919eb3a8aa2a0ce',minutes:'880a76673cae94f50329671aaeb84254346348edaa6f4e7312a1f9910e442308'};
export function unpack([game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,actual,status,forecast,quote,otherQuote,player,defense,average,sample]){
 return {game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,actual,status,forecast,quote,otherQuote,player,defense,average,sample};
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const mean=a=>sum(a)/a.length;
const round=x=>Number(x.toFixed(6));
const day=86400000;
function record(a){
 const units=sum(a.map(r=>r.y?(r.odds>0?r.odds/100:-100/r.odds):-1));
 return {n:a.length,wins:sum(a.map(r=>r.y)),units:round(units),roi:a.length?round(units/a.length):null};
}
function metric(rows,key){
 const loss=rows.map(r=>(r[key]-r.y)**2);
 const delta=rows.map((r,i)=>loss[i]-(r.fair-r.y)**2);
 const avg=mean(delta),clusters=new Map();
 for(const [i,r] of rows.entries())clusters.set(r.game,(clusters.get(r.game)||0)+delta[i]-avg);
 const n=clusters.size;
 const se=Math.sqrt(n/(n-1)*sum([...clusters.values()].map(x=>x*x)))/rows.length;
 const selected=rows.filter(r=>r[key]>implied(r.odds)&&r[key]-r.fair>=.03);
 return {brier:round(mean(loss)),vsMarket95:n>1?[round(avg-1.96*se),round(avg+1.96*se)]:null,
  primary:record(selected),secondary:record(rows.filter(r=>r[key]>implied(r.odds)&&r[key]-r.fair<.03)),
  markets:Object.fromEntries(['points','assists','rebounds'].map(m=>[m,record(selected.filter(r=>r.stat===m))]))};
}
export function replay(rows,rolling=true,start=Date.parse(rolling?'2026-11-15T00:00Z':'2026-11-21T00:00Z')){
 const dates=new Map(),test=[],seen=new Set();
 for(const r of rows){
  const k=JSON.stringify([r.game,r.player,r.stat]);
  if(seen.has(k))throw Error('Duplicate player/game/stat');
  seen.add(k);
  if(r.issued<start||!validProp(r)||!Number.isFinite(r.settled)||r.settled<=r.tip||grade(r)==null)continue;
  const cutoff=rolling?Math.floor(r.issued/day)*day:start;
  if(!dates.has(cutoff))dates.set(cutoff,variants.map(v=>trainAnchor(rows,cutoff,v)));
  const predictions=dates.get(cutoff).map(f=>{
   const {probability}=scoreAnchor(r,f);
   if(!Number.isFinite(probability))throw Error('Incomparable prediction');
   return [f.variant,probability];
  });
  test.push({...r,y:grade(r),...Object.fromEntries(predictions)});
 }
 if(!test.length)throw Error('Empty evaluation');
 const keys=['model','fair',...variants];
 return {start,days:dates.size,eligible:test.length,allIssued:rows.filter(r=>r.issued>=start).length,
  games:new Set(test.map(r=>r.game)).size,sourcePass:test.filter(r=>r.status==='PASS').length,
  withDefense:test.filter(r=>Number.isFinite(r.defense)).length,
  fits:[...dates].map(([at,fits])=>({at,n:fits[0].n,beta:fits.at(-1).beta.map(round)})),
  dailySelections:[...new Set(test.map(r=>Math.floor(r.issued/day)*day))].map(at=>({
   at,...record(test.filter(r=>r.issued>=at&&r.issued<at+day&&r.full>implied(r.odds)&&r.full-r.fair>=.03))
  })),
  results:Object.fromEntries(keys.map(k=>[k,metric(test,k)]))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,name,file]=process.argv;
 if(!Object.hasOwn(models,name)||!file)throw Error('Provide baseline or minutes with the corresponding JSON export');
 const rows=JSON.parse(readFileSync(file,'utf8')).map(unpack);
 console.log(JSON.stringify({hash:models[name],exported:rows.length,rolling:replay(rows),fixed:replay(rows,false)},null,2));
}
