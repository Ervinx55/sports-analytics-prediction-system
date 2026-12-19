import {readFileSync} from 'node:fs';
import {rotationProjection} from '../sharp-service/lib/nba-spread-rotation.js';
import {validQuote,evaluate,interval} from './nba-spread-grade.mjs';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const fallback=new Map(read(process.argv[3]).map(r=>[r.eventId,r]));
const seen=new Set(),rows=[];
for(const r of read(process.argv[2])){
 if(r.season<2026)continue;
 const line=validQuote(r)?r:fallback.get(r.eventId);
 if(r.provider!=='100'||!line||!validQuote(line)||(line!==r&&line.provider!=='58')||
   seen.has(r.eventId)||['date','home','away','actual'].some(k=>line[k]!==r[k]))throw Error('Invalid game or price');
 seen.add(r.eventId);
 const p=rotationProjection(r.x,r.z);
 rows.push({...line,...p,original:r.baseline,baseline:p.schedule,newMargin:p.margin,market:-line.close});
}
function summary(group){
 const {n,baseline,newMargin,market}=evaluate(group);
 const control=evaluate(group.map(r=>({...r,baseline:r.original,newMargin:r.rotationOnly})));
 return {n,adjustable:group.filter(r=>r.covered).length,original:control.baseline,schedule:baseline,
  rotations:control.newMargin,combined:newMargin,market};
}
if(!rows.length)throw Error('No holdout games');
const split=key=>Object.fromEntries([...Map.groupBy(rows,r=>r[key])].map(([k,g])=>[k,summary(g)]));
console.log(JSON.stringify({all:summary(rows),pairedMaeChange95:interval(rows),
 covered:summary(rows.filter(r=>r.covered)),bySeason:split('season'),byProvider:split('provider')},null,2));
