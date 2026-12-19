import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLines,compare,injury,reportCache} from '../../sharp-service/nba-manual.js';
import {manualNbaDefense} from '../../sharp-service/matchup-evidence.js';
import {createNbaBackup} from '../../sharp-service/lib/nba-odds-backup.js';

const stamp='2026-12-19T23:00:00Z',now=Date.parse(stamp);
const input='Test Player,HOU,HOU@DAL,2026-12-20T01:00:00Z,AST,6.5,DraftKings,-110,-110,'+stamp;
const [row]=parseLines(input,now);
test('manual prices expire and never create a decision',()=>{
  assert.equal(compare(row,now).marketProbability,0.5);
  assert.equal(compare(row,now).productionEligible,false);
  assert.equal(compare(row,now+300000),null);
  assert.equal(compare({...row,line:6},now).marketProbability,null);
  assert.equal(parseLines(input.replaceAll(',','|'),now)[0].book,'draftkings');
  assert.throws(()=>parseLines(input+'\n'+input,now));
  for(const invalid of ['HOU@HOU','ATL@DAL','xxx'])assert.throws(()=>parseLines(input.replace('HOU@DAL',invalid),now));
  for(const invalid of ['Kalshi','PrizePicks','???'])assert.throws(()=>parseLines(input.replace('DraftKings',invalid),now));
  assert.throws(()=>parseLines(input.replace('-110','-99'),now));
  assert.throws(()=>parseLines(input,now+300000));
  assert.throws(()=>parseLines(input,now-1));
});
const url='https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026.pdf';
const match={team:'Houston Rockets',matchup:'HOU@DAL',gameDate:'12/19/2026',gameTime:'08:00 (ET)',
  player:'Player, Test',status:'Out',submission:'SUBMITTED'};
const report={url,sha256:'b'.repeat(64),publishedAt:stamp,retrievedAt:stamp,rows:[match]};
test('injury checks use Eastern game date, team, name and report freshness',()=>{
  assert.equal(injury(row,report,now),'Out');
  assert.match(injury(row,report,now+601000),/^Unknown/);
  assert.match(injury(row,{...report,rows:[match,match]},now),/^Unknown/);
  assert.match(injury(row,{...report,rows:[{...match,player:'Other, Player'}]},now),/^Not listed/);
  for(const change of [{submission:'NOT_YET_SUBMITTED'},{team:'Dallas Mavericks'},{gameTime:'09:00 (ET)'},{matchup:'DAL@HOU'}])
    assert.match(injury(row,{...report,rows:[{...match,...change}]},now),/^Unknown/);
});
test('defensive splits keep forwards separate and omit ambiguous values',()=>{
  const source={sport:'NBA',fetchedAt:stamp,expiresAt:row.start,status:'AVAILABLE'};
  const player={espnPlayerID:'1',name:row.player,position:'F'};
  const roster={...source,contract:'edge-public-roster-v1',teamName:'Houston Rockets',sourceUrl:'https://espn.com/',players:[player]};
  const data={...source,contract:'edge-public-matchups-v1',rows:['SF','PF','PG'].map(position=>({
    sport:'NBA',teamName:'Dallas Mavericks',position,classification:'POSITION_ALLOWED',metric:'assists',
    value:3,unitLabel:'per game',sourceUrl:'https://example.org/'}))};
  const check=()=>manualNbaDefense(row,roster,data,now);
  assert.deepEqual(check().facts.map(f=>f.position),['SF','PF']);
  data.expiresAt=stamp;
  assert.equal(check().facts.length,0);
  roster.players.push(player);
  assert.equal(check(),null);
});
test('report requests coalesce and a failed refresh clears old evidence',async()=>{
  let calls=0,time=now;
  const read=reportCache(async()=>({ok:++calls===1,json:async()=>report}),()=>time);
  await Promise.all([read(),read()]);
  assert.equal(await read(),report);
  assert.equal(calls,1);
  time+=60000;
  assert.equal(await read(),null);
  assert.equal(calls,2);
});
test('low balance suppresses repeat discovery only until cooldown or reset',async t=>{
  let time=Date.parse('2026-12-31T23:15Z'),calls=0;
  t.mock.method(Date,'now',()=>time);
  const backup=createNbaBackup({apiKey:'fixture',reserve:50,cap:2,fetcher:async()=>{
    calls++;
    return Response.json([{id:'e',sport_key:'basketball_nba',home_team:'A',away_team:'B',
      commence_time:new Date(time+3600000).toISOString()}],{headers:{'x-requests-remaining':'2'}});
  }});
  for(const [minutes,count] of [[0,1],[6,1],[30,2],[44,2],[45,3]]){
    time=Date.parse('2026-12-31T23:15Z')+minutes*60000;
    assert.equal(await backup(),null);
    assert.equal(calls,count);
  }
});
