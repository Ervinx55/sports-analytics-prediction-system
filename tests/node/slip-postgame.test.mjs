import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gradeLeg,gradeDraft,validateSlipReviews} from '../../sharp-service/slip-postgame.js';
const source='https://www.nba.com/game/orl-vs-was-0022600297/box-score';
test('full game sides use exact line and respective score, not game winner alone',()=>{
 const result={home:112,away:105,source};
 assert.equal(gradeLeg({market:'spread',side:'HOME',line:-7.5,result}),'LOSS');
 assert.equal(gradeLeg({market:'spread',side:'AWAY',line:7,result}),'PUSH');
 assert.equal(gradeLeg({market:'moneyline',side:'HOME',line:null,result}),'WIN');
 assert.equal(gradeLeg({market:'total',side:'UNDER',line:217.5,result}),'WIN');
});
test('unknown, ties, and documented non-participation stay distinct',()=>{
 const leg={market:'assists',side:'OVER',line:6};
 assert.equal(gradeLeg(leg),'PENDING');
 assert.equal(gradeLeg({...leg,result:{actual:6,source}}),'PUSH');
 assert.equal(gradeLeg({...leg,result:{didNotPlay:true,source}}),'DNP');
 assert.equal(gradeDraft({legs:[{...leg,result:{didNotPlay:true,source}},leg]}),'PENDING');
 assert.equal(gradeDraft({legs:[{...leg,result:{didNotPlay:true,source}},{...leg,result:{actual:7,source}}]}),'RULES NEEDED');
 assert.equal(gradeDraft({legs:[{...leg,result:{actual:5,source}},leg]}),'PENDING');
});
test('public history uses validated results, no private settlement, no duplicate drafts',()=>{
 const data=JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url)));
 assert.equal(validateSlipReviews(data),data);
 assert.equal(gradeDraft(data.drafts.find(s=>s.id==='2026-11-28-game-winners')),'WIN');
 assert.equal(gradeDraft(data.drafts.find(s=>s.id==='2026-11-29-game-and-prop')),'LOSS');
 const bad=structuredClone(data);bad.drafts[0].legs[0].result.source='javascript:alert(1)';
 assert.throws(()=>validateSlipReviews(bad));
 assert.throws(()=>validateSlipReviews({...data,drafts:[...data.drafts,data.drafts[0]]}));
});
