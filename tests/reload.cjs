/* SPDX-License-Identifier: Apache-2.0
 * Real page reloads, an intentionally late local response, and user input.
 * Only the isolated LuCI lab supplies the pages and RPC data. */
'use strict';
const path=require('node:path'), assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw=require('playwright'),origin='http://127.0.0.1:8732',base=origin+'/cgi-bin/luci/admin/';
const overview='status/overview?field=1',rows='#status_leases tr[data-cl-lease]';
const pages=[
 [overview,rows],['status/routesj','#view table.table'],['system/system','#cbi-system'],
 ['status/betterdpi/traffic','.ns-root'],['status/ap-monitor','.apm-page']
];
async function check(engine,browser,width) {
 const label=engine+' '+width;
 const ctx=await browser.newContext({viewport:{width,height:718},locale:'zh-CN',isMobile:width<600,hasTouch:width<600});
 try {
  let gate,signal,limit=0;
  const errors=[];
  const p=await ctx.newPage();
  p.setDefaultTimeout(7000);p.on('pageerror',err=>errors.push(err.message));
  await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==origin){errors.push('non-local request');return r.abort()}
    if(gate && url.pathname.startsWith('/ubus/') && req.postData()?.includes('"system","board"')) {
       signal();await gate;
    }
    if(req.postData()?.includes('"netify-stats","summary"')) await new Promise(r=>setTimeout(r,190));
    if(limit && req.postData()?.includes('"getDHCPLeases"')){
       const response=await r.fetch(),json=await response.json();
       for(const answer of Array.isArray(json)?json:[json]){
          const data=answer.result?.[1];
          if(Array.isArray(data?.dhcp_leases))data.dhcp_leases=data.dhcp_leases.slice(0,limit);
       }
       return r.fulfill({response,json});
    }
    return r.continue();
  });
  const ready=async selector=>{
    await p.locator(selector).first().waitFor();
    await p.waitForTimeout(225);
    assert(await p.evaluate(()=>L.env.sessionid==='offline'));
  };
  const position=()=>p.evaluate(()=>scrollY);
  async function move(amount) {
    const y=await p.evaluate(part=>{
      scrollTo(0,Math.round((document.documentElement.scrollHeight-innerHeight)*part));
      return scrollY;
    },amount);
    await p.waitForTimeout(100);
    assert(Math.abs(y-await position())<=1,label+' fixture still moving');
    return y;
  }
  const near=async(y,info)=>{
    const after=await position();
    assert(Math.abs(y-after)<=1,[label,info,y,'->',after].join(' '));
  };
  let tested=0;
  for(const [name,selector] of pages){
    await p.goto(base+name);await ready(selector);
    await near(0,'new route '+name);
    const start=await move(.79);
    if(start<1)continue;
    await p.reload();await ready(selector);
    await near(start,'reload '+name);
    await p.waitForTimeout(350);
    await near(start,'settled '+name);
    assert.equal(await p.evaluate(()=>sessionStorage.getItem('clair.reload')),null);
    if (name==='status/betterdpi/traffic') {
       const trace=await p.evaluate(async()=>{
          const samples=[], notice=document.querySelector('.ns-query-notice');
          const measure=()=>{
             const chart=document.getElementById('ns-content').getBoundingClientRect();
             samples.push([scrollY,chart.top,document.documentElement.scrollHeight,!!notice.textContent]);
          };
          measure();
          document.querySelector('.ns-refresh').click();
          measure();
          const until=performance.now()+700;
          do{await new Promise(r=>requestAnimationFrame(r));measure()}while(performance.now()<until);
          return samples;
       });
       assert(trace.some(item=>item[3])&&!trace.at(-1)[3],label+' missing status feedback');
       assert(trace.every(row=>row.slice(0,3).every((n,i)=>Math.abs(n-trace[0][i])<=1)),label+' transient update motion');
    }
    tested++;
  }
  assert(tested>=3,label+' too few long views');
  await p.goto(base+overview);await ready(rows);
  await near(0,'new visit to overview');
  for (const action of ['restore',width<600?'touch':'wheel','keyboard','pointer']) {
    const y=await move(.94);assert(y>500);
    let release,alarm,afterInput;
    gate=new Promise(resolve=>{release=resolve});
    const pending=new Promise(resolve=>{signal=resolve});
    try {
       await p.reload({waitUntil:'domcontentloaded'});
       await Promise.race([pending,new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error(label+' missing request')),4500)})]);
       await p.waitForTimeout(610);
       if (action==='wheel') {
          // The browser may still be applying the wheel gesture when the
          // delayed response arrives. Record any programmatic restoration
          // separately and let the native gesture finish before comparing.
          await p.evaluate(()=>{
             const scroll=window.scrollTo;
             window.restorations=[];
             window.scrollTo=function(...args){
                window.restorations.push(args);
                return scroll.apply(this,args);
             };
          });
          await p.mouse.wheel(0,90);
       }
       if (action==='touch')await p.evaluate(()=>window.dispatchEvent(new Event('touchstart')));
       if (action==='pointer')await p.mouse.click(10,180);
       if (action==='keyboard')await p.keyboard.press('Home');
       await p.waitForTimeout(action==='wheel'?320:125);
       afterInput=await position();
    } finally {clearTimeout(alarm);release();gate=null}
    await ready(rows);
    if (action==='wheel')assert.deepEqual(await p.evaluate(()=>window.restorations),[],label+' restored after wheel input');
    await near(action==='restore'?y:afterInput,'during load '+action);
    const shifted=await move(.32);
    await p.waitForTimeout(580);
    await near(shifted,'do not snap back');
  }
  const end=await move(1);
  await p.reload();await ready(rows);
  await near(end,'end');
  limit=2;
  await p.reload();await ready(rows);await p.waitForTimeout(570);
  assert.equal(await p.locator(rows).count(),2);
  const shorter=await p.evaluate(()=>document.documentElement.scrollHeight-innerHeight);
  assert(shorter>0 && shorter<end);
  await near(shorter,'shorter list clamps to new bottom');
  const middle=await move(.57);
  for(const amount of [7,3,8]) {
     limit=amount;
     await p.evaluate(()=>{L.Poll.stop();L.Poll.start()});
     await p.waitForFunction(({rows,amount})=>document.querySelectorAll(rows).length===amount,{rows,amount});
     await p.waitForTimeout(200);
     await near(middle,'varying leases '+amount);
  }
  limit=0;
  await move(0);await p.reload();await ready(rows);
  await near(0,'top');
  assert.deepEqual(errors,[]);
  console.log('PASS',label,tested,'long pages, reload, delayed data, input cancellation, variable leases, shorter pages and normal navigation');
 } finally{await ctx.close()}
}
(async()=>{
 for (const engine of ['webkit','chromium']){
   const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
   try {await Promise.all([393,1440].map(w=>check(engine,b,w)))} finally{await b.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
