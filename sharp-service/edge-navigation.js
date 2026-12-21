// Navigation points only to existing production pages and supported sections.
const groups=[
 ['Boards',[
  ['NBA board','/nba.html'],['NFL board','/nfl.html'],
  ['Alt game lines','/research.html?kind=games&sport=NBA&includeAltLines=true'],
  ['Alt prop lines','/research.html?kind=props&sport=NBA&includeAltLines=true']
 ]],
 ['Picks & review',[
  ['NBA reviewed picks','/nba.html#reviewed-picks'],['NFL reviewed picks','/nfl.html#reviewed-picks'],
  ['Chat review queue','/chat-handoff.html'],['Graded slips','/slip-archive.html'],
  ['NBA performance','/nba-performance.html'],['NFL history','/nfl-review-history.html']
 ]],
 ['Tools',[
  ['Probability Lab','/edge-vnext'],['Paper comparison','/paper-compare.html']
 ]],
 ['MLB dashboard',[
  ['Overview','/dashboard'],['Slips','/dashboard#plays'],
  ['Player props','/dashboard#props'],['Market','/dashboard#market'],
  ['Sharp gate','/dashboard#sharp'],['Results','/dashboard#results'],
  ['Calibration','/dashboard#calibration'],['System','/dashboard#system']
 ]]
];
const path=value=>value.replace(/\.html$/,'').replace(/\/$/,'')||'/';
// Only the parameters that select a board change the active navigation item.
// Tracking/share parameters must not remove the current-page pill.
const query=value=>{const parameters=new URLSearchParams(value),route=new URLSearchParams();for(const key of ['kind','sport','includeAltLines'])if(parameters.has(key))route.set(key,parameters.get(key));route.sort();return route.toString();};
const isCurrent=href=>{const url=new URL(href,location.href);return url.origin===location.origin&&path(url.pathname)===path(location.pathname)&&url.hash===location.hash&&query(url.search)===query(location.search);};
function appendLinks(parent,entries){for(const [label,href] of entries){const link=document.createElement('a');link.textContent=label;link.href=href;parent.append(link);}}

const shell=document.querySelector('[data-edge-shell]');
if(shell){
 const toggle=shell.querySelector('[data-edge-menu-toggle]'),menu=shell.querySelector('#edge-shell-menu'),links=shell.querySelector('[data-edge-menu-links]');
 const dashboard=shell.querySelector('.edge-dashboard-tabs');
 if(links&&!links.children.length){
  for(const [name,entries] of groups){
   // The dashboard has its own section controls. Never render both sets.
   if(dashboard&&name==='MLB dashboard')continue;
   const group=document.createElement('div'),heading=document.createElement('p');
   group.className='edge-menu-group';
   heading.className='edge-menu-label';
   heading.textContent=name;
   group.append(heading);
   appendLinks(group,entries);
   links.append(group);
  }
 }
 const update=()=>{
  const sport=shell.dataset.edgeSport;
  const research=shell.dataset.edgeView==='research';
  const view=location.hash.slice(1)||'today';
  const board=path(location.pathname);
  if(dashboard){
   const section=[...dashboard.querySelectorAll('[data-tab]')].find(button=>button.dataset.tab===view);
   shell.querySelector('.edge-shell-context').textContent=view==='plays'?'Slips':
    !section||view==='today'?'MLB dashboard':'MLB · '+section.textContent;
  }
  for(const link of shell.querySelectorAll('.edge-menu-links a,.edge-view-nav a')){
   const url=new URL(link.href);
   const onBoard=link.closest('.edge-view-nav')&&!research&&path(url.pathname)===board&&!url.hash;
   const current=onBoard?(!dashboard||!['plays','props'].includes(view)):isCurrent(link.href);
   if(current)link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
  }
  for(const link of shell.querySelectorAll('[data-edge-sport-link]')){
   if(link.dataset.edgeSportLink===sport&&!(dashboard&&view==='plays'))link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
  }
 };
 if(toggle&&menu){
  const close=(restoreFocus=false)=>{menu.hidden=true;shell.dataset.menuOpen='false';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Open menu');if(restoreFocus)toggle.focus();};
  toggle.addEventListener('click',()=>{if(!menu.hidden){close();return;}if(links){
   const sport=shell.dataset.edgeSport;
   for(const link of links.querySelectorAll('a[href*="research.html"]')){
    const url=new URL(link.href);
    link.hidden=url.searchParams.get('kind')==='props'&&!['NBA','NFL'].includes(sport);
    url.searchParams.set('sport',sport);
    link.href=url.pathname+url.search;
   }
  }
  update();menu.hidden=false;shell.dataset.menuOpen='true';toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-label','Close menu');});
  menu.addEventListener('click',event=>{if(event.target.closest('a,[data-tab]'))close(true);});
  shell.addEventListener('keydown',event=>{if(event.key==='Escape'&&!menu.hidden){event.preventDefault();close(true);}});
  document.addEventListener('click',event=>{if(!menu.hidden&&!menu.contains(event.target)&&!toggle.contains(event.target))close();});
  window.addEventListener('hashchange',()=>{close();update();});
 }
 update();
}else{
 const main=document.querySelector('main')||document.querySelector('.app');
 if(main&&!document.querySelector('.edge-nav')){
 const nav=document.createElement('nav');nav.className='edge-nav';nav.setAttribute('aria-label','Edge Lab navigation');
 const toggle=document.createElement('button');toggle.type='button';toggle.className='edge-nav-toggle';toggle.setAttribute('aria-controls','edge-navigation-links');toggle.setAttribute('aria-expanded','false');nav.append(toggle);
 const links=document.createElement('div');links.className='edge-nav-links';links.id='edge-navigation-links';nav.append(links);
 appendLinks(links,[...groups[0][1],...groups[2][1],['MLB dashboard','/dashboard'],['Slips','/dashboard#plays']]);
 const close=()=>{nav.dataset.open='false';toggle.setAttribute('aria-expanded','false');};
 toggle.addEventListener('click',()=>{const open=nav.dataset.open!=='true';nav.dataset.open=String(open);toggle.setAttribute('aria-expanded',String(open));});
 links.addEventListener('click',event=>{if(event.target.closest('a'))close();});
 nav.addEventListener('keydown',event=>{if(event.key==='Escape'){close();toggle.focus();}});
 const update=()=>{let current='Edge Lab';for(const link of nav.querySelectorAll('a')){if(isCurrent(link.href)){link.setAttribute('aria-current','page');current=link.textContent;}else link.removeAttribute('aria-current');}toggle.textContent='Menu · '+current;};
 main.prepend(nav);update();window.addEventListener('hashchange',update);
 }
}
