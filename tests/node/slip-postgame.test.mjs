import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gradeLeg,gradeDraft,validateSlipReviews,combineArchivedDrafts,mountSlipPostgame} from '../../sharp-service/slip-postgame.js';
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

test('only the dedicated archive mounts historical grades',()=>{
 const html=fs.readFileSync(new URL('../../sharp-service/slip-archive.html',import.meta.url),'utf8');
 assert.match(html,/data-slip-archive-mount/);
 for(const route of ['nba.html','dashboard.html']){
  const page=fs.readFileSync(new URL('../../sharp-service/'+route,import.meta.url),'utf8');
  assert.doesNotMatch(page,/data-slip-archive-mount/);
 }
});
test('recent started drafts appear as pending while already archived IDs and future games do not duplicate',()=>{
 const archive=JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url)));
 const snapshot=JSON.parse(fs.readFileSync(new URL('../../sharp-service/reviewed-slips.json',import.meta.url)));
 const clone=structuredClone(snapshot.slips[0]);clone.id='new-example';
 const feed={...snapshot,slips:[...snapshot.slips,clone]};
 const pre=combineArchivedDrafts(archive.drafts,feed,Date.parse('2026-11-30T01:15:00Z'));
 assert.equal(pre.length,archive.drafts.length);
 const after=combineArchivedDrafts(archive.drafts,feed,Date.parse('2026-11-30T01:30:00Z'));
 assert.equal(after.length,archive.drafts.length+1);
 assert.equal(gradeDraft(after.find(d=>d.id===clone.id)),'PENDING');
 assert.equal(gradeDraft(after.find(d=>d.id===snapshot.slips[0].id)),'LOSS');
});


test('backfilled paper drafts preserve exact legs and do not masquerade as published snapshots',()=>{
 const data=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 const draft=id=>data.drafts.find(s=>s.id===id);
 for(const [id,grade,hits] of [
  ['2026-11-30-chat-ten-mixed','LOSS',7],
  ['2026-12-01-chat-six-nba','LOSS',2],
  ['2026-12-03-chat-nba-pair','WIN',2],
  ['2026-12-03-chat-mixed-pair','LOSS',1],
  ['2026-12-03-chat-earlier-nba-pair','WIN',2]
 ]){
  const s=draft(id);assert.equal(s.reviewSource,'chat-paper');assert.equal(s.snapshotCommit,undefined);
  assert.equal(gradeDraft(s),grade);assert.equal(s.legs.map(gradeLeg).filter(g=>g==='WIN').length,hits);
 }
 assert.equal(draft('2026-12-03-chat-earlier-nba-pair').supersededBy,'2026-12-03-chat-nba-pair');
 const bad=structuredClone(data);bad.drafts.find(s=>s.supersededBy).supersededBy='missing';
 assert.throws(()=>validateSlipReviews(bad));
});

test('older quoted and unpriced research drafts grade without inventing a book or odds',()=>{
 const data=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 for(const [key,book,won,total] of [
  ['27-chat-game-and-rebounds','draftkings',1,2],['27-chat-lower-prop-thresholds','draftkings',0,2],['27-chat-underdog-spreads','draftkings',2,2],
  ['25-chat-cup-mixed',null,3,3],['25-chat-cup-game-lines',null,3,3],['25-chat-cup-late-games',null,3,3],
  ['20-chat-mixed-two',null,1,2],['20-chat-mixed-four',null,3,4],['20-chat-mixed-six',null,4,6]
 ]){
  const s=data.drafts.find(x=>x.id==='2026-11-'+key);assert.equal(s.book,book);
  assert.equal(s.legs.length,total);assert.equal(s.legs.map(gradeLeg).filter(x=>x==='WIN').length,won);
  assert.ok(s.legs.every(l=>book===null?l.odds===null:Number.isInteger(l.odds)));
 }
 const bad=structuredClone(data);bad.drafts.find(x=>x.book===null).legs[0].odds=-110;
 assert.throws(()=>validateSlipReviews(bad));
});


