/* Compare the stock page to the theme when a hidden include is shown
 * during an in-flight synthetic status refresh. No actual RPC is made. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const { chromium }=require('playwright');
const base='http://127.0.0.1:8732';
async function run(browser,themed){
  const context=await browser.newContext();
  const p=await context.newPage();
  p.setDefaultTimeout(7000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.stack||e.message));
  await p.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==base)return r.abort();
    if(!themed&&req.resourceType()==='document'){
      const response=await r.fetch();
      const content=await response.text();
      const head=content.match(/<script src="\/cgi-bin\/luci\/admin\/translations[^>]+><\/script>[\s\S]*?<\/head>/)?.[0];
      assert(head);
      const main=content.slice(content.indexOf('<main class="container"'),content.indexOf('</main>')+7);
      const body='<!doctype html><html lang="zh-cn"><head><meta charset="utf-8"><link rel="stylesheet" href="/luci-static/bootstrap/cascade.css">'+
        head.replace(/<script defer src="\/luci-static\/clair\/[^"]+"><\/script>|<link rel="stylesheet" href="\/luci-static\/clair\/[^"]+">/g,'')+
        '<body><header><div id="indicators"></div><ul id="topmenu"></ul></header>'+
        main.replace('/luci-static/clair','/luci-static/bootstrap')+
        '<ul id="modemenu"></ul><script>L.require("menu-bootstrap")</script></body></html>';
      return r.fulfill({response,body});
    }
    return r.continue();
  });
  try {
    await p.goto(base+'/cgi-bin/luci/admin/status/overview');
    const arrow=p.locator('div.cbi-title > h3').filter({hasText:'内存'}).locator('span[data-clickable]').first();
    await arrow.waitFor();
    await p.waitForLoadState('networkidle');
    assert.equal(await p.evaluate(()=>!!document.querySelector('#cl-side')),themed);
    await arrow.evaluate(n=>n.click());
    assert.equal(await arrow.getAttribute('data-style'),'active');
    let release,notice;
    const blocked=new Promise(resolve=>{release=resolve});
    const arrived=new Promise(resolve=>{notice=resolve});
    await p.route('**/ubus/**',async r=>{
      const body=r.request().postData()||'';
      if(body.includes('"system","board"')){notice();await blocked;}
      return r.continue();
    });
    await p.evaluate(()=>{L.Poll.stop();L.Poll.start();});
    let alarm;
    try {
      await Promise.race([arrived,new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error('No in-flight sample')),3200);})]);
      await arrow.evaluate(n=>n.click());
    } finally {clearTimeout(alarm);release();}
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(370);
    const race=errors.some(s=>s.includes("reading 'memory'"));
    console.log(themed?'Clair':'Bootstrap',race?'stock data arrived after disclosure':'no errors',errors.slice(0,1).map(e=>e.slice(0,430)));
    assert.equal(errors.filter(e=>!e.includes("reading 'memory'")).length,0);
    await p.waitForSelector('#view .cbi-section .cbi-title + div .cbi-progressbar',{timeout:7500});
    await p.waitForFunction(()=>[...document.querySelectorAll('.cbi-title h3')].find(h=>h.textContent.includes('内存'))?.parentNode?.nextElementSibling?.querySelector('.cbi-progressbar')!=null,null,{timeout:8000});
    return race;
  } finally {await context.close();}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
   const upstream=await run(browser,false),clair=await run(browser,true);
   assert(!clair||upstream,'theme-only failure');
   console.log('Both views recovered on the next native refresh.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
