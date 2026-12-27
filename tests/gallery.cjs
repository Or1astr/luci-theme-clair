// Smoke-test the exported, fully offline design book, including every image.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const playwright=require('playwright');
const entry=pathToFileURL(path.join(root,'review','Gallery.html')).href;
const demo=pathToFileURL(path.join(root,'review','ports.html')).href;
const tmp=path.join(root,'.work/checks');
fs.mkdirSync(tmp,{recursive:true});
async function test(engine){
  const b=await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
  try{
    const page=await b.newPage({viewport:{width:1420,height:990},locale:'zh-CN'});
    const issues=[];
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>issues.push(String(e)));
    page.on('request',req=>{if(!req.url().startsWith('data:')&&req.url()!==entry&&req.url()!==demo)issues.push(req.url().slice(0,120));});
    await page.route(/^https?:/,r=>r.abort());
    await page.goto(entry);
    const a=await page.evaluate(async()=>{
      const img=document.querySelector('#shot');
      await img.decode();
      const labels=[...document.querySelector('#route').options].map(o=>o.textContent);
      let decoded=0;
      for(const page of Object.values(frames)){
        for(const key of ['desktop-light','desktop-dark','phone-light','phone-dark']){
          const i=new Image();
          i.src=page[key];await i.decode();
          if(i.width!==(key.startsWith('phone')?1320:5120)||i.height!==(key.startsWith('phone')?2868:3200))
             throw Error('Resolution mismatch on '+page.label+key);
          decoded++;
        }
      }
      return {labels,decoded};
    });
    assert.equal(a.decoded,120);
    assert.equal(a.labels.length,30);
    const shot=async name=>{
      await page.evaluate(async()=>{await document.getElementById('shot').decode();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
      await page.screenshot({path:path.join(tmp,engine+'-book-'+name+'.png')});
    };
    await shot('home');
    await page.locator('#next').click();
    assert.equal(await page.locator('#route').inputValue(),'network');
    await page.locator('button[data-color="dark"]').click();
    await page.locator('#route').selectOption('editor');
    assert.equal(await page.locator('button[data-screen]').count(),0);
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.getElementById('shot').naturalWidth===1320);
    assert.equal(await page.locator('#route').inputValue(),'editor');
    await shot('editor');
    await page.locator('#picture').click();
    assert.equal(await page.locator('#picture.full').count(),1);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#picture.full').count(),0);
    await page.locator('button[data-color="light"]').click();
    await page.locator('#route').selectOption('changes');
    await shot('confirm');
    await page.setViewportSize({width:320,height:568});
    await page.locator('#back').click();
    assert.equal(await page.locator('#route').inputValue(),'options');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('#route').inputValue(),'switches');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.setViewportSize({width:1320,height:850});
    await page.waitForFunction(()=>document.getElementById('shot').naturalWidth===5120);
    await page.locator('#route').selectOption('editor');
    await shot('sheet');
    await page.goto(demo);
    assert.equal(await page.locator('#view [data-cl-link="up"]').count(),3);
    await page.locator('#cable').click();
    await page.waitForTimeout(270);
    assert.equal(await page.locator('#view [data-cl-link="down"]').count(),2);
    const jack=page.locator('#view .cl-jack').nth(1);
    assert.equal(await jack.getAttribute('aria-label'),'eth1 未连接');
    assert.equal(await jack.locator('.cl-cable').evaluate(e=>getComputedStyle(e).opacity),'0');
    await page.locator('#mode').click();
    await page.locator('#cable').click();
    await page.waitForTimeout(270);
    assert.equal(await jack.getAttribute('aria-label'),'eth1 已连接');
    assert.equal(await jack.locator('.cl-cable').evaluate(e=>getComputedStyle(e).opacity),'1');
    assert.deepEqual(issues,[]);
    console.log(engine,a.decoded,'frames OK. Zoom, auto-sizing, appearance and page selection OK. Zero external requests.');
  } finally{await b.close();}
}
(async()=>{for(const engine of ['webkit','chromium'])await test(engine);})().catch(e=>{console.error(e);process.exitCode=1;});
