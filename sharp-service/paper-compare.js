import {connect} from './admin-sync.js';
import {feed} from './admin-feed.js';
import {capture,quoteMetrics,grade,summarize} from './paper-compare-math.js';

const KEY='edge-lab-paper-compare-v1';
const form=document.querySelector('#capture');
const status=document.querySelector('#status');
const list=document.querySelector('#records');
const summary=document.querySelector('#summary');
const exportButton=document.querySelector('#export');
let rows=[];
function say(message,error=false){status.textContent=message;status.classList.toggle('warn',error);}
const save=connect('paper',()=>rows,next=>{rows=next;render();},KEY);
const localTime=value=>{
 const date=new Date(value);
 return new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
feed('paper',(r,side)=>{
 if(form.elements.core.value&&!confirm('Replace the current draft with this price?'))return;
 form.reset();
 const price=r[side];
 const values={mode:'alt',platform:r.book,event:r.event,core:r.subject+' · '+r.market+' · full game',
  side,standard:side==='over'?Math.ceil(r.line):Math.floor(r.line),start:localTime(r.startsAt),
  quoted:localTime(r.observedAt),base:(price>0?1+price/100:1-100/price).toFixed(5)};
 for(const [name,value] of Object.entries(values))form.elements[name].value=value;
 modes();form.scrollIntoView({block:'start'});
 say('Regular price loaded. Verify the easier line separately before saving.');
});
const elem=(tag,string,parent)=>{const x=document.createElement(tag);if(string)x.textContent=string;if(parent)parent.append(x);return x;};
const fmt=(v,d=2)=>Number(v).toLocaleString('en-US',{maximumFractionDigits:d});
const pct=v=>v===null?'Unavailable':fmt(v*100)+'%';
const multiple=v=>v===null?'Unavailable':fmt(v,4)+'×';
const signed=n=>n===0?'0':(n>0?'+':'−')+fmt(Math.abs(n),4);
const timestamp=v=>new Date(v).toLocaleString();
function modes(){
 const combo=form.elements.mode.value==='combo';
 for(const [id,hide] of [['alt-fields',combo],['combo-fields',!combo]]){
  const section=document.getElementById(id);section.hidden=hide;section.disabled=hide;
 }
 document.querySelector('#core-label').textContent=combo?'Exact core legs (events, periods, lines and sides)':'Exact player, stat and period';
}
form.elements.mode.addEventListener('change',modes);
function fillClock(){
 const now=new Date(), offset=now.getTimezoneOffset()*60_000;
 form.elements.quoted.value=new Date(now.getTime()-offset).toISOString().slice(0,16);
}
fillClock();modes();
form.addEventListener('submit',async e=>{
 e.preventDefault();
 try{
  const raw=Object.fromEntries(new FormData(form));
  const pair=capture({...raw,start:new Date(raw.start).getTime(),quoted:new Date(raw.quoted).getTime(),confirmed:raw.confirmed==='on'});
  const key=p=>JSON.stringify([p.mode,p.platform,p.event,p.core,p.start,p.side,p.standard,p.easier,p.addon].map(v=>typeof v==='string'?v.toLowerCase().replace(/\s+/g,' '):v));
  if(rows.some(p=>key(p)===key(pair)))throw Error('This exact comparison is already in your journal.');
  await save([...rows,{...pair,id:crypto.randomUUID()}]);
  const mode=raw.mode;form.reset();form.elements.mode.value=mode;
  fillClock();modes();
  say('Pregame comparison saved to the shared journal.');
 }catch(err){say(err.message,true);}
});
function field(parent,label,name,type){
 const wrap=elem('label',label,parent);
 const input=elem('input','',wrap);input.name=name;input.type=type;return input;
}
function resultForm(row,card){
 const block=elem('details','',card);elem('summary','Record final result',block);
 const f=elem('form','',block);
 const src=field(f,'Official result or settlement reference','source','text');src.required=true;src.maxLength=300;
 let special;
 if(row.mode==='alt'){
  const actual=field(f,'Final stat','actual','number');actual.min='0';actual.step='1';
  special=field(f,'Use documented adjusted payouts / DNP instead','special','checkbox');
 }
 const amounts=elem('div','',f);amounts.className='paper-grid';
 for(const [key,value,caption] of [['baseReturn',row.base,'Regular / core gross return per unit'],['variantReturn',row.variant,'Alternative gross return per unit']]){
  const box=field(amounts,caption,key,'number');box.min='0';box.step='any';box.disabled=value===null;
  if(value===null)box.placeholder='No pregame price';
 }
 amounts.hidden=row.mode==='alt';
 if(special)special.addEventListener('change',()=>{amounts.hidden=!special.checked;});
 const help=elem('p','Enter documented gross multiples: 0 for a loss, 1 for a documented refund, or the exact partial or full return. Use this after final settlement.',amounts);
 help.className='paper-wide';
 const button=elem('button','Save grade',f);button.type='submit';
 f.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
   const raw=Object.fromEntries(new FormData(f));
   const result=grade(row,{...raw,special:raw.special==='on'});
   await save(rows.map(p=>p.id===row.id?{...p,result}:p));
   say('Paper grade saved.');
  }catch(err){say(err.message,true);}
 });
}
function render(){
 list.replaceChildren();summary.replaceChildren();exportButton.disabled=!rows.length;
 if(!rows.length){elem('p','No paper comparisons yet.',summary);return;}
 for(const [mode,title] of [['alt','Easier lines'],['combo','Core + add-on']]){
  const items=rows.filter(p=>p.mode===mode);if(!items.length)continue;
  const s=summarize(items);
  elem('h3',title,summary);
  elem('p',s.matched+'/'+s.observations+' had both quotes · '+s.graded+' graded with both prices'
    +(mode==='alt'?' · '+s.rescued+' regular misses turned into hits (includes missing quotes)':'')
    +(s.delta===null?'':' · '+signed(s.delta)+' average paper units vs. the base'),summary);
  if(s.binary.pairs)elem('p','Full hits on paired win/loss grades: '+s.binary.baseWins+'/'+s.binary.pairs+' regular/core vs. '+s.binary.variantWins+'/'+s.binary.pairs+' alternative.',summary);
  if(s.graded)elem('p','Net paper return at one unit per entry: '+signed(s.baseNet)+' regular/core vs. '+signed(s.variantNet)+' alternative'+(s.adjusted?' · '+s.adjusted+' adjusted pair(s) included in net return only.':'.'),summary);
 }
 for(const row of [...rows].reverse()){
  const card=elem('article','',list);card.className='paper-card';
  elem('h3',row.event,card);
  elem('p',row.platform+' · Prices checked '+timestamp(row.quoted)+' · Saved '+timestamp(row.captured),card);
  const core=elem('p',row.core,card);core.className='keep-lines';
  if(row.mode==='alt'){
   const op=row.side==='over'?'at least ':'at most ';
   elem('p','Regular: '+op+row.standard+' · Easier: '+op+row.easier,card);
  }else{
   elem('p','Add-on: '+row.addon,card);
   if(row.sameGame!=='no'){
    const mainRisk=elem('p',row.sameGame==='yes'?'Main risk: same-game legs can be related.':'Main risk: shared-game exposure not checked.',card);mainRisk.className='warn';
   }
  }
  const m=quoteMetrics(row);
  elem('p','Regular / core payout: '+multiple(row.base)+' · Alternative: '+multiple(row.variant),card);
  elem('p','Full-hit break-even (full payout or zero): '+pct(m.baseBreakEven)+' vs. '+pct(m.variantBreakEven)+'. Not a forecast.',card);
  if(row.estimates){
   elem('p','Your paper estimates: '+pct(row.estimates.base)+' regular/core vs. '+pct(row.estimates.variant)+' alternative.',card);
   elem('p','Estimated net per unit (full payout or zero): '+(m.baseExpectedNet===null?'Unavailable':signed(m.baseExpectedNet))+' vs. '+(m.variantExpectedNet===null?'Unavailable':signed(m.variantExpectedNet))+'.',card);
   if(m.estimatedConditional!==null)elem('p','Your estimated add-on hit chance when the core hits: '+pct(m.estimatedConditional)+'.',card);
  }
  if(m.requiredConditional!==null)elem('p',m.requiredConditional>=1
    ?'At these prices the extra leg cannot improve full-pay-or-zero expected return.'
    :'The add-on must hit more than '+pct(m.requiredConditional)+' of the times the core hits to improve full-pay-or-zero expected return.',card);
  if(row.result){
   const g=row.result;
   if(Number.isFinite(g.actual))elem('p','Final '+g.actual+' · Margins: '+signed(g.baseMargin)+' regular / '+signed(g.variantMargin)+' easier'+(g.rescued?' · Easier line turned the miss into a hit.':'.'),card);
   elem('p','Gross paper return: '+multiple(g.baseReturn)+' vs. '+multiple(g.variantReturn),card);
   elem('p','Result evidence: '+g.source,card);
  }else resultForm(row,card);
 }
}
exportButton.addEventListener('click',()=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify({schema:KEY,rows},null,2)],{type:'application/json'}));
 const link=elem('a');link.href=url;link.download='edge-lab-paper-comparisons.json';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
});
render();

