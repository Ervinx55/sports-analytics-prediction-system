import {parquetReadObjects} from 'npm:hyparquet@1.35.2';
import {compressors} from 'npm:hyparquet-compressors@1.1.5';
import {buildHistory} from './model.js';

const fields={
 schedule:'game_id season game_date start_time home_team_id away_team_id arena_city neutral_site',
 team_game_logs:'game_id game_date team_id pts poss fga fgm fg3a fg3m ftm tov oreb dreb',
 player_game_logs:'game_id game_date team_id player_id min pts plus_minus fgm fga fta ftm oreb dreb stl ast blk pf tov',
 injury_report:'game_id game_date report_time team_id player_id status',
 betting_lines:'game_id espn_event_id home_team_id away_team_id provider_id close_spread close_home_spread_odds close_away_spread_odds'
};
export async function download(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('feed HTTP '+r.status);
 return r.arrayBuffer();
}
export async function partition(name,year,load=download){
 const kind=name==='betting_lines'?'espn':'stats';
 const file=await load('https://basketball-data.billmill.org/nba/'+kind+'/'+name+'/season='+year+'/data.parquet');
 return parquetReadObjects({file,columns:fields[name].split(' '),compressors});
}
export async function prepare(season,load=download){
 const parts=await Promise.all([season-1,season].map(async year=>{
  const [schedule,teams,players]=await Promise.all(['schedule','team_game_logs','player_game_logs'].map(n=>partition(n,year,load)));
  return {schedule,teams,players};
 }));
 return buildHistory(parts);
}
