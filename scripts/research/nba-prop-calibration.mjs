import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {eligible,fitCalibration,outcome,scoreProp} from '../../sharp-service/lib/nba-prop-calibration.js';

export const models={
 baseline:'31a5b080bdf88ff0ce6eb3b8c06c204e4bdd3e8693b1953cb919eb3a8aa2a0ce',
 minutes:'880a76673cae94f50329671aaeb84254346348edaa6f4e7312a1f9910e442308'
};
export const cutoff=Date.parse('2026-11-21T00:00:00Z');
export function unpack([game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,actual,status,forecast,quote,otherQuote]){
 return {game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,actual,status,forecast,quote,otherQuote};
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const mean=a=>a.length?sum(a)/a.length:null;
const round=x=>x==null?null:Number(x.toFixed(5));
const metrics=(rows,key)=>{
 const loss=rows.map(r=>(r[key]-r.y)**2);
 const change=rows.map((r,i)=>loss[i]-(r.model-r.y)**2);
 const groups=new Map();
 const delta=mean(change);
 for(const [i,r] of rows.entries())groups.set(r.game,(groups.get(r.game)||0)+change[i]-delta);
 const n=groups.size,se=n>1?Math.sqrt(n/(n-1)*sum([...groups.values()].map(v=>v*v)))/rows.length:null;
 return {brier:round(mean(loss)),avg:round(mean(rows.map(r=>r[key]))),hit:round(mean(rows.map(r=>r.y))),
  delta95:se==null?null:[round(mean(change)-1.96*se),round(mean(change)+1.96*se)]};
};
function record(rows){
 const wins=sum(rows.map(r=>r.y));
 const units=sum(rows.map(r=>r.y===0?-1:r.odds>0?r.odds/100:-100/r.odds));
 return {n:rows.length,wins,losses:rows.length-wins,units:round(units),roi:rows.length?round(units/rows.length):null};
}
export function walkForward(rows,start=Date.parse('2026-11-15T00:00:00Z')){
 const day=86400000,byDay=new Map(),test=[];
 for(const r of rows){
  if(r.issued<start||!eligible(r)||!(r.settled>r.tip)||outcome(r)===null)continue;
  const at=Math.floor(r.issued/day)*day;
  if(!byDay.has(at))byDay.set(at,fitCalibration(rows,at));
  const scored=scoreProp(r,byDay.get(at));
  if(scored.decision!=='BLOCKED')test.push({...r,...scored,y:outcome(r)});
 }
 return summarize(test,{start,days:byDay.size},rows.length);
}
export function replay(rows,at=cutoff){
 const fit=fitCalibration(rows,at);
 const future=rows.filter(r=>r.issued>=at&&eligible(r)&&r.settled>r.tip&&outcome(r)!==null);
 const test=future.map(r=>({...r,...scoreProp(r,fit),y:outcome(r)})).filter(r=>r.decision!=='BLOCKED');
 if(!test.length)throw Error('No comparable holdout');
 const trainGames=new Set(rows.filter(r=>r.tip<at).map(r=>r.game));
 if(test.some(r=>trainGames.has(r.game)))throw Error('Overlapping games');
 return summarize(test,fit,rows.length);
}
function summarize(test,fit,exported){
 if(!test.length)throw Error('No comparable holdout');
 const scores=Object.fromEntries(['model','calibrated','weighted','fair'].map(k=>[k,metrics(test,k)]));
 const filters=Object.fromEntries(['rawDecision','weightOnlyDecision','calibratedDecision','decision'].map(k=>
  [k,record(test.filter(r=>r[k]==='WATCH'))]));
 const subset=test.filter(r=>r.decision==='WATCH');
 return {fit,exported,holdout:test.length,excluded:exported-(fit.n||0)-test.length,
  games:new Set(test.map(r=>r.game)).size,pass:test.filter(r=>r.status==='PASS').length,
  scores,filters,secondary:record(test.filter(r=>r.decision==='SECONDARY_WATCH')),
  positiveOdds:{raw:record(test.filter(r=>r.rawDecision==='WATCH'&&r.odds>0)),weighted:record(subset.filter(r=>r.odds>0))},
  removed:record(test.filter(r=>r.rawDecision==='WATCH'&&r.decision!=='WATCH')),
  added:record(subset.filter(r=>r.rawDecision!=='WATCH')),
  byMarket:Object.fromEntries(['points','assists','rebounds'].map(m=>[m,record(subset.filter(r=>r.stat===m))]))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,name,file]=process.argv;
 if(!Object.hasOwn(models,name)||!file)throw Error('Use baseline or minutes and a JSON export path');
 const rows=JSON.parse(readFileSync(file,'utf8')).map(unpack);
 console.log(JSON.stringify({model:models[name],fixed:replay(rows),rolling:walkForward(rows)},null,2));
}
