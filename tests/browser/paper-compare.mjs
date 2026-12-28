import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(fileURLToPath(new URL('../../sharp-service/',import.meta.url)));
let journal={revision:0,records:[]};
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/api/dashboard?workspace=paper'){
   if(req.method==='POST'){
    let body='';for await(const chunk of req)body+=chunk;
    const next=JSON.parse(body);
    if(journal.revision!==next.revision){res.writeHead(409);return res.end();}
    journal={revision:next.revision+1,records:next.records};
   }
   return res.end(JSON.stringify(journal));
  }
  if(req.url==='/api/nbaprops?view=research')return res.end('{"events":[]}');
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(root+sep))throw Error();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[extname(path)]||'text/plain');
  res.end(await readFile(path));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.EDGE_LAB_CHROMIUM_EXECUTABLE?{executablePath:process.env.EDGE_LAB_CHROMIUM_EXECUTABLE}:{})});
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'UTC'});
 page.setDefaultTimeout(5000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const time=new Date('2026-12-01T15:00:00Z');
 await page.clock.install({time});
 const url='http://127.0.0.1:'+server.address().port+'/paper-compare.html';
 const response=await page.goto(url);
 assert.equal(response.status(),200);
 const form=page.locator('#capture');
 await form.locator('[name=mode]').selectOption('combo');
 for(const [field,value] of Object.entries({platform:'Test Book',event:'Paper slate',core:'Exact core',addon:'Exact new leg',start:'2026-12-01T15:01',base:'4',variant:'6',baseChancePct:'30',variantChancePct:'18'})){
  await form.locator('[name='+field+']').fill(value);
 }
 await form.locator('[name=sameGame]').selectOption('yes');
 await form.locator('[name=confirmed]').check();
 await form.getByRole('button',{name:'Save pregame comparison'}).click();
 await page.getByText('Pregame comparison saved to the shared journal.').waitFor();
 const card=page.locator('#records article');
 assert.match(await card.innerText(),/25% vs. 16.67%/);
 assert.match(await card.innerText(),/Estimated net per unit.*\+0.2 vs. \+0.08/);
 assert.match(await card.innerText(),/same-game legs can be related/i);
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 await page.clock.fastForward(120_000);
 await card.getByText('Record final result').click();
 await card.locator('[name=source]').fill('Official result fixture');
 await card.locator('[name=baseReturn]').fill('4');
 await card.locator('[name=variantReturn]').fill('0');
 await card.getByRole('button',{name:'Save grade'}).click();
 await page.getByText('Paper grade saved.').waitFor();
 assert.equal(journal.revision,2);
 await page.reload();
 await page.locator('#workspace').getByText(/Synced/).waitFor();
 const summary=await page.locator('#summary').innerText();
 assert.match(summary,/1\/1 regular\/core vs. 0\/1 alternative/);
 assert.match(summary,/\+3 regular\/core vs. −1 alternative/);
 assert.deepEqual(errors,[]);
 console.log('PASS: exact combo estimates, mobile widths, and persisted paper grade.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
