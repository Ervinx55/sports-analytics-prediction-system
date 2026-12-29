// The Board preview and diagnostics read the same forecast. Each consumer
// may leave independently, so only the shared deadline cancels the network read.
const requests=new WeakMap();
export function nflForecastRequest(read=fetch){
 let pending=requests.get(read);
 if(!pending){
  pending=read('/api/nflmodel',{cache:'no-store',signal:AbortSignal.timeout(60000)})
   .then(async response=>({response,data:await response.json()}))
   .finally(()=>{requests.delete(read);});
  requests.set(read,pending);
 }
 return pending;
}
