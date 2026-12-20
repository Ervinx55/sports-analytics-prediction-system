const finished=new Set(['WIN','LOSS','PUSH']);
export function selectRows(data,phase,strategy,period){
 const cutoff=period?Date.parse(data.asOf)-period*86400000:-Infinity;
 return data.rows.filter(r=>r.phase===phase&&r.strategy===strategy&&Date.parse(r.tip)>=cutoff)
  .sort((a,b)=>Date.parse(b.tip)-Date.parse(a.tip)||a.id.localeCompare(b.id));
}
export function summarize(rows){
 const count=grade=>rows.filter(r=>r.grade===grade).length;
 const settled=rows.filter(r=>finished.has(r.grade)&&Number.isFinite(r.units))
  .sort((a,b)=>Date.parse(a.settled)-Date.parse(b.settled)||a.id.localeCompare(b.id));
 let total=0;
 const running=settled.map(r=>({at:r.settled,value:total+=r.units}));
 const closes=rows.filter(r=>r.grade!=='VOID'&&Number.isFinite(r.clv));
 return {wins:count('WIN'),losses:count('LOSS'),pushes:count('PUSH'),voids:count('VOID'),pending:count('PENDING'),
  settled:settled.length,units:settled.length?total:null,roi:settled.length?total*100/settled.length:null,
  running,closes:closes.length,clv:closes.length?closes.reduce((n,r)=>n+r.clv,0)/closes.length:null};
}

// A price refresh or a second book does not create another statistical outcome.
// Preserve a change of decision or line. Keep every issue in the detailed ledger.
export function distinctCalls(rows){
 const calls=new Map();
 for(const r of rows){
  const key=JSON.stringify([r.tip,r.player||r.game,r.market,r.side,r.line,r.decision]);
  const old=calls.get(key);
  if(!old||Date.parse(r.at)<Date.parse(old.at))calls.set(key,r);
 }
 return [...calls.values()];
}
