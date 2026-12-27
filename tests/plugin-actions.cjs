// SPDX-License-Identifier: Apache-2.0
// Synthetic responses only. No package, AP or container operations.
'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v0113');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),lab='http://127.0.0.1:8743';
const before=process.argv.includes('--before');
const folder=path.join(out,before?'original':'final');fs.mkdirSync(folder,{recursive:true});
async function test(engine,browser,width){
 const errors=[];
 const ctx=await browser.newContext({locale:'zh-CN',viewport:{width,height:852},colorScheme:width<500?'dark':'light',isMobile:width<500,hasTouch:width<500,deviceScaleFactor:width===393?2:1,serviceWorkers:'block'});
 try{
 const p=await ctx.newPage(),q=s=>p.locator(s).first();
 p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==lab){errors.push('external request');return r.abort()}
   if(before&&u.pathname.startsWith('/luci-static/clair/')&&/\.(css|js)$/.test(u.pathname)){
      return r.fulfill({path:path.join(out,'base/htdocs',u.pathname)});
   }
   return r.continue();
 });
 const shot=async name=>{
   await p.waitForTimeout(230);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow');
   if(engine==='webkit')await p.screenshot({path:path.join(folder,name+'-'+width+'.png'),animations:'disabled',caret:'hide'});
 };
 const go=async (url,sel)=>{
    await p.goto(lab+'/cgi-bin/luci/admin/'+url);
    await q(sel).waitFor();await q('.cl-menu-ready').waitFor();await p.waitForTimeout(310);
    assert(await p.evaluate(()=>L.env.sessionid==='offline'));
 };
 await go('services/dockerman/containers','.cl-docker-actions');
 await shot('containers');
 if(!before){
    const toggle=q('.cl-docker-more');
    assert(!await q('.cl-docker-actions .kill').isVisible());
    await toggle.click();
    await shot('expanded');
    assert.equal(await p.locator('.cl-docker-actions button[title]:visible').count(),9);
    assert(await p.evaluate(()=>{
      const rects=[...document.querySelectorAll('.cl-docker-actions button')].map(e=>e.getBoundingClientRect());
      return rects.every((r,i)=>rects.slice(i+1).every(s=>Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)<1||Math.min(r.right,s.right)-Math.max(r.left,s.left)<1));
    }),'actions overlap');
    await toggle.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    if(width<500){
      const picker=q('#tabmenu .cl-tab-picker');await picker.waitFor();
      const index=await p.evaluate(()=>[...document.querySelectorAll('#tabmenu > ul > li > a')].findIndex(n=>n.href.endsWith('/events')));
      assert(index>0);await picker.selectOption(String(index));
      await p.waitForURL('**/dockerman/events');await q('#event-type-filter').waitFor();
      await shot('events');
      await p.setViewportSize({width:1440,height:850});await picker.waitFor({state:'detached'});
      await p.setViewportSize({width,height:852});await picker.waitFor();
    }else assert.equal(await p.locator('#tabmenu .cl-tab-picker').count(),0);
 }
 await go('status/ap-monitor','.apm-clients-button');
 await shot('ap');
 if(!before){
   const a=await q('.apm-clients-button').boundingBox(),d=await q('.apm-details-button').boundingBox();
   assert(Math.abs(a.y-d.y)<1&&a.x+a.width<d.x&&Math.min(a.height,d.height)>=44);
   await q('.apm-details-button').click();await q('.modal-overlay-active .modal').waitFor();
   await p.evaluate(()=>L.ui.hideModal());
 }
 await go('status/betterdpi/traffic','#ns-content .ns-trend-group');
 await shot('traffic');
 if(!before){
   const f=q('.cl-traffic-filter'),s=q('#ns-search');
   if(width<500){
     assert(!await s.isVisible(),'search fields are still visible');
     await f.click();await s.waitFor();await s.fill('Safari');await f.click();
     assert(!await s.isVisible() && (await f.innerText()).includes('筛选'));
     await f.click();assert.equal(await s.inputValue(),'Safari');
     await shot('filters');
   }else assert(await s.isVisible());
   const plot=await p.evaluate(()=>{
     const el=document.querySelector('.ns-trend-plot'),svg=el.querySelector('svg');
     const buttons=Array.from(el.querySelectorAll('button'));
     return [el.offsetWidth,svg.getBoundingClientRect().width,buttons.reduce((w,b)=>w+b.getBoundingClientRect().width,0),el.parentElement.clientWidth]
   });
   assert(Math.abs(plot[1]-plot[2])<2 && (width>500||Math.abs(plot[0]-plot[3])<2),'trend misalignment '+plot);
   if(width<500) {
      const read=q('.ns-trend-selection'),prev=q('.cl-trend-step'),next=p.locator('.cl-trend-step').last();
      const initial=await read.textContent();
      assert((await prev.boundingBox()).width>=44);
      await prev.click();assert.notEqual(await read.textContent(),initial);
      await next.click();assert.equal(await read.textContent(),initial);
      await q('button.ns-trend-group').click();assert(await prev.isDisabled());
   }
   for(const summary of await p.locator('#ns-content details > summary').all()){
      if(!await summary.isVisible())continue;
      await summary.click();await p.waitForTimeout(340);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'open report overflow');
   }
 }
 await go('status/betterdpi/anti-pcdn','.ap-settings');
 if(!before){
    const weights=q('.cl-weight-group'),title=weights.locator('summary');
    if(width<500)assert(!await weights.evaluate(e=>e.open));
    if(!await weights.evaluate(e=>e.open))await title.click();
    await p.waitForTimeout(320);
    assert.equal(await weights.locator('input:visible').count(),5);
    const input=weights.locator('input').first(),v=await input.inputValue();
    await title.click();await p.waitForTimeout(330);await title.click();await p.waitForTimeout(320);
    assert.equal(await input.inputValue(),v);
 }
 await go('network/diagnostics','#command-output textarea');await shot('diagnostics');
 if(!before){
   const output=q('#command-output textarea'),h=(await output.boundingBox()).height;
   await output.evaluate(e=>e.value='Offline test output');
   assert((await output.boundingBox()).height>h+50);
 }
 await go('system/argon-config','#cbi-argon');await shot('argon');
 if(!before)assert.equal(await p.locator('#cbi-argon > h2:visible').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS',engine,width,before?'reference':'actions');
 }finally{await ctx.close()}
}
(async()=>{for(const engine of before?['webkit']:['webkit','chromium']){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{for(const width of [393,320,1440])await test(engine,b,width)}finally{await b.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
