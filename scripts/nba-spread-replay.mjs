import {readFileSync} from 'node:fs';
import {spreadFeatures} from '../sharp-service/lib/nba-spread.js';
const rows=JSON.parse(readFileSync(process.argv[2],'utf8'));
const output=[];
for(const season of new Set(rows.map(r=>r.season))){
 const games=rows.filter(r=>r.season===season).map(r=>({...r,completed:true}));
 for(const [date,slate] of Map.groupBy(games,g=>g.date)){
  const features=spreadFeatures(games,date,season);
  for(const g of slate){
   const x=features(g);
   if(x)output.push({...g,x,actual:g.homeScore-g.awayScore,baseline:2+x[1]});
  }
 }
}
console.log(JSON.stringify(output));
