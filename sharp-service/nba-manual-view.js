import {connect} from './admin-sync.js';
import {feed} from './admin-feed.js';
import {project,compareSides,createLogLoader} from './nba-manual-model.js';
import {teams,markets,parseLines,compare,injury,reportCache} from './nba-manual.js';
import {manualNbaDefense,loadPublicMatchups,loadPublicRoster} from './matchup-evidence.js';
import {bookLabel} from './book-catalog.js';

const get=id=>document.getElementById('manual-'+id);
const form=get('form'), message=get('message'), lines=new Map(), readReport=reportCache();
const codes=teams.map(t=>t.abbreviation).sort();
for(const field of ['team','away','home','market']){
  const select=form.elements[field];
  select.add(new Option('Select',''));
  for(const value of field==='market'?markets:codes) select.add(new Option(value,value));
}
for(const name of ['DraftKings','FanDuel','BetMGM','Caesars','Pinnacle','Circa','BookMaker','bet365'])
  get('books').append(new Option(name,name));
get('zone').textContent=Intl.DateTimeFormat().resolvedOptions().timeZone;
const pct=n=>(100*n).toFixed(1)+'%';
const clock=s=>new Date(s).toLocaleString();
const signed=n=>n>0?'+'+n:String(n);
function add(parent,tag,text,style=''){
  const node=document.createElement(tag);
  node.textContent=text;
  node.className=style;
  parent.append(node);
  return node;
}
function link(parent,label,url){
  const a=add(parent,'a',label);
  a.href=url;
  a.target='_blank';
  a.rel='noopener noreferrer';
}
const loadLog=createLogLoader();
const pp=x=>signed(Number((100*x).toFixed(1)))+' pp';
function displayProjection(box,row,check,log,status,defense){
  box.replaceChildren();
  if(/^(Out|Doubtful)\b/.test(status)){
    add(box,'p','Projection withheld · '+status,'risk');
    return;
  }
  const model=project(row,log,Date.now(),{status,defense});
  if(!Number.isFinite(model.mean)){
    add(box,'p','Model unavailable · '+model.reason);
    return;
  }
  add(box,'strong','Edge Lab experimental · '+model.mean.toFixed(1)+' '+row.market+' projected');
  add(box,'p','If active · '+model.minutes.toFixed(1)+' min · '+model.n+' games · last game '+
    new Date(model.last).toLocaleDateString('en-US',{timeZone:'America/New_York'}));
  add(box,'p','Baseline '+model.baseMean.toFixed(1)+' · Minutes '+model.baseMinutes.toFixed(1)+' → '+model.minutes.toFixed(1));
  add(box,'p','Defense · '+model.defense);
  if(model.injuryReturn)add(box,'p','Possible injury return after a week away · minutes capped at the lower quartile of the last five games.','risk');
  if(model.conditional)add(box,'p','Availability unresolved · conditional scenario only. Price edge withheld.','risk');
  const sides=compareSides(model,check,row);
  if(sides.length){
    const table=add(box,'table','');
    table.setAttribute('aria-label','Model and no-vig market percentages');
    const head=table.createTHead().insertRow();
    for(const label of ['Side','Model','Market',model.conditional?'Hold':'Gap'])add(head,'th',label);
    const body=table.createTBody();
    for(const s of sides){
      const r=body.insertRow();
      add(r,'th',s.side);
      for(const value of [pct(s.probability),pct(s.fair),model.conditional?'—':pp(s.gap)])add(r,'td',value);
    }
    add(box,'p','Break-even · '+sides.map(s=>s.side+' '+pct(s.required)).join(' / '));
    const best=sides.reduce((a,b)=>a.margin>b.margin?a:b);
    if(!model.conditional)add(box,'p',best.margin>0.0005?
      best.side+' clears break-even by '+pp(best.margin)+' at the entered price.':
      'Neither side clears break-even at these prices.');
  }else add(box,'p',model.reason||check.summary);
  const note=add(box,'details','');
  add(note,'summary','How to read this estimate');
  add(note,'p','Gap = model minus no-vig market in percentage points. Break-even includes the sportsbook margin. Research only. This model is uncalibrated. It trailed market probabilities in a small historical test.');
  add(note,'p','Last 10–20 regular-season appearances for this team. Weight halves every 10 games. Nearby outcomes are smoothed and probabilities pulled toward 50%. PRA uses same-game totals. Projected minutes blend the weighted mean with the median of the last five games, capped at a four-minute change. Position allowances are shrunk toward league average with 20 games of prior weight and capped at ±5%. Missing, conflicting or thin splits leave that component unchanged. Injury designations can block the comparison or reduce return minutes. Lineups and teammate usage are not modeled.');
  link(note,'ESPN game log','https://www.espn.com/nba/player/gamelog/_/id/'+log.athlete);
}
let version=0,timer;
function draw(){
  clearTimeout(timer);
  const generation=++version, now=Date.now(), target=get('results');
  target.replaceChildren();
  let next=Infinity;
  for(const [id,row] of lines){
    const check=compare(row,now);
    if(!check){lines.delete(id);message.textContent='Expired lines removed. Enter fresh prices.';continue;}
    next=Math.min(next,Date.parse(row.start),Date.parse(row.observed)+300000);
    const card=add(target,'article','');
    add(card,'strong',row.player+' · '+row.team+' · '+row.market+' '+row.line);
    add(card,'p',row.matchup+' · '+clock(row.start)+' · Manual · '+bookLabel(row.book));
    add(card,'p','Over '+signed(row.over)+' / Under '+signed(row.under)+' · observed '+clock(row.observed));
    const marketNote=add(card,'p',check.status==='COMPARABLE'?
      'No-vig market estimate · Over '+pct(check.marketProbability)+' / Under '+pct(1-check.marketProbability):check.summary);
    const box=add(card,'div','Loading player projection…','manual-projection');
    const health=add(card,'p','Checking NBA injury report…');
    const defense=add(card,'div','Checking roster and opponent defense…');
    const reportRead=readReport();
    const rosterRead=loadPublicRoster('NBA',row.team);
    const defenseRead=Promise.all([rosterRead,loadPublicMatchups('NBA')])
      .then(([roster,data])=>manualNbaDefense(row,roster,data)).catch(()=>null);
    Promise.all([rosterRead.then(roster=>loadLog(row,roster)),reportRead,defenseRead]).then(([log,report,matchup])=>{
      if(generation!==version||!compare(row))return;
      displayProjection(box,row,check,log,injury(row,report),matchup);
      marketNote.hidden=Boolean(box.querySelector('table'));
    }).catch(()=>{box.textContent='Model unavailable · history could not be verified';});
    reportRead.then(report=>{
      if(generation!==version)return;
      const status=injury(row,report);
      health.textContent='Injury report · '+status+' · Lineup unconfirmed. ';
      if(!status.startsWith('Available'))health.className='risk';
      if(!status.startsWith('Unknown'))link(health,'NBA report · '+clock(report.publishedAt),report.url);
    }).catch(()=>{health.textContent='Injury status unknown';});
    Promise.all([rosterRead,defenseRead]).then(([roster,result])=>{
      if(generation!==version)return;

      defense.replaceChildren();
      if(!result){defense.textContent='Defense unavailable · player or position unverified on team roster';return;}
      link(defense,'Roster · '+result.position,roster.sourceUrl);
      add(defense,'p',row.opponent+' defense · '+(result.complete?'':'Incomplete data · ')+
        (row.market==='PRA'?'PRA components shown separately':'Allowance by position'));
      for(const f of result.facts){
        const p=add(defense,'p',f.label+' · '+f.value+' '+f.unit+' · '+f.detail+' ');
        link(p,[f.sourceName||'Source',f.windowLabel,f.season].filter(Boolean).join(' · '),f.sourceUrl);
      }
    }).catch(()=>{defense.textContent='Defense unavailable';});
    add(card,'button','Remove').onclick=()=>save([...lines.values()].filter(x=>x.id!==id)).catch(e=>message.textContent=e.message);
  }
  get('check').disabled=get('clear').disabled=!lines.size;
  if(lines.size)timer=setTimeout(draw,Math.max(1,Math.min(next-now,60000)));
}
async function ingest(text){
  try{
    const incoming=parseLines(text);
    const merged=new Map(lines);
    for(const row of incoming){
      const old=merged.get(row.id);
      if(old && Date.parse(old.observed)>=Date.parse(row.observed))throw Error('Duplicate or older price. Remove the old entry to correct it.');
      merged.set(row.id,row);
    }
    if(merged.size>50)throw Error('Keep at most 50 active lines.');
    await save([...merged.values()]);
    message.textContent='';
    draw();
    return true;
  }catch(error){message.textContent=error.message;return false;}
}
form.onsubmit=async e=>{
  e.preventDefault();
  const v=Object.fromEntries(new FormData(form));
  if(Object.values(v).some(x=>/[|,\r\n]/.test(x))){message.textContent='Remove separators from form fields.';return;}
  if(await ingest([v.player,v.team,v.away+'@'+v.home,new Date(v.start).toISOString(),v.market,v.line,v.book,
    v.over,v.under,new Date(v.observed).toISOString()].join('|'))){
    for(const field of ['over','under','observed'])form.elements[field].value='';
  }
};
get('file').onchange=async e=>{
  const file=e.target.files[0];
  get('text').value='';
  if(!file)return;
  try{
    if(file.size>20000)throw Error();
    get('text').value=await file.text();
  }catch{message.textContent='Choose a readable text file under 20 KB.';}
};
get('import').onclick=async()=>{
  if(await ingest(get('text').value))get('text').value=get('file').value='';
};
get('check').onclick=draw;
get('clear').onclick=async()=>{
  if(!confirm('Clear all shared manual lines?'))return;
  try{await save([]);}catch(e){message.textContent=e.message;return;}
  form.reset();
  message.textContent=get('text').value=get('file').value='';
  draw();
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&lines.size)draw();});
draw();


const save=connect('manual',()=>[...lines.values()],next=>{
 lines.clear();
 for(const row of next)if(compare(row))lines.set(row.id,row);
 draw();
});
feed('manual',async r=>{
 const code=name=>teams.find(t=>t.name===name)?.abbreviation;
 const team=code(r.team),away=code(r.away),home=code(r.home);
 if(!team||!away||!home||![away,home].includes(team))throw Error('Team not verified. Use manual entry.');
 if(!await ingest([r.subject,team,away+'@'+home,r.startsAt,r.market,r.line,r.book,r.over,r.under,r.observedAt].join('|')))throw Error(message.textContent);
 get('nba').open=true;
 get('results').scrollIntoView({block:'start'});
});
