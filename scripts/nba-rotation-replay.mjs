import {readFileSync} from 'node:fs';
import {rotationFeatures} from '../sharp-service/lib/nba-spread-rotation.js';
import {spreadProjection} from '../sharp-service/lib/nba-spread.js';
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const games=read(process.argv[2]);
const inputs=new Map(read(process.argv[3]).map(r=>[r.eventId,r]));
const history=new Map(),rows=[];
for(const game of games){
 const {home,away,id}=game;
 const r=inputs.get(id);
 if(r){
  if(r.home!==home||r.away!==away||r.date!==game.date||r.season!==game.season)throw Error('Schedule mismatch');
  const prior=[...new Set([...(history.get(home)||[]),...(history.get(away)||[])])];
  const z=rotationFeatures(game,prior);
  rows.push({...r,z,schedule:spreadProjection(r.x).margin});
 }
 for(const team of [home,away]){
  if(!history.has(team))history.set(team,[]);
  history.get(team).push(game);
 }
}
if(rows.length!==inputs.size)throw Error('Incomplete replay');
console.log(JSON.stringify(rows));
