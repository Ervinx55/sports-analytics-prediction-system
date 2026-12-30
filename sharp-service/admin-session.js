const form=document.querySelector('#admin-login');
const logout=document.querySelector('#admin-logout');
const allowed=['/admin','/admin.html','/chat-handoff','/chat-handoff.html','/paper-compare','/paper-compare.html','/edge-vnext','/edge-vnext.html'];
function target(){
 const next=new URLSearchParams(location.search).get('next')||'/admin.html';
 if(!allowed.includes(next.split('?')[0]))return '/admin.html';
 return next+location.hash;
}
async function send(data){
 return fetch('/api/dashboard?adminSession=1',{method:'POST',credentials:'same-origin',
  headers:{'Content-Type':'application/json','X-Edge-Session':'1'},body:JSON.stringify(data),
  cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
}
if(form){
 const button=form.querySelector('button'),message=document.querySelector('#message');
 form.onsubmit=async e=>{
  e.preventDefault();button.disabled=true;message.textContent='';
  try{
   const res=await send(Object.fromEntries(new FormData(form)));
   if(res.ok&&(await res.json()).ok){form.reset();location.replace(target());return;}
   message.textContent=res.status===429?'Please wait a minute before trying again.':res.status===401?'Check your username and password.':'Sign-in is temporarily unavailable.';
  }catch{message.textContent='Could not reach Edge Lab. Please try again.';}
  finally{button.disabled=false;}
 };
 button.disabled=false;
}
if(logout){
 logout.onclick=async()=>{
  logout.disabled=true;
  try{
   const res=await send({action:'logout'});
   if(res.ok&&(await res.json()).ok){location.replace('/admin-login.html');return;}
  }catch{}
  logout.textContent='Retry sign out';logout.disabled=false;
 };
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
}
