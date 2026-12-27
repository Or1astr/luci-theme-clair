// Instrument real frames instead of inferring motion from CSS declarations.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v015/traces');
fs.mkdirSync(out,{recursive:true}); process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8732';
const args=process.argv.slice(2),offline=args.includes('--file'),entry=pathToFileURL(path.join(root,'review/Clair-0.1.5.html')).href;
async function check(engine) {
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 const errors=[];
 try{
 const ctx=await b.newContext({viewport:{width:393,height:852},locale:'zh-CN',isMobile:true,hasTouch:true,colorScheme:'dark'});
 await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(offline?(u.protocol==='data:'||u.href.split('#')[0]===entry):u.origin===base)return r.continue();
   errors.push('External request '+u.origin);return r.abort();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6500);
 const q=s=>p.locator(s).first(),wait=t=>p.waitForTimeout(t);
 const trace=async(name,button,node,measure='height')=>{
    const el=q(button);await el.scrollIntoViewIfNeeded();await wait(140);
    await p.evaluate(({node,measure})=>{
      let box=document.querySelector(node);
      const read=()=>{
        if(!box.isConnected)box=document.querySelector(node);
        const r=box.getBoundingClientRect(),v=r[measure];
        const rows=Array.from(document.querySelectorAll('#cbi-network-interface .cl-net-row')).map(t=>t.getBoundingClientRect());
        const action=document.querySelector('#cbi-network-interface .cbi-section-create')?.getBoundingClientRect();
        const bottom=rows.at(-1)?.bottom;
        const overlap=rows.some((b,i)=>i>0&&b.y<rows[i-1].bottom-.6)||
            (action&&bottom&&action.y<bottom-.6);
        return [Math.round(performance.now()),Math.round(v*10)/10,!!overlap,getComputedStyle(box).overflow,box.hasAttribute('data-cl-sizing')];
      };
      window.timeline=[read()];
      window.addEventListener('click',()=>{
         const start=performance.now();
         function frame(t){
            window.timeline.push(read());
            if(t-start<395)requestAnimationFrame(frame);
         }
         requestAnimationFrame(frame);
      },{once:true});
    },{node,measure});
    await el.tap();await wait(455);
    const points=await p.evaluate(()=>window.timeline);
    const start=points[0][1],end=points.at(-1)[1];
    const range=Math.abs(start-end);
    const mid=points.filter(a=>a[1]>Math.min(start,end)+1&&a[1]<Math.max(start,end)-1);
    const largest=Math.max(...points.map((a,i)=>i?Math.abs(a[1]-points[i-1][1]):0));
    const key=(offline?'file-':'lab-')+engine+'-'+name;
    fs.writeFileSync(path.join(out,key+'.json'),JSON.stringify(points));
    console.log(key,'from',start,'to',end,'intermediate frames',mid.length,'max step',largest.toFixed(1));
    if(range>5&&mid.length<2)errors.push(name+' moved without intermediate frames');
    if(points.some(a=>a[2]))errors.push(name+' overlaps neighbours');
    if(points.at(-1)[4])errors.push(name+' retained temporary styles');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 };
 await p.goto(offline?entry+'#overview':base+'/cgi-bin/luci/admin/status/overview?field=1');
 await q('.cl-uplink').waitFor();
 // Keep a stable model for this frame-by-frame measurement. The refresh
 // suites separately exercise the running LuCI poller and DOM replacement.
 if(!offline)await p.evaluate(()=>L.Poll.stop());
 await wait(400);await q('#cl-toggle').tap();await wait(400);
 await trace('drawer','.cl-group:has(.cl-services)','.cl-group:has(.cl-services)','top');
 await trace('drawer-back','.cl-group:has(.cl-status)','.cl-group:has(.cl-services)','top');
 await q('#cl-close').tap();await wait(350);
 const l='#status_leases tr[data-cl-lease]:nth-child(3)';
 await trace('lease-in',l+' .cl-lease-toggle',l);
 await trace('lease-out',l+' .cl-lease-toggle',l);
 await trace('stats-in','.cl-up-stat summary','.cl-up-stat');
 await trace('stats-out','.cl-up-stat summary','.cl-up-stat');
 if(offline)await p.goto('about:blank');
 await p.goto(offline?entry+'#interfaces':base+'/cgi-bin/luci/admin/network/network');
 await q('#cbi-network-lan .cl-net-toggle').waitFor();await wait(380);
 await trace('row-in','#cbi-network-lan .cl-net-toggle','#cbi-network-lan');
 await trace('row-out','#cbi-network-lan .cl-net-toggle','#cbi-network-lan');
 await q('#cbi-network-lan .cl-net-toggle').tap();await wait(65);await q('#cbi-network-lan .cl-net-toggle').tap();await wait(400);
 assert.equal(await p.locator('[data-cl-sizing],[data-cl-shutting]').count(),0);
 assert.equal(await q('#cbi-network-lan .cl-net-toggle').getAttribute('aria-expanded'),'false');
 console.log(engine,errors);
 if(errors.length)process.exitCode=1;
 }finally{await b.close()}
}
(async()=>{for(const engine of ['webkit','chromium'])await check(engine)})().catch(e=>{console.error(e);process.exitCode=1});