test('Dec 4 paper drafts keep first-quarter stats and platform rule review distinct',()=>{
 const data=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 const find=name=>data.drafts.find(x=>x.id==='2026-12-04-chat-'+name);
 const flex=find('pp-flex-five');
 assert.equal(gradeDraft(flex),'RULES NEEDED');
 assert.deepEqual(flex.legs.map(gradeLeg),['WIN','WIN','REBOOT REVIEW','LOSS','WIN']);
 assert.equal(flex.legs[3].market,'first_quarter_rebounds');
 assert.equal(flex.legs[3].result.actual,2);
 assert.equal(find('pp-standard-four').supersededBy,flex.id);
 assert.equal(gradeDraft(find('pp-mixed-two')),'RULES NEEDED');
 assert.equal(gradeDraft(find('earlier-nba-alt')),'WIN');
 assert.equal(gradeDraft(find('revised-nba-alt')),'LOSS');
 assert.equal(gradeDraft(find('ud-three')),'WIN');
 assert.equal(find('ud-three').legs[2].market,'goals');
 assert.equal(find('ud-two').supersededBy,find('ud-three').id);
 assert.ok([flex,find('ud-three')].flatMap(p=>p.legs).every(l=>l.odds===null));
 for(const changes of [{actual:1},{didNotPlay:true},{possibleReboot:false}]){
  const copy=structuredClone(data);
  Object.assign(copy.drafts.find(d=>d.id===flex.id).legs[2].result,changes);
  assert.throws(()=>validateSlipReviews(copy));
 }
});

test('original Kalshi paper drafts preserve 8 and 30 legs, with linked overlap and no quote',()=>{
 const data=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 const d=id=>data.drafts.find(row=>row.id==='2026-12-04-chat-kalshi-'+id);
 const short=d('eight'),long=d('thirty');
 assert.equal(long.includesDraft,short.id);
 assert.equal(gradeDraft(short),'LOSS');
 assert.equal(gradeDraft(long),'LOSS');
 assert.equal(short.legs.length,8);
 assert.equal(long.legs.length,30);
 assert.equal(short.legs.filter(l=>gradeLeg(l)==='WIN').length,7);
 assert.equal(long.legs.filter(l=>gradeLeg(l)==='WIN').length,28);
 assert.deepEqual(long.legs.slice(0,8),short.legs);
 assert.ok(long.legs.every(l=>l.odds===null));
 assert.throws(()=>validateSlipReviews({...data,drafts:data.drafts.map(row=>row.id===long.id?{...row,legs:row.legs.slice(1)}:row)}));
 assert.throws(()=>validateSlipReviews({...data,drafts:data.drafts.map(row=>row.id===long.id?{...row,legs:[...row.legs,row.legs[0]]}:row)}));
});

test('history grows beyond 100 records while individual days remain bounded',()=>{
 const data=JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url)));
 const template=data.drafts.find(d=>!d.includesDraft&&!d.supersededBy);
 const extras=Array.from({length:120},(_,i)=>{
  const draft=structuredClone(template);
  const day=new Date(Date.UTC(2025,0,1+i));
  draft.date=day.toISOString().slice(0,10);
  draft.reviewedAt=day.toISOString();
  draft.id=`archive-growth-${i}`;
  for(const leg of draft.legs)leg.startsAt=new Date(+day+3600000).toISOString();
  return draft;
 });
 const large={...data,drafts:[...data.drafts,...extras]};
 assert.equal(validateSlipReviews(large).drafts.length,data.drafts.length+120);
 assert.throws(()=>validateSlipReviews({...data,drafts:extras.map(d=>({...d,date:'2025-01-01'}))}));
 const long=data.drafts.find(d=>d.legs.length===30);
 assert.ok(long);
 const {includesDraft,...solo}=long;
 const manyLarge=Array.from({length:80},(_,i)=>({...solo,id:`large-day-${i}`}));
 assert.throws(()=>validateSlipReviews({...data,drafts:manyLarge}));
 assert.equal(validateSlipReviews({...data,drafts:manyLarge.map((d,i)=>({...d,date:extras[i].date}))}).drafts.length,80);
});

