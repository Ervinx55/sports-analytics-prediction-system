import {readFileSync} from 'node:fs';
import {contextFeatures} from '../sharp-service/lib/nba-spread-context.js';
import {rotationProjection} from '../sharp-service/lib/nba-spread-rotation.js';
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const games=read(process.argv[2]).sort((a,b)=>a.date.localeCompare(b.date));
const inputs=new Map(read(process.argv[3]).map(r=>[r.eventId,r]));
const history=[],rows=[];
for(const game of games){
 const r=inputs.get(game.id);
 if(r){
  if(r.home!==game.home||r.away!==game.away||r.date!==game.date||r.season!==game.season)throw Error('Schedule mismatch');
  const context=contextFeatures(game,history);
  rows.push({...r,context,control:rotationProjection(r.x,r.z).margin});
 }
 history.push(game);
 while(Date.parse(game.date)-Date.parse(history[0].date)>365*86400000)history.shift();
}
if(rows.length!==inputs.size)throw Error('Incomplete replay');
console.log(JSON.stringify(rows));
