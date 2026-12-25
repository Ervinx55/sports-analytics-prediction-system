import test from 'node:test';
import assert from 'node:assert/strict';
import {gameWindow,weatherRisk} from '../../sharp-service/lib/nfl-weather.js';
import {kickoff,dueCheckpoint} from '../../sharp-service/lib/nfl-kickoff.js';
import {checkWeather} from '../../sharp-service/handlers/nflweather.js';
import {loadWeatherContext} from '../../sharp-service/lib/nfl-model.js';
const game={game_id:'2026_16_HOU_PHI',season:2026,home_team:'PHI',away_team:'HOU',
 gameday:'2026-12-24',gametime:'20:15',roof:'outdoors',location:'Home',temp:'51',wind:'11'};
const start='2026-12-25T01:15:00.000Z';
const hourly={time:[1,2,3,4].map(h=>'2026-12-25T0'+h+':00'),wind_speed_10m:[10,11,10,12],
 wind_gusts_10m:[21,22,22,24],precipitation:[0.4,0.3,0.2,0.4]};
const weather={available:true,window:gameWindow(hourly,start)};
test('four wet hours and gusts hold passing overs even with low sustained wind',()=>{
 assert.equal(weatherRisk(weather,true).factor,.92);
 assert.equal(weatherRisk(weather).factor,.94);
 assert.equal(weatherRisk(weather).hold,true);
 assert.equal(weatherRisk({...weather,controlledEnvironment:true}).factor,1);
 assert.equal(weatherRisk(null).hold,true);
 assert.equal(gameWindow({...hourly,wind_gusts_10m:[20,null,30,30]},start),null);
 const dry={available:true,window:{wetHours:0,peakGust:20,peakWind:20,persistent:false}};
 assert.equal(weatherRisk(dry,true).factor,1);
 assert.equal(weatherRisk({...dry,window:{...dry.window,peakWind:21}}).hold,true);
 const scattered=gameWindow({...hourly,precipitation:[1,0,1,0]},start);
 assert.equal(scattered.persistent,false);
});
test('scheduled checks bind Eastern dates, retry incomplete responses and skip complete windows',async()=>{
 assert.equal(kickoff(game),start);
 assert.equal(kickoff({...game,gameday:'2026-09-20',gametime:'13:00'}),'2026-09-20T17:00:00.000Z');
 const at=n=>Date.parse(start)-n*60000;
 const cache=new Map(),store={read:k=>cache.get(k),save:(k,v)=>cache.set(k,v)};
 let n=0;
 const load=async()=>++n===1?{available:false}:weather;
 assert.equal((await checkWeather([game],store,at(90),load)).complete,0);
 for(const i of [90,60,30,15]){
  assert.equal(dueCheckpoint(start,at(i+1)),null);
  for(const m of [i-5,i-6])assert.equal((await checkWeather([game],store,at(m),load)).complete,1);
 }
 assert.equal(cache.size,4);assert.equal(n,5);
 assert.equal((await checkWeather([game],store,at(0),load)).due,0);
});
test('schedule wind does not mask forecast and a closed roof skips weather fetch',async t=>{
 t.mock.method(Date,'now',()=>Date.parse(start)-1800000);
 const request=t.mock.method(globalThis,'fetch',async url=>{
  assert.ok(new URL(url).searchParams.get('hourly').split(',').includes('precipitation'));
  return Response.json({hourly});
 });
 const run=roof=>loadWeatherContext({scheduled:true,homeTeam:'PHI',season:2026,schedule:[{...game,roof}],
  event:{startsAt:start,matchup:{away:{name:'HOU'}}}});
 assert.deepEqual((await run('outdoors')).window,weather.window);
 assert.equal((await run('closed')).controlledEnvironment,true);
 assert.equal(request.mock.callCount(),1);
});
