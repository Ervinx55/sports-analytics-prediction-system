import {picks,mixed51,defense6,nba11,nba12,singles27} from '../dec27.js';
import {collect,extract,sunday,liveScores} from '../handlers/slipfinals.js';
import assert from 'node:assert/strict';
import test from 'node:test';
test('December 27 single thresholds and team sides',()=>{
 assert.equal(picks.length,13);
 assert.equal(new Set(picks.map(p=>p.label)).size,13);
 const boundaries=[
  [13,14],[15,16],[20,19],[[101,100],[100,101]],[[100,114],[100,115]],[[125,127],[125,128]],
  [150,149],[2,1],[150,149],[324,325],[150,149],[[17,17],[17,16]],[[10,26],[10,27]]
 ];
 const result=x=>Array.isArray(x)?{home:x[0],away:x[1]}:{actual:x};
 picks.forEach((leg,i)=>{
  assert.equal(leg.hit(result(boundaries[i][0])),true,leg.label);
  assert.equal(leg.hit(result(boundaries[i][1])),false,leg.label);
 });
});
test('box scores are date, game, team and stat specific',async()=>{
 const events=new Map();
 for(const [league,away,home,name,group,stat,team] of sunday){
  const key=league+home;
  if(!events.has(key)){
   const competitors=[away,home].map((abbreviation,i)=>({homeAway:i?'home':'away',team:{abbreviation},score:String(100+i)}));
   const header={id:String(events.size+1),competitions:[{date:'2026-12-28T02:00:00Z',competitors,status:{type:{name:'STATUS_FINAL',completed:true}}}]};
   events.set(key,{league,header,boxscore:{players:[]}});
  }
  if(name){
   const players=events.get(key).boxscore.players;
   let entry=players.find(p=>p.team.abbreviation===team);
   if(!entry){entry={team:{abbreviation:team},statistics:[]};players.push(entry);}
   entry.statistics.push({name:group,labels:[stat],athletes:[{athlete:{displayName:name.replace('DK ','D.K. ').replace(' Jr.','')},stats:['12']}]});
  }
 }
 let calls=0;
 const get=async url=>{
  const rows=[...events.values()].filter(x=>url.includes(x.league));
  if(url.includes('scoreboard')){assert.match(url,/dates=20261227/);return {events:rows.map(x=>x.header)};}
  calls++;
  return rows.find(x=>url.endsWith('='+x.header.id));
 };
 const {finals,partial}=await collect({},get,27);
 assert.equal(partial,false);
 assert.equal(calls,21);
 assert.equal(Object.keys(finals).length,40);
 assert.ok(finals.MIA.source.includes('/nba/')&&finals['NFL:MIA'].source.includes('/nfl/'));
 for(const p of singles27)assert.equal(p.player?finals[p.key].actual:finals[p.key].home,p.player?12:101);
 const data=events.get('basketball/nbaHOU');
 assert.deepEqual(extract(sunday[0],data,26),{});
 assert.deepEqual(extract(sunday[1],data,27),{});
 data.boxscore.players[0].statistics[0].athletes[0].didNotPlay=true;
 assert.equal(extract(sunday[0],data,27)['Aday Mara'].didNotPlay,true);
 data.header.competitions[0].status.type.completed=false;
 assert.deepEqual(extract(sunday[0],data,27),{});
 assert.deepEqual((await collect(finals,get,27)).finals,{});
});
test('51-leg draft shares seven singles and grades every line independently',()=>{
 assert.equal(mixed51.length,51);
 assert.equal(new Set(mixed51.map(p=>p.label)).size,51);
 assert.equal(singles27.length,73);
 assert.equal(mixed51.filter(p=>p.live).length,12);
 for(const [sport,kind,count] of [['NBA','props',3],['NBA','games',24],['NFL','props',6],['NFL','games',18]])
  assert.equal(mixed51.filter(p=>p.sport===sport&&p.kind===kind).length,count);
 for(const p of mixed51){
  for(const above of [false,true]){
   const n=Math.floor(p.line)+Number(above);
   const score=p.player?{actual:n}:p.market==='total'?{home:n,away:0}:p.team===p.home?{home:100,away:100+n}:{home:100+n,away:100};
   if(p.market==='moneyline')score.home=above?99:101;
   assert.equal(p.hit(score),p.side==='over'?above:!above,p.label);
  }
 }
});

