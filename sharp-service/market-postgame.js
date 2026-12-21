import {gradeLeg,validateSlipReviews} from './slip-postgame.js';

const labels={
 points:'Points',
 rebounds:'Rebounds',
 assists:'Assists',
 threes:'3-pointers',
 points_assists:'Points + assists',
 points_rebounds:'Points + rebounds',
 rebounds_assists:'Rebounds + assists',
 points_rebounds_assists:'Points + rebounds + assists',
 pra:'PRA',
 rushing_yards:'Rushing yards',
 receiving_yards:'Receiving yards',
 passing_yards:'Passing yards',
 receptions:'Receptions',
 passing_attempts:'Passing attempts',
 rushing_attempts:'Rushing attempts',
 first_quarter_rebounds:'1Q rebounds',
 goals:'Goals',
 passing_touchdowns:'Passing touchdowns',
 kicking_points:'Kicking points',
 steals:'Steals',
 blocks:'Blocks',
 nhl_points:'NHL points',
 sacks:'Sacks',
 double_doubles:'Double-doubles',
 first_quarter_receiving_yards:'1Q receiving yards',
 first_quarter_receptions:'1Q receptions',
 first_quarter_passing_touchdowns:'1Q passing TDs',
 first_half_rush_receiving_tds:'1H rush/receiving TDs',
 player_touchdowns:'Player touchdowns'
};
const teamMarkets=new Set(['moneyline','spread','total']);

export function summarizeMarketGrades(drafts){
 const byMarket=new Map();
 for(const draft of drafts??[]){
  if(!draft||draft.supersededBy||draft.conditionalLine)continue;
  for(const leg of draft.legs??[]){
   if(!leg||teamMarkets.has(leg.market))continue;
   const row=byMarket.get(leg.market)??{
    market:leg.market,label:labels[leg.market]??leg.market,
    wins:0,losses:0,pushes:0,pending:0,dnp:0,rebootReview:0
   };
   const grade=gradeLeg(leg);
   if(grade==='WIN')row.wins++;
   else if(grade==='LOSS')row.losses++;
   else if(grade==='PUSH')row.pushes++;
   else if(grade==='DNP')row.dnp++;
   else if(grade==='REBOOT REVIEW')row.rebootReview++;
   else row.pending++;
   byMarket.set(leg.market,row);
  }
 }
 return [...byMarket.values()].sort((a,b)=>a.label.localeCompare(b.label)).map(row=>({
  ...row,
  graded:row.wins+row.losses,
  hitRate:row.wins+row.losses?row.wins/(row.wins+row.losses):null
 }));
}

export async function mountMarketPostgame({document:doc=globalThis.document,mount,fetchImpl=globalThis.fetch}={}){
 if(!mount)return;
 const add=(parent,tag,value,className)=>{
  const node=doc.createElement(tag);
  if(value!==undefined&&value!==null)node.textContent=value;
  if(className)node.className=className;
  parent.append(node);
  return node;
 };
 mount.className='reviewed-slips-board market-postgame-board';
 add(mount,'h2','Player prop accuracy by market','reviewed-slips-head');
 add(mount,'p','Hits and misses are graded separately for each market. Hit rate excludes pushes, DNPs and pending results. Repeated legs across slips are not independent bets.','reviewed-slips-caption');
 const status=add(mount,'p','Loading market grades…','reviewed-slips-status');
 status.setAttribute('role','status');
 try{
  const response=await fetchImpl('/slip-postgame.json',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Unavailable');
  const data=validateSlipReviews(await response.json());
  const rows=summarizeMarketGrades(data.drafts);
  if(!rows.length){status.textContent='No graded player props are available yet.';return;}
  status.textContent='Market-level record across eligible archived paper drafts.';
  const list=add(mount,'ul',null,'reviewed-slips-list');
  for(const row of rows){
   const item=add(list,'li',null,'reviewed-slip-card');
   add(item,'h3',row.label,'reviewed-slip-heading');
   const rate=row.hitRate===null?'No settled results':`${(row.hitRate*100).toFixed(1)}% hit rate`;
   add(item,'p',`${row.wins} hit · ${row.losses} missed · ${row.pushes} push · ${row.pending} pending · ${row.dnp} DNP · ${row.rebootReview} reboot review · ${rate}`,'reviewed-slip-price');
  }
 }catch{
  status.textContent='Market-level grades are unavailable right now.';
 }
}

if(typeof document!=='undefined'){
 for(const mount of document.querySelectorAll('[data-market-postgame-mount]'))mountMarketPostgame({mount});
}
