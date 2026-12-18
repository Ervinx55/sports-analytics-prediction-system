import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMatchupEvidence,matchupEvidenceHtml,loadPublicMatchups,loadPublicRoster,resolveRosterPosition,appendMatchupEvidence} from '../../sharp-service/matchup-evidence.js';

const now=Date.parse('2026-11-28T18:00:00Z'),stamp=new Date(now).toISOString(),future=new Date(now+3600000).toISOString();
const identity={contract:'edge-matchup-identity-v1',sport:'NBA',eventID:'sgo:fixture',playerID:'PLAYER_1_NBA',startsAt:future,teamId:'UTAH_JAZZ_NBA',opponentTeamId:'DENVER_NUGGETS_NBA',position:'C',source:'SportsGameOdds event roster'};
const row={sport:'NBA',eventID:identity.eventID,playerID:identity.playerID,startsAt:future,marketType:'assists',side:'OVER',line:4.5,status:'PASS',modelProbability:.4,matchupIdentity:identity};
const allowance={sport:'NBA',teamId:'DENVER_NUGGETS_NBA',teamName:'Denver Nuggets',position:'C',metric:'assists',value:5.78,unit:'provider_average',unitLabel:'FantasyPros position average; denominator not stated',classification:'POSITION_ALLOWED',windowLabel:'Season',cutoff:null,cutoffLabel:'Results cutoff not published',season:'2026–2027',sampleSize:18,sampleUnit:'games',rank:1,rankOutOf:30,rankDirection:'MOST_ALLOWED_FIRST',leagueAverage:4,sourceName:'FantasyPros',sourceUrl:'https://www.fantasypros.com/daily-fantasy/nba/fanduel-defense-vs-position.php'};
const dataset=(rows=[allowance],sport='NBA')=>({contract:'edge-public-matchups-v1',sport,fetchedAt:stamp,expiresAt:new Date(now+30*60000).toISOString(),rows});
const build=(r=row,d=dataset())=>buildMatchupEvidence(r,{now,dataset:d});
const roster=(patch={})=>({contract:'edge-public-roster-v1',sport:'NBA',status:'AVAILABLE',teamId:'UTAH_JAZZ_NBA',teamName:'Utah Jazz',fetchedAt:stamp,expiresAt:new Date(now+3600000).toISOString(),sourceName:'ESPN current team roster',sourceUrl:'https://www.espn.com/nba/team/roster/_/id/26',players:[{espnPlayerID:'123',name:'Fixture Player Jr.',displayName:'Fixture Player Jr.',position:'F'}],...patch});

