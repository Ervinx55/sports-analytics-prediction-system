// Keep source-provided alternate prices and timestamps separate from main lines.
// SGO schema: Event.odds[oddID].byBookmaker[book].altLines[].
// https://sportsgameodds.com/docs/endpoints/streamEvents
const shapes={moneyline:{bet:'ml',sides:['home','away']},spread:{bet:'sp',sides:['home','away'],field:'spread'},total:{bet:'ou',sides:['over','under'],field:'overUnder'},threeWay:{bet:'ml3way',sides:['home','away','draw']}};
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v)?Number(v):null;
export function scopedResearchGameMarkets(event,scope,defaultMarkets={}){
 const markets={},diagnostics={alternateRowsTruncated:0};
 for(const marketType of scope.markets){
  const shape=shapes[marketType];if(!shape)continue;
  const market={};
  for(const side of shape.sides){
   const entity=side==='draw'||marketType==='total'?'all':side;
   const oddID=scope.period==='1h'?`points-${entity}-1h-${shape.bet}-${side}`:defaultMarkets[marketType]?.[side]?.oddID;
   const raw=event.odds?.[oddID];
   if(!oddID||!raw||raw.oddID!==oddID||['started','ended','cancelled','canceled'].some(k=>raw[k]===true))continue;
   const period=oddID.split('-')[2];
   if(['statID','statEntityID','periodID','betTypeID','sideID'].some(k=>raw[k]!==undefined&&raw[k]!==({statID:'points',statEntityID:entity,periodID:period,betTypeID:shape.bet,sideID:side})[k]))continue;
   const books={};
   for(const [book,q] of Object.entries(raw.byBookmaker??{})){
    if(!q||typeof q!=='object'||Array.isArray(q))continue;
    const normalize=(price,lineType)=>({odds:number(price.odds),line:shape.field?number(price[shape.field]):null,available:price.available===true,updatedAt:price.lastUpdatedAt??null,period,lineType});
    books[book]=normalize(q,'MAIN');
    if(scope.includeAltLines&&shape.field&&Array.isArray(q.altLines)){
     if(q.altLines.length>40)diagnostics.alternateRowsTruncated+=q.altLines.length-40;
     books[book].altLines=q.altLines.slice(0,40).filter(alt=>alt&&typeof alt==='object'&&!Array.isArray(alt)&&number(alt[shape.field])!==null&&['periodID','statID','statEntityID','betTypeID','sideID','oddID'].every(k=>alt[k]===undefined||alt[k]===({periodID:period,statID:'points',statEntityID:entity,betTypeID:shape.bet,sideID:side,oddID})[k])).map(alt=>normalize(alt,'ALTERNATE'));
    }
   }
   market[side]={oddID,side,books};
  }
  if(Object.keys(market).length)markets[marketType]=market;
 }
 return {markets,diagnostics};
}
