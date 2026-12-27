// Simulate installing language packs in the stock LuCI system view.
// The only settings modified are the in-memory RPC replies in this fixture.
'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw=require('playwright'),lab='http://127.0.0.1:8732';
async function run(engine){
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 const p=await browser.newPage({locale:'en-US',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(5500);
 let added=false;
 const extra={fr:'Français',pt_br:'Português do Brasil',ru:'Русский',ko:'한국어'};
 await p.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url());
   if(url.origin!==lab)return route.abort();
   if(added && url.pathname.startsWith('/ubus/') && req.postData()?.includes('"luci"')){
     const response=await route.fetch(),json=await response.json();
     for(const r of [].concat(json)){
        const v=r.result?.[1]?.values;
        if(v?.languages&&v.main){Object.assign(v.languages,extra);v.main.lang='pt_br'}
     }
     return route.fulfill({response,json});
   }
   return route.continue();
 });
 for(const state of [false,true,false]){
   added=state;
   await p.goto(lab+'/cgi-bin/luci/admin/system/system?lang='+(added?'pt-br':'en'));
   await p.locator('.cbi-tabmenu [data-tab=language] a').first().click();
   const field=p.locator('#cbi-system [data-name="_lang"] select');
   await field.waitFor();
   const data=await field.evaluate(s=>({value:s.value,keys:Array.from(s.options,o=>o.value)}));
   assert.deepEqual(data.keys.sort(),['auto','en','zh_cn',...Object.keys(state?extra:{})].sort());
   assert.equal(data.value,state?'pt_br':'zh_cn');
   await field.selectOption('auto');
   assert.equal(await field.inputValue(),'auto');
   console.log('PASS',engine,state?'added packs':'base only',data.keys.join(','),data.value);
 }
 }finally{await browser.close()}
}
(async()=>{for(const name of ['webkit','chromium'])await run(name)})().catch(e=>{console.error(e);process.exitCode=1});
