// Keep pre-existing private journals on-device until explicitly imported.
export function connect(scope,read,apply,legacyKey){
  const ui=document.getElementById('workspace');
  const status=document.createElement('span'), retry=document.createElement('button');
  status.role='status';retry.type='button';retry.textContent='Sync now';
  ui.append(status,retry);
  let revision=-1,busy=false,reading=false;
  const url='/api/dashboard?workspace='+scope;
  async function exchange(payload){
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000),
      ...(payload?{method:'POST',headers:{'Content-Type':'application/json','X-Edge-Workspace':'1'},body:JSON.stringify(payload)}:{})});
    if(response.status===409)throw Error('Another device saved first. Sync now and review before retrying.');
    if(response.status===401)throw Error('Sign in again to sync.');
    if(!response.ok)throw Error(response.status===400?'Check record limits or invalid fields.':'Sync unavailable. Retry when connected.');
    const data=await response.json();
    if(!Number.isSafeInteger(data.revision)||!Array.isArray(data.records))throw Error('Invalid sync response.');
    return data;
  }
  function accept(data){
    if(data.revision<=revision)return;
    apply(data.records);
    revision=data.revision;
    status.textContent='Synced · '+new Date().toLocaleTimeString();
  }
  async function pull(force=false){
    if(document.hidden||busy||reading)return;
    if(!force&&document.querySelector('#records form:focus-within,#records form[data-editing]'))return;
    reading=true;
    try{
      const data=await exchange();
      if(!busy&&data.revision>revision){
        if(!force&&document.querySelector('#records form:focus-within,#records form[data-editing]'))return;
        accept(data);
      }else if(!busy)status.textContent='Synced · '+new Date().toLocaleTimeString();
    }catch(e){if(!busy)status.textContent=e.message;}
    finally{reading=false;}
  }
  async function save(records){
    if(busy||revision<0)throw Error('Wait for sync before saving.');
    busy=true;status.textContent='Saving…';
    try{accept(await exchange({revision,records}));}
    catch(e){status.textContent=e.message;throw e;}
    finally{busy=false;}
  }
  document.querySelector('#records')?.addEventListener('input',e=>{if(e.target.form)e.target.form.dataset.editing='1';});
  retry.onclick=()=>{if(!document.querySelector('#records form[data-editing]')||confirm('Reload shared grades? Unsaved grade inputs may be cleared.'))pull(true);};
  if(legacyKey){
    try{
      if(JSON.parse(localStorage.getItem(legacyKey)||'[]').length){
        const button=document.createElement('button');
        button.type='button';button.textContent='Import this device’s previous records';
        button.onclick=async()=>{
          if(!confirm('Share previous records with all signed-in Edge Lab admins? Existing shared records take priority.'))return;
          try{
            const old=JSON.parse(localStorage.getItem(legacyKey));
            const current=read(), ids=new Set(current.map(r=>r.id));
            await save([...current,...old.filter(r=>!ids.has(r.id))]);
            button.remove();
          }catch(e){status.textContent=e.message;}
        };
        ui.append(button);
      }
    }catch{status.textContent='Device storage unavailable.';}
  }
  status.textContent='Connecting…';
  setInterval(()=>pull(),20000);
  document.addEventListener('visibilitychange',()=>pull());
  window.addEventListener('online',()=>pull());
  window.addEventListener('pageshow',()=>pull());
  pull();
  return save;
}
