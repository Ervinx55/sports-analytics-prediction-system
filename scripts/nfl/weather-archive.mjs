// Previous Runs values were predicted 24 hours before each valid hour.
// Never substitute final weather or a current forecast for a missing vintage.
import {STADIUM_COORDINATES,parseCsv} from '../../sharp-service/lib/nfl-model.js';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
const [dir]=process.argv.slice(2);
if(!dir)throw Error('Supply a local data directory');
mkdirSync(dir,{recursive:true});
const base='https://github.com/nflverse/nflverse-data/releases/download/';
async function download(url){
 const file=join(dir,url.split('/').pop());
 if(existsSync(file))return;
 const response=await fetch(url,{signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error(file+' HTTP '+response.status);
 writeFileSync(file,new Uint8Array(await response.arrayBuffer()));
}
await download('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv');
for(const y of [2023,2024,2025]){
 await download(base+'stats_player/stats_player_week_'+y+'.csv.gz');
 await download(base+'stats_team/stats_team_week_'+y+'.csv');
}
const games=parseCsv(readFileSync(join(dir,'games.csv'),'utf8'));
const fields=['wind_speed_10m','wind_gusts_10m','precipitation'];
const hourly=fields.map(k=>k+'_previous_day1').join(',');
const tasks=[];
for(const season of [2024,2025]){
 const outdoor=games.filter(g=>+g.season===season&&g.game_type==='REG'&&+g.week>=4&&g.location==='Home'&&g.roof==='outdoors');
 const venues=new Map(outdoor.map(g=>[String(STADIUM_COORDINATES[g.home_team]),g.home_team]));
 for(const team of venues.values())tasks.push(async()=>{
  const [latitude,longitude]=STADIUM_COORDINATES[team];
  const file=join(dir,team+season+'.json');
  if(existsSync(file))return;
  const params=new URLSearchParams({latitude,longitude,start_date:season+'-09-01',end_date:(season+1)+'-01-07',hourly,wind_speed_unit:'mph'});
  const r=await fetch('https://previous-runs-api.open-meteo.com/v1/forecast?'+params,{signal:AbortSignal.timeout(60000)});
  if(!r.ok)throw Error(team+season+' HTTP '+r.status);
  const data=await r.json();
  if(!data.hourly?.time?.length)throw Error('Missing hourly data '+team);
  writeFileSync(file,JSON.stringify(data));
 });
}
await Promise.all(Array.from({length:3},async()=>{while(tasks.length)await tasks.shift()().catch(e=>console.error(e.message));}));
