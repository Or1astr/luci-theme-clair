/* Relative luminance for fixed tokens, plus browser-composited sampling
 * underneath the actual glyph locations on the synthetic login and overview.
 * Uses only a private headless context and the project's loopback lab. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const playwright=require(process.env.PLAYWRIGHT_PATH||'playwright'),sharp=require('sharp');
const base='http://127.0.0.1:8732';
const pairs=[['text','canvas'],['text','surface'],['secondary','canvas'],['secondary','surface'],['accent','canvas'],
             ['on-primary','primary'],['warning','warning-fill'],['success','success-fill'],['danger','danger-fill']];
function rgb(value){return value.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number);}
function lum(val) {
  const [r,g,b]=val.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
function ratio(val,bg){const a=lum(val),b=lum(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}
const fixed=async p=>{
 const values=await p.evaluate(pairs=>{
   const probe=document.createElement('span'),colors={};document.body.append(probe);
   for(const name of new Set(pairs.flat())){probe.style.color='var(--'+name+')';colors[name]=getComputedStyle(probe).color;}
   probe.remove();return colors;
 },pairs);
 return Math.min(...pairs.map(([f,b])=>ratio(rgb(values[f]),rgb(values[b]))));
};
async function sample(p,selectors) {
 const points=await p.evaluate(selectors=>{
   const text=[];
   for(const sel of selectors) for(const node of document.querySelectorAll(sel)){
     const s=getComputedStyle(node),range=document.createRange();
     if(!node.checkVisibility?.()&&(!node.getClientRects().length||s.visibility==='hidden'))continue;
     const child=[...node.childNodes].find(e=>e.nodeType===3&&e.data.trim());
     if(!child)continue;
     range.selectNode(child);
     const rc=range.getBoundingClientRect();
     if(rc.left<0||rc.top<0||rc.right>innerWidth||rc.bottom>innerHeight||rc.height<1)continue;
     if(!node.contains(document.elementFromPoint(rc.x+rc.width/2,rc.y+rc.height/2)))continue;
     text.push({sel,fg:s.color,x:rc.x,y:rc.y,w:rc.width,h:rc.height,word:child.data.trim().slice(0,18)});
   }
   return text;
 },selectors);
 // Remove only the paint of the text, retaining layout, fills, borders and shadows.
 const style=await p.addStyleTag({content:'body * {-webkit-text-fill-color: transparent!important; text-shadow:none!important; caret-color:transparent!important}'});
 const {data,info}=await sharp(await p.screenshot({animations:'disabled',scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
 await style.evaluate(el=>el.remove());
 const results=points.map(({sel,fg,x,y,w,h,word})=>{
    let min=Infinity;
    for(const fx of [.1,.34,.5,.66,.9])for(const fy of [.22,.5,.78]){
       const idx=(Math.floor(y+h*fy)*info.width+Math.floor(x+w*fx))*3;
       const bg=[data[idx],data[idx+1],data[idx+2]];
       min=Math.min(min,ratio(rgb(fg),bg));
    }
    return [Number(min.toFixed(3)),sel,word];
 });
 return results.sort((a,b)=>a[0]-b[0]);
}
module.exports={sample};
if(require.main===module)(async()=>{
 let low=[],all=[];
 for(const engine of ['webkit','chromium']){
  const b=await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
  try{
   for(const colorScheme of ['light','dark'])for(const [width,height] of [[1440,900],[390,844]]){
    const p=await b.newPage({colorScheme,viewport:{width,height},locale:'zh-CN',isMobile:width<500,hasTouch:width<500});
    await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    await p.goto(base+'/login');
    await p.waitForSelector('.cl-optical-edge[data-ready]');
    const tokenMin=await fixed(p);
    assert(tokenMin>=4.5,'Fixed color contrast '+tokenMin);
    const samples=await sample(p,['.cl-login h1','.cl-credentials label span','.cl-submit']);
    assert.equal(samples.length,4);
    if(width>850){
       await p.locator('.cl-submit').hover();
       await p.waitForTimeout(240);
       samples.push(...(await sample(p,['.cl-submit'])).map(([v,s,w])=>[v,s+':hover',w]));
       await p.goto(base+'/cgi-bin/luci/admin/system/system');
       await p.waitForSelector('body > .cl-workspace-glass[data-ready]');
       await p.waitForSelector('.cl-time-band');
       await p.waitForTimeout(250);
       const settings=await sample(p,['#cl-title','.cl-wall-time','.cl-calendar','.cbi-tabmenu a',
          '.cl-sync summary','.cl-group-name','.cl-form-group .cbi-value-title',
          '.cl-form-group .cbi-value-description','#cl-footer a','.cbi-button-reset','.cbi-button-save']);
       assert(settings.length>=15,'too few system settings sampled');
       samples.push(...settings);
    }
    await p.goto(base+'/');await p.waitForSelector('.cl-jack');
    if(width>850)await p.waitForSelector('.cl-optical-edge[data-ready]');
    await p.waitForTimeout(170);
    samples.push(...await sample(p,['.brand span','#cl-nav .cl-group > span:last-child','#cl-nav a[aria-current]','#cl-exit a',
       '#cl-title','.cl-arch','.cl-rate-label','.cl-rate-toggle span','.cl-rate-source','.cl-rate-ticks bdi',
       '.cl-rate-total span','.cl-rate-total bdi','.cl-rate-value b','.cl-rate-value small']));
    // A fixed wallpaper mask covers the desktop window's bottom edge.
    // Bring every system row into the reading area before sampling it.
    await p.locator('.cl-device-table').first().evaluate(el=>el.scrollIntoView({block:'center'}));
    await p.waitForTimeout(180);
    const system=await sample(p,['[data-cl-field] .td:first-child','[data-cl-field] .td:last-child',
        'button.cl-sensors bdi','button.cl-sensors span']);
    assert(system.some(([,selector])=>selector==='button.cl-sensors span'),'missing frequency label');
    samples.push(...system);
    for(const [anchor,labels] of [
      ['.cl-ram',['[data-cap] .td:first-child','.cl-ram .cl-cap-value','.cl-ram .cl-cap-of','.cl-ram .cl-cap-pct']],
      ['.cl-up-group',['.cl-up-interface','.cl-up-kind','.cl-uplink .cl-up-value','.cl-up-stat summary strong']],
      ['.cl-volumes',['.cl-volumes .td:first-child','.cl-volumes .cl-cap-value','.cl-volumes .cl-cap-of','.cl-volumes .cl-cap-pct']],
      ['.cl-port-list',['.cl-port-head span','.ifacebox[data-cl-link] .cl-speed','.ifacebox[data-cl-link] .cl-total']]
    ]){
      await p.locator(anchor).first().evaluate(el=>el.scrollIntoView({block:'center'}));
      await p.waitForTimeout(180);
      const values=await sample(p,labels);
      assert(values.length,anchor+' was not sampled');
      samples.push(...values);
    }
    if(width<=850) {
       await p.evaluate(()=>scrollTo(0,0));
       await p.tap('#cl-toggle');
       await p.waitForTimeout(350);
       samples.push(...await sample(p,['.brand span','#cl-nav .cl-group > span:last-child','#cl-nav a','#cl-exit a']));
    }
    const lowHere=samples.filter(v=>v[0]<4.5);low.push(...lowHere);all.push(...samples);
    console.log(engine,width,colorScheme,'tokens',tokenMin.toFixed(2),'samples',samples.length,'min',Math.min(...samples.map(v=>v[0])),JSON.stringify(lowHere.slice(0,5)));
    await p.close();
   }
  }finally{await b.close();}
 }
 assert.equal(low.length,0,JSON.stringify(low.slice(0,10)));
 console.log('PASS',all.length,'label areas on sample views, minimum',Math.min(...all.map(v=>v[0])));
})().catch(e=>{console.error(e);process.exitCode=1;});
