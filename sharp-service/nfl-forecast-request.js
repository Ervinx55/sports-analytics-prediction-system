// The Board preview and diagnostics read the same forecast. Each consumer
// may leave independently, so only the shared deadline cancels the network read.
let pending;
export function nflForecastRequest(){
 if(!pending){
  pending=fetch('/api/nflmodel',{cache:'no-store',signal:AbortSignal.timeout(60000)})
   .then(async response=>({response,data:await response.json()}))
   .finally(()=>{pending=null;});
 }
 return pending;
}
