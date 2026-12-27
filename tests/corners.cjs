/* Verify contour geometry against the actual layout at multiple scales. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'.work/corners');fs.mkdirSync(out,{recursive:true});
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const pw=require('playwright'),lab='http://127.0.0.1:8732';
const arg=process.argv.slice(2);
const selectors=['.cl-login','.cl-login .cl-credentials','.cl-login .cl-submit','#cl-side','#cl-workspace',
 '#cl-bar .cl-icon','#cl-bar #indicators [data-indicator]','.cbi-page-actions','.cbi-page-actions>.btn',
 '.modal.cl-sheet','.modal .button-row button','.modal.uci-dialog','.modal.uci-dialog .button-row .btn',
 '#cbi-network-lan .cbi-section-actions button'];
async function check(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
  const p=await b.newPage({viewport:{width:1440,height:900},locale:'zh-CN',colorScheme:'light'});
  p.setDefaultTimeout(8000);
  await p.route('**/*',r=>new URL(r.request().url()).origin===lab?r.continue():r.abort());
  const supported=await p.evaluate(()=>({
      corner:CSS.supports('corner-shape','superellipse(1.28)'),
      shape:CSS.supports('clip-path','shape(from 10px 0, line to 100% 0, line to 0 100%,close)'),
      path:CSS.supports('clip-path','path("M0 0H60V40Z")'),ua:navigator.userAgent
  }));
  console.log(engine,supported);
  if(arg.includes('--features'))return;
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const shot=async name=>{
    await p.mouse.move(2,2);await p.waitForTimeout(300);
    const state=await p.evaluate(selectors=>{
       const doc=document.documentElement;
       const boxes=Object.fromEntries(selectors.map(s=>[s,[...document.querySelectorAll(s)].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden').map(n=>{
          const r=n.getBoundingClientRect(),cs=getComputedStyle(n);
          return [n.getAttribute('aria-label')||n.innerText.trim().slice(0,18),...[r.x,r.y,r.width,r.height,parseFloat(cs.borderTopLeftRadius)].map(Math.round),cs.cornerShape||'-',cs.clipPath.slice(0,12)];
       })]).filter(([s,vals])=>vals.length));
       return {width:doc.clientWidth,scroll:doc.scrollWidth,boxes};
    },selectors);
    const where=path.join(out,[engine,'-'+name].join(''));
    fs.writeFileSync(where+'.json',JSON.stringify(state,null,2));
    assert(state.scroll<=state.width+1,name+' document overflow');
    if(name.startsWith('login-')){
      const contour=await p.evaluate(()=>{
        const card=document.querySelector('.cl-login'),canvas=card.querySelector('canvas');
        const inner=document.querySelector('.cl-credentials'),button=document.querySelector('.cl-submit');
        const cs=getComputedStyle(card),ic=getComputedStyle(inner);
        const a=card.getBoundingClientRect(),b=button.getBoundingClientRect();
        return [parseFloat(cs.borderBottomLeftRadius),b.height/2+parseFloat(cs.paddingBottom),
                a.right-b.right,b.left-a.left,ic.clipPath,canvas.getContext('2d').getImageData(0,0,1,1).data[3]];
      });
      assert(Math.abs(contour[0]-contour[1])<1.2&&Math.abs(contour[2]-contour[3])<1.2,'Concentric login geometry');
      if(supported.shape)assert(contour[4]!=='none'&&contour[5]===0,'Smooth glass silhouette');
    }
    if(name.startsWith('sheet-')){
      const d=await p.evaluate(()=>{
        const sheet=document.querySelector('.modal.cl-sheet'),b=sheet.getBoundingClientRect();
        const [x,s]=[...sheet.querySelectorAll(':scope > .button-row > button')].map(n=>n.getBoundingClientRect());
        const h=sheet.querySelector('h4').getBoundingClientRect();
        return [Math.abs(x.left-b.left-(b.right-s.right)),Math.abs(x.y+x.height/2-s.y-s.height/2),
                x.right<=h.left+1&&h.right<=s.left+1];
      });
      assert(d[0]<1.2&&d[1]<1.2&&d[2],name+' button alignment '+JSON.stringify(d));
    }
    await p.screenshot({path:where+'.png',animations:'disabled',caret:'hide'});
  };
  for(const [w,h] of [[1440,900],[390,844],[320,568],[851,825]]){
     if(arg.some(a=>/^\d+$/.test(a))&&!arg.includes(''+w))continue;
     await p.setViewportSize({width:w,height:h});
     await p.goto(lab+'/login');
     await p.waitForSelector('canvas[data-ready]');await shot('login-'+w);
     await p.goto(lab+'/cgi-bin/luci/admin/network/network');
     await p.waitForSelector('#cbi-network-lan .cbi-button-edit');await shot('interfaces-'+w);
     await p.locator('#cbi-network-lan .cbi-button-edit').first().click();
     await p.waitForSelector('.modal.cl-sheet');await shot('sheet-'+w);
     await p.goto(lab+'/cgi-bin/luci/admin/system/system?pending=1');
     await p.waitForSelector('#cbi-system-system');await shot('settings-'+w);
     await p.locator('.cbi-tabmenu [data-tab="timesync"] a').first().click();
     await shot('time-'+w);
     await p.locator('#indicators [data-indicator="uci-changes"]').click();
     await p.waitForSelector('.uci-dialog');await shot('confirm-'+w);
  }
  assert.deepEqual(errors,[]);
 }finally{await b.close();}
}
(async()=>{for(const engine of ['webkit','chromium'])if(!arg.includes('--webkit')||engine==='webkit')await check(engine)})().catch(err=>{console.error(err);process.exitCode=1;});
