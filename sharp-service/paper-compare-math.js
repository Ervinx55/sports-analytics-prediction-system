// Local paper comparisons. No provider calls, bet placement, or generated predictions.
const fail=(condition,message)=>{if(!condition)throw new Error(message);};
const number=v=>typeof v==='number'||(typeof v==='string'&&v.trim()!=='')?Number(v):NaN;
const integer=v=>Number.isSafeInteger(number(v))&&number(v)>=0&&number(v)<=100000;
const label=(v,max=300)=>typeof v==='string'?v.trim().slice(0,max):'';

export function capture(raw,now=Date.now()){
 const {mode,start,quoted}=raw;
 fail(mode==='alt'||mode==='combo','Choose a comparison type.');
 fail(Number.isFinite(start)&&start>now,'Save before the first event starts.');
 fail(Number.isFinite(quoted)&&quoted<=now&&now-quoted<=30*60*1000,
  'Enter a quote-check time within the last 30 minutes.');
 fail(raw.confirmed===true,'Confirm the exact prices or leave unavailable prices blank.');
 const platform=label(raw.platform,60),event=label(raw.event,160),core=label(raw.core,2500),addon=label(raw.addon);
 fail(platform&&event&&core,'Enter the platform, event and exact market or core legs.');
 const quote=v=>{
  if(v===null||v===undefined||v==='')return null;
  const n=number(v);
  fail(Number.isFinite(n)&&n>1&&n<=100000,'A full payout multiple must exceed 1 and include the original cost.');
  return n;
 };
 const base=quote(raw.base),variant=quote(raw.variant);
 const entered=v=>v!==null&&v!==undefined&&v!=='';
 const hasEstimates=entered(raw.baseChancePct)||entered(raw.variantChancePct);
 let estimates;
 if(hasEstimates){
  fail(entered(raw.baseChancePct)&&entered(raw.variantChancePct),'Enter both paper chances or leave both blank.');
  const chances=[raw.baseChancePct,raw.variantChancePct].map(number);
  fail(chances.every(n=>Number.isFinite(n)&&n>=0&&n<=100),'Paper chances must be percentages between 0 and 100.');
  fail(mode==='combo'?chances[1]<=chances[0]:chances[1]>=chances[0],mode==='combo'
   ?'The chance of the core plus an extra leg cannot exceed the core alone.'
   :'An easier line cannot have a lower hit chance than the regular line.');
  estimates={base:chances[0]/100,variant:chances[1]/100};
 }
 const p={mode,platform,event,core,base,variant,start,quoted,captured:now,...(estimates?{estimates}:{})};
 if(mode==='combo'){
  fail(addon&&['yes','no','unknown'].includes(raw.sameGame),'Enter the exact add-on and select the shared-game status.');
  return {...p,addon,sameGame:raw.sameGame};
 }
 const {side,standard,easier}=raw;
 fail(['over','under'].includes(side)&&integer(standard)&&integer(easier)&&
  (side==='over'?number(easier)<number(standard):number(easier)>number(standard)),
 'Both count thresholds must be whole numbers and the alternate must be easier.');
 return {...p,side,standard:number(standard),easier:number(easier)};
}

export function quoteMetrics(p){
 const expected=(chance,quote)=>Number.isFinite(chance)&&Number.isFinite(quote)?chance*quote-1:null;
 const a=p.estimates?.base,b=p.estimates?.variant;
 return {baseExpectedNet:expected(a,p.base),variantExpectedNet:expected(b,p.variant),
  estimatedConditional:p.mode==='combo'&&a>0&&Number.isFinite(b)?b/a:null,
  baseBreakEven:p.base===null?null:1/p.base,variantBreakEven:p.variant===null?null:1/p.variant,
  requiredConditional:p.mode==='combo'&&p.base!==null&&p.variant!==null?p.base/p.variant:null};
}

export function grade(p,raw,now=Date.now()){
 fail(now>p.start&&!p.result,'Record the official final or settlement after the event starts, once per comparison.');
 const source=label(raw.source);
 fail(source,'Enter the official result or settlement evidence.');
 if(p.mode==='alt'&&!raw.special){
  fail(integer(raw.actual),'Enter a whole-number final stat, or select special settlement.');
  const actual=number(raw.actual);
  const margin=line=>p.side==='over'?actual-line:line-actual;
  const baseMargin=margin(p.standard),variantMargin=margin(p.easier);
  const payout=(m,quote)=>quote===null?null:m>=0?quote:0;
  return {source,at:now,actual,baseMargin,variantMargin,rescued:baseMargin<0&&variantMargin>=0,
   baseReturn:payout(baseMargin,p.base),variantReturn:payout(variantMargin,p.variant)};
 }
 const pay=(v,quote)=>{
  if(quote===null)return null;
  const n=number(v);
  fail(Number.isFinite(n)&&n>=0&&n<=quote,'Enter the documented gross return, from zero up to the quoted full payout.');
  return n;
 };
 const baseReturn=pay(raw.baseReturn,p.base),variantReturn=pay(raw.variantReturn,p.variant);
 if(p.mode==='combo'&&baseReturn===0&&variantReturn>0)throw Error('Verify settlement: a nested add-on cannot pay if the exact core settles at zero unless an adjustment changes the rules.');
 return {source,at:now,baseReturn,variantReturn,rescued:false,...(raw.special?{adjusted:true}:{})};
}

export function summarize(records){
 const matched=records.filter(p=>p.base!==null&&p.variant!==null);
 const graded=matched.filter(p=>Number.isFinite(p.result?.baseReturn)&&Number.isFinite(p.result?.variantReturn));
 const isBinary=(gross,quote)=>gross===0||gross===quote;
 const clean=graded.filter(p=>!p.result.adjusted&&isBinary(p.result.baseReturn,p.base)&&isBinary(p.result.variantReturn,p.variant));
 const net=key=>graded.length?graded.reduce((total,p)=>total+p.result[key]-1,0):null;
 return {observations:records.length,matched:matched.length,graded:graded.length,
  binary:{pairs:clean.length,baseWins:clean.filter(p=>p.result.baseReturn===p.base).length,variantWins:clean.filter(p=>p.result.variantReturn===p.variant).length},
  adjusted:graded.length-clean.length,baseNet:net('baseReturn'),variantNet:net('variantReturn'),
  rescued:records.filter(p=>p.result?.rescued).length,
  delta:graded.length?graded.reduce((total,p)=>total+p.result.variantReturn-p.result.baseReturn,0)/graded.length:null};
}
