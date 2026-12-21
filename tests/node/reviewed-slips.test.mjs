import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {draftPriceEstimate,mountReviewedSlips,reviewedSlipState,validateReviewedSlips} from '../../sharp-service/reviewed-slips.js';

const NOW=Date.parse('2026-11-28T20:55:00Z'),at=offset=>new Date(NOW+offset).toISOString();
const prop=(patch={})=>({sport:'NBA',eventID:'orlando-washington',startsAt:'2026-11-28T22:00:00Z',playerID:'FRANZ_WAGNER_1_NBA',playerName:'Franz Wagner',marketType:'rebounds',marketScope:'FULL_GAME',side:'OVER',line:6.5,book:'draftkings',odds:-103,quoteUpdatedAt:at(-60000),away:'Orlando Magic',home:'Washington Wizards',explanationBinding:{contract:'sgo-event-roster-v1',eventID:'orlando-washington',playerID:'FRANZ_WAGNER_1_NBA',startsAt:'2026-11-28T22:00:00Z',teamId:'ORLANDO_MAGIC_NBA',opponentTeamId:'WASHINGTON_WIZARDS_NBA',position:'SF'},reviewNote:'Reviewed recent rebounds and Washington position allowance.',journalId:'101',...patch});
const second=()=>prop({eventID:'oklahoma-milwaukee',startsAt:'2026-11-29T01:00:00Z',playerID:'SHAI_GILGEOUSALEXANDER_1_NBA',playerName:'Shai Gilgeous-Alexander',marketType:'points',line:31.5,odds:-116,away:'Oklahoma City Thunder',home:'Milwaukee Bucks',explanationBinding:{contract:'sgo-event-roster-v1',eventID:'oklahoma-milwaukee',playerID:'SHAI_GILGEOUSALEXANDER_1_NBA',startsAt:'2026-11-29T01:00:00Z',teamId:'OKLAHOMA_CITY_THUNDER_NBA',opponentTeamId:'MILWAUKEE_BUCKS_NBA',position:'PG'},journalId:'102'});
const draft=(patch={})=>({id:'props',title:'Two-player prop draft',status:'DRAFT',book:'draftkings',platformType:'sportsbook',reviewedAt:at(-30000),note:'Wagner is shared with the PrizePicks alternative; treat those drafts as alternatives.',legs:[prop(),second()],sources:[{label:'FantasyPros defense vs position',url:'https://www.fantasypros.com/daily-fantasy/nba/fanduel-defense-vs-position.php'}],...patch});
const snapshot=(slips=[draft()],patch={})=>({contract:'edge-reviewed-slips-v1',date:'2026-11-28',publishedAt:at(-1000),slips,...patch});
const dfs=()=>draft({id:'prizepicks',title:'PrizePicks alternative',book:'prizepicks',platformType:'dfs',legs:[prop({book:'prizepicks',odds:null}),second()].map(leg=>({...leg,book:'prizepicks',odds:null}))});

test('recorded sportsbook price arithmetic is independent of model probability or wager size',()=>{
 const estimate=draftPriceEstimate(draft());
 assert.ok(Math.abs(estimate.decimal-3.6699029126213594)<1e-10);assert.equal(estimate.american,267);
 const games=draft({legs:[{book:'draftkings',odds:-620},{book:'draftkings',odds:-205}]});
 assert.equal(draftPriceEstimate(games).american,-137);
 assert.equal(draftPriceEstimate(dfs()),null);
 assert.equal(draftPriceEstimate(draft({legs:[prop(),{...second(),book:'fanduel'}]})),null);
});

test('quote age, exact start and Chicago midnight change the draft state',()=>{
 const slip=draft(),options={date:'2026-11-28',now:NOW};
 assert.deepEqual(reviewedSlipState(slip,options),{status:'DRAFT',quotesNeedRecheck:false});
 assert.deepEqual(reviewedSlipState(slip,{...options,now:NOW+240001}),{status:'DRAFT',quotesNeedRecheck:true});
 assert.deepEqual(reviewedSlipState(slip,{...options,now:Date.parse('2026-11-28T22:00:00Z')}),{status:'STARTED',quotesNeedRecheck:true});
 assert.equal(reviewedSlipState(slip,{...options,now:Date.parse('2026-11-29T05:59:59Z')}).status,'STARTED');
 assert.equal(reviewedSlipState(slip,{...options,now:Date.parse('2026-11-29T06:00:00Z')}).status,'EXPIRED');
});

