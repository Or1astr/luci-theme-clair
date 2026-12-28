// Test a real LuCI status refresh with synthetic carrier data and make an
// isolated, interactive port preview. All requests are limited to the local lab.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), lab='http://127.0.0.1:8732';
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const playwright=require('playwright');
const source=path.join(root,'htdocs/luci-static/clair');
const out=path.join(root,'review');
const work=path.join(root,'.work','checks');
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(work,{recursive:true});
const bank='[data-cl-section="port-status"]';
const box=bank+' [data-cl-link]';
const file=path.join(out,'ports.html');
async function inspect(page,state,change,reduced){
  await page.waitForFunction(({selector,state})=>document.querySelectorAll(selector)[1]?.dataset.clLink===state,
    {selector:box,state},{timeout:11000});
  await page.waitForTimeout(270);
  const ports=await page.locator(box).evaluateAll(nodes=>nodes.map(n=>{
    const icon=n.querySelector('.cl-jack');
    const speed=n.querySelector('.ifacebox-body:nth-child(2) span');
    return {port:n.querySelector('.ifacebox-head').textContent,link:n.dataset.clLink,change:n.dataset.clChange||null,
      label:icon?.getAttribute('aria-label'),width:icon?.getBoundingClientRect().width,speed:speed?.textContent,
      cable:getComputedStyle(icon.querySelector('.cl-cable')).opacity,
      pins:getComputedStyle(icon.querySelector('.cl-pins')).opacity,
      motion:getComputedStyle(icon.querySelector('.cl-cable')).animationName,
      counters:n.querySelectorAll('.cl-total').length};
  }));
  assert.deepEqual(ports.map(n=>n.port),['eth0','eth1','eth2','eth3']);
  assert.deepEqual(ports.map(n=>n.link),['up',state,'up','down']);
  for (const item of ports) {
    const live=item.link==='up';
    assert.equal(item.change,item.port==='eth1'?change:null,JSON.stringify(ports));
    assert.equal(item.label,item.port+' '+(live?'已连接':'未连接'));
    assert.equal(item.cable,live?'1':'0');
    assert.equal(item.pins,live?'0':'1');
    assert.equal(item.counters,2);
    assert(item.width>=26);
    assert.equal(item.motion,reduced||!item.change?'none':'cl-insert');
    assert(live ? item.speed.includes('2.5') : item.speed==='未连接');
  }
  console.log('Link sample',ports[1].link,ports[1].speed,ports[1].motion);
}
async function simulate(engine,exportBook){
  const browser=await playwright[engine].launch(engine==='webkit'?{}:{channel:'chrome'});
  try{
    const errors=[];
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2,locale:'zh-CN',
      colorScheme:'light',reducedMotion:exportBook?'no-preference':'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    const standalone=require('node:url').pathToFileURL(file).href;
    await page.route('**/*',r=>new URL(r.request().url()).origin===lab || r.request().url()===standalone ?r.continue():r.abort());
    await page.goto(lab+'/cgi-bin/luci/admin/status/overview?cable=on');
    await page.waitForSelector(bank+' .cl-jack');
    assert.equal(await page.locator('.brand img, .cl-product').count(),0);
    assert.equal(await page.locator('.cl-arch').count(),2);
    const ids=await page.locator('.cl-arch').allTextContents();
    assert.deepEqual(ids,['x86/64','x86/64']);
    await page.waitForLoadState('networkidle');
    await inspect(page,'up',null,!exportBook);
    const read=async()=>page.locator(bank).evaluate(section=>{
      const clean=section.cloneNode(true);
      clean.removeAttribute('style');
      clean.querySelectorAll('img,.cbi-tooltip,.cbi-title [data-clickable],.zonebadge,.cl-rates').forEach(n=>n.remove());
      clean.querySelectorAll('[data-cl-change]').forEach(n=>n.removeAttribute('data-cl-change'));
      clean.querySelectorAll('[title]').forEach(n=>n.removeAttribute('title'));
      return clean.outerHTML;
    });
    const before=await read();
    const switchSample=val=>page.evaluate(v=>{
      const url=new URL(location.href);url.searchParams.set('cable',v);history.replaceState(null,'',url.pathname+url.search);
    },val);
    await switchSample('off');
    await inspect(page,'down','down',!exportBook);
    const after=await read();
    await page.waitForFunction(selector=>!document.querySelectorAll(selector)[1].dataset.clChange,box,{timeout:10000});
    await inspect(page,'down',null,!exportBook);
    await switchSample('on');
    await inspect(page,'up','up',!exportBook);
    assert.deepEqual(errors,[]);
    if (exportBook) {
      const css=['cascade.css','optics.css','widgets.css','jacks.css','details.css','readings.css'].map(name=>fs.readFileSync(path.join(source,name),'utf8')).join('\n')
        .replace(/url\("(ethernet|port-down)\.svg"\)/g,(_,file)=>
          'url("data:image/svg+xml;base64,'+fs.readFileSync(path.join(source,file+'.svg')).toString('base64')+'")')
        .replace(/url\(["']?[^()"']+\.(?:svg|webp)(?:#[\w-]+)?["']?\)/g,'none');
      const demo=fs.readFileSync(path.join(__dirname,'ports.html'),'utf8')
        .replace('/*STYLES*/',()=>css)
        .replace('/*RATES*/',()=>fs.readFileSync(path.join(source,'rates.js'),'utf8'))
        .replace('<!--CONNECTED-->',()=>before)
        .replace('<!--EMPTY-->',()=>after);
      assert(!demo.includes('<img') && !demo.includes('<form'));
      fs.writeFileSync(file,demo);
      await page.goto(standalone);
      await page.waitForSelector('#cable');
      // No history is preloaded. Wait for two samples, then verify that
      // the next real poll updates both traces without a cable action.
      await page.locator('.cl-rate-plot').waitFor();
      await page.waitForFunction(()=>document.querySelectorAll('.cl-rate-line[d]').length===2,null,{timeout:10000});
      const initial=await page.locator('.cl-rate-line').evaluateAll(lines=>lines.map(line=>line.getAttribute('d')));
      await page.waitForFunction(paths=>{
        const lines=[...document.querySelectorAll('.cl-rate-line[d]')];
        return lines.length===2 && lines.every((line,i)=>line.getTotalLength()>0 && line.getAttribute('d')!==paths[i]);
      },initial,{timeout:7500});
      assert.equal(await page.locator('.cl-rate-value small:not(:empty)').count(),2);
      await page.locator('#cable').click();
      await inspect(page,'down','down',false);
      await page.locator('#cable').click();
      await inspect(page,'up','up',false);
      await page.mouse.move(0,0);
      // Export a populated 30-second graph without seeding the demo with
      // synthetic history or changing the production sampling interval.
      await page.waitForFunction(()=>{
        const plot=document.querySelector('.cl-rate-plot');
        const lines=[...plot.querySelectorAll('.cl-rate-line[d]')];
        return lines.length===2 && lines.every(line=>line.getBBox().width>=plot.viewBox.baseVal.width-1);
      },null,{timeout:40000});
      await page.locator('#view').screenshot({path:path.join(out,'ports.png')});
      await page.setViewportSize({width:390,height:844});
      await page.locator('#mode').click();
      const origins=()=>page.locator('#view :is(.cl-total,.cl-direction)').evaluateAll(ns=>ns.map(n=>{
        const r=n.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y)];
      }));
      const first=await origins();
      assert.equal(first.length,16);
      for(let i=0;i<4;i++){
        await page.locator('#numbers').click();
        assert.deepEqual(await origins(),first);
      }
      await page.locator('#cable').click();
      await inspect(page,'down','down',false);
      for (const count of [2,6,8,4]){
        await page.locator('#counts [data-count="'+count+'"]').click();
        assert.equal(await page.locator(box).count(),count);
        assert.equal(await page.locator('.cl-port-head').count(),1);
        assert.equal(await page.locator('.cl-rate-title').count(),1);
        assert.equal(await page.locator(box).nth(1).getAttribute('data-cl-link'),'down');
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      // Moving a port back into the list can restart its link animation.
      await inspect(page,'down','down',false);
      await page.screenshot({path:path.join(work,'ports-mobile.png')});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      assert.deepEqual(errors,[]);
    }
    console.log('PASS',engine,'on → off → unchanged → on');
  }finally{await browser.close();}
}
(async()=>{await Promise.all([simulate('webkit',true),simulate('chromium',false)]);})().catch(err=>{console.error(err);process.exitCode=1;});
