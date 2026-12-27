// A single current offer establishes break-even only. Never write that value
// into marketProbability, rankings, or a no-vig comparison.
export function offeredPrice(row){
 if(row.kind==='games'||row.provider!=='SharpAPI'||row.platformType!=='sportsbook'||
    row.period!=='game'||!['MAIN','ALTERNATE'].includes(row.lineType)||
    row.lineType==='ALTERNATE'&&(row.priceQuote?.lineType!=='ALTERNATE'||row.priceQuote?.line!==row.line||row.priceQuote?.odds!==row.odds)||row.available!==true||row.quoteConflict||
    row.freshness!=='CURRENT'||row.market!=null||row.oppositeQuote!=null||
    row.priceCheck?.status!=='NOT_COMPARABLE'||!Number.isFinite(row.line)||row.line<0||
    row.line%1!==.5||!Number.isSafeInteger(row.odds)||Math.abs(row.odds)<100)return null;
 return row.odds>0?100/(100+row.odds):-row.odds/(100-row.odds);
}
export function hasComparison(row){
 return row.available!==false&&!row.quoteConflict&&row.freshness==='CURRENT'&&
  (Number.isFinite(row.nflForecast?.conditional)||Number.isFinite(row.model)&&
   (Number.isFinite(row.market)||offeredPrice(row)!==null));
}
