// Confirm every new entry point opens at the selected content in the
// standalone file. A screenshot of a prior section isn't a valid preview.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url'),root=path.resolve(__dirname,'..');
const out=path.join(root,'.work/v015/samples');
fs.mkdirSync(out,{recursive:true});process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const file=pathToFileURL(path.join(root,'review/Clair-0.1.5.html')).href,pw=require('playwright');
const scenes={
 network:'.cl-uplink',leases:'#status_leases tr[data-cl-lease]',tailscale:'.cl-tail-peer',
 startup:'[data-cl-table-row]',ttyd:'#cbi-ttyd .cl-panel-block',collectd:'#cbi-luci_statistics .cl-panel-block',
 upnp:'#cbi-upnpd .cl-panel-option',dhcp:'#lease_status_table [data-cl-lease]',packages:'#packages .cl-package',
 logs:'.ci-records',login:'.cl-login'
};
async function verify(engine){
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 const ctx=await browser.newContext({viewport:{width:393,height:852},locale:'zh-CN',colorScheme:'dark',hasTouch:true,isMobile:true});
 const errors=[];
 await ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith('data:')||u.split('#')[0]===file)return r.continue();errors.push(u);return r.abort()});
 const p=await ctx.newPage(),q=s=>p.locator(s).first();
 p.setDefaultTimeout(4800);
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(file+'#network');
 for(const [id,sel] of Object.entries(scenes)){
  try {
   if(id!=='network'){
     await q('#pv-trigger').tap();
     await q('#pv-pages [data-go="'+id+'"]').tap();
   }
   await p.waitForFunction(k=>document.body.dataset.scene===k,id);
   await q(sel).waitFor();
   await p.waitForTimeout(380);
   await p.screenshot({path:path.join(out,engine+'-'+id+'.png'),animations:'disabled'});
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'document overflow');
   if(['network','leases'].includes(id)){
      const top=(await q(sel).boundingBox()).y;
      assert(top>=48&&top<320,id+' top '+top);
   }
   if(id==='startup'){
      const order=q('.cl-table-order');
      assert.equal(await order.locator('option:not(:disabled)').count(),2);
      await order.selectOption('1');
      await p.waitForFunction(()=>document.querySelector('th[aria-sort]'));
      await p.setViewportSize({width:1440,height:900});
      await q('[data-cl-table=wide]').waitFor();
      assert.equal(await p.locator('.cl-table-order').count(),0);
      await p.setViewportSize({width:393,height:852});
      await order.waitFor();
   }
   if(id==='login'){
      const label=q('.cl-credentials label:last-child');
      await label.tap();
      assert(await label.evaluate(n=>['none','normal'].includes(getComputedStyle(n,'::after').content)));
   }
   console.log('PASS',engine,id);
  }catch(e){console.error('FAIL',engine,id,e.message.slice(0,160));process.exitCode=1;await p.screenshot({path:path.join(out,engine+'-'+id+'-error.png')});}
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
(async()=>{for(const engine of ['webkit','chromium'])await verify(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
