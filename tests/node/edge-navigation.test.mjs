import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../../sharp-service/'+file, import.meta.url),'utf8');
for (const [sport, file, home] of [
  ['NFL','nfl.html','/nfl.html'],
  ['NBA','nba.html','/nba.html'],
  ['MLB','dashboard.html','/dashboard']
]) {
  test(sport+' board tabs stay in the right league and preserve sport on the Slips page',()=>{
    const html=read(file);
    const nav=html.match(/<nav class="edge-view-nav"[^>]*>(.*?)<\/nav>/s)[1];
    const links=[...nav.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)];
    assert.deepEqual(links.map(([,href,label])=>[label,href.replaceAll('&amp;','&')]),[
      ['Board',home],
      ['Games','/research.html?kind=games&sport='+sport],
      ['Props',sport==='MLB'?'/dashboard#props':'/research.html?kind=props&sport='+sport],
      ['Slips','/slips.html?sport='+sport]
    ]);
  });
}

test('research restores shared scope and falls back to games within the selected sport',async()=>{
  const {RESEARCH_PROP_MARKETS,researchScopeQuery}=await import('../../sharp-service/research-scope.js');
  const js=read('research.js');
  const restore=new Function('location','RESEARCH_PROP_MARKETS','researchScopeQuery','configureScopeControls','$','changeView',
    js.slice(js.indexOf('function restoreBoard()'),js.indexOf("window.addEventListener('popstate'"))+'return restoreBoard();');
  const controls={};
  let selection;
  const open=search=>restore({search},RESEARCH_PROP_MARKETS,researchScopeQuery,()=>{},id=>controls[id]??={},(...args)=>selection=args);
  open('?sport=NFL&kind=props&period=1h&markets=passing_yards&includeAltLines=true');
  assert.deepEqual(selection,['NFL','props',false]);
  assert.equal(controls['scope-period'].value,'1h');
  assert.equal(controls['scope-market'].value,'passing_yards');
  assert.equal(controls['scope-lines'].value,'all');
  open('?sport=NHL&kind=props&markets=passing_yards');
  assert.deepEqual(selection,['NHL','games',false]);
  assert.equal(controls['scope-market'].value,'');
  assert.equal(controls['scope-lines'].value,'main');
  assert.equal(controls['scope-period'].value,'game');
});
