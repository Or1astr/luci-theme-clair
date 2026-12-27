/* A rendered login error and LuCI hostname validation. No login request,
 * credentials, commit or device connection. */
'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const root=path.resolve(__dirname,'..'), out=path.join(root,'.work/v015/recovery');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8732';
async function test(engine){
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 for(const [width,height,mode] of [[320,640,'light'],[393,852,'dark'],[852,393,'dark'],[1440,900,'light']]){
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<1024,hasTouch:true,locale:'zh-CN',colorScheme:mode});
  const key=engine+'-'+width+'-'+mode, errors=[];
  await ctx.route('**/*',r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==base||req.method()==='POST'&&u.pathname!=='/ubus/') {
      errors.push('blocked '+u.pathname);return r.abort();
   }
   if(u.pathname==='/login-error')return r.fulfill({path:path.join(root,'.work/login-invalid.html'),contentType:'text/html; charset=utf-8'});
   return r.continue();
  });
  const p=await ctx.newPage();p.setDefaultTimeout(4700);
  p.on('pageerror',e=>errors.push(e.message));
  const q=s=>p.locator(s).first(),snap=async s=>{
    await p.waitForTimeout(335);
    await p.screenshot({path:path.join(out,key+'-'+s+'.png'),animations:'disabled',caret:'hide'});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  try{
    await p.goto(base+'/login-error');
    const msg=q('#cl-login-error[role=alert]'),action=q('button.cl-submit');
    await msg.waitFor();
    assert.equal(await q('#luci_password').getAttribute('aria-describedby'),'cl-login-error');
    assert.equal(await q('#luci_password').inputValue(),'');
    await action.scrollIntoViewIfNeeded();
    await snap('feedback');
    const box=await action.boundingBox(),notice=await msg.boundingBox();
    assert(box.y+box.height<=height+1&&box.height>=44);
    assert(notice.y+notice.height<=box.y+1,'Login action obscures alert');
    await p.goto(base+'/cgi-bin/luci/admin/system/system');
    await q('.cl-time-band').waitFor();
    const host=q('#view [data-name=hostname] input');
    const prev=await host.inputValue();
    await host.evaluate(n=>n.scrollIntoView({block:'center'}));
    await host.fill('not a name!');
    await host.press('ArrowLeft');
    await q('#view [data-name=hostname] input.cbi-input-invalid').waitFor();
    await host.evaluate(n=>n.scrollIntoView({block:'center'}));
    await snap('invalid');
    const h=await host.boundingBox();
    assert(h.y>40&&h.y+h.height<height-10,'Error should remain in the reading area');
    const note=q('[data-name=hostname] .cl-validation');
    assert.equal(await note.textContent(),await host.getAttribute('data-tooltip'));
    assert.equal(await host.getAttribute('aria-invalid'),'true');
    assert((await host.getAttribute('aria-describedby')).split(' ').includes(await note.getAttribute('id')));
    const alert=await note.boundingBox(),next=await q('[data-name=description] .cbi-value-title').boundingBox();
    assert(alert.y>=h.y+h.height-1&&alert.y+alert.height<=next.y+1,'Error covers an adjacent field');
    assert.equal(await p.locator('body > .cbi-tooltip.error:visible').count(),0);
    await host.fill(prev);
    await host.press('ArrowLeft');
    await p.waitForFunction(()=>!document.querySelector('[data-name=hostname] .cbi-input-invalid'));
    assert.equal(await host.inputValue(),prev);
    assert.equal(await note.count(),0);
    assert.equal(await host.getAttribute('aria-invalid'),null);
    await snap('corrected');
    assert.deepEqual(errors,[]);
    console.log('PASS',key,'alert, focus and corrected input');
  }catch(e){console.error('FAIL',key,e.message.slice(0,220),errors);process.exitCode=1;await snap('failure');}
  finally{await ctx.close()}
 }
 }finally{await browser.close()}
}
(async()=>{for(const engine of ['webkit','chromium']) await test(engine)})().catch(e=>{console.error(e);process.exitCode=1});
