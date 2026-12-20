import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {indexSeason,context,simulate,project} from '../../sharp-service/lib/nba-player-sim.js';
export const models={baseline:'31a5b080bdf88ff0ce6eb3b8c06c204e4bdd3e8693b1953cb919eb3a8aa2a0ce',minutes:'880a76673cae94f50329671aaeb84254346348edaa6f4e7312a1f9910e442308'};
const col={points:'pts',assists:'ast',rebounds:'reb'};
const price=o=>Number.isInteger(o)&&Math.abs(o)>=100?(o>0?100/(100+o):o/(o-100)):null;
const sum=(a,f)=>a.reduce((s,v)=>s+f(v),0);
const round=n=>Number(n.toFixed(6));
const daily=Date.parse('2026-11-15T00:00Z'),fixed=Date.parse('2026-11-21T00:00Z');

export function unpack([game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,feed,status,forecast,quote,otherQuote,player,team,opponent]){
 return {game,stat,side,line,odds,opposite,model,fair,mins,availability,issued,tip,settled,feed,status,forecast,quote,otherQuote,player,team,opponent};
}
export function eligible(r){
 const a=price(r.odds),b=price(r.opposite);
 return Boolean(a&&b&&Math.abs(a/(a+b)-r.fair)<1e-6&&Number.isFinite(r.model)&&r.model>=0&&r.model<=1&&
  Number.isFinite(r.issued)&&r.issued<r.tip&&r.line%1===.5&&Object.hasOwn(col,r.stat)&&['OVER','UNDER'].includes(r.side)&&
  Math.abs(r.quote-r.otherQuote)<=60000&&[r.forecast,r.quote,r.otherQuote].every(t=>Number.isFinite(t)&&t<=r.issued&&r.issued-t<=600000));
}
function win(r,actual){return Number((actual>r.line)===(r.side==='OVER'));}
function record(a,k,label){
 const selected=a.filter(r=>r[k]>price(r.odds)&&r[k]-r.fair>=.03);
 const units=sum(selected,r=>win(r,r[label])?(r.odds>0?r.odds/100:-100/r.odds):-1);
 return {n:selected.length,wins:sum(selected,r=>win(r,r[label])),units:round(units),roi:selected.length?round(units/selected.length):null};
}
function compare(rows,label='actual'){
 if(!rows.length)return null;
 const results={};
 for(const k of ['model','sim','fair']){
  const loss=sum(rows,r=>(r[k]-win(r,r[label]))**2)/rows.length;
  results[k]={brier:round(loss),...record(rows,k,label)};
 }
 return {rows:rows.length,games:new Set(rows.map(r=>r.game)).size,...results};
}
// Both prices came from the same pregame record. Select without reading the result.
export function chooseSide(r){
 const reverse=1-r.sim-price(r.opposite);
 if(reverse<=0||r.fair-r.sim<.03)return r;
 return {...r,side:r.side==='OVER'?'UNDER':'OVER',sim:1-r.sim,fair:1-r.fair,
  odds:r.opposite,opposite:r.odds};
}
export function replay(index,rows,draws=5000){
 const seen=new Set(),cache=new Map(),test=[];
 let candidates=0,noHistory=0,noBox=0;
 for(const r of rows){
  if(r.issued<daily||!eligible(r))continue;
  const key=JSON.stringify([r.game,r.player,r.stat]);
  if(seen.has(key))throw Error('Repeated prop');
  seen.add(key);candidates++;
  const c=context(index,r);
  if(!c){noHistory++;continue;}
  if(!Object.values(c).every(v=>typeof v!=='number'||Number.isFinite(v)))throw Error('Invalid history');
  const id=JSON.stringify(c);
  if(!cache.has(id))cache.set(id,simulate(c,draws));
  const sim=project(cache.get(id),r.stat,r.side,r.line).probability;
  // Only after generating probabilities look up the target player's final box.
  const boxes=index.games.find(g=>g.game_id===c.game).players.filter(p=>p.player_id===c.id&&p.team_id===c.team);
  const actual=boxes[0]?.[col[r.stat]];
  if(boxes.length!==1||!Number.isInteger(actual)){noBox++;continue;}
  test.push({...r,actual,sim,report:c.report,redistributed:c.missingUsage>0});
 }
 if(!test.length)throw Error('No paired sample');
 const both=test.map(chooseSide);
 return {bothSides:{all:record(both,'sim','actual'),late:record(both.filter(r=>r.issued>=fixed),'sim','actual'),
  reversed:record(both.filter((r,i)=>r!==test[i]),'sim','actual')},draws,candidates,noHistory,noBox,feedDifferences:test.filter(r=>r.actual!==r.feed).length,
  reports:test.filter(r=>r.report).length,redistributed:test.filter(r=>r.redistributed).length,
  originalPass:test.filter(r=>r.status==='PASS').length,overall:compare(test),feed:compare(test,'feed'),
  late:compare(test.filter(r=>r.issued>=fixed)),markets:Object.fromEntries(Object.keys(col).map(k=>[k,compare(test.filter(r=>r.stat===k))]))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,name,file,stats]=process.argv;
 if(!Object.hasOwn(models,name)||!stats)throw Error('Expected baseline|minutes, raw JSON and context JSON');
 const read=path=>JSON.parse(readFileSync(path,'utf8'));
 console.log(JSON.stringify({hash:models[name],...replay(indexSeason(read(stats)),read(file).map(unpack))},null,2));
}
