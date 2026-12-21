// Only explicit period identifiers can override missing provider odd IDs.
const aliases=new Map([['game','game'],['full_game','game'],['full game','game'],['reg','reg'],['regulation','reg'],['first_half','1h'],['1h','1h']]);
export function providerPeriod(...fields){
 const evidence=fields.filter(x=>x!=null&&x!=='').map(x=>aliases.get(String(x).trim().toLowerCase()));
 if(!evidence.length)return null;
 return evidence[0]&&evidence.every(p=>p===evidence[0])?evidence[0]:'unverified';
}
