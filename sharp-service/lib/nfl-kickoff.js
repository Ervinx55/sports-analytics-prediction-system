// nflverse game times are Eastern, including before the November DST change.
export function kickoff(game){
  const wall=Date.parse(game.gameday+'T'+game.gametime+'Z');
  if(!Number.isFinite(wall))return null;
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hourCycle:'h23',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  for(const offset of [4,5]){
    const dt=new Date(wall+offset*3600000);
    const p=Object.fromEntries(fmt.formatToParts(dt).map(x=>[x.type,x.value]));
    if(p.year+'-'+p.month+'-'+p.day===game.gameday&&p.hour+':'+p.minute===game.gametime)return dt.toISOString();
  }
  return null;
}

export const checkpoints=[90,60,30,15];
export function dueCheckpoint(start,now){
  const minutes=(Date.parse(start)-now)/60000;
  return checkpoints.find(n=>minutes<=n && minutes>n-10)??null;
}
