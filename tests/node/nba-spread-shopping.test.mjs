import test from 'node:test';
import assert from 'node:assert/strict';
import {compareOffers,settleOffer} from '../../sharp-service/lib/nba-spread-shopping.js';

const game={home:'HOU',away:'LAL',start:'2026-12-10T01:00:00Z',margin:5};
const t='2026-12-10T00:54:00Z';
const line=(v,h=-110,a=-110)=>[v,-v,h,a,t,t];
const books={draftkings:line(-3),fanduel:line(-3,-105),caesars:line(-3.5),
 betmgm:line(-2.5,-120),pinnacle:line(-4)};
const snap={h:'HOU',a:'LAL',tip:game.start,t,books};
test('same selection, price-only vs point-first, no single-book consensus',()=>{
 const p=compareOffers(game,snap);
 assert.equal(p.sign,1);
 assert.equal(p.same.book,'fanduel');
 assert.equal(p.best.book,'betmgm');
 assert.equal(p.gap,2);
 assert.equal(p.bestGap,2.5);
 assert.equal(p.pinnacle,1);
 assert.equal(p.consensus,null);
 assert.equal(p.productionEligible,false);
 assert.equal(settleOffer(p.base,1,3),0);
 assert.equal(settleOffer(p.best,1,3),100/120);
});
test('away direction, payout and two independent reference books',()=>{
 const get=circa=>compareOffers({...game,margin:1},{...snap,books:{...books,pinnacle:line(-2),circa}});
 const p=get(line(-3,-102,-115));
 assert.equal(p.sign,-1);
 assert.equal(p.best.points,3.5);
 assert.equal(p.consensus,true);
 assert.equal(get(line(-4)).consensus,false);
 assert.equal(settleOffer(p.best,-1,4),-1);
 assert.equal(settleOffer({...p.best,price:105},-1,2),1.05);
});
test('reject stale, future, mismatched, alternate and incomplete quotes',()=>{
 const old='2026-12-10T00:44:59Z';
 for(const bad of [line(-3,-550),[-3,2,-110,-110,t,t],[-3,3,-110,-110,old,t],
  [-3,3,-110,-110,game.start,t],[-3,3,-110,-110,'2026-12-10T00:51:00Z',t]]){
  assert.equal(compareOffers(game,{...snap,books:{...books,draftkings:bad}}),null);
 }
 for(const fields of [{h:'DAL'},{tip:t},{t:game.start},{books:{draftkings:line(-3),pinnacle:line(-2)}}]){
  assert.equal(compareOffers(game,{...snap,...fields}),null);
 }
 assert.equal(compareOffers({...game,margin:3},snap),null);
});
test('settlement and future closing lines cannot affect selection',()=>{
 assert.deepEqual(compareOffers({...game,actual:20,close:-12},snap),compareOffers(game,snap));
 assert.throws(()=>settleOffer({points:1,price:-110},1,null));
});
