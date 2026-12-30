import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../../sharp-service/nfl-scoring-preview.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
test('empty live odds leave the independent history visible until scored cards arrive',async()=>{
 let scored=false,changed;
 const element=()=>({value:'',hidden:true,append(){this.childElementCount=1;},addEventListener(){},insertAdjacentHTML(){},replaceChildren(){}});
 const panel=element(),kind={...element(),value:'teams'};
 const nodes={'scoring-preview':panel,kind,game:element(),search:element(),cards:{querySelector:()=>scored?{}:null}};
 const context={purpose:'EXPLANATION_ONLY',home:{teamId:'CIN'},away:{teamId:'BAL'}};
 const result={games:[{startsAt:new Date(Date.now()+3600000).toISOString(),context}]};
 await vm.runInNewContext(script,{document:{getElementById:id=>nodes[id],createElement:element},
   teamScoringHtml:()=>'',getTeamIdentity:(_,name)=>({name}),AbortSignal,
   fetch:async()=>({ok:true,json:async()=>result}),MutationObserver:class{constructor(cb){changed=cb;}observe(){}}});
 assert.equal(panel.hidden,false);
 changed();assert.equal(panel.hidden,false);
 scored=true;changed();assert.equal(panel.hidden,true);
 scored=false;changed();assert.equal(panel.hidden,false);
 kind.value='props';changed();assert.equal(panel.hidden,true);
});
