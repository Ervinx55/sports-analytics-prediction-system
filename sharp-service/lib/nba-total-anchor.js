// Frozen exploratory weight, never fit against the evaluation scores.
export function totalAnchor(row,quote,asOf){
 const time=Date.parse(quote?.observedAt), now=Date.parse(asOf), tip=Date.parse(row.startsAt);
 if(!Number.isFinite(row.projectedTotal)||!row.eventId||quote?.eventId!==row.eventId||
    Date.parse(quote.startsAt)!==tip||quote.book!=='draftkings'||quote.state!=='pre'||
    !(time<=now&&now-time<=600000&&tip-time>=300000&&tip-time<=1800000&&now<tip))return null;
 const {over,under}=quote;
 if(!/^o\d{3}(?:\.5|\.0)?$/i.test(over?.line)||!/^u\d{3}(?:\.5|\.0)?$/i.test(under?.line))return null;
 const line=Number(over.line.slice(1));
 if(line<130||line>350||Number(under.line.slice(1))!==line)return null;
 const prices=[Number(over.odds),Number(under.odds)];
 if(prices.some(p=>!Number.isInteger(p)||Math.abs(p)<100||Math.abs(p)>200))return null;
 const hold=prices.reduce((s,p)=>s+(p>0?100/(100+p):p/(p-100)),0)-1;
 if(hold<0||hold>.12)return null;
 return {version:'nba-total-dk85-v1',projectedTotal:line+.15*(row.projectedTotal-line),
  baseline:row.projectedTotal,line,over:prices[0],under:prices[1],observedAt:quote.observedAt,
  book:quote.book,productionEligible:false,decision:'SHADOW'};
}

export function totalQuotes(payload,observedAt){
 const quotes=new Map();
 for(const e of payload.events||[]){
  const odds=e.competitions?.[0]?.odds?.filter(o=>String(o.provider?.id)==='100')||[];
  const id=String(e.id);
  const total=odds[0]?.total;
  if(quotes.has(id)||odds.length!==1){quotes.set(id,null);continue;}
  quotes.set(id,{eventId:id,startsAt:e.date,state:e.status?.type?.state,book:'draftkings',observedAt,
   over:total?.over?.close,under:total?.under?.close});
 }
 return quotes;
}
