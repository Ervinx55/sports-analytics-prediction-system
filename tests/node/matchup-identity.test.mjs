import test from 'node:test';
import assert from 'node:assert/strict';
import {researchPropsResponse} from '../../sharp-service/lib/nba-research-props.js';
import {directSgoProps} from '../../sharp-service/lib/nba-direct-props.js';
import {normalizeResearch} from '../../sharp-service/research-data.js';
import {contextForSelection,enrichLiveExplanations} from '../../sharp-service/lib/nba-explanation-snapshot.js';
import {attachReviewedMatchups} from '../../sharp-service/handlers/reviewed-picks.js';
import {setNbaQuoteNames,livePlayerName} from '../../sharp-service/nba-live.js';

const now=Date.parse('2026-11-28T18:00:00Z'),stamp=new Date(now).toISOString(),startsAt='2026-11-29T01:00:00Z';
function sourceEvent(sport='NBA',position=sport==='NBA'?'C':'TE'){
 const playerID='PLAYER_ONE_1_'+sport,metric=sport==='NBA'?'rebounds':'receiving_yards';
 const teams=sport==='NBA'?['DENVER_NUGGETS_NBA','UTAH_JAZZ_NBA']:['DENVER_BRONCOS_NFL','KANSAS_CITY_CHIEFS_NFL'];
 const names=sport==='NBA'?['Denver Nuggets','Utah Jazz']:['Denver Broncos','Kansas City Chiefs'];
 const event={eventID:'fixture',leagueID:sport,type:'match',status:{startsAt},teams:{home:{teamID:teams[0],names:{long:names[0]}},away:{teamID:teams[1],names:{long:names[1]}}},players:{[playerID]:{playerID,name:'Player One',teamID:teams[0],position}},odds:{}};
 for(const side of ['over','under']){
  const oddID=`${metric}-${playerID}-game-ou-${side}`;
  event.odds[oddID]={oddID,statID:metric,playerID,sideID:side,periodID:'game',betTypeID:'ou',byBookmaker:{draftkings:{overUnder:8.5,odds:-110,available:true,lastUpdatedAt:stamp}}};
 }
 return event;
}
const research=async event=>(await researchPropsResponse({league:event.leagueID,now,key:'test-only',optimize:async()=>({blocked:false,effectiveLimit:16}),fetchPage:async()=>({payload:{success:true,data:[event]},fetchedAt:now})})).body;

test('NBA provider roster position and exact opponent survive both quote adapters and research normalization',async()=>{
 const event=sourceEvent(),before=JSON.stringify(event),body=await research(event);
 const row=normalizeResearch(body,'NBA',now)[0];
 assert.equal(row.matchupIdentity.contract,'edge-matchup-identity-v1');
 assert.equal(row.matchupIdentity.teamId,'DENVER_NUGGETS_NBA');assert.equal(row.matchupIdentity.opponentTeamId,'UTAH_JAZZ_NBA');
 assert.equal(row.matchupIdentity.position,'C');assert.equal(row.explanationBinding.positionSource,'SportsGameOdds event roster');
 assert.equal(row.homeID,'DENVER_NUGGETS_NBA');assert.equal(row.awayID,'UTAH_JAZZ_NBA');
 assert.equal(row.model,null);assert.equal(row.market,.5);assert.equal(row.status,'QUOTE ONLY');
 const direct=await directSgoProps({clock:()=>stamp,page:async()=>({events:[event],observedAt:stamp})});
 assert.equal(direct.events[0].players[0].explanationBinding.position,'C');
 assert.equal(JSON.stringify(event),before);
});

test('NFL research uses its own sport and provider roster position despite the shared quote normalizer',async()=>{
 const body=await research(sourceEvent('NFL'));
 const rows=normalizeResearch(body,'NFL',now);
 assert.equal(rows.length,2);
 for(const row of rows){assert.equal(row.matchupIdentity.sport,'NFL');assert.equal(row.matchupIdentity.position,'TE');assert.equal(row.matchupIdentity.opponentTeamId,'KANSAS_CITY_CHIEFS_NFL');assert.equal(row.model,null);assert.equal(row.status,'QUOTE ONLY');}
});

test('broad or multi-position labels are retained literally and conflicting roster fields are withheld',async()=>{
 for(const position of ['G','F','F-C','PG/SG']){
  const row=normalizeResearch(await research(sourceEvent('NBA',position)),'NBA',now)[0];
  assert.equal(row.matchupIdentity.position,position);
 }
 for(const patch of [{position:'C',playerPosition:'PG'},{position:{abbreviation:'C'}},{position:'<script>'}]){
  const event=sourceEvent();Object.assign(event.players.PLAYER_ONE_1_NBA,patch);
  const row=normalizeResearch(await research(event),'NBA',now)[0];assert.equal(row.matchupIdentity.position,null);
 }
});