test('the exact opponent, position and raw statistic determine the allowance, never fantasy rank or the prop line',()=>{
 const input=structuredClone(row),before=JSON.stringify(input),result=build(input,dataset([allowance,{...allowance,metric:'points',value:30},{...allowance,teamId:'BOSTON_CELTICS_NBA',teamName:'Boston Celtics',value:2}]));
 assert.equal(result.metrics.length,1);assert.equal(result.metrics[0].value,5.78);assert.match(result.metrics[0].detail,/#1 of 30 · 1 = most allowed/);
 assert.match(result.metrics[0].unit,/denominator not stated/);assert.match(result.read,/above-average production/);assert.equal(result.tone,'neutral');
 assert.equal(build({...row,side:'UNDER'}).tone,'neutral');assert.equal(build({...row,line:99.5}).read,result.read);
 assert.doesNotMatch(result.read,/over|under|supports|works against/i,'DvP context must never imply a betting direction');
 assert.equal(JSON.stringify(input),before);assert.equal(result.explanationOnly,true);
 assert.ok(result.sources[0].url.startsWith('https://www.fantasypros.com/'));assert.match(result.sources[0].note,/cutoff not published/);
});

test('native made-threes and combination quote IDs select their individual defensive statistics',()=>{
 const source=dataset(['points','rebounds','assists','threesMade'].map((metric,index)=>({...allowance,metric,value:index+2})));
 for(const [marketType,metrics] of Object.entries({threePointersMade:['threesMade'],'points+rebounds':['points','rebounds'],'points+assists':['points','assists'],'rebounds+assists':['rebounds','assists'],'points+rebounds+assists':['points','rebounds','assists']})){
  const result=build({...row,marketType},source);
  assert.deepEqual(result.metrics.map(f=>f.metric),metrics);
  assert.equal(result.publicCount,metrics.length);
 }
});

test('first-half quotes retain full-game context with no inferred half-game projection or directional read',()=>{
 const half={...row,period:'1h',forecastAt:stamp,evidence:{projectedMinutes:32},context:{features:{expectedMinutes:{value:30,gameCount:10,cutoff:stamp}}}};
 const result=build(half);
 assert.equal(result.metrics[0].value,allowance.value);
 assert.equal(result.tone,'neutral');
 assert.match(result.read,/Full-game.*first-half/i);
 assert.doesNotMatch(result.usage.join(' '),/projected minutes/);
 assert.match(result.usage.join(' '),/full-game historical minutes/i);
 const html=matchupEvidenceHtml(half,{now,dataset:dataset()});
 assert.match(html,/first-half.*unavailable/i);
 assert.match(html,/&quot;period&quot;:&quot;1h&quot;/,'hydration retains the exact quoted period');
});

test('mismatched event, player, scheduled time, sport and conflicting team bindings cannot attach public stats',()=>{
 for(const patch of [{eventID:'different'},{playerID:'OTHER_NBA'},{startsAt:new Date(now+7200000).toISOString()},{sport:'NFL'},{opponentTeamId:'UTAH_JAZZ_NBA'}])assert.equal(build({...row,matchupIdentity:{...identity,...patch}}).publicCount,0);
 assert.equal(build({...row,matchupIdentityStatus:'CONFLICT'}).publicCount,0);
 assert.equal(build({...row,explanationBinding:{...identity,contract:'sgo-event-roster-v1',opponentTeamId:'BOSTON_CELTICS_NBA'}}).publicCount,0);
 assert.equal(build({...row,explanationBinding:{...identity,contract:'sgo-event-roster-v1',position:'PG'}}).publicCount,0);
 assert.equal(build({...row,matchupIdentity:null,position:'C',opponent:'Denver Nuggets'}).publicCount,0,'an unbound team name is not enough');
 assert.equal(build({...row,eventID:'',playerID:'',matchupIdentity:{...identity,eventID:'',playerID:''}}).publicCount,0,'empty identities cannot agree with each other');
});

test('team rows supply both defenses for games without reusing position values or producing an over/under signal',()=>{
 const teams=['Denver Nuggets','Utah Jazz'].map((teamName,index)=>({...allowance,classification:'TEAM_ALLOWED',position:'TEAM',metric:'pointsAllowed',teamName,teamId:teamName.toUpperCase().replaceAll(' ','_')+'_NBA',value:110+index*8,unitLabel:'points allowed per team game',sampleSize:18+index,leagueAverage:113}));
 const result=build({sport:'NBA',kind:'games',marketType:'total',side:'OVER',startsAt:future,matchup:'Denver Nuggets vs Utah Jazz'},dataset([...teams,allowance]));
 assert.equal(result.publicCount,2);assert.deepEqual(result.metrics.map(f=>f.value),[110,118]);assert.equal(result.tone,'neutral');assert.match(result.read,/no automatic/);assert.ok(result.metrics.every(f=>/games/.test(f.detail)));
 assert.doesNotMatch(matchupEvidenceHtml({sport:'NBA',kind:'games',marketType:'total',startsAt:future,matchup:'Denver Nuggets vs Utah Jazz'},{now,dataset:dataset(teams)}),/Position totals\/averages/);
});

test('provider failures name the failed request and missing metric while preserving existing facts',()=>{
 const result=build(row,{...dataset([]),status:'UNAVAILABLE',sources:[{name:'FantasyPros',status:'UNAVAILABLE',reason:'SOURCE_TIMEOUT'}]});
 assert.match(result.missing.join(' '),/FantasyPros timed out/);assert.match(result.missing.join(' '),/Assists to C/);
});

test('stored MLB opponent inputs remain visible with their actual recorded scope and no invented ranks',()=>{
 const result=build({sport:'MLB',market_type:'pitching_strikeouts',player_id:'pitcher',starts_at:future,observed_at:stamp,raw:{projection:{inputs:{opponentKRate:.245}}}},null);
 assert.equal(result.metrics[0].value,24.5);assert.match(result.metrics[0].label,/Opponent lineup/);assert.match(result.metrics[0].detail,/Recorded model input/);assert.equal(result.read,'Recorded matchup inputs');assert.equal(result.tone,'neutral');
 assert.equal(build({sport:'MLB',market_type:'batting_hits',raw:{projection:{inputs:{opponentStarterHitsPer9:'8.1'}}}},null).metrics.length,0,'numeric strings are not accepted as audited inputs');
});

test('unknown and broad NBA positions show separately labeled splits without inventing one player position or a betting read',()=>{
 const data=dataset(['PG','SG','SF','PF','C'].map((position,i)=>({...allowance,position,value:i+1})));
 const unknown=build({...row,matchupIdentity:{...identity,position:null}},data);
 assert.equal(unknown.publicCount,5);assert.match(unknown.identity,/all position splits shown/);assert.equal(unknown.tone,'neutral');assert.match(unknown.read,/Confirm the player/);
 const forward=build({...row,matchupIdentity:{...identity,position:'F'}},data);
 assert.deepEqual(forward.metrics.map(f=>f.position),['SF','PF']);assert.equal(forward.tone,'neutral');
 assert.equal(build({...row,position:'F'},data).publicCount,1,'explicit current identity position takes priority over legacy broad labels');
});

test('a unique exact name on the verified event team supplies a missing or more precise broad NBA roster position',()=>{
  const missing={...row,playerName:'Fixture Player Jr.',matchupIdentity:{...identity,position:null}},broad={...row,playerName:'Fixture Player Jr.',matchupIdentity:{...identity,position:'F'}},before=JSON.stringify(missing);
  const resolved=resolveRosterPosition(missing,roster(),{now});assert.equal(resolved.position,'F');assert.equal(resolved.espnPlayerID,'123');
  const data=dataset(['PG','SG','SF','PF','C'].map((position,i)=>({...allowance,position,value:i+1})));
  const model=buildMatchupEvidence(missing,{now,dataset:data,roster:roster()});
  assert.deepEqual(model.metrics.map(f=>f.position),['SF','PF']);assert.equal(model.tone,'neutral');assert.match(model.sources[0].note,/Exact name on verified event team/);assert.equal(JSON.stringify(missing),before);
  const refinedRoster=roster({players:[{espnPlayerID:'123',name:'Fixture Player Jr.',displayName:'Fixture Player Jr.',position:'PF'}]});
  const refined=resolveRosterPosition(broad,refinedRoster,{now});assert.equal(refined.position,'PF');
  const refinedModel=buildMatchupEvidence(broad,{now,dataset:data,roster:refinedRoster});
  assert.deepEqual(refinedModel.metrics.map(f=>f.position),['PF']);assert.match(refinedModel.identity,/PF/);
  assert.equal(resolveRosterPosition({...missing,playerName:'Fixture Player'},roster(),{now}),null,'suffixes must match');
  assert.equal(resolveRosterPosition({...missing,playerName:null,player:'Fixture Player Jr.',nameSource:'provider-id'},roster(),{now}),null,'a formatted provider ID is not a supplied roster name');
  assert.equal(resolveRosterPosition({...row,playerName:'Fixture Player Jr.'},roster(),{now}),null,'an exact current position takes priority');
 });
test('roster fallback rejects the wrong team, ambiguous names, conflicting IDs and stale or postgame lookups',()=>{
 const missing={...row,playerName:'Fixture Player Jr.',matchupIdentity:{...identity,position:null}};
 for(const patch of [{teamId:'DENVER_NUGGETS_NBA',teamName:'Denver Nuggets'},{sport:'NFL'},{fetchedAt:new Date(now-61*60000-1).toISOString()},{expiresAt:stamp},{fetchedAt:new Date(now+6000).toISOString()},{players:[...roster().players,{...roster().players[0],espnPlayerID:'456'}]}])assert.equal(resolveRosterPosition(missing,roster(patch),{now}),null);
 assert.equal(resolveRosterPosition({...missing,espnPlayerID:'999'},roster(),{now}),null,'a supplied foreign ESPN ID cannot fall back to a name');
 assert.equal(resolveRosterPosition({...missing,espnPlayerID:'123',playerName:'Different Player'},roster(),{now}),null);
 assert.equal(resolveRosterPosition({...missing,matchupIdentityStatus:'CONFLICT'},roster(),{now}),null);
 assert.equal(resolveRosterPosition(missing,roster(),{now:Date.parse(future)}),null);
 const nfl={...missing,sport:'NFL',playerName:'Fixture Quarterback',matchupIdentity:{...identity,sport:'NFL',teamId:'KANSAS_CITY_CHIEFS_NFL',opponentTeamId:'DENVER_BRONCOS_NFL',position:null}};
 const nflRoster=roster({sport:'NFL',teamId:'KANSAS_CITY_CHIEFS_NFL',teamName:'Kansas City Chiefs',players:[{espnPlayerID:'789',name:'Fixture Quarterback',position:'QB'}]});
 assert.equal(resolveRosterPosition(nfl,nflRoster,{now}).position,'QB');
});

test('NFL shows raw group allowance with its cutoff and never invents unsupported position splits',()=>{
 const nflIdentity={...identity,sport:'NFL',playerID:'PLAYER_1_NFL',teamId:'KANSAS_CITY_CHIEFS_NFL',opponentTeamId:'DENVER_BRONCOS_NFL',position:'TE'};
 const nfl={...row,sport:'NFL',playerID:nflIdentity.playerID,matchupIdentity:nflIdentity,marketType:'receiving_yards',side:'UNDER'};
 const data=dataset([{...allowance,sport:'NFL',teamId:'DENVER_BRONCOS_NFL',teamName:'Denver Broncos',position:'TE',metric:'receivingYards',value:70.2,unit:'per_game',unitLabel:'yards / position group / game',cutoff:'2026 regular season through Week 11',cutoffLabel:'Through Week 11, 2026 regular season',rank:4,rankOutOf:32,leagueAverage:50,sourceName:'FootballDB',sourceUrl:'https://www.footballdb.com/fantasy-football/points-allowed.html?pos=TE'}],'NFL');
 const result=build(nfl,data);assert.equal(result.publicCount,1);assert.equal(result.metrics[0].value,70.2);assert.match(result.sources[0].note,/Week 11/);assert.equal(result.tone,'against');
 const unknown=build({...nfl,matchupIdentity:{...nflIdentity,position:null}},data);assert.equal(unknown.publicCount,0);assert.doesNotMatch(unknown.identity,/splits shown/);
});

test('NFL position yardage can be negative while counts and other sports cannot',()=>{
 const nflIdentity={...identity,sport:'NFL',playerID:'PLAYER_1_NFL',teamId:'KANSAS_CITY_CHIEFS_NFL',opponentTeamId:'DENVER_BRONCOS_NFL',position:'QB'};
 const nfl={...row,sport:'NFL',playerID:nflIdentity.playerID,matchupIdentity:nflIdentity,marketType:'rushing_yards'};
 const nflAllowance={...allowance,sport:'NFL',teamId:'DENVER_BRONCOS_NFL',teamName:'Denver Broncos',position:'QB',metric:'rushingYards',value:-1.5,unit:'per_game',unitLabel:'allowed per game to the whole position group',rank:32,rankOutOf:32,leagueAverage:12,sourceName:'nflverse weekly player stats + schedule',sourceUrl:'https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_2026.csv.gz'};
 const result=build(nfl,dataset([nflAllowance],'NFL'));
 assert.equal(result.publicCount,1);assert.equal(result.metrics[0].value,-1.5);assert.match(result.metrics[0].detail,/#32 of 32/);
 assert.equal(build({...nfl,marketType:'rushing_attempts'},dataset([{...nflAllowance,metric:'rushingAttempts'}],'NFL')).publicCount,0);
 assert.equal(build(row,dataset([{...allowance,value:-1.5}])).publicCount,0);
});

test('stale, future and retrospective public snapshots are withheld while properly scoped historical facts remain readable',()=>{
 for(const patch of [{fetchedAt:new Date(now-31*60000-1).toISOString()},{fetchedAt:new Date(now+6000).toISOString()},{expiresAt:stamp}])assert.equal(build(row,{...dataset(),...patch}).publicCount,0);
 const historical={value:110,gameCount:10,source:'Archived game evidence',cutoff:new Date(now-7200000).toISOString(),method:'Points conceded per 100 estimated possessions'};
 const past=build({...row,startsAt:new Date(now-3600000).toISOString(),context:{features:{opponentDefensiveRating:historical}}});
 assert.equal(past.publicCount,0);assert.equal(past.metrics[0].value,110);assert.match(past.missing.join(' '),/pregame.*past play/);
 assert.equal(build({...row,context:{features:{opponentDefensiveRating:{...historical,cutoff:new Date(now+7200000).toISOString()}}}}).metrics.length,1,'a future historical fact is omitted');
});

test('partial coverage preserves available values, rank direction is mandatory, combo markets do not invent combined ranks',()=>{
 const combo=build({...row,marketType:'points_rebounds_assists'},dataset([{...allowance,metric:'points',leagueAverage:7},{...allowance,rankDirection:'LOWEST_FIRST'}]));
 assert.equal(combo.publicCount,2);assert.match(combo.missing.join(' '),/1 relevant.*split/);assert.equal(combo.metrics.find(f=>f.metric==='assists').rank,null);assert.equal(combo.tone,'neutral');
 assert.equal(build(row,dataset([allowance,{...allowance}])).publicCount,0,'duplicate exact evidence is ambiguous');
 assert.equal(build(row,dataset([{...allowance,sourceUrl:'javascript:alert(1)'}])).publicCount,0);
});

test('game cards use both teams’ observed scoring defense, never average the NBA position rows into team totals',()=>{
 const context={contract:'team-scoring-context-v1',purpose:'EXPLANATION_ONLY',adjustmentApplied:false,source:'ESPN scoreboard',cutoffAt:stamp,home:{teamName:'Denver Nuggets',windows:[{key:'history',label:'Prior 21-day sample',pointsAgainst:110.2,gameCount:8}]},away:{teamName:'Utah Jazz',windows:[{key:'history',label:'Prior 21-day sample',pointsAgainst:118,gameCount:9}]}};
 const result=build({sport:'NBA',kind:'games',marketType:'spread',side:'HOME',startsAt:future,home:'Denver Nuggets',away:'Utah Jazz',teamScoringContext:context});
 assert.equal(result.publicCount,0);assert.equal(result.metrics.length,2);assert.match(result.title,/Opponent matchup/);assert.match(result.read,/no automatic side/);
 const nhl=build({sport:'NHL',kind:'games',marketType:'moneyline',startsAt:future});assert.match(nhl.missing[0],/shots, goals, special teams and goalie/);assert.equal(nhl.sources[0].url,'https://www.espn.com/nhl/standings');
});

test('HTML output escapes provider strings and serializes only the display allowlist',()=>{
 const html=matchupEvidenceHtml({...row,away:{name:'Utah Jazz',privateNote:'NESTED_PRIVATE_VALUE'},side:{private:'SCALAR_PRIVATE'},privateSecret:'must-not-serialize',context:{privateNote:'private-note'},reason:'private-reason'},{now,dataset:dataset([{...allowance,sourceName:'<script>bad</script>',unitLabel:'<img src=x onerror=bad>'}])});
 assert.doesNotMatch(html,/<script>|<img|must-not-serialize|private-note|private-reason|NESTED_PRIVATE_VALUE|SCALAR_PRIVATE/);assert.match(html,/&lt;script&gt;/);assert.match(html,/data-matchup-evidence=/);assert.match(html,/recorded decision/);
});

test('past usage and defense reject later observations, invalid cutoffs and unrecorded pregame cutoffs',()=>{
 const past={...row,startsAt:new Date(now-3600000).toISOString()},later={value:35,cutoff:stamp,observedAt:stamp};
 const result=build({...past,context:{features:{expectedMinutes:later,historicalUsage:later,opponentDefensiveRating:{...later,cutoff:'bad'}}}});
 assert.equal(result.usage.length,0);assert.equal(result.metrics.length,0);
 assert.equal(build({...past,context:{features:{opponentDefensiveRating:{value:110}}}}).metrics.length,0);
 assert.equal(build({...row,context:{features:{expectedMinutes:{value:35,cutoff:stamp,observedAt:new Date(now+1000).toISOString()}}}}).usage.length,0);
});

test('concurrent cards share one request per sport, a slow valid response uses receipt time, and failures are cooled down',async()=>{
 let clock=now,calls=0,complete;
 const fetchImpl=async()=>{calls++;await new Promise(resolve=>{complete=resolve;});return {ok:true,json:async()=>({...dataset(),fetchedAt:new Date(clock).toISOString(),expiresAt:new Date(clock+30*60000).toISOString()})};};
 const one=loadPublicMatchups('NBA',{fetchImpl,now:()=>clock}),two=loadPublicMatchups('NBA',{fetchImpl,now:()=>clock});
 assert.equal(calls,1);clock+=16000;complete();assert.ok(await one);assert.deepEqual(await two,await one);
 await loadPublicMatchups('NBA',{fetchImpl,now:()=>clock});assert.equal(calls,1);
 let failures=0;const broken=async()=>{failures++;throw Error('offline');};
 assert.equal(await loadPublicMatchups('NFL',{fetchImpl:broken,now}),null);await loadPublicMatchups('NFL',{fetchImpl:broken,now});assert.equal(failures,1);
 assert.equal(await loadPublicMatchups('ATP',{fetchImpl:broken,now}),null);assert.equal(failures,1);
});

test('roster requests are shared per verified team and cannot expand into arbitrary provider requests',async()=>{
 let calls=0;const fetchImpl=async url=>{calls++;assert.equal(url,'/api/matchups?sport=NBA&roster=Utah%20Jazz');return {ok:true,json:async()=>roster()};};
 const [one,two]=await Promise.all([loadPublicRoster('NBA','UTAH_JAZZ_NBA',{fetchImpl,now}),loadPublicRoster('NBA','Utah Jazz',{fetchImpl,now})]);
 assert.equal(calls,1);assert.equal(one,two);assert.equal(one.players[0].position,'F');
 assert.equal(await loadPublicRoster('NBA','https://example.com',{fetchImpl,now}),null);assert.equal(calls,1);
 let failures=0;const wrong=async()=>{failures++;return {ok:true,json:async()=>roster({teamName:'Denver Nuggets',teamId:'DENVER_NUGGETS_NBA'})};};
 assert.equal(await loadPublicRoster('NBA','Utah Jazz',{fetchImpl:wrong,now}),null);assert.equal(await loadPublicRoster('NBA','Utah Jazz',{fetchImpl:wrong,now}),null);assert.equal(failures,1);
});

class Element{
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.attributes={};this.isConnected=true;}
 set textContent(value){this.text=String(value);this.children=[];}
 get textContent(){return (this.text||'')+this.children.map(c=>c.textContent).join(' ');}
 append(child){this.children.push(child);child.parentElement=this;}
 replaceChildren(){this.children=[];this.text='';}
 setAttribute(k,v){this.attributes[k]=v;}
}
test('asynchronous evidence hydration changes only its panel and leaves surrounding decision/focus containers intact',async()=>{
 const doc={defaultView:{},createElement:tag=>new Element(tag,doc)},parent=new Element('article',doc),status=new Element('strong',doc);status.textContent='AVOID';parent.append(status);
 let calls=0;const fetchImpl=async()=>{calls++;return {ok:true,json:async()=>dataset()};};
 const node=appendMatchupEvidence(parent,row,{document:doc,now,fetchImpl});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(parent.children[0],status);assert.equal(status.textContent,'AVOID');assert.equal(parent.children[1],node);assert.match(node.textContent,/5.78/);assert.equal(calls,1);
});

test('panels expire at kickoff without changing the surrounding card or requesting postgame public evidence',async()=>{
 let clock=now,tick,calls=0;
 const doc={defaultView:{setInterval(fn){tick=fn;}},createElement:tag=>new Element(tag,doc)},parent=new Element('article',doc);
 const fetchImpl=async()=>{calls++;return {ok:true,json:async()=>dataset()};};
 const node=appendMatchupEvidence(parent,row,{document:doc,now:()=>clock,fetchImpl});
 await new Promise(resolve=>setImmediate(resolve));assert.match(node.textContent,/5.78/);
 clock=Date.parse(future);tick();assert.doesNotMatch(node.textContent,/5.78|supports the over/);assert.match(node.textContent,/pregame.*past play/);assert.equal(calls,1);assert.equal(parent.children[0],node);
});

test('Atlanta forward matchup uses Denver allowance, never Atlanta own-team defense',()=>{
 const dyson={...row,playerName:'Dyson Daniels',teamId:'ATLANTA_HAWKS_NBA',opponentTeamId:'DENVER_NUGGETS_NBA',
  matchupIdentity:{...identity,teamId:'ATLANTA_HAWKS_NBA',opponentTeamId:'DENVER_NUGGETS_NBA',position:'F'}};
 const rows=[
  {...allowance,teamName:'Denver Nuggets',teamId:'DENVER_NUGGETS_NBA',position:'SF',metric:'assists',value:8},
  {...allowance,teamName:'Denver Nuggets',teamId:'DENVER_NUGGETS_NBA',position:'PF',metric:'assists',value:7},
  {...allowance,teamName:'Atlanta Hawks',teamId:'ATLANTA_HAWKS_NBA',position:'SF',metric:'assists',value:2},
  {...allowance,teamName:'Atlanta Hawks',teamId:'ATLANTA_HAWKS_NBA',position:'PF',metric:'assists',value:3}
 ];
 const result=build(dyson,dataset(rows));
 assert.match(result.identity,/Denver Nuggets/);
 assert.deepEqual(result.metrics.map(f=>f.position),['SF','PF']);
 assert.deepEqual(result.metrics.map(f=>f.value),[8,7]);
 assert.equal(result.publicCount,2);
 assert.equal(result.tone,'neutral','a broad forward label must not create a directional bet signal');
});
