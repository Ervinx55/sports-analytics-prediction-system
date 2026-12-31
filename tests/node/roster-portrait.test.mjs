import test from 'node:test';
import assert from 'node:assert/strict';
import {attachRosterLabels} from '../../sharp-service/lib/public-rosters.js';
import {normalizeResearch} from '../../sharp-service/research-data.js';
import {researchPortrait} from '../../sharp-service/player-portraits.js';

const now=Date.parse('2026-12-30T17:00Z'),stamp=t=>new Date(now+t).toISOString();
async function fixture(sport,name,displayName,id,duplicate=false){
 const player={prop:{playerName:name,playerID:null,identityStatus:'UNVERIFIED',statID:'points',
  over:{books:{draftkings:{line:10.5,odds:-105,updatedAt:stamp(0)}}}}};
 const event={eventID:'fixture',startsAt:stamp(60000),matchup:{home:{name:'Home'},away:{name:'Away'}},players:[player]};
 await attachRosterLabels([event],sport,{get:async(_,teamName)=>({teamName,espnTeamId:teamName,status:'AVAILABLE',
  expiresAt:stamp(30000),players:duplicate||teamName==='Home'?[{name:displayName,displayName,espnPlayerID:id,position:'G'}]:[]})},now);
 const [row]=normalizeResearch({generatedAt:stamp(0),events:[event],candidates:[]},sport,now);
 return {row,player};
}
test('live photos are bound to the roster, event, player, league and expiration',async()=>{
 const {row,player}=await fixture('NBA','Derrick White','Derrick White','3078576');
 assert.equal(player.prop.playerID,null);
 assert.equal(row.identityStatus,'UNVERIFIED');
 assert.equal(researchPortrait(row,now).src,'https://a.espncdn.com/i/headshots/nba/players/full/3078576.png');
 assert.equal(researchPortrait(row,now+30000).source,'fallback');
 for(const patch of [{sport:'NFL'},{eventID:'other'},{player:'Other Person'},{matchupIdentityStatus:'CONFLICT'},
  {espnPlayerID:'99'},{rosterPortrait:{...row.rosterPortrait,id:'../bad'}}]){
  assert.equal(researchPortrait({...row,...patch},now).source,'fallback');
 }
 const dup=await fixture('NBA','Derrick White','Derrick White','3078576',true);
 assert.equal(researchPortrait(dup.row,now).source,'fallback');
});
test('portrait aliases are ID-checked and do not create roster labels',async()=>{
 for(const args of [['NFL','Matthew Hibner','Matt Hibner','4432260'],['NBA','Cam Johnson','Cameron Johnson','3138196']]){
  const {row,player}=await fixture(...args);
  assert.equal(player.rosterLabel,undefined);
  assert.equal(researchPortrait(row,now).source,'espn');
  const wrong=await fixture(...args.slice(0,3),'123');
  assert.equal(researchPortrait(wrong.row,now).source,'fallback');
 }
});