test('public snapshot rejects invented DFS odds, duplicate legs, unsafe sources and invalid chronology',()=>{
 assert.equal(validateReviewedSlips(snapshot([draft(),dfs()]),NOW).slips.length,2);
 const pp=dfs();pp.legs[0].odds=-119;assert.throws(()=>validateReviewedSlips(snapshot([pp]),NOW),/draft price/);
 assert.throws(()=>validateReviewedSlips(snapshot([draft({legs:[prop(),prop()]})]),NOW),/Duplicate/);
 assert.throws(()=>validateReviewedSlips(snapshot([draft({sources:[{label:'Bad link',url:'javascript:alert(1)'}]})]),NOW),/draft source/);
 assert.throws(()=>validateReviewedSlips(snapshot([], {publishedAt:at(1000)}),NOW),/snapshot/);
 assert.throws(()=>validateReviewedSlips(snapshot([draft({reviewedAt:'2026-11-28T22:00:00Z'})]),NOW),/draft/);
 assert.throws(()=>validateReviewedSlips(snapshot([draft({legs:[prop({startsAt:'2026-11-29T06:00:00Z'}),second()]})]),NOW),/leg identity/);
});

const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
class Element{
 constructor(tag,document){this.tag=tag;this.ownerDocument=document;this.children=[];this.attributes={};this.listeners={};this.open=false;this._text='';}
 set textContent(value){this._text=String(value);this.replaceChildren();}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('\n');}
 append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
 replaceChildren(...children){this.children=[];this.append(...children);}
 setAttribute(key,value){this.attributes[key]=String(value);}
 getAttribute(key){return this.attributes[key]??null;}
 addEventListener(type,callback){(this.listeners[type]??=[]).push(callback);}
 removeEventListener(type,callback){this.listeners[type]=(this.listeners[type]??[]).filter(fn=>fn!==callback);}
 querySelectorAll(selector){return descendants(this).filter(node=>selector[0]==='['?Object.hasOwn(node.attributes,selector.slice(1,-1)):selector[0]==='.'?node.className?.split(' ').includes(selector.slice(1)):node.tag===selector);}
 querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
}
async function widget(initial,board=false){
 let time=NOW,response=initial,failed=false;const timers=[],requests=[],document={createElement:tag=>new Element(tag,document)},mount=new Element('section',document);
 if(board)mount.setAttribute('data-board-slips','');
 const controller=mountReviewedSlips({document,mount,now:()=>time,fetchImpl:async(url,options)=>{requests.push({url,options});if(failed)throw Error('Unavailable');return {ok:true,json:async()=>response};},setIntervalImpl:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearIntervalImpl:()=>{},setTimeoutImpl:()=>0,clearTimeoutImpl:()=>{}});
 await new Promise(resolve=>setImmediate(resolve));
 return {mount,requests,get text(){return mount.textContent;},get cards(){return mount.querySelectorAll('[data-reviewed-slip]');},tick(value){time=value;for(const timer of timers)if(timer.ms===1000)timer.fn();},async refresh(next=response,error=false){response=next;failed=error;await controller.refresh();}};
}

test('FanDuel NBA game and prop drafts render exact prices while retaining book guards',async()=>{
 const game={sport:'NBA',eventID:'lakers-memphis',startsAt:'2026-11-28T22:00:00Z',marketType:'spread',marketScope:'FULL_GAME',side:'AWAY',line:-4.5,book:'fanduel',odds:-110,quoteUpdatedAt:at(-60000),away:'Los Angeles Lakers',home:'Memphis Grizzlies',reviewNote:'Manual spread review.',journalId:'201'};
 const player=prop({eventID:'phoenix-utah',startsAt:'2026-11-29T01:00:00Z',playerID:'OSO_IGHODARO_1_NBA',playerName:'Oso Ighodaro',side:'UNDER',line:5.5,book:'fanduel',odds:-118,away:'Phoenix Suns',home:'Utah Jazz',explanationBinding:{contract:'sgo-event-roster-v1',eventID:'phoenix-utah',playerID:'OSO_IGHODARO_1_NBA',startsAt:'2026-11-29T01:00:00Z',teamId:'PHOENIX_SUNS_NBA',opponentTeamId:'UTAH_JAZZ_NBA',position:'F'},reviewNote:'Manual rebound review; confirm the starting role.',journalId:'202'});
 const slip=draft({id:'nba-game-prop',title:'NBA game and prop draft',book:'fanduel',legs:[game,player],note:'Separate-game manual review; confirm the entry-screen price.'});
 const feed=snapshot([slip]);
 assert.equal(validateReviewedSlips(feed,NOW).slips.length,1);
 const estimate=draftPriceEstimate(slip);
 assert.ok(Math.abs(estimate.decimal-3.5269645608628657)<1e-12);assert.equal(estimate.american,253);
 const view=await widget(feed);
 assert.equal(view.cards.length,1);assert.equal(view.mount.querySelector('.reviewed-slip-book').textContent,'FanDuel');
 assert.match(view.text,/Los Angeles Lakers -4\.5/);assert.match(view.text,/Oso Ighodaro · Under 5\.5 rebounds/);
 assert.match(view.text,/Recorded -110 · FanDuel/);assert.match(view.text,/Recorded -118 · FanDuel/);
 assert.match(view.text,/Recorded-price estimate: \+253 \(3\.53 decimal\)/);
 const mixed={...slip,legs:[game,{...player,book:'draftkings'}]};
 assert.throws(()=>validateReviewedSlips(snapshot([mixed]),NOW),/draft leg identity/);assert.equal(draftPriceEstimate(mixed),null);
 assert.throws(()=>validateReviewedSlips(snapshot([{...slip,book:'betmgm',legs:slip.legs.map(leg=>({...leg,book:'betmgm'}))}]),NOW),/Invalid published draft/);
 assert.throws(()=>validateReviewedSlips(snapshot([{...slip,platformType:'dfs'}]),NOW),/Invalid published draft/);
});

