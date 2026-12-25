// Run weather-archive.mjs first. Local files are the unmodified nflverse releases.
// No final wind or scores from the target game enter the features. Pair both
// arms on the same inputs and closing game lines. This cannot grade prop ROI.
import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {parseCsv,teamSnapshot} from '../../sharp-service/lib/nfl-model.js';
import {projectPlayerOpportunity,createProjectionInputIndex} from '../../sharp-service/lib/nfl-player-props.js';
import {gameWindow} from '../../sharp-service/lib/nfl-weather.js';
import {kickoff} from '../../sharp-service/lib/nfl-kickoff.js';
const dir=process.argv[2];
const read=file=>fs.readFileSync(path.join(dir,file));
const schedule=parseCsv(read('games.csv').toString());
const archive=new Map();
const indexed=createProjectionInputIndex({schedule}).forPlayer({playerName:'',event:{}}).schedule;
function context(game,start){
 // Giants and Jets share the same venue. The downloader requests it once.
 const file=(['NYG','NYJ'].includes(game.home_team)?['NYG','NYJ']:[game.home_team])
  .map(t=>t+game.season+'.json').find(name=>fs.existsSync(path.join(dir,name)));
 if(!file)return null;

 if(!archive.has(file)){
  const data=JSON.parse(read(file));
  if(data.utc_offset_seconds!==0 || data.hourly_units.wind_speed_10m_previous_day1!=='mp/h'||
     data.hourly_units.wind_gusts_10m_previous_day1!=='mp/h'||data.hourly_units.precipitation_previous_day1!=='mm')throw Error(file);
  archive.set(file,Object.fromEntries(Object.entries(data.hourly).map(([k,v])=>[k.replace('_previous_day1',''),v])));
 }
 const hourly=archive.get(file),window=gameWindow(hourly,start);
 if(!window)return null;
 const time=new Date(Math.round(Date.parse(start)/3600000)*3600000).toISOString().slice(0,16);
 return {available:true,window,windMph:hourly.wind_speed_10m[hourly.time.indexOf(time)]};
}
// Resample entire games together to preserve shared weather and teammate errors.
function interval(rows){
 const games=[...Map.groupBy(rows,r=>r.game).values()].map(group=>[group.length,
   group.reduce((a,r)=>a+Math.abs(r.prior-r.actual)-Math.abs(r.candidate-r.actual),0)]);
 let seed=24601;
 const pick=()=>games[Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*games.length)];
 const samples=Array.from({length:5000},()=>{
  let n=0,d=0;
  for(let i=0;i<games.length;i++){const [count,diff]=pick();n+=count;d+=diff;}
  return d/n;
 }).sort((a,b)=>a-b);
 return [samples[125],samples[4874]];
}
function metrics(rows){
 const mean=f=>rows.reduce((n,r)=>n+f(r),0)/rows.length;
 const arm=k=>({mae:mean(r=>Math.abs(r[k]-r.actual)),rmse:Math.sqrt(mean(r=>(r[k]-r.actual)**2)),bias:mean(r=>r[k]-r.actual)});
 return {games:new Set(rows.map(r=>r.game)).size,n:rows.length,prior:arm('prior'),candidate:arm('candidate'),maeImprovement95:interval(rows)};
}
for(const season of [2024,2025]){
 if(process.argv.includes('--summarize')){
  const rows=JSON.parse(read('paired-'+season+'.json'));
  summarize(season,rows);
  continue;
 }
 const stats=[season-1,season].flatMap(y=>parseCsv(read('stats_team_week_'+y+'.csv').toString()));
 const players=[season-1,season].flatMap(y=>parseCsv(gunzipSync(read('stats_player_week_'+y+'.csv.gz')).toString())).filter(r=>r.season_type==='REG');
 const games=schedule.filter(g=>+g.season===season&&g.game_type==='REG'&&+g.week>=4&&g.location==='Home'&&g.roof==='outdoors');
 const results=[];
 let covered=0;
 for(const game of games){
  const startsAt=kickoff(game);
  const wx=startsAt&&context(game,startsAt);
  if(!wx)continue;
  covered++;
  const event={startsAt,eventID:game.game_id,matchup:{home:{name:game.home_team},away:{name:game.away_team}},
   markets:{spread:{home:{consensus:{line:game.spread_line===''?null:-game.spread_line}}},total:{over:{consensus:{line:game.total_line}}}}};
  for(const team of [game.home_team,game.away_team]){
   const opponent=team===game.home_team?game.away_team:game.home_team;
   const opponentSnapshot=teamSnapshot(schedule,stats,season,opponent,{beforeDate:game.gameday,beforeWeek:+game.week});
   const priorTeam=players.filter(p=>p.team===team&&(+p.season<season||+p.week<+game.week));
   for(const p of players.filter(r=>r.game_id===game.game_id&&r.team===team&&['WR','TE','QB','RB','FB'].includes(r.position))){
    const qb=p.position==='QB',stat=qb?'passing_yards':'receiving_yards';
    const prior=priorTeam.filter(r=>r.player_id===p.player_id&&+r.season===season).sort((a,b)=>b.week-a.week).slice(0,4);
    if(prior.length<3||prior.reduce((n,r)=>n+Number(qb?r.attempts:r.targets),0)/prior.length<(qb?15:2)||!p[stat])continue;
    const run=weatherContext=>projectPlayerOpportunity({playerName:p.player_display_name,preferredTeam:team,season,event,schedule:indexed,playerStats:priorTeam,
      snapCounts:[],depthCharts:[],ngs:{},opponentSnapshot,weatherContext,asOf:startsAt});
    const current=run({available:true,windMph:wx.windMph});
    if(current.player?.id!==p.player_id||!current.projections[stat])continue;
    const revised=run(wx);
    results.push({game:game.game_id,player:p.player_id,stat,prior:current.projections[stat].mean,candidate:revised.projections[stat].mean,
     actual:+p[stat],risk:revised.environment.weatherRisk,...wx.window});
   }
  }
 }
 fs.writeFileSync(path.join(dir,'paired-'+season+'.json'),JSON.stringify(results));
 console.log({season,eligible:games.length,covered});
 summarize(season,results);
}
function summarize(season,results){
 for(const stat of ['receiving_yards','passing_yards']){
  const rows=results.filter(r=>r.stat===stat);
  for(const [group,sample] of Object.entries({all:rows,adjusted:rows.filter(r=>r.risk.factor<1),hold:rows.filter(r=>r.risk.hold),persistent:rows.filter(r=>r.persistent)}))
    if(sample.length)console.log(season,stat,group,JSON.stringify(metrics(sample)));
 }
}
