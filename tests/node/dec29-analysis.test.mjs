import test from 'node:test';
import assert from 'node:assert/strict';
import {singles29} from '../../sharp-service/dec29.js';
import {whyLeg} from '../../sharp-service/play-context.js';

test('December 29 notes stay paired with each original line and grade',()=>{
 const expected=[
  ['Matas Buzelis','threes',1.5,23,'Atlanta',2,1],
  ['Jared McCain','threes',1.5,31,'Milwaukee',2,1],
  ['Dyson Daniels','assists',3.5,30,'Chicago',4,3],
  ['Austin Reaves','rebounds',5.5,31,'Houston',5,6],
  ['Isaiah Hartenstein','rebounds',7.5,30,'Milwaukee',8,7]
 ];
 assert.equal(singles29.length,expected.length);
 for(const [player,market,line,minutes,opponent,hit,miss] of expected){
  const leg=singles29.find(l=>l.player===player);
  assert.equal(leg.market,market);
  assert.equal(leg.line,line);
  assert.equal(leg.hit({actual:hit}),true);
  assert.equal(leg.hit({actual:miss}),false);
  const doc={createElement:()=>({ownerDocument:doc,children:[],append(n){this.children.push(n);}})};
  const item=doc.createElement();
  whyLeg(item,leg.why,leg.risk);
  const [title,note,risk]=item.children[0].children;
  assert.equal(title.textContent,'Why this play?');
  assert.ok(note.textContent.includes(minutes+' minutes'));
  assert.ok(note.textContent.includes(opponent));
  assert.ok(risk.textContent.includes(leg.risk)&&leg.risk.length>20);
 }
});