test('live observations keep scores and player stats independent of final grades',async()=>{
 const teams=(a,h)=>[a,h].map((abbreviation,i)=>({team:{abbreviation},homeAway:i?'home':'away',score:i?'0':'7'}));
 const event=(id,a,h,state='in')=>({id,date:'2026-12-27T18:00:00Z',competitions:[{competitors:teams(a,h),status:{type:{state,shortDetail:'Half'}}}]});
 const car=event('1','CAR','PIT'),mia=event('2','LAC','MIA'),heat=event('3','CHA','MIA','pre');
 const athlete=(name,stat,actual)=>({team:{abbreviation:name==='Bryce Young'?'CAR':'PIT'},statistics:[{name:stat==='REC'?'receiving':'passing',labels:[stat],athletes:[{athlete:{displayName:name},stats:[actual]}]}]});
 let calls=0;
 const summary={header:car,boxscore:{players:[athlete('Bryce Young','YDS','55'),athlete('D.K. Metcalf','REC','2')]}};
 const get=async url=>{
  if(url.includes('scoreboard'))return {events:url.includes('nba')?[heat]:[car,mia]};
  calls++;return summary;
 };
 const {events}=await liveScores(get);
 assert.equal(calls,1);
 assert.equal(events['LAC at MIA'].home,0);
 assert.equal(events['CHA at MIA'].state,'pre');
 assert.equal(events['CAR at PIT'].players['DK Metcalf'],2);
 assert.equal(events['CAR at PIT'].players['Bryce Young'],55);
 assert.deepEqual((await collect({},get,27)).finals,{});
 summary.boxscore.players[0].team.abbreviation='PIT';
 assert.equal((await liveScores(get)).events['CAR at PIT'].players['Bryce Young'],undefined);
 car.date='2026-12-26T18:00:00Z';
 assert.equal((await liveScores(get)).events['CAR at PIT'],undefined);
});

test('six defensive props use exact lines and one single per selection',()=>{
 assert.equal(defense6.length,6);
 const winning=[15,6,34,15,150,324],losing=[14,5,35,16,149,325];
 defense6.forEach((p,i)=>{
  assert.equal(p.hit({actual:winning[i]}),true,p.label);
  assert.equal(p.hit({actual:losing[i]}),false,p.label);
  assert.equal(singles27.filter(q=>q.label===p.label).length,1);
 });
 assert.equal(singles27.filter(p=>p.player==='Fernando Mendoza').length,2);
 assert.equal(singles27.filter(p=>p.player==='Brock Purdy').length,2);
});

test('filled NBA orders share 11 legs and grade team totals independently',()=>{
 assert.equal(nba12.length,12);
 assert.equal(nba11.length,11);
 assert.deepEqual(nba12.filter(p=>!nba11.includes(p)).map(p=>p.label),['MIA team total · Over 114.5']);
 const wins=[101,108,115,119,105,101,123,232,11,6,24,29];
 for(const [i,p] of nba12.entries()){
  assert.equal(singles27.filter(q=>q.label===p.label).length,1);
  const sample=n=>i>=8?{actual:n}:i===7?{away:100,home:n-100}:[2,4].includes(i)?{home:n,away:90}:{away:n,home:90};
  assert.ok(p.hit(sample(wins[i])),p.label);
  assert.ok(!p.hit(sample(wins[i]+(p.side==='under'?1:-1))),p.label);
 }
});
