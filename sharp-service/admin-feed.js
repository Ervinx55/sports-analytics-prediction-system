import {assessPropQuote,bookLabel} from './prop-price-checks.js';

const stats={threePointersMade:'3PT',points:'PTS',rebounds:'REB',assists:'AST',pointsReboundsAssists:'PRA','points+rebounds+assists':'PRA','points+rebounds':'PTS+REB','points+assists':'PTS+AST','rebounds+assists':'REB+AST'};
export function pairs(data,sport,now=Date.now()){
  const out=[];
  for(const event of data.events||[]){
    const away=event.matchup?.away?.name,home=event.matchup?.home?.name;
    if(!away||!home||!(Date.parse(event.startsAt)>now))continue;
    for(const {prop:p,rosterLabel} of event.players||[]){
      if(!p?.playerName||!p.statID||p.period!=='game'||p.lineType!=='MAIN')continue;
      for(const [book,quote] of Object.entries(p.over?.books||{})){
        const opposite=p.under?.books?.[book];
        if(!opposite||[quote,opposite].some(q=>q?.period!=='game'||q.lineType!=='MAIN'||q.line%1!==0.5))continue;
        const {marketProbability}=assessPropQuote({book,quote,opposite,generatedAt:data.generatedAt,now});
        if(!Number.isFinite(marketProbability))continue;
        const updated=Math.min(Date.parse(quote.updatedAt),Date.parse(opposite.updatedAt));
        const expires=Math.min(Date.parse(event.startsAt),updated+300000,Date.parse(data.generatedAt)+300000);
        if(!(expires>now))continue;
        const market=stats[p.statID]||p.statID.replaceAll('_',' ');
        const subject=p.playerName;
        const team=Date.parse(rosterLabel?.expiresAt)>now?rosterLabel.team:null;
        const id=JSON.stringify([sport,event.eventID,event.startsAt,subject,p.statID,book,quote.line]);
        out.push({id,sport,subject,market,statID:p.statID,away,home,team,event:away+' @ '+home,startsAt:event.startsAt,
          book:bookLabel(book),line:quote.line,over:quote.odds,under:opposite.odds,marketProbability,
          observedAt:new Date(updated).toISOString(),expires});
      }
    }
  }
  return out;
}
export function feed(scope,choose){
  const root=document.getElementById('live-props');
  const el=(tag,text,parent=root)=>{
    const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
  };
  el('h2','Current player props');
  const sport=el('select','');sport.setAttribute('aria-label','Sport');
  for(const league of scope==='manual'?['NBA']:['NBA','NFL'])sport.add(new Option(league,league));
  const search=el('input','');search.type='search';search.placeholder='Search player, team or book';
  search.setAttribute('aria-label',search.placeholder);
  const info=el('p','');info.role='status';
  const list=el('div','');list.className='live-list';
  let requested=[],rows=[],loading=false,coverage='',page=4,controller,expired;
  const more=el('button','Show more');more.type='button';more.hidden=true;
  const signed=v=>v>0?'+'+v:String(v);
  function show(){
    clearTimeout(expired);
    rows=rows.filter(r=>r.expires>Date.now());
    const query=search.value.trim().toLowerCase();
    const selected=rows.filter(r=>[r.subject,r.market,r.event,r.book].join(' ').toLowerCase().includes(query));
    list.replaceChildren();more.hidden=selected.length<=page;
    const available=new Set(rows.map(r=>r.statID));
    const missing=requested.filter(k=>!available.has(k)).map(k=>stats[k]||k.replaceAll('_',' '));
    const detail=requested.length?' · '+(requested.length-missing.length)+'/'+requested.length+' market types priced'+
      (missing.length?' · Missing pairs for '+missing.join(', '):''):'';
    info.textContent=coverage+detail+(rows.length?' · '+selected.length+' matches':' · No fresh two-sided lines')+' · Full game, main lines only';
    for(const r of selected.slice(0,page)){
      const card=el('article','',list);
      el('strong',r.subject+' · '+r.market+' '+r.line,card);
      el('p',r.event+' · '+new Date(r.startsAt).toLocaleString(),card);
      el('p',r.book+' · Over '+signed(r.over)+' / Under '+signed(r.under),card);
      el('small','Market over '+(r.marketProbability*100).toFixed(1)+'% after vig removal · '+new Date(r.observedAt).toLocaleTimeString(),card);
      if(scope==='manual'&&r.market.includes('+')){
        el('small','Comparison only · Use Paper Compare to track this combination.',card);
        continue;
      }
      const actions=el('div','',card);
      for(const side of scope==='manual'?['both']:['over','under']){
        const label=scope==='manual'?'Check both sides':(scope==='chat'?'Queue ':'Use ')+side;
        const button=el('button',label,actions);button.type='button';
        button.onclick=async()=>{
          if(r.expires<=Date.now()){show();return;}
          button.disabled=true;
          try{await choose(r,side);info.textContent=label+' · '+r.subject+' selected';}
          catch(e){info.textContent=e.message;}
          finally{button.disabled=false;}
        };
      }
    }
    if(rows.length)expired=setTimeout(show,Math.max(10,Math.min(...rows.map(r=>r.expires))-Date.now()+1));
  }
  async function refresh(){
    if(document.hidden||loading)return;
    loading=true;
    const active=controller=new AbortController();
    const timeout=setTimeout(()=>active.abort(),30000);
    const league=sport.value;
    if(!rows.length)info.textContent='Loading '+league+' quotes…';
    try{
      const response=await fetch('/api/'+league.toLowerCase()+'props?view=research',{cache:'no-store',signal:active.signal});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(controller!==active)return;
      if(!Array.isArray(data.events))throw Error();
      rows=pairs(data,league);
      requested=data.coverage?.markets||[];
      coverage=league+(data.partialCoverage?' · Partial coverage':'')+(data.source?' · '+data.source:'')+(data.coverage?.providerTruncated?' · More lines upstream':'')+' · Checked '+new Date().toLocaleTimeString();
    }catch{
      if(controller!==active)return;
      rows=[];requested=[];coverage='Feed unavailable · Retrying automatically';
    }finally{
      clearTimeout(timeout);
      if(controller===active){loading=false;show();}
    }
  }
  sport.onchange=()=>{controller?.abort();controller=null;rows=[];requested=[];page=4;loading=false;show();refresh();};
  search.oninput=()=>{page=4;show();};more.onclick=()=>{page+=8;show();};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){show();refresh();}});
  window.addEventListener('online',refresh);
  setInterval(refresh,60000);refresh();
}
