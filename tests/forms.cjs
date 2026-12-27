// Exercise both the actual LuCI synthetic fixtures and the shareable HTML.
// No configuration, sync, diagnostic, destructive or service button is run.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/forms');
fs.mkdirSync(out,{recursive:true});
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const pw=require('playwright'), lab='http://127.0.0.1:8732';
const files=process.argv.includes('--file'), location=pathToFileURL(path.join(root,'review',process.argv.includes('--draft')?'Preview.html':'Clair.html')).href;
const routes={settings:'system/system',dns:'network/dns',dhcp:'network/dhcp',firewall:'network/firewall',interfaces:'network/network',changes:'system/system?pending=1'};
async function verify(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
  for(const w of [1440,390,320,851]){
   const dark=w===390||w===851;
   const ctx=await b.newContext({viewport:{width:w,height:w===320?650:w===390?844:900},hasTouch:w<700,isMobile:w<700,
        locale:'zh-CN',colorScheme:dark?'dark':'light'});
   const p=await ctx.newPage(),errors=[];
   const prefix=(files?'file':'lab')+'-'+engine+'-'+w;
   const q=s=>p.locator(s).first();
   p.setDefaultTimeout(4700);
   await ctx.route('**/*',r=>{
     const u=new URL(r.request().url());
     if(files?(u.href.split('#')[0]===location||u.protocol==='data:'):u.origin===lab)return r.continue();
     errors.push('unpermitted url');return r.abort();
   });
   p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.status());});
   const click=async s=>w<700?q(s).tap():q(s).click();
   const visit=async name=>{
      if(files){
         // Direct view URL loads test the single-file demo's startup path.
         await p.goto('about:blank');await p.goto(location+'#'+name);
         await p.waitForSelector('body[data-scene="'+name+'"]');
      } else {
         await p.goto(lab+'/cgi-bin/luci/admin/'+routes[name]);
         await p.waitForSelector('.cl-menu-ready');
         assert(await p.evaluate(()=>L.env.sessionid==='offline'));
      }
      await p.waitForTimeout(200);
   };
   const snap=async name=>{
      await p.waitForTimeout(180);
      await p.screenshot({path:path.join(out,prefix+'-'+name+'.png'),animations:'disabled',caret:'hide'});
      const info=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
      assert(info[0]<=info[1]+1,'Overflow in '+name+' '+info);
   };
   const within=async s=>{
     const good=await q(s).evaluate(el=>{
       const r=el.getBoundingClientRect();
       return r.width>0&&r.height>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
     });assert(good,'Obscured '+s);
   };
   try {
     await visit('settings');await q('.cl-time-band .cl-wall-time').waitFor();
     assert.match(await q('.cl-wall-time').innerText(),/\d\d:\d\d:\d\d/);
     assert.equal(await p.locator('#cbi-system [data-tab="general"] .cl-form-group:visible').count(),2);
     await click('.cl-time-band .cl-sync > summary');
     await q('.cl-sync[open] .control-group button').waitFor();
     assert.equal(await p.locator('.cl-sync button:visible').count(),2);
     await within('.cl-sync[open] button:first-child');await within('.cl-sync[open] button:last-child');await snap('sync');
     await p.keyboard.press('Escape');
     assert.equal(await p.locator('.cl-sync[open]').count(),0);
     await click('.cl-help > summary');await within('.cl-help > .cbi-map-descr');await p.keyboard.press('Escape');
     const host=q('[data-name="hostname"] input');
     await host.fill('local-draft');
     for(const tab of ['logging','language','timesync','general']){
       await click('.cbi-tabmenu [data-tab="'+tab+'"] a');
       await p.waitForSelector('#cbi-system .cbi-section-node [data-tab="'+tab+'"][data-tab-active="true"]');
     }
     assert.equal(await host.inputValue(),'local-draft');
     if(!files){
       await p.locator('#localtime').evaluate(el=>{el.value='2026年6月17日 GMT+818:27:59'});
       assert.equal(await q('.cl-wall-time').textContent(),'18:27:59');
     }
     await q('.cbi-page-actions .cbi-button-apply').scrollIntoViewIfNeeded();
     await within('.cbi-page-actions .cbi-button-apply');await within('.cbi-page-actions .cbi-button-reset');
     const order=await p.evaluate(()=>['reset','save','apply'].map(k=>{
       const r=document.querySelector('.cbi-page-actions .cbi-button-'+k).getBoundingClientRect();return [r.left,r.right,r.height];
     }));
     assert(order[0][1]+4<order[1][0]&&order[1][1]+4<order[2][0],JSON.stringify(order));
     if(w<700)assert(order.every(o=>o[2]>=44),JSON.stringify(order));
     await visit('dns');await q('.cl-topic-search').waitFor();
     const field=q('.cl-topic-search');
     await field.fill('dnsforwardmax');await q('.cl-topic-results button').waitFor();
     await within('.cl-topic-results button');await snap('search');
     await field.press('Enter');await q('[data-name="dnsforwardmax"] input').waitFor();
     await p.waitForFunction(()=>!!document.activeElement.closest('[data-name="dnsforwardmax"]'));
     await snap('located');
     if(w<700)await click('.cl-topic-button');
     await click('.cl-topic-tabs li[data-tab=general] a');
     await q('.cl-topic-layout [data-tab="general"][data-tab-active="true"]').waitFor();
     await click('.cl-topic-layout [data-tab="general"] .cl-field-help > summary');
     assert.equal(await p.locator('.cl-field-help[open]').count(),1);
     await visit('dhcp');await q('#lease_status_table[data-cl-lease-table="v4"]').waitFor();
     assert.equal(await p.locator('#cbi-dhcp .cl-topic-search:visible').count(),0,'An inactive tab must stay hidden');
     await snap('dhcp');
     if (w<700){
       assert(await q('#lease_status_table td:first-child').evaluate(e=>e.getBoundingClientRect().height<52),'Host reduced to vertical letters');
       const sort='#cbi-dhcp .cl-lease-sort';
       await within(sort);
       assert.equal(await q(sort).locator('option:not([disabled])').count(),6);
       await q(sort).selectOption('0');
       assert.equal(await q(sort).evaluate(e=>e.selectedIndex),0);
       assert.equal(await p.locator('#lease_status_table [data-sort-direction],#lease_status_table [aria-sort]').count(),1);
     }
     await click('#cbi-dhcp > ul > [data-tab=dnsmasq] a');await q('.cl-topic-search').waitFor();
     assert.equal(await p.locator('#lease_status_table:visible').count(),0);
     await visit('changes');
     if(!files)await click('#indicators [data-indicator="uci-changes"]');
     await p.waitForSelector('.modal.uci-dialog .button-row');await snap('changes');
     for(const s of ['button:first-child','.cbi-dropdown','.cbi-button-reset'])await within('.uci-dialog .button-row > '+s);
     const gap=await p.evaluate(()=>{
        const reset=document.querySelector('.uci-dialog .cbi-button-reset').getBoundingClientRect();
        const apply=document.querySelector('.uci-dialog .cbi-dropdown').getBoundingClientRect();
        return apply.left-reset.right;
     });
     assert(gap>=8,'Undo too close to apply '+gap);
     await click('.uci-dialog .button-row > button:first-child');
     await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
     await visit('firewall');
     for(const zone of ['cfg001','cfg002']){
       await click('#cbi-firewall-'+zone+' button.cbi-button-edit');
       // LuCI leaves the previous zone in the overlay during its fade-out.
       // Wait for this zone before sending Escape to the native dialog.
       await q('body.modal-overlay-active #modal_overlay .modal [data-section-id="'+zone+'"] .cbi-value').waitFor();
       if(!files)assert(await q('#modal_overlay').evaluate(el=>el.contains(document.activeElement)),zone+' dialog lost focus');
       await p.keyboard.press('Escape');await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
     }
     assert.deepEqual(errors,[]);console.log('PASS',prefix);
   } catch(e){
      console.error('FAIL',prefix,e.message,errors);
      await snap('failure').catch(()=>{});
      fs.writeFileSync(path.join(out,prefix+'-failure.txt'),await p.locator('body').innerText().catch(()=>''));process.exitCode=1;
   } finally{await ctx.close();}
  }
 } finally {await b.close();}
}
(async()=>{for(const e of ['webkit','chromium'])await verify(e)})().catch(e=>{console.error(e);process.exitCode=1;});
