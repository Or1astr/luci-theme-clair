// Only the test login form and fake pictures. No remote requests or submissions.
'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v019');
fs.mkdirSync(out,{recursive:true});process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8732';
const online='https://www.bing.com/th?id=sample.jpg';
const local='/luci-static/argon/background/'+encodeURIComponent('海 风#1.webp');
const defaultArt=fs.readFileSync(path.join(root,'htdocs/luci-static/clair/optics-dark.webp'));
async function test(engine) {
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:393,height:852},hasTouch:true,isMobile:true,colorScheme:'dark'});
 let scenario;
 const hits=[],errors=[];
 await ctx.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(req.method()!=='GET'){errors.push(req.method());return r.abort()}
   if(u.href===online||u.pathname===local) {
     hits.push(u.href);
     if(u.href===online){
       assert(!req.headers().referer && !req.headers().cookie);
       if(scenario==='offline')return r.abort();
       if(scenario==='broken')return r.fulfill({contentType:'image/jpeg',body:'invalid',headers:{'access-control-allow-origin':'*'}});
     }
     if(scenario==='broken')return r.fulfill({status:404,body:''});
     return r.fulfill({contentType:'image/webp',body:defaultArt,headers:{'access-control-allow-origin':'*'}});
   }
   if(u.origin!==base){errors.push(u.origin);return r.abort()}
   if(u.pathname==='/login'){
      const response=await r.fetch();
      const src=scenario==='blocked'?'https://example.invalid/unknown.jpg':scenario==='local'?'':online;
      const filename=scenario==='blocked'?'../no.jpg':'海 风#1.webp';
      const cfg='<span hidden id="cl-wallpaper" data-online="'+src+'" data-folder="argon" data-photo="'+filename+'"></span>';
      const headers=response.headers();
      // This origin is intercepted above. No live network access.
      headers['content-security-policy']=headers['content-security-policy'].replace("img-src 'self'", "img-src 'self' https://www.bing.com");
      return r.fulfill({response,headers,body:(await response.text()).replace('<main class="cl-login"',cfg+'<main class="cl-login"')});
   }
   return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(4800);p.on('pageerror',e=>errors.push(e.message));
 for(scenario of ['online','offline','local','broken','blocked','opaque']){
  hits.length=0;
  await p.emulateMedia({contrast:scenario==='opaque'?'more':'no-preference',colorScheme:'dark'});
  await p.goto(base+'/login?case='+scenario);
  const expected=['online','offline','local'].includes(scenario);
  if(expected)await p.locator('body.cl-photo img.cl-wallpaper').waitFor();
  if(scenario!=='opaque')await p.locator('.cl-login canvas[data-ready]').waitFor();
  await p.waitForTimeout(470);
  assert.equal(await p.locator('.cl-previous-art').count(),0);
  assert.equal(await p.locator('.cl-wallpaper').count(),expected?1:0);
  assert.deepEqual(hits,scenario==='online'?[online]:scenario==='local'?[base+local]:['offline','broken'].includes(scenario)?[online,base+local]:[]);
  if(expected){
   const img=p.locator('.cl-wallpaper');
   assert.equal(await img.getAttribute('referrerpolicy'),'no-referrer');
   assert.equal(await img.getAttribute('crossorigin'),'anonymous');
   await p.setViewportSize({width:850,height:390});await p.emulateMedia({colorScheme:'light'});await p.waitForTimeout(230);
   assert(await img.evaluate(e=>e.clientWidth===innerWidth && e.clientHeight===innerHeight&&e.naturalWidth>0));
   await p.setViewportSize({width:393,height:852});
  }
  await p.locator('#luci_username').tap();assert(await p.locator('#luci_username').evaluate(n=>document.activeElement===n));
  assert(await p.locator('button.cl-submit').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}));
  console.log('PASS',engine,scenario);
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
(async()=>{for(const engine of ['webkit','chromium'])await test(engine)})().catch(e=>{console.error(e);process.exitCode=1});
