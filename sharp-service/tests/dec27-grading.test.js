import {picks,mixed51,singles27} from '../dec27.js';
import {collect,extract,sunday} from '../handlers/slipfinals.js';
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
  if(name)events.get(key).boxscore.players.push({team:{abbreviation:team},statistics:[{name:group,labels:[stat],athletes:[{athlete:{displayName:name.replace('DK ','D.K. ')},stats:['12']}]}]});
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
 assert.equal(Object.keys(finals).length,33);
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
 assert.equal(singles27.length,57);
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
