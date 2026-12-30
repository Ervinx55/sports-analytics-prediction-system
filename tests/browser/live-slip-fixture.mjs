import assert from 'node:assert/strict';

// The slip widget polls independently of dashboard navigation. Only serve
// known score requests so unexpected routes and mixed queries still fail.
export function liveSlipFixture({pathname,searchParams:q}){
 const day=q.get('day');
 if(!['27','28','29'].includes(day)||q.get('live')!=='1')return null;
 const dashboard=pathname==='/api/dashboard'&&q.get('slipfinals')==='1'&&q.size===3;
 const direct=pathname==='/api/slipfinals'&&q.size===2;
 if(!dashboard&&!direct)return null;
 return {slip:'kalshi-202612'+day,checked:Date.now(),partial:true,
  events:{'AWAY at HOME':{state:'pre',clock:'Scheduled',start:'2026-12-'+day+'T23:00:00Z',players:{}}}};
}

// Reproduce the original live poll even after the dated widget stops polling.
export async function checkLiveSlipRoute(page){
 const live=await page.evaluate(async()=>{
  const response=await fetch('/api/dashboard?slipfinals=1&live=1&day=29');
  if(!response.ok)throw Error('Unexpected live score status '+response.status);
  return response.json();
 });
 assert.equal(live.slip,'kalshi-20261229');
 assert.ok(Number.isFinite(live.checked)&&Object.keys(live.events).length);
}
