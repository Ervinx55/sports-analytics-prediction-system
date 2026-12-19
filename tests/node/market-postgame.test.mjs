import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeMarketGrades} from '../../sharp-service/market-postgame.js';

test('the same player is graded independently by points and 3-pointers',()=>{
 const draft={legs:[
  {playerId:'DUNCAN_ROBINSON_NBA',market:'points',side:'OVER',line:14.5,result:{actual:11}},
  {playerId:'DUNCAN_ROBINSON_NBA',market:'threes',side:'OVER',line:2.5,result:{actual:3}}
 ]};
 const rows=summarizeMarketGrades([draft]);
 const points=rows.find(row=>row.market==='points');
 const threes=rows.find(row=>row.market==='threes');
 assert.deepEqual({wins:points.wins,losses:points.losses,hitRate:points.hitRate},{wins:0,losses:1,hitRate:0});
 assert.deepEqual({wins:threes.wins,losses:threes.losses,hitRate:threes.hitRate},{wins:1,losses:0,hitRate:1});
});

test('pushes, pending results and DNPs are excluded from the hit-rate denominator',()=>{
 const rows=summarizeMarketGrades([{legs:[
  {market:'assists',side:'OVER',line:6,result:{actual:8}},
  {market:'assists',side:'UNDER',line:6,result:{actual:6}},
  {market:'assists',side:'OVER',line:6,result:null},
  {market:'assists',side:'OVER',line:6,result:{didNotPlay:true}}
 ]}]);
 assert.deepEqual(rows[0],{
  market:'assists',label:'Assists',wins:1,losses:0,pushes:1,pending:1,dnp:1,rebootReview:0,
  graded:1,hitRate:1
 });
});

test('superseded and conditional drafts do not inflate market accuracy',()=>{
 const included={legs:[{market:'threes',side:'OVER',line:2.5,result:{actual:4}}]};
 const excluded=[
  {...included,supersededBy:'replacement'},
  {...included,conditionalLine:true}
 ];
 const rows=summarizeMarketGrades([included,...excluded]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].wins,1);
 assert.equal(rows[0].graded,1);
});
