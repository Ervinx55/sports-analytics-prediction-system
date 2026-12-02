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
test('the November watchlist remains reachable as a dated draft reference',()=>{
 assert.match(html('reviewed-slips.js'),/['"]\/alt-watchlist-2026-11-30\.html['"]/);
});
test('Research only shows the existing slate for the current Chicago date',async()=>{
 const page=html('research.html');
 assert.doesNotMatch(page,/Nov 30 Watchlist|href="\/alt-watchlist-2026-11-30\.html"/);
 assert.match(page,/id="daily-chat-slate"[^>]*hidden/);
 const script=[...page.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].find(m=>m[1].includes('refreshSlateShortcut'))[1];
 let instant='2026-12-03T05:59:59Z',available=true,mime='text/html';
 class Clock extends Date{constructor(){super(instant);}}
 const link={href:'',removeAttribute(){this.href='';}};
 const shortcut={hidden:true,firstElementChild:link};
 const seen=[];
 const refresh=new Function('document','Date','fetch','AbortSignal',
  script.split('\nrefreshSlateShortcut();')[0]+'\nreturn refreshSlateShortcut;'
 )({getElementById:()=>shortcut},Clock,async(path,options)=>{
  seen.push([path,options.method]);return {ok:available,headers:{get:()=>mime}};
 },{timeout:()=>null});
 await refresh();
 assert.equal(shortcut.hidden,false);
 assert.equal(link.href,'/chat-slate-2026-12-02.html');
 await refresh();
 assert.deepEqual(seen,[['/chat-slate-2026-12-02.html','HEAD']]);
 instant='2026-12-03T06:00:00Z'; available=false;
 await refresh();
 assert.equal(shortcut.hidden,true);
 assert.equal(link.href,'');
 assert.equal(seen.at(-1)[0],'/chat-slate-2026-12-03.html');
 available=true; mime='application/json';
 await refresh();
 assert.equal(shortcut.hidden,true);
 mime='text/html';
 await refresh();
 assert.equal(shortcut.hidden,false);
 assert.equal(link.href,'/chat-slate-2026-12-03.html');
});
