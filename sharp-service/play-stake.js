// Display-only. Never store an amount in a pick, slip or prediction.
const key='edge-lab.flat-unit.usd.v1';
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
export function parseCents(value){
 const raw=String(value??'').trim();
 if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw))return null;
 return Math.round(Number(raw)*100);
}
export function stakeLabel(cents){
 return cents===null?'1 unit':cents===0?'$0.00':usd.format(cents/100)+' · 1 unit';
}
let unit=null;
try{unit=parseCents(sessionStorage.getItem(key));}catch{}
const cards=new Set();
function refresh(){for(const card of cards)card.paint();}

function configure(){
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Set your unit');
 dialog.style.cssText='box-sizing:border-box;width:min(360px,92vw);padding:20px;border-radius:16px;background:#172127;color:#f4faf9;border:1px solid #47635f';
 dialog.innerHTML='<form style="display:grid;gap:12px">'+
  '<strong>Set your unit</strong><span>One flat amount per BUY across this tab. It does not measure confidence or limit your total spending.</span>'+
  '<label>Amount per play (USD)<input required inputmode="decimal" placeholder="0.00" style="display:block;box-sizing:border-box;width:100%;padding:12px;margin-top:6px;font-size:16px"></label>'+
  '<span>Enter 0 to skip all plays. Check the line and price before using a recorded review.</span>'+
  '<div style="display:flex;gap:12px"><button type="submit" style="min-height:44px;flex:1">Save</button><button type="button" style="min-height:44px;flex:1">Cancel</button></div></form>';
 const input=dialog.querySelector('input');
 if(unit!==null)input.value=(unit/100).toFixed(2);
 input.oninput=()=>input.setCustomValidity('');
 dialog.querySelector('button[type=button]').onclick=()=>dialog.close();
 dialog.querySelector('form').onsubmit=event=>{
  event.preventDefault();
  const amount=parseCents(input.value);
  if(amount===null){
   input.setCustomValidity('Use dollars and up to two decimal places, such as 5.00.');
   input.reportValidity();
   return;
  }
  unit=amount;
  try{sessionStorage.setItem(key,(unit/100).toFixed(2));}catch{}
  refresh();
  dialog.close();
 };
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);
 dialog.showModal();
 input.select();
}

if(globalThis.customElements&&!customElements.get('play-stake')){
 class PlayStake extends HTMLElement{
  connectedCallback(){
   cards.add(this);
   this.paint();
  }
  disconnectedCallback(){cards.delete(this);clearTimeout(this.timer);}
  paint(){
   clearTimeout(this.timer);
   const start=Date.parse(this.getAttribute('start'));
   const expires=Number(this.getAttribute('expires'));
   const remaining=Math.min(start,expires)-Date.now();
   this.replaceChildren();
   this.style.display='none';
   if(!(remaining>0))return;
   this.timer=setTimeout(()=>this.paint(),Math.min(remaining,2147483647));
   this.style.cssText='display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;padding:8px 12px;margin:8px 0;background:#142c2c;border-radius:10px;color:#a8eadb;font-size:15px;line-height:1.4';
   const label=document.createElement('strong');
   label.textContent='Suggested stake · '+stakeLabel(unit);
   const edit=document.createElement('button');
   edit.type='button';
   edit.style.cssText='color:#e5fffa;background:#224543;border:1px solid #517974;border-radius:9px;min-height:44px;padding:8px 12px;font-size:14px';
   edit.textContent=unit===null?'Set unit $':'Edit unit';
   edit.onclick=configure;
   this.append(label,edit);
  }
 }
 customElements.define('play-stake',PlayStake);
}
