// End-to-end checks for the standalone demo. No HTTP server, live router,
// persistent browser profile or account is involved.
const path=require('node:path'), fs=require('node:fs'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const pw=require('playwright');
const candidate=process.argv.includes('--draft')?'Preview.html':'Clair.html';
const entry=pathToFileURL(path.resolve(root,'review',candidate)).href;
const out=path.resolve(root,'.work/preview-check');
fs.mkdirSync(out,{recursive:true});
async function run(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 const problems=[];
 try{
 const mobile=process.argv.includes('--phone');
 const p=await b.newPage({locale:'zh-CN',viewport:mobile?{width:390,height:844}:{width:1440,height:925},
   colorScheme:mobile?'dark':'light',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
 p.setDefaultTimeout(4200);
 p.on('pageerror',e=>problems.push(e.stack||e.message));
 p.on('console',m=>{if(m.type()==='error')problems.push(m.text().slice(0,180));});
 p.on('request',r=>{if(!r.url().startsWith('data:')&&r.url()!==entry)problems.push(r.url().slice(0,120))});
 await p.route(/^https?:/,r=>r.abort());
 const snap=async name=>{
   await p.waitForTimeout(260);
   await p.screenshot({path:path.join(out,engine+'-'+name+'.png'),animations:'disabled'});
 };
 const click=async selector=>{
  const target=p.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  if(mobile)await target.tap();else await target.click();
 };
 const show=async id=>{
  await click('#pv-trigger');await click('#pv-menu [data-go="'+id+'"]');
  await p.waitForFunction(id=>document.body.dataset.scene===id,id);
 };
 const width=async label=>{
   const read=await p.evaluate(()=>{
     const root=document.documentElement;
     return [root.clientWidth,root.scrollWidth,document.querySelector('#cl-bar')?.scrollHeight,window.innerWidth];
   });
   assert(read[1]<=read[0]+1,label+' document overflow '+read.join(','));
 };
 const lens=async target=>{
   const backdrop=p.locator(target+' > .cl-backdrop');
   if(await backdrop.count()){
      await backdrop.waitFor();
      assert(await backdrop.evaluate(n=>getComputedStyle(n,'::before').backgroundSize==='cover'));
      return;
   }
   await p.waitForSelector(target+' .cl-optical-edge[data-ready]');
   const stats=await p.locator(target+' .cl-optical-edge').first().evaluate(c=>{
      const a=c.getBoundingClientRect();
      return [c.width,c.height,a.width,a.height,window.devicePixelRatio];
   });
   assert(Math.abs(stats[0]-stats[2]*stats[4])<2,target+' resolution mismatch '+stats);
 };
 const resize=async(w,h)=>{
   await p.setViewportSize({width:w,height:h});
   await p.waitForTimeout(100);
   await width('resized');
 };
 await p.goto(entry);
 await snap(mobile?'phone-login':'login');
 assert.equal(await p.locator('body.cl-auth input, body.cl-auth textarea, [data-screen]').count(),0);
 await lens('.cl-login');
 await width('login');
 await click('.cl-login .cl-submit');
 await p.waitForSelector('.cl-overview');
 const checkIcons=async()=>{
   const indicators=await p.evaluate(()=>{
      const glyphs=[...document.querySelectorAll('#topmenu > li > .cl-group .cl-glyph')];
      const fills=[...document.querySelectorAll('.cl-jack [fill^="url("],.cl-jack [stroke^="url("]')];
      return [glyphs.length,glyphs.every(el=>el.querySelectorAll('path').length>=3&&getComputedStyle(el).backgroundImage.includes('gradient')),
            fills.length,fills.every(el=>{
              const id=(el.getAttribute('fill')?.startsWith('url(')?el.getAttribute('fill'):el.getAttribute('stroke')).slice(5,-1);
              const ref=el.closest('svg').querySelector('[id="'+id+'"]');
              return ref&&ref.children.length>=3&&document.querySelectorAll('[id="'+id+'"]').length===1;
            })];
   });
   assert.deepEqual([indicators[0]>=5,indicators[1],indicators[2]>12,indicators[3]],[true,true,true,true],'icon layers '+indicators);
 };
 await checkIcons();
 if(!mobile)await lens('#cl-side');
 await snap(mobile?'phone-overview':'overview');
 assert.equal(await p.locator('.cl-jack').count(),4);
 assert.equal(await p.locator('.cl-arch').first().textContent(),'x86/64');
 await click('#pv-trigger');
 await snap('tools');
 await click('#pv-cable');
 await p.waitForTimeout(250);
 assert.equal(await p.locator('[data-cl-link="down"]').count(),2);
 await checkIcons();
 await click('#pv-trigger');await click('#pv-cable');
 await p.waitForTimeout(250);
 assert.equal(await p.locator('[data-cl-link="down"]').count(),1);
 await checkIcons();
 for (const [w,h] of [[375,812],[320,568],[768,1024],[850,810],[851,790],[1350,810],[390,844]]){
    await resize(w,h);
    assert.equal(await p.locator('#cl-toggle').getAttribute('aria-expanded'),String(w>850),'breakpoint '+w);
    await p.locator('#cl-side').waitFor({state:w>850?'visible':'hidden'});
    assert.equal(await p.locator('#cl-side').isVisible(),w>850,'side '+w);
    assert.equal(await p.locator('body').getAttribute('data-scene'),'overview');
 }
 await snap('resized');
 await click('#cl-toggle');await p.waitForSelector('body.cl-drawer');await snap('drawer');
 await p.locator('#cl-search').fill('接口');
 await click('#cl-results a[data-go="interfaces"]');
 await p.waitForSelector('#cbi-network-interface');
 await snap('interfaces');
 await width('interfaces');
 if(mobile){
   const icon=p.locator('#lan-ifc-devices .cbi-tooltip-container').first();
   assert.equal(await p.locator('.cbi-tooltip:visible').count(),0,'stale touch hint');
   await icon.tap();await icon.locator('.cbi-tooltip').waitFor({state:'visible'});
   await p.locator('#cl-title').tap();
   await icon.locator('.cbi-tooltip').waitFor({state:'hidden'});
 }
 await click('#cbi-network-lan button.cbi-button-edit');
 await p.waitForSelector('.modal.cl-sheet');
 await snap('edit');
 const selectDebug=await p.locator('.cl-sheet .cbi-dropdown li[data-value="br-lan"][selected]').first().evaluate(el=>{
    const results=[];
    for (const e of [el.querySelector('img'),el.querySelector('span'),el,el.parentElement,el.parentElement.parentElement,...Array.from(el.parentElement.parentElement.children)]) {
        const b=e.getBoundingClientRect(),s=getComputedStyle(e);
        results.push([e.tagName,e.className,Math.round(b.width),Math.round(b.height),s.flex,s.display,s.whiteSpace]);
    }
    return results;
 });
 assert(selectDebug[1][3]<=30, 'Device label wraps: '+JSON.stringify(selectDebug));
 console.log(engine,'Device label size',selectDebug[1].slice(2,4));
 // An open form should survive a window split or rotation, with its state
 // and focus boundary intact, even while navigating across the breakpoint.
 const field=p.locator('.modal.cl-sheet input[type="text"]:visible:enabled:not([readonly])').first();
 const original=await field.inputValue();
 await field.fill('192.0.2.11');
 for(const [w,h] of [[1024,768],[844,390],[390,844]]){
    await resize(w,h);
    assert.equal(await field.inputValue(),'192.0.2.11');
    assert.equal(await p.locator('#cl-workspace[inert]').count(),1);
    assert.equal(await p.locator('.cl-sheet').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 }
 await field.fill(original);
 await click('.modal.cl-sheet .button-row button:first-child');
 await p.waitForSelector('.modal.cl-sheet',{state:'detached'});
 await show('switches');
 const switchInput=p.locator('[data-widget-id$="cfg001.enable_server"]');
 await switchInput.waitFor({state:'visible'});
 assert.equal(await switchInput.getAttribute('role'),'switch');
 assert.equal(await switchInput.isChecked(),false);
 await switchInput.evaluate(el=>{
    window.inputEvents=[];
    for(const key of ['input','change']) el.addEventListener(key,()=>window.inputEvents.push(key));
 });
 const t=await switchInput.boundingBox();
 await p.mouse.move(t.x+5,t.y+t.height/2);
 await p.mouse.down();
 await p.mouse.move(t.x+t.width-6,t.y+t.height/2,{steps:6});
 await p.mouse.up();
 assert(await switchInput.isChecked());
 assert.deepEqual(await p.evaluate(()=>window.inputEvents),['input','change']);
 await switchInput.focus();await p.keyboard.press('Space');
 assert(!(await switchInput.isChecked()));
 const switchTitle='label[for="widget.cbid.system.cfg001.enable_server"]';
 await click(switchTitle);
 assert(await switchInput.isChecked());
 await click(switchTitle);
 assert(!(await switchInput.isChecked()));
 assert.equal(await p.evaluate(()=>window.inputEvents.filter(k=>k==='change').length),4);
 await snap('switches');
 await show('settings');
 await click('.cbi-tabmenu [data-tab="language"] a');
 await snap('language');
 await width('language');
 await show('changes');await p.waitForSelector('.uci-dialog');
 await snap('changes');
 await p.keyboard.press('Escape');
 await show('traffic');
 await p.waitForSelector('.ns-trend-chart');await snap('traffic');
 await width('traffic');
 await resize(1330,875);
 await lens('#cl-side');
 await click('#pv-trigger');await click('[data-color=dark]');
 await p.waitForSelector('html[data-darkmode="true"]');
 await snap('dark-traffic');
 await show('ap');await p.waitForSelector('.apm-card');
 await snap('ap');
 await click('.apm-clients-button');await p.waitForSelector('.modal-overlay-active .modal');
 await p.keyboard.press('Escape');
 await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
 for(const id of ['logs','kernel','routes','processes','firewall','diagnostics','apconfig','anti']){
   await p.keyboard.press('Control+k');
   await p.locator('#cl-search').fill(id);
   await click('#cl-results a[data-go="'+id+'"]');
   await p.waitForFunction(value=>document.body.dataset.scene===value,id);
   assert(!(await p.locator('#maincontent').innerText()).includes('[object HTML'),id+' invalid value');
   await width(id);
 }
 await show('overview');await p.waitForSelector('.cl-jack');
 await snap('dark-overview');
 await show('login');await lens('.cl-login');await snap('dark-login');
 await click('#pv-trigger');await click('[data-color=auto]');
 await p.emulateMedia({colorScheme:'light'});
 await p.waitForSelector('html[data-darkmode="false"]');
 await resize(390,844);await lens('.cl-login');await snap('login-narrow');
 await click('.cl-submit');
 await click('#cl-toggle'); await p.waitForSelector('body.cl-drawer');
 await resize(1420,860);
 assert.equal(await p.locator('body.cl-drawer').count(),0);
 assert.equal(await p.locator('#cl-workspace[inert]').count(),0);
 assert.deepEqual(problems,[]);
 console.log('PASS',engine, 'static preview login, live reflow, cable states, menu search, edit, tabs, plugins and color appearance; no external requests.');
 }catch(err){console.error(engine,err.message,problems.slice(0,4));process.exitCode=1;}finally{await b.close();}
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