test('draft cards preserve exact selections, per-leg matchup evidence and DFS payout uncertainty',async()=>{
 const feed=snapshot([draft(),dfs()]),before=JSON.stringify(feed),view=await widget(feed);
 assert.equal(view.cards.length,2);assert.equal(view.mount.querySelectorAll('.matchup-evidence').length,4);
 assert.match(view.text,/Franz Wagner · Over 6\.5 rebounds/);assert.match(view.text,/Shai Gilgeous-Alexander · Over 31\.5 points/);
 assert.match(view.text,/Recorded-price estimate: \+267/);assert.match(view.text,/Payout: check PrizePicks entry screen/);
 assert.match(view.cards[1].textContent,/More 6\.5 rebounds/);assert.doesNotMatch(view.cards[1].textContent,/Recorded -|decimal|[0-9]+x payout/);
 assert.match(view.text,/Drafts, no entry placed/);assert.match(view.text,/shared with the PrizePicks alternative/);
 assert.doesNotMatch(view.text,/production approved|model probability|stake|wager amount/i);
 assert.equal(JSON.stringify(feed),before);assert.equal(view.requests[0].url,'/reviewed-slips.json');assert.equal(view.requests[0].options.cache,'no-store');
});

test('open drafts age visibly, stop at game start, and disappear after Chicago date rollover',async()=>{
 const view=await widget(snapshot());const details=view.mount.querySelector('[data-slip-details]');details.open=true;
 view.tick(NOW+240001);assert.match(view.text,/over 5 minutes old/);assert.equal(view.mount.querySelector('[data-slip-details]').open,true);
 view.tick(Date.parse('2026-11-28T22:00:00Z'));assert.equal(view.cards.length,0);assert.match(view.text,/No upcoming draft slips/);
 assert.equal(view.mount.querySelector('a').href,'/slip-archive.html');
 view.tick(Date.parse('2026-11-29T06:00:00Z'));assert.equal(view.cards.length,0);assert.match(view.text,/No published draft slips for today/);
});

test('failed refresh leaves saved drafts visibly unverified and malformed payload never replaces them',async()=>{
 const view=await widget(snapshot());await view.refresh(snapshot(),true);
 assert.equal(view.cards.length,1);assert.match(view.text,/Draft refresh failed/);assert.match(view.text,/Saved draft/);
 await view.refresh(snapshot([], {contract:'wrong'}));assert.equal(view.cards.length,1);assert.match(view.text,/Draft refresh failed/);
});

test('NBA and Parlays expose separate manual draft mounts without changing automatic parlay rendering',()=>{
 for(const path of ['sharp-service/nba.html','sharp-service/dashboard.html']){
  const source=readFileSync(new URL('../../'+path,import.meta.url),'utf8');assert.match(source,/id="reviewed-slips" data-reviewed-slips-mount/);assert.match(source,/src="\/reviewed-slips\.js"/);assert.match(source,/href="\/reviewed-slips\.css"/);
 }
 const dashboard=readFileSync(new URL('../../sharp-service/dashboard.html',import.meta.url),'utf8');
 assert.ok(dashboard.indexOf('id="plays"')<dashboard.indexOf('data-reviewed-slips-mount'));
 assert.match(dashboard,/id="parlayList"/);assert.match(dashboard,/parlayCorrelation\?\.recommended/);
});

test('active slip heading shows only upcoming drafts and distinguishes saved snapshots',async()=>{
 const view=await widget(snapshot(),true);
 assert.match(view.text,/Active slips · 1/);
 assert.match(view.text,/No entry placed/);
 assert.doesNotMatch(view.text,/Nov 30/);
 await view.refresh(undefined,true);
 assert.doesNotMatch(view.text,/Active slips/);
 assert.match(view.text,/Saved draft/);
 await view.refresh(snapshot());
 view.tick(Date.parse(prop().startsAt));
 assert.equal(view.cards.length,0);
 assert.match(view.text,/Active slips · 0/);
});
