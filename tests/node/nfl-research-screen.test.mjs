import test from 'node:test';
import assert from 'node:assert/strict';
import {screenNflEstimate as screen} from '../../sharp-service/lib/nfl-research-screen.js';
test('NFL research requires matched team, sample, paired prices and no injury review',()=>{
 const c={projectedMean:42,rawIndependentProbability:.56,marketFairProbability:.52};
 const p={team:'CHI',rosterTeam:'CHI',games:7,quality:'B'};
 assert.equal(screen(c,p),null);
 for(const [patch,reason] of [[{team:'DET'},'identity'],[{games:5},'sample'],[{quality:'D'},'sample'],[{report:'Out'},'injuryReview']])
  assert.equal(screen(c,{...p,...patch}),reason);
 for(const [patch,reason] of [[{marketFairProbability:null},'unpaired'],[{projectedMean:NaN},'invalid'],[{rawIndependentProbability:1},'invalid'],[{rawIndependentProbability:.95},'marketReview'],[{rawIndependentProbability:.07},'marketReview']])
  assert.equal(screen({...c,...patch},p),reason);
});