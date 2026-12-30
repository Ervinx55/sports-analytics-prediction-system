import fs from 'node:fs';
import {loadNflData,seasonForDate,teamSnapshot} from '../../sharp-service/lib/nfl-model.js';
import {loadNflPlayerData,normalizePlayerName,createProjectionInputIndex,projectPlayerOpportunity,NFL_PROP_V2_VERSION} from '../../sharp-service/lib/nfl-player-props.js';
import {publicRosterService} from '../../sharp-service/lib/public-rosters.js';
import {settings,fields,freeze,grade,key,numeric,predict,summary} from './shadow-pairs.mjs';

const now=Date.now(),season=seasonForDate(new Date(now)),day=86400000;
const dir='ledger/',file=dir+season+'.json';
const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
const ledger=new Map(previous.map(r=>[key(r),r]));
if(ledger.size!==previous.length)throw Error('Duplicate frozen rows');
const [nfl,data]=await Promise.all([loadNflData(season),loadNflPlayerData(season)]);
const schedule=nfl.schedule.filter(g=>+g.season===season&&g.game_type==='REG');
const stats=data.playerStats.filter(s=>+s.season===season&&s.season_type==='REG');
if(!schedule.length||!stats.length)throw Error('Missing season inputs');
const games=new Map(schedule.map(g=>[g.game_id,g]));
for(const r of previous)grade(r,games.get(r.gameId),stats,now);
const name=s=>s.player_display_name||s.player_name;
const positions={QB:['passing_yards','passing_touchdowns'],RB:['rushing_yards'],FB:['rushing_yards'],
 WR:['receiving_receptions'],TE:['receiving_receptions']};
let teams=0,verified=0;
for(const g of schedule){
 const cutoff=g.gameday+'T00:00:00Z',ms=Date.parse(cutoff),week=+g.week;
 if(!(ms>now&&ms<=now+7*day&&week>=4)||numeric(g.home_score)!==null||numeric(g.away_score)!==null)continue;
 const event={startsAt:cutoff,eventID:g.game_id,matchup:{home:{name:g.home_team},away:{name:g.away_team}},markets:{}};
 const prior=stats.filter(s=>+s.week<week&&+s.week>0);
 const index=createProjectionInputIndex({...data,schedule:nfl.schedule,depthCharts:nfl.depthCharts,
  playerStats:data.playerStats.filter(s=>+s.season<season||(+s.season===season&&+s.week<week))});
 for(const [team,opponent] of [[g.home_team,g.away_team],[g.away_team,g.home_team]]){
  teams++;
  const roster=await publicRosterService.get('NFL',team==='LA'?'Los Angeles Rams':team);
  if(roster.status!=='AVAILABLE'||roster.seasonYear!==season)continue;
  verified++;
  const snapshot=teamSnapshot(nfl.schedule,nfl.stats,season,opponent,{beforeDate:g.gameday,beforeWeek:week});
  const local=prior.filter(s=>s.team===team).sort((a,b)=>+b.week- +a.week);
  for(const p of roster.players){
   const markets=positions[p.position];
   if(!markets)continue;
   const norm=normalizePlayerName(p.displayName);
   if(!norm||roster.players.filter(x=>normalizePlayerName(x.displayName)===norm).length!==1)continue;
   const rows=local.filter(s=>normalizePlayerName(name(s))===norm);
   const id=rows[0]?.player_id;
   if(!id||rows[0].position!==p.position||+rows[0].week<week-3||
      rows.some(s=>s.player_id!==id)||new Set(rows.map(s=>s.week)).size!==rows.length)continue;
   const playerName=name(rows[0]);
   const opportunity=projectPlayerOpportunity({...index.forPlayer({event,playerName}),event,season,playerName,
     asOf:new Date(now).toISOString(),opponentSnapshot:snapshot,weatherContext:null});
   if(opportunity.player?.id!==id||opportunity.team!==team||opportunity.player.position!==p.position)continue;
   for(const market of markets){
    const proj=opportunity.projections?.[market],current=proj?.mean,prediction=proj?.opportunityMean??current;
    const history=rows.map(s=>numeric(s[fields[market]])).filter(Number.isFinite).slice(0,8);
    if(!history.length||!Number.isFinite(current)||!Number.isFinite(prediction))continue;
    const challenger=predict({current,prediction,history},settings[market]);
    freeze(ledger,{season,week,gameId:g.game_id,team,id,playerName,market,current,challenger,
     history,prediction,cutoff,recordedAt:new Date().toISOString(),baselineVersion:NFL_PROP_V2_VERSION});
   }
  }
 }
}
const rows=[...ledger.values()];
const report=['# NFL projection comparison · '+season,'','Updated '+new Date().toISOString()+
 '. Research only. Roster matches do not confirm participation.','',
 'The first pregame forecast is frozen before the game date in UTC. Final weekly player stats determine errors. Missing stats never count as zero. Lower mean absolute error (MAE) is better. Negative bias indicates underprojection.','',
 '| Market | Pending | Graded | Excluded | Current MAE | Challenger MAE | Challenger bias |',
 '|---|---:|---:|---:|---:|---:|---:|',...summary(rows).map(([m,...values])=>{
  const label=m==='rushing_yards'?'Rushing yards V1':m==='rushing-v2'?'Rushing yards V2':m;
  return '| '+[label,...values].join(' | ')+' |';
 }),'',
 'Roster feeds available for '+verified+' of '+teams+' upcoming teams. [Frozen forecasts and grades]('+season+'.json).',''].join('\n');
console.log(report);
console.log('NEW',rows.length-previous.length,'GAMES',new Set(rows.map(r=>r.gameId)).size);
if(teams&&!verified&&!rows.length)throw Error('Roster feeds unavailable');
fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(file,JSON.stringify(rows,null,2)+'\n');
fs.writeFileSync(dir+'README.md',report);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);

 // Publish one atomic, trimmed copy of the graded ledger for the admin view.
 const snapshot={season,updatedAt:new Date().toISOString(),teams,verified,
   rows:rows.map(({id,week,gameId,team,playerName,market,version,current,challenger,status,actual,recordedAt,gradedAt})=>
    ({id,week,gameId,team,playerName,market,version,current,challenger,status,actual,recordedAt,gradedAt}))};
 fs.writeFileSync(dir+'comparison.json',JSON.stringify(snapshot)+'\n');
