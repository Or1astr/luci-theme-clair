/* Test press, release, selection and password-painting without any
 * credentials. The browser is constrained to the local synthetic fixture. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v015/motion');
fs.mkdirSync(out,{recursive:true});process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8732';
const login=base+'/login';
async function run(engine){
 const b=await pw[engine].launch(engine==='chromium'?{headless:true,channel:'chrome'}:{headless:true});
 const errs=[];
 try{
 for (const mode of ['dark','light']){
  const ctx=await b.newContext({viewport:{width:393,height:852},colorScheme:mode,locale:'zh-CN',isMobile:true,hasTouch:true});
  await ctx.route('**/*',r=>{const req=r.request();
    if(new URL(req.url()).origin===base&&!(req.url()===login&&req.method()!=='GET'))return r.continue();
    errs.push('blocked '+req.method()+' '+req.url().slice(0,80));return r.abort();
  });
  const p=await ctx.newPage();p.setDefaultTimeout(6500);p.on('pageerror',e=>errs.push(e.message));
  const q=s=>p.locator(s).first(), rest=t=>p.waitForTimeout(t), tap=s=>q(s).tap();
  const shot=async id=>p.screenshot({path:path.join(out,engine+'-'+mode+'-'+id+'.png'),caret:'hide'});
  const events=async()=>p.evaluate(()=>window.motionEvents||[]);
  const watch=()=>p.evaluate(()=>{
    window.motionEvents=[];
    document.addEventListener('animationstart',e=>window.motionEvents.push('css '+e.animationName),true);
    document.addEventListener('transitionrun',e=>window.motionEvents.push('transition '+e.propertyName),true);
    const orig=Element.prototype.animate;
    Element.prototype.animate=function(ks,options){
      window.motionEvents.push('waapi '+Object.keys(ks[0]).sort().join(',')+' '+options.duration);return orig.call(this,ks,options);
    };
  });
  await p.goto(login);
  await q('.cl-login canvas[data-ready]').waitFor();await watch();
  const username=q('#luci_username');
  assert.equal(await username.getAttribute('autocomplete'),'username');
  assert.equal(await q('#luci_password').getAttribute('autocomplete'),'current-password');
  await tap('#luci_username');await rest(75);
  assert(await username.evaluate(n=>n===document.activeElement));
  assert((await events()).some(v=>v.includes('transition')||v.includes('scale')));
  await rest(230);await shot('focus');
  const vals=await username.evaluate(el=>{
   const s=getComputedStyle(el);
   return [s.caretColor,s.backgroundColor,s.webkitTapHighlightColor,s.color,parseFloat(s.fontSize)];
  });
  assert(vals[4]>=16);
  if(engine==='chromium'){
    const cdp=await ctx.newCDPSession(p);
    await cdp.send('DOM.enable');await cdp.send('CSS.enable');
    const {root:doc}=await cdp.send('DOM.getDocument');
    const fields=['#luci_username','#luci_password'];
    const ids=[];
    for(const selector of fields){
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:doc.nodeId,selector});
      ids.push(nodeId);
      await cdp.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['autofill']});
    }
    await rest(150);
    for (const field of fields) {
      const paint=await q(field).evaluate(n=>{const s=getComputedStyle(n);
        return {active:n.matches(':autofill'),shadow:s.boxShadow,ink:s.webkitTextFillColor,
          fill:getComputedStyle(n.closest('.cl-credentials')).backgroundColor}});
      assert(paint.active,JSON.stringify(paint));
      assert(paint.shadow.includes('inset')&&!paint.ink.includes('0, 0, 0, 0'),JSON.stringify(paint));
      assert(paint.shadow.includes(paint.fill),'Autofill must blend into the field group');
      const channels=paint.fill.match(/\d+/g).map(Number);
      assert(channels[2]>channels[0],'Unexpected warm autofill background');
      console.log(engine,mode,field,'simulated :autofill',paint.fill);
    }
    await shot('autofill');
    for (const nodeId of ids) await cdp.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
    await cdp.detach();
  }
  await tap('#luci_password');await rest(90);assert(await q('#luci_password').evaluate(n=>n===document.activeElement));
  assert(await p.locator('.cl-login .cl-credentials label').evaluateAll(nodes=>nodes.every(n=>
    ['none','normal'].includes(getComputedStyle(n,'::after').content))),'Unexpected focus stripe');
  await rest(180);await shot('password');
  const button=q('.cl-submit'),box=await button.boundingBox();
  await p.mouse.move(box.x+16,box.y+16);await p.mouse.down();await rest(80);
  assert(await button.evaluate(el=>el.hasAttribute('data-cl-down')&&parseFloat(getComputedStyle(el).scale)<.999));
  await p.mouse.move(1,3);await p.mouse.up();await rest(260);
  assert.equal(await p.locator('[data-cl-down]').count(),0);
  await p.goto(base+'/cgi-bin/luci/admin/system/system');await q('.cl-time-band').waitFor();await rest(330);await watch();
  await tap('.cbi-tabmenu [data-tab=timesync] a');await rest(70);
  const switched=await events();
  assert(switched.includes('css cl-glide'),'No sliding tab in '+engine+' '+JSON.stringify(switched.slice(-14)));
  await shot('sliding');
  await rest(370);assert.equal(await p.locator('[data-cl-glide]').count(),0);
  assert(await q('[data-tab="timesync"][data-tab-active=true]').isVisible());
  await tap('.cbi-tabmenu [data-tab=general] a');await rest(340);
  await tap('.cl-sync summary');await rest(85);assert((await events()).includes('css cl-reveal'));
  await p.keyboard.press('Escape');await rest(240);
  await tap('#cl-toggle');await q('body.cl-drawer').waitFor();await rest(250);
  await tap('#topmenu .cl-group:has(.cl-network)');await rest(70);
  assert((await events()).includes('css cl-group-in'));
  await p.keyboard.press('Escape');await rest(330);
  await p.emulateMedia({reducedMotion:'reduce'});await rest(70);
  await p.evaluate(()=>window.motionEvents=[]);
  await tap('.cbi-tabmenu [data-tab=timesync] a');await rest(80);
  assert(!(await events()).some(s=>s.startsWith('css cl-')||s.startsWith('waapi')),'Reduced motion '+JSON.stringify(await events()));
  assert.equal(await p.locator('[data-cl-down],[data-cl-glide]').count(),0);
  console.log('PASS',engine,mode,'focus, press, pan cancel, tabs, disclosure, sidebar, reduced motion');
  await ctx.close();
 }
 assert.deepEqual(errs,[]);
 }finally{await b.close()}
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
