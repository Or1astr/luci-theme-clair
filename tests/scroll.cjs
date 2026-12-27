'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8732';
const native=process.argv.includes('--native');
async function run(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 await Promise.all([393,1440].map(async width=>{
 const p=await b.newPage({viewport:{width,height:800},isMobile:width<600,hasTouch:width<600,locale:'zh-CN'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async r=>{
 const u=new URL(r.request().url());
 if(u.origin!==base)return r.abort();
 if(!native&&r.request().resourceType()==='document'){
 const resp=await r.fetch();return r.fulfill({response:resp,body:(await resp.text()).replace(/"pollinterval":\s*5/,'"pollinterval":1')});
 }
 return r.continue();
 });
 await p.goto(base+'/cgi-bin/luci/admin/status/overview?field=1');
 await p.waitForSelector('#status_leases tr[data-cl-lease]');
 await p.waitForTimeout(500);
 assert(await p.evaluate(()=>L.env.sessionid==='offline'));
 const rows=await p.evaluate(async delay=>{
 const data=[];
 const results=[];
 const wait=t=>new Promise(r=>setTimeout(r,t));
 let sampling=true;
 let last=document.querySelector('#status_leases'),polls=0;
 function tick(){
 if(!sampling)return;
 let t=document.querySelector('#status_leases');
 if(t!==last){polls++;last=t;}
 const v=[Math.round(scrollY),document.documentElement.scrollHeight,Math.round(t.getBoundingClientRect().top+scrollY)];
 if(String(v)!==String(data.at(-1)))data.push(v);
 requestAnimationFrame(tick);
 }
 tick();
 for(const id of ['top','[data-cl-section=memory]','[data-cl-section=network]','#status_leases','end']){
 const y=id==='end'?1e6:id==='top'?0:document.querySelector(id).getBoundingClientRect().top+scrollY-116;
 scrollTo(0,y);await wait(180);data.length=0;const from=scrollY,prior=polls;
 await wait(delay);results.push([id,Math.round(from),scrollY-from,polls-prior,data.slice(0,6)]);
 }
 sampling=false;
 return results;
 },native?11100:3200);
 console.log(engine,width,JSON.stringify(rows));
 if(rows.some(r=>Math.abs(r[2])>1||r[3]<2||r[4].some(v=>Math.abs(v[0]-r[1])>1)))process.exitCode=1;
 await p.evaluate(()=>{L.Poll.stop();scrollTo(0,0)});
 const height=()=>p.evaluate(()=>document.documentElement.scrollHeight);
 const original=await height();
 const toggle=p.locator('#status_leases').locator('xpath=ancestor::*[contains(@class,"cbi-section")][1]').locator('.cbi-title [data-clickable]').first();
 await toggle.evaluate(n=>n.click());await p.waitForTimeout(600);
 assert(await height()<original-200,'Fold left stale blank space');
 // Unfold inserts a spinner until LuCI's next poll supplies a new table.
 await toggle.evaluate(n=>n.click());
 await p.evaluate(()=>L.Poll.start());
 await p.waitForSelector('#status_leases tr[data-cl-lease]');
 await p.waitForTimeout(600);
 assert(Math.abs(await height()-original)<=1,'Unfold did not restore size');
 assert.deepEqual(errors,[]);console.log('PASS fold/unfold',engine,width);
 }));
 }finally{await b.close()}
}
Promise.all(['webkit','chromium'].map(run)).catch(e=>{console.error(e);process.exitCode=1});