test('archive keeps full totals while revealing older cards with keyboard focus',async()=>{
 const data=JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url)));
 const node=tag=>({tag,children:[],attrs:{},append(child){this.children.push(child);},
  setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,handler){this[k]=handler;},
  querySelector(tag){return this.children.find(c=>c.tag===tag);},focus(){this.focused=true;}});
 const mount=node('section');
 await mountSlipPostgame({document:{createElement:node},mount,fetchImpl:async url=>({
  ok:url==='/slip-postgame.json',json:async()=>data
 })});
 const list=mount.children.find(c=>c.className==='reviewed-slips-list');
 const statuses=mount.children.filter(c=>c.attrs.role==='status');
 const [summary,progress]=statuses;
 const more=mount.children.find(c=>'data-slip-archive-more' in c.attrs);
 const totals=summary.textContent;
 assert.equal(list.children.length,24);
 assert.equal(progress.textContent,`Showing 24 of ${data.drafts.length} slips and earlier versions`);
 while(more.attrs['aria-disabled']!=='true')more.click();
 assert.equal(list.children.length,data.drafts.length);
 assert.equal(summary.textContent,totals);
 assert.equal(list.children[24].querySelector('summary').focused,true);
 assert.equal(new Set(list.children.map(c=>c.attrs['data-postgame-slip'])).size,data.drafts.length);
});

test('Dec. 5 preserves DNP, revision exclusions, and the conditional paper comparison',()=>{
 const body=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 const get=key=>body.drafts.find(d=>d.id==='2026-12-05-chat-'+key);
 assert.deepEqual(get('underdog-football').legs.map(gradeLeg),['WIN','WIN','WIN','WIN','DNP','LOSS','LOSS','LOSS']);
 assert.equal(gradeDraft(get('underdog-mixed-seven')),'RULES NEEDED');
 assert.equal(get('underdog-mixed-seven').legs.filter(l=>gradeLeg(l)==='WIN').length,6);
 assert.equal(get('underdog-mixed-original').supersededBy,get('underdog-mixed-seven').id);
 assert.equal(gradeDraft(get('underdog-evening-pair')),'WIN');
 const three=get('underdog-evening-three');
 assert.deepEqual(three.legs.map(gradeLeg),['WIN','WIN','WIN']);
 assert.equal(three.conditionalLine,true);
 assert.equal(three.includesDraft,get('underdog-evening-pair').id);
 assert.equal(three.legs[2].market,'nhl_points');
 for(const [key,hits] of [['kalshi-three',2],['kalshi-eight',5],['kalshi-seventeen',11],['kalshi-underdogs',1]]){
  assert.equal(get(key).legs.filter(l=>gradeLeg(l)==='WIN').length,hits);
  assert.equal(gradeDraft(get(key)),'LOSS');
 }
 const bad=structuredClone(body);
 bad.drafts.find(d=>d.id===three.id).reviewedAt=get('underdog-evening-pair').reviewedAt;
 assert.throws(()=>validateSlipReviews(bad));
});

test('December 6 exact period grades and 51-event combo stay bounded and unpriced',()=>{
 const data=validateSlipReviews(JSON.parse(fs.readFileSync(new URL('../../sharp-service/slip-postgame.json',import.meta.url))));
 const find=name=>data.drafts.find(d=>d.id==='2026-12-06-chat-'+name);
 const big=find('kalshi-fifty-one');
 assert.equal(big.legs.length,51); assert.equal(new Set(big.legs.map(l=>l.eventId)).size,51);
 assert.equal(gradeDraft(big),'LOSS');
 assert.equal(big.legs.filter(l=>gradeLeg(l)==='WIN').length,50);
 assert.match(big.legs.find(l=>gradeLeg(l)==='LOSS').selection,/Virginia/);
 const prior=find('underdog-display-eight');
 assert.equal(prior.supersededBy,find('underdog-outside-eight').id);
 const quarter=prior.legs.find(l=>l.market==='first_quarter_receiving_yards');
 assert.equal(quarter.result.actual,13); assert.equal(gradeLeg(quarter),'LOSS');
 const pair=find('kalshi-nba-threes');
 assert.deepEqual(pair.legs.map(l=>l.result.actual),[1,2]); assert.equal(gradeDraft(pair),'WIN');
 assert.ok([pair,big,prior].flatMap(d=>d.legs).every(l=>l.odds===null));
 const oversize={...big,legs:Array.from({length:65},(_,i)=>({...big.legs[0],eventId:'unique:'+i}))};
 assert.throws(()=>validateSlipReviews({...data,drafts:data.drafts.map(d=>d.id===big.id?oversize:d)}));
});
