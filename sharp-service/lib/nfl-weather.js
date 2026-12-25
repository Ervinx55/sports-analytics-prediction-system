// Four forecast hours, beginning with the nearest UTC hour to kickoff.
// Precipitation includes frozen precipitation. Require adjacent wet hours.
export function gameWindow(hourly,start) {
  const anchor=Math.round(Date.parse(start)/3600000)*3600000;
  if(!Number.isFinite(anchor))return null;
  const times=hourly?.time||[];
  const rows=[];
  for(let i=0;i<4;i++){
    const key=new Date(anchor+i*3600000).toISOString().slice(0,16);
    const index=times.indexOf(key);
    if(index<0)return null;
    const [wind,gust,mm]=['wind_speed_10m','wind_gusts_10m','precipitation'].map(k=>hourly[k]?.[index]);
    if(![wind,gust,mm].every(x=>Number.isFinite(x)&&x>=0))return null;
    rows.push({wind,gust,mm});
  }
  return {peakWind:Math.max(...rows.map(r=>r.wind)),peakGust:Math.max(...rows.map(r=>r.gust)),
    wetHours:rows.filter(r=>r.mm>=0.2).length,
    persistent:rows.some((r,i)=>i>0&&r.mm>=0.2&&rows[i-1].mm>=0.2)};
}

export function weatherRisk(context,deep=false){
  const neutral={factor:1,hold:false,review:false};
  if(context?.controlledEnvironment)return {...neutral,label:'Indoor · No outdoor penalty'};
  const window=context?.window;
  if(!context?.available||!window)return {...neutral,hold:true,label:'Weather incomplete · Hold passing and receiving overs'};
  const {peakWind,peakGust,persistent,wetHours}=window;
  const gust=peakGust>20, severe=peakWind>20 || (wetHours>0 && gust);
  // Additional experimental efficiency haircut. Existing sustained wind stays in place.
  const factor=1-((persistent?3:0)+(gust&&deep?2:0)+(severe?3:0))/100;
  const notes=[peakWind+' mph wind',peakGust+' mph gusts',wetHours+'/4 wet hours'];
  if(context.checkpoint)notes.push(context.checkpoint+' min pregame check');
  if(persistent)notes.push('Persistent precipitation');
  if(gust)notes.push(deep?'Deep target risk':'Check deep targets');
  if(severe)notes.push('Hold passing and receiving overs · Review rushing and game total');
  if(factor<1)notes.push('Experimental yardage efficiency −'+Math.round((1-factor)*100)+'% before blending');
  return {factor,hold:severe,review:severe||persistent||gust,label:notes.join(' · ')};
}
