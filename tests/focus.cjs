/* Check the native LuCI sheet focus and cancellation path. Only lab pages. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
if(!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync(path.join(root,'.work/browsers')))process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const lab='http://127.0.0.1:8732',pw=require('playwright');
async function run(name){
 const b=await pw[name].launch(name==='chromium'?{channel:'chrome'}:{});
 try{
  const p=await b.newPage({viewport:{width:1024,height:790}});p.setDefaultTimeout(4000);
  await p.route('**/*',r=>new URL(r.request().url()).origin===lab?r.continue():r.abort());
  for(const [route,sel] of [['firewall','#cbi-firewall-cfg001'],['network','#cbi-network-lan']]){
   await p.goto(lab+'/cgi-bin/luci/admin/network/'+route);
   await p.waitForSelector(sel+' .cbi-button-edit');await p.waitForSelector('.cl-menu-ready');
   await p.evaluate(()=>{
     window.log=[];
     for(const k of ['keydown','click','focusin','focusout'])window.addEventListener(k,e=>{
        const t=e.target;window.log.push([k,t.tagName,t.id||t.className?.baseVal||t.className,e.key||'',document.activeElement?.id,document.body.className.includes('modal-overlay-active')]);
     },true);
   });
   await p.locator(sel+' .cbi-button-edit').click();await p.waitForSelector('#modal_overlay .modal .cbi-value');
   await p.waitForTimeout(260);
   const focus=await p.evaluate(()=>[document.activeElement.tagName,document.activeElement.id,
      document.querySelector('#modal_overlay .right > button,#modal_overlay .right > .btn,#modal_overlay .button-row > .btn')?.textContent.slice(0,20)]);
   await p.keyboard.press('Escape');await p.waitForTimeout(290);
   const active=await p.locator('body.modal-overlay-active').count();
   assert.equal(active,0,JSON.stringify(await p.evaluate(()=>window.log.slice(-8))));
   assert.equal(focus[1],'modal_overlay');
   assert(await p.evaluate(selector=>document.activeElement.matches(selector),sel+' .cbi-button-edit'));
   console.log('PASS',name,route,'native Escape and return focus');
  }
 }finally{await b.close()}
}
(async()=>{await run('webkit');await run('chromium')})().catch(e=>{console.error(e);process.exitCode=1;});
