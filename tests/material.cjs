/* SPDX-License-Identifier: Apache-2.0
 * Pixel tests of the rendered LuCI drawer and login on synthetic backgrounds.
 * All requests are confined to the local test shell. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {sample}=require('./contrast.cjs');
const pw=require('playwright'),sharp=require('sharp');
const base='http://127.0.0.1:8732',root=path.resolve(__dirname,'..');
const photos=['#ffffff','#000000','#ffecbd','#18487d','#db4a29','#00ffcc'];
async function run(engine) {
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try {
   const page=await browser.newPage({viewport:{width:393,height:852},deviceScaleFactor:2,locale:'zh-CN',isMobile:true,hasTouch:true});
   const errors=[],ratios=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(6000);
   await page.route('**/*',async route=>{
     const r=route.request(),u=new URL(r.url());
     if(u.origin!==base){errors.push('External request');return route.abort()}
     if(u.pathname==='/login'){
       const image=u.searchParams.get('i');
       const body=fs.readFileSync(path.join(root,'.work/login-invalid.html'),'utf8').replace('<main class="cl-login"',
         '<span id="cl-wallpaper" hidden data-folder="clair" data-photo="'+image+'.png"></span><main class="cl-login"');
       return route.fulfill({contentType:'text/html; charset=utf-8',body});
     }
     if(u.pathname.includes('/clair/background/')){
       if(u.pathname.endsWith('/bands.png')){
         const raw=Buffer.alloc(393*852*3);
         for(let i=0;i<raw.length;i+=3)raw.fill((i/3%393)&8?240:32,i,i+3);
         const body=await sharp(raw,{raw:{width:393,height:852,channels:3}}).png().toBuffer();
         return route.fulfill({contentType:'image/png',body});
       }
       const background=photos[parseInt(path.basename(u.pathname))];
       const body=await sharp({create:{width:512,height:512,channels:3,background}}).png().toBuffer();
       return route.fulfill({contentType:'image/png',body});
     }
     return route.continue();
   });
   for(const colorScheme of ['dark','light']) {
     await page.emulateMedia({colorScheme,reducedMotion:'reduce',contrast:'no-preference'});
     for (let i=0;i<photos.length;i++) {
       await page.goto(base+'/login?i='+i);
       await page.waitForSelector('body.cl-photo .cl-optical-edge[data-ready]');
       const actual=await sample(page,['.cl-login h1','.cl-credentials span','#cl-login-error','.cl-submit']);
       assert.equal(actual.length,5);
       assert(actual.every(v=>v[0]>=4.5),JSON.stringify({engine,colorScheme,bg:photos[i],actual}));
       ratios.push(...actual.map(v=>v[0]));
       assert(await page.locator('.cl-login').evaluate(form=>
          [form,form.querySelector('button')].every(e=>getComputedStyle(e).backgroundImage==='none') &&
          [...form.querySelectorAll('label')].every(e=>getComputedStyle(e,'::before').content==='none')));
     }
     // Fine detail should survive in the lip but disappear under the form.
     await page.goto(base+'/login?i=bands');
     const levels=await page.locator('body.cl-photo .cl-optical-edge[data-ready]').evaluate(cv=>{
       function range(y){
         const row=cv.getContext('2d').getImageData(cv.width/2-100,y,200,1).data;
         const values=Array.from(row).filter((_,i)=>i%4===0);
         return Math.max(...values)-Math.min(...values);
       }
       return [range(2*devicePixelRatio),range(cv.height/2)];
     });
     assert(levels[0]>35 && levels[1]<8,engine+' rim and center ranges '+levels);
     await page.goto(base+'/cgi-bin/luci/admin/status/routesj');
     await page.waitForSelector('#cl-nav a[aria-current]',{state:'attached'});
     await page.tap('#cl-toggle');await page.waitForSelector('body.cl-drawer');
     assert(await page.locator('#cl-nav .cl-glyph').evaluateAll(symbols=>symbols.length>=4 &&
       symbols.every(n=>getComputedStyle(n).backgroundImage==='none'&&getComputedStyle(n).boxShadow==='none'
       &&getComputedStyle(n.querySelector('svg')).filter==='none'&&n.querySelector('svg[aria-hidden=true] path'))));
     const menu=page.locator('#cl-nav a[aria-current]');
     assert(await menu.evaluate(el=>getComputedStyle(el).boxShadow==='none'&&getComputedStyle(el).backgroundImage==='none'));
     const nav=page.locator('#cl-nav');
     await page.setViewportSize({width:320,height:568});
     await page.waitForSelector('#cl-nav[data-cl-below]:not([data-cl-above])');
     await nav.evaluate(n=>{n.scrollTop=n.scrollHeight});
     await page.waitForSelector('#cl-nav[data-cl-above]:not([data-cl-below])');
     await nav.evaluate(n=>{n.scrollTop=0});
     await page.setViewportSize({width:393,height:852});
     // Put a 4px stripe pattern behind the real panel, clear foreground
     // paint in a small region and measure residual pattern and transmission.
     await page.addStyleTag({content:'#cl-nav{visibility:hidden} #cl-workspace::after{content:"";position:fixed;inset:0;z-index:710;background:var(--test-bg)}'});
     async function band(bg) {
       await page.evaluate(v=>document.documentElement.style.setProperty('--test-bg',v),bg);
       await page.waitForTimeout(85);
       const px=await sharp(await page.screenshot({clip:{x:85,y:352,width:120,height:42},scale:'css'})).greyscale().raw().toBuffer();
       return [Math.max(...px)-Math.min(...px),px.reduce((a,b)=>a+b,0)/px.length];
     }
     const [ripple,mean]=await band('repeating-linear-gradient(90deg,black 0 4px,white 4px 8px)');
     const dark=await band('black'),light=await band('white');
     assert(ripple<8&&light[1]-dark[1]>24&&mean>dark[1]&&mean<light[1],JSON.stringify({engine,colorScheme,ripple,mean,dark,light}));
     console.log(engine,colorScheme,'residual stripe range',ripple,'background response',Math.round(light[1]-dark[1]));
     await page.emulateMedia({contrast:'more'});
     if(await page.evaluate(()=>matchMedia('(prefers-contrast:more)').matches)) {
       const a=await band('black'),b=await band('white');
       assert(Math.abs(a[1]-b[1])<=1,'Opaque surface is still transmitting the page');
     }
   }
   console.log('PASS',engine,ratios.length,'photo samples, min ratio',Math.min(...ratios));
   assert.deepEqual(errors,[]);
 } finally {await browser.close()}
}
(async()=>{for(const name of ['webkit','chromium'])await run(name)})().catch(e=>{console.error(e);process.exitCode=1;});
