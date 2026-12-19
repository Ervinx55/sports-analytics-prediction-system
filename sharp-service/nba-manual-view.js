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
    add(card,'p',check.status==='COMPARABLE'?
      'No-vig market estimate · Over '+pct(check.marketProbability)+' / Under '+pct(1-check.marketProbability):check.summary);
    const health=add(card,'p','Checking NBA injury report…');
    const defense=add(card,'div','Checking roster and opponent defense…');
    readReport().then(report=>{
      if(generation!==version)return;
      const status=injury(row,report);
      health.textContent='Injury report · '+status+' · Lineup unconfirmed. ';
      if(!status.startsWith('Available'))health.className='risk';
      if(!status.startsWith('Unknown'))link(health,'NBA report · '+clock(report.publishedAt),report.url);
    }).catch(()=>{health.textContent='Injury status unknown';});
    Promise.all([loadPublicRoster('NBA',row.team),loadPublicMatchups('NBA')]).then(([roster,data])=>{
      if(generation!==version)return;
      const result=manualNbaDefense(row,roster,data);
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
    add(card,'button','Remove').onclick=()=>{lines.delete(id);draw();};
  }
  get('check').disabled=get('clear').disabled=!lines.size;
  if(lines.size)timer=setTimeout(draw,Math.max(1,Math.min(next-now,60000)));
}
function ingest(text){
  try{
    const incoming=parseLines(text);
    const merged=new Map(lines);
    for(const row of incoming){
      const old=merged.get(row.id);
      if(old && Date.parse(old.observed)>=Date.parse(row.observed))throw Error('Duplicate or older price. Remove the old entry to correct it.');
      merged.set(row.id,row);
    }
    if(merged.size>50)throw Error('Keep at most 50 active lines.');
    for(const row of incoming)lines.set(row.id,row);
    message.textContent='';
    draw();
    return true;
  }catch(error){message.textContent=error.message;return false;}
}
form.onsubmit=e=>{
  e.preventDefault();
  const v=Object.fromEntries(new FormData(form));
  if(Object.values(v).some(x=>/[|,\r\n]/.test(x))){message.textContent='Remove separators from form fields.';return;}
  if(ingest([v.player,v.team,v.away+'@'+v.home,new Date(v.start).toISOString(),v.market,v.line,v.book,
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
get('import').onclick=()=>{
  if(ingest(get('text').value))get('text').value=get('file').value='';
};
get('check').onclick=draw;
get('clear').onclick=()=>{
  lines.clear();
  form.reset();
  message.textContent=get('text').value=get('file').value='';
  draw();
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&lines.size)draw();});
draw();
