import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=name=>readFileSync(new URL('../../sharp-service/'+name,import.meta.url),'utf8');
test('Nov 30 archive shows eight distinct prop matches and five separate spreads',()=>{
 const page=html('alt-watchlist-2026-11-30.html');
 const props=[...page.matchAll(/data-watch-kind="prop" data-matchup="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(props).size,8);
 assert.equal([...page.matchAll(/data-watch-kind="spread"/g)].length,5);
 assert.equal([...page.matchAll(/<strong>Main risk:<\/strong>/g)].length,13);
 assert.match(page,/Not cleared to bet/);
 assert.match(page,/2\.34%/);
 assert.match(page,/16\.53%/);
 assert.doesNotMatch(page,/PRIVATE|Approved BUY/);
});
test('watchlist is reachable from Research and the mainstream draft panel',()=>{
 assert.match(html('research.html'),/href="\/alt-watchlist-2026-11-30\.html"/);
 assert.match(html('reviewed-slips.js'),/['"]\/alt-watchlist-2026-11-30\.html['"]/);
});
