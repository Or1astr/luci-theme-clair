/* Check the real theme's resolution selection, optical layer and fallbacks.
 * Only the synthetic loopback LuCI fixture is accessible to these pages. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const playwright=require(process.env.PLAYWRIGHT_PATH||'playwright'),sharp=require('sharp');
const base='http://127.0.0.1:8732';
const source=(portrait,dark,hd)=>'optics'+(dark?'-dark':'')+(portrait?'-portrait':'')+(hd?'-hd':'')+'.webp';
async function check(engine){
 const b=await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try {
  for(const dpr of [1,2,3]) {
    const sizes=dpr===3?[[440,956],[956,440],[320,568]]:[[1440,900],[390,844],[851,790],[768,1024],[1380,820]];
    const c=await b.newContext({viewport:{width:sizes[0][0],height:sizes[0][1]},locale:'zh-CN',deviceScaleFactor:dpr,colorScheme:'light',isMobile:dpr===3,hasTouch:dpr===3});
    const p=await c.newPage();
    const problems=[],seen=[];
    p.setDefaultTimeout(6500);
    await c.route('**/*',r=>{
       const url=new URL(r.request().url());
       if(url.origin!==base){problems.push('external '+url.origin);return r.abort();}
       if(url.pathname.endsWith('.webp'))seen.push(path.basename(url.pathname));
       return r.continue();
    });
    p.on('pageerror',e=>problems.push(e.message));
    p.on('response',r=>{if(r.status()>=400)problems.push(r.status()+' '+r.url());});
    const checkArt=async(w,h,dark)=>{
       const file=source(h>=w,dark,dpr>1||w>(h>=w?1120:2240)||h>(h>=w?2364:1400));
       await p.waitForFunction(name=>getComputedStyle(document.body,'::before').backgroundImage.includes('/'+name),file);
       await p.waitForTimeout(150);
       await p.waitForFunction(()=>{
         const el=document.querySelector('.cl-login'),cv=el?.querySelector('canvas.cl-optical-edge[data-ready]');
         if(!cv)return false;
         const box=el.getBoundingClientRect();
         return Math.abs(cv.width-box.width*devicePixelRatio)<2&&Math.abs(cv.height-box.height*devicePixelRatio)<2;
       });
       const state=await p.evaluate(()=>{
         const cv=document.querySelector('canvas.cl-optical-edge'),ctx=cv.getContext('2d');
         const sample=(x,y)=>[...ctx.getImageData(x,y,1,1).data];
         const sampleA=sample(cv.width/2,cv.height/2),sampleB=sample(cv.width/2,2);
         const form=document.querySelector('.cl-submit').getBoundingClientRect();
         return {count:document.querySelectorAll('canvas.cl-optical-edge').length,
           corner:sample(0,0)[3],boxShadow:getComputedStyle(cv.parentElement).boxShadow,
           shadow:getComputedStyle(cv).filter,
           width:document.documentElement.scrollWidth,view:document.documentElement.clientWidth,
           form:form.width,mid:sampleA,rim:sampleB,scheme:document.documentElement.dataset.darkmode,
           focus:document.querySelector('#luci_password').type};
       });
       assert.equal(state.scheme,String(dark));
       assert.equal(state.focus,'password');
       assert(state.width<=state.view+1&&state.form>140,JSON.stringify(state));
       assert.equal(state.count,1);
       assert.equal(state.corner,0);
       assert.equal(state.boxShadow,'none','a second corner contour would be visible');
       assert.match(state.shadow,/drop-shadow/,'shadow must follow the optical alpha');
       assert.equal(state.mid[3],255);
       assert.notDeepEqual(state.mid,state.rim);
       assert.equal(state.mid[0]<130,dark);
       assert(seen.includes(file),'Artwork not loaded '+file+' '+JSON.stringify(seen));
    };
    await p.goto(base+'/login');
    await checkArt(...sizes[0],false);
    assert.deepEqual([...new Set(seen)],[source(dpr===3,false,dpr>1)]);
    if(dpr===1){
       const login=p.locator('.cl-login'),r=await login.boundingBox();
       const surface=async()=>login.evaluate(n=>{
          const css=getComputedStyle(n);
          const canvas=n.querySelector('canvas');
          return [css.backgroundImage,getComputedStyle(n,'::before').backgroundImage,
             n.style.getPropertyValue('--cl-light-x'),...canvas.getContext('2d').getImageData(38,4,1,1).data];
       });
       const original=await surface();
       assert.deepEqual(original.slice(0,3),['none','none','']);
       await p.mouse.move(r.x+35,r.y+39);
       await p.waitForTimeout(80);
       assert.deepEqual(await surface(),original,'A cursor must not paint a spotlight over the form');
       await p.emulateMedia({reducedMotion:'reduce'});
       await p.mouse.move(r.x+55,r.y+60);
       await p.waitForTimeout(60);
       assert.equal(await login.evaluate(el=>el.style.getPropertyValue('--cl-light-x')),'');
       await p.emulateMedia({contrast:'more',reducedMotion:'no-preference'});
       if(await p.evaluate(()=>matchMedia('(prefers-contrast: more)').matches)){
          await p.waitForSelector('.cl-optical-edge',{state:'detached'});
          assert.equal(await login.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
          assert.equal(await p.evaluate(()=>getComputedStyle(document.body,'::before').display),'none');
       }
       await p.emulateMedia({contrast:'no-preference'});
       await checkArt(...sizes[0],false);
    }
    for(const [w,h] of sizes) {
       await p.setViewportSize({width:w,height:h});
       await checkArt(w,h,false);
       await p.emulateMedia({colorScheme:'dark'});await checkArt(w,h,true);
       await p.emulateMedia({colorScheme:'light'});await checkArt(w,h,false);
    }
    // A router may be named by the owner. Chrome/Safari text scaling and
    // a 63-character hostname mustn't push the submit button off the page.
    await p.setViewportSize({width:320,height:568});
    await p.evaluate(()=>{
       document.querySelector('.cl-login h1').textContent='a'.repeat(63);
       document.documentElement.style.fontSize='22px';
    });
    const go=p.locator('.cl-submit');
    await go.scrollIntoViewIfNeeded();
    await p.waitForTimeout(180);
    assert(await go.evaluate(el=>{
      const b=el.getBoundingClientRect();
      return document.documentElement.scrollWidth<=innerWidth+1&&b.bottom<=innerHeight+1&&b.top>=0&&b.width>=110;
    }),'Long hostname/large text overflow');
    assert.deepEqual(problems,[]);
    console.log('PASS',engine,dpr+'x',sizes.length+' sizes, graphics',Array.from(new Set(seen)).join(', '));
    await c.close();
  }
 } finally {await b.close();}
}
(async()=>{
 for (const dark of [false,true]) for(const portrait of [false,true]) for(const hd of [false,true]){
  const file=source(portrait,dark,hd);
  const meta=await sharp(path.join(root,'htdocs/luci-static/clair',file)).metadata();
  assert(meta.hasProfile&&meta.space==='srgb',file+' sRGB color profile');
  assert.deepEqual([meta.width,meta.height],portrait?(hd?[1600,3376]:[1120,2364]):(hd?[5120,3200]:[2240,1400]),file);
 }
 for (const engine of ['webkit','chromium']) await check(engine);
})().catch(e=>{console.error(e);process.exitCode=1;});
