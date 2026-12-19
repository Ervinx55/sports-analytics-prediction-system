// Convex least-squares blend on 2025-26 alone. No closing data or later scores.
import {readFileSync} from 'node:fs';
import {contextProjection} from '../sharp-service/lib/nba-spread-context.js';
const train=JSON.parse(readFileSync(process.argv[2],'utf8')).filter(r=>r.season===2026);
let numerator=0,denominator=0;
for(const r of train){
 if(!Number.isFinite(r.open)||!Number.isFinite(r.actual))throw Error('Missing line or score');
 const gap=contextProjection(r.x,r.z,r.context).margin+r.open;
 numerator+=gap*(r.actual+r.open);
 denominator+=gap*gap;
}
if(!(denominator>0))throw Error('No identifying variation');
console.log({games:train.length,weight:+Math.min(1,Math.max(0,numerator/denominator)).toFixed(6)});