test('event, player, kickoff, participant and sport conflicts cannot attach an opponent profile',async()=>{
 const original=await research(sourceEvent());
 const changes=[binding=>{binding.eventID='sgo:another';},binding=>{binding.playerID='ANOTHER_1_NBA';},binding=>{binding.startsAt='2026-11-29T02:00:00Z';},binding=>{binding.teamId='MEMPHIS_GRIZZLIES_NBA';},binding=>{binding.opponentTeamId=binding.teamId;},binding=>{binding.opponentTeamId='DENVER_BRONCOS_NFL';}];
 for(const change of changes){
  const body=structuredClone(original);change(body.events[0].players[0].explanationBinding);
  const row=normalizeResearch(body,'NBA',now)[0];assert.equal(row.matchupIdentity,null);assert.equal(row.explanationBinding,null);assert.equal(row.matchupIdentityStatus,'CONFLICT');assert.equal(row.model,null);
 }
});

test('exact snapshot binding survives sparse history without inventing a position or statistic',async()=>{
 const body=await research(sourceEvent()),binding=body.events[0].players[0].explanationBinding;
 const snapshot={targets:[],history:[]};
 const context=contextForSelection(snapshot,binding.eventID,binding.playerID,'rebounds',stamp,binding,startsAt);
 assert.equal(context.position,null);assert.equal(context.matchupIdentity.position,'C');assert.equal(context.features.defenseVsPosition.value,null);
 assert.equal(context.matchupIdentity.opponentTeamId,'UTAH_JAZZ_NBA');assert.equal(context.productionWeight,0);
 assert.equal(contextForSelection(snapshot,binding.eventID,binding.playerID,'rebounds',stamp,binding,'2026-11-29T02:00:00Z'),null);
 const live={decisions:[{eventID:binding.eventID,playerID:binding.playerID,startsAt:'2026-11-29T02:00:00Z',market:'rebounds',status:'PASS'}]};
 const result=await enrichLiveExplanations(live,{history:[],targets:[binding]});assert.equal(result.decisions[0].context,null);assert.equal(result.decisions[0].status,'PASS');
});

test('live lookup retains exact roster identity without borrowing market-specific allowance',async()=>{
 const body=await research(sourceEvent()),player=body.events[0].players[0],binding=player.explanationBinding;
 const identity={...binding,contract:'edge-matchup-identity-v1',sport:'NBA'};
 player.context={contract:'nba-explanation-only-v1',matchupIdentity:identity,position:'C',features:{defenseVsPosition:{value:99},expectedMinutes:{value:31}}};
 assert.equal(setNbaQuoteNames(body,now),1);
 const name=livePlayerName([{eventID:binding.eventID,playerID:binding.playerID,startsAt}]);
 assert.equal(name.lookup.matchupIdentity.position,'C');assert.equal(name.lookup.context.features.expectedMinutes.value,31);assert.equal(name.lookup.context.features.defenseVsPosition,undefined);
 const conflicting=structuredClone(player);conflicting.explanationBinding.position='PG';body.events[0].players.push(conflicting);
 setNbaQuoteNames(body,now);
 const conflict=livePlayerName([{eventID:binding.eventID,playerID:binding.playerID,startsAt}]);
 assert.equal(conflict.name,'Player One');assert.equal(conflict.lookup.matchupIdentity,null);assert.equal(conflict.lookup.context,null);
 setNbaQuoteNames(null,now);
});

test('reviewed matchup enrichment requires exact future identity and does not alter decisions or expose snapshot extras',()=>{
 const target={eventID:'sgo:fixture',playerID:'PLAYER_ONE_1_NBA',startsAt,teamId:'DENVER_NUGGETS_NBA',opponentTeamId:'UTAH_JAZZ_NBA',privateData:'never public'};
 const pick={sport:'NBA',eventId:target.eventID,playerId:target.playerID,startsAt,marketType:'rebounds',decision:'BUY',line:8.5,odds:-110};
 const body={sport:'NBA',picks:[pick,{...pick,eventId:'sgo:other'},{...pick,startsAt:'2026-11-29T02:00:00Z'},{...pick,startsAt:'2026-11-28T17:00:00Z'}]};
 const before=JSON.stringify(body),result=attachReviewedMatchups(body,{history:[],targets:[target],privateData:'never public'},now);
 assert.equal(result.picks[0].matchupIdentity.opponentTeamId,'UTAH_JAZZ_NBA');
 assert.equal(result.picks[0].matchupContextAsOf,stamp);assert.equal(result.picks[0].decision,'BUY');assert.equal(result.picks[0].odds,-110);
 assert.ok(result.picks.slice(1).every(row=>!row.matchupIdentity));assert.ok(!JSON.stringify(result).includes('never public'));
 assert.equal(JSON.stringify(body),before);assert.equal(attachReviewedMatchups(body,null,now),body);
});

test('legacy name-matched NFL opportunity is retained as context without claiming a verified opponent binding',async()=>{
 const body=await research(sourceEvent('NFL'));delete body.events[0].players[0].explanationBinding;
 body.events[0].players[0].opportunity={player:{name:'Player One',id:'gsis-fixture',team:'DEN',position:'TE'},opponent:'KC',context:{version:'nfl-prop-context-v1',productionWeight:0}};
 const row=normalizeResearch(body,'NFL',now)[0];assert.equal(row.context.version,'nfl-prop-context-v1');assert.equal(row.position,'TE');assert.equal(row.matchupIdentity,null);
});
