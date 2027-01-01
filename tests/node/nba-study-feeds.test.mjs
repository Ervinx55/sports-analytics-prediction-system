import {test} from 'node:test';
import assert from 'node:assert/strict';
import {windowStart,readDefense,trackingSample,studyVeto,checkPreview,guardPreview} from '../../sharp-service/lib/nba-study-feeds.js';
const now=Date.now(),stamp=new Date(now).toISOString();
const html='<time datetime="'+stamp+'"></time>2026-27 numbers 1st = toughest<table>What Boston Celtics allow to opposing point guards per game. Rank 1 allows the least.'+
 ['Points','Assists','Rebounds','3-PT Made'].map(label=>'<tr><td>'+label+'</td><td>3.5<span>1st</span></td><td>3.6 2nd</td><td>3.3 5th</td><td>4.5</td><td>Tough</td></tr>').join('')+'</table>';
const parse=(page=html)=>readDefense(page,'Boston Celtics','PG','2026-27',now);
const pick={nbaId:1,team:'UTA',opponent:'BOS',position:'PG',season:'2026-27',marketType:'assists',side:'OVER',
 startsAt:new Date(now+3600000).toISOString(),eventId:'game',playerId:'key',playerName:'Fixture',marketScope:'FULL_GAME'};
const sample=games=>({games,potentialAssists:18,touches:88,possessionMinutes:8.8});
const study=()=>({...pick,teamName:'Utah Jazz',opponentName:'Boston Celtics',player:'Fixture',playerId:1,defense:parse(),observedAt:stamp,
 samples:{last5:sample(5),last10:sample(10),season:sample(32)},meetings:[],errors:[]});
test('defense parser rejects stale, wrong, duplicate or incomplete tables',()=>{
 assert.equal(parse().stats.assists.last5.rank,5);
 for(const page of [html+html,html.replace('Boston','Miami'),html.replace('point guards','shooting guards'),html.replace('Assists',''),html.replace('1st</span>','31st</span>'),html.replace(stamp,'2020-01-01T00:00:00Z')])
  assert.throws(()=>parse(page));
});
test('tracking needs exact team, player, number of games and matching box totals',()=>{
 const g={PLAYER_ID:1,TEAM_ID:2,MIN:35,AST:8,FGA:10,FTA:4,FG3A:3};
 const p={...g,GP:1,POTENTIAL_AST:13};
 const get=Passing=>trackingSample([g],{Passing}).potentialAssists;
 assert.equal(get([p]),13);
 for(const x of [[p,p],[],[{...p,TEAM_ID:3}],[{...p,PLAYER_ID:2}],[{...p,GP:5}],[{...p,AST:7}]])assert.equal(get(x),undefined);
});
test('elite defense veto survives high volume, bad dates and missing identity fail closed',()=>{
 const s=study();
 assert.equal(studyVeto(pick,s,now).status,'AVOID');
 for(const patch of [{playerId:2},{observedAt:new Date(now-600001).toISOString()},{errors:['timeout']}]){
  assert.equal(studyVeto(pick,{...s,...patch},now).status,'PASS');
 }
 for(const w of ['season','last5','last10'])s.defense.stats.assists[w].rank=12;
 assert.equal(studyVeto(pick,s,now),null);
 delete s.samples.last5.potentialAssists;
 assert.equal(studyVeto(pick,s,now).status,'PASS');
});
test('preview veto blocks provider failures and does not create approvals',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2027-01-01T20:00:00Z'));
 const review={roster:{...pick,teamId:'UTAH_JAZZ_NBA',opponentTeamId:'BOSTON_CELTICS_NBA'},headToHead:{games:[]}};
 const s={...study(),observedAt:new Date(Date.now()).toISOString()};
 assert.equal((await checkPreview({...pick,startsAt:'2027-01-02T02:30:00Z'},review,async()=>s)).status,'AVOID');
 assert.equal((await checkPreview({...pick,startsAt:'2027-01-02T02:30:00Z'},review,async()=>{throw Error('offline')})).status,'PASS');
 assert.equal((await checkPreview({...pick,startsAt:'2027-01-02T02:30:00Z'},review,async()=>({...s,player:'Other'}))).status,'PASS');
 const p={...pick,sport:'NBA',decision:'BUY',opportunityCheck:{status:'VERIFIED'}};
 assert.equal((await guardPreview(p,null)).decision,'PASS');
 assert.equal((await guardPreview({...p,decision:'PASS',opportunityCheck:null},review)).decision,'PASS');
});
test('use the last player appearances after missed team games',()=>{
 const games=[31,29,26,23,21].map(day=>({TEAM_ID:1,GAME_ID:day,GAME_DATE:'2026-12-'+day}));
 assert.equal(windowStart(games,games,5),null);
 const missed={TEAM_ID:1,GAME_ID:28,GAME_DATE:'2026-12-28'};
 assert.equal(windowStart([...games,missed],games,5),'12/21/2026');
 assert.equal(windowStart([...games,missed],games,0),null);
});
