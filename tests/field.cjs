// Compare the same synthetic phone scenarios across the previous and new theme.
// Both origins are local. No network equipment, web sessions or real identifiers.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),arg=process.argv.slice(2),hd=arg.includes('--hd');
const dir=path.join(root,'.work/v015',arg.includes('--before')?'before':hd?'final':'working');fs.mkdirSync(dir,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const pw=require('playwright');
const tests=[
 ['tailscale',8738,'services/tailscale','.cbi-table'],
 ['packages',8738,'system/package-manager','#packages .tr'],
 ['overview',8732,'status/overview?field=1','#status_leases'],
 ['login',8732,'login','.cl-login'],
 ['settings',8732,'system/system','#localtime'],
];
const widthList=arg.filter(k=>/^\d+$/.test(k)).map(Number),selected=arg.filter(k=>!k.startsWith('-')&&!/^\d+$/.test(k));
async function run(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 const errors=[];
 try{
 for (const w of widthList.length?widthList:[393,320,1440]){
 const h=w===320?680:w>=1024?900:w===440?956:w===768?1024:852;
 const mode=arg.includes('--dark')?'dark':arg.includes('--light')?'light':w===320||w===1440?'light':'dark';
 const ctx=await b.newContext({locale:'zh-CN',viewport:{width:w,height:h},hasTouch:w<800,isMobile:w<800,
      deviceScaleFactor:hd?(w===1440?32/9:3):1,timezoneId:'Asia/Shanghai',colorScheme:mode,serviceWorkers:'block'});
 await ctx.addInitScript(()=>{try {localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()}))}catch{}});
 for(const [name,port,route,sel] of tests){
  if(selected.length&&!selected.includes(name))continue;
  const p=await ctx.newPage(),base='http://127.0.0.1:'+port,key=engine+'-'+w+'-'+mode;
  p.setDefaultTimeout(5500);
  p.on('pageerror',e=>errors.push([name,e.message]));
  p.on('response',r=>{if(r.status()>=400)errors.push([name,r.status(),r.url()])});
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin!==base){errors.push(['outside',u.origin]);return r.abort();}
   if(arg.includes('--before')&&u.pathname.startsWith('/luci-static/clair/')){
      const old=path.join(root,'.work/v014/htdocs',u.pathname);
      return fs.existsSync(old)?r.fulfill({path:old}):r.fulfill({status:200,contentType:u.pathname.endsWith('.js')?'text/javascript':'text/css',body:'/* baseline */'});
   }
   if(name==='packages'&&u.pathname==='/luci-static/resources/cbi.js'){
      const orig=await r.fetch({maxRedirects:0});
      const lang=JSON.parse(fs.readFileSync(path.join(root,'.work/plugin-check/package-manager.zh.json')));
      return r.fulfill({response:orig,body:await orig.text()+'\nwindow.TR=window.TR||{};for (const [key,v] of Object.entries('+JSON.stringify(lang)+'))TR[sfh(key)]=v;'});
   }
   return r.continue();
  });
  const snap=async(label,selector='',what='self')=>{
    if(selector)await p.locator(selector).first().evaluate((el,scope)=>{
       if(scope==='section')el=el.closest('.cbi-section');
       const bar=document.getElementById('cl-bar');
       scrollTo(0,scrollY+el.getBoundingClientRect().y-(bar?bar.offsetHeight:0)-9);
    },what);
    await p.waitForTimeout(220);
    const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    const fname=key+'-'+label;
    await p.screenshot({path:path.join(dir,fname+'.png'),caret:'hide',animations:'disabled'});
    if(hd)await p.screenshot({path:path.join(dir,fname+'-proof.png'),caret:'hide',animations:'disabled',scale:'css'});
    console.log(fname,'overflow',overflow);
    if(arg.includes('--strict'))assert(overflow<=1,fname);
  };
  try{
   await p.goto(base+(name==='login'?'/login':'/cgi-bin/luci/admin/'+route));
   if(name!=='login')await p.waitForSelector('body.cl-menu-ready');
   await p.waitForSelector(sel,{state:'attached'});
   await p.waitForTimeout(390);
   if(name!=='login')assert(await p.evaluate(()=>L.env.sessionid==='offline'));
   const dump=path.join(dir,key+'-'+name+'.html');
   fs.writeFileSync(dump,await p.content());
   await snap(name);
   if(name==='overview'){
     await snap('storage','[data-cl-section=storage]');
     await snap('uplinks','[data-cl-section=network]');
     await snap('leases','#status_leases','section');
     await snap('leases6','#status_leases6');
   }
  }catch(e){errors.push([name,e.message.slice(0,180)]);await p.screenshot({path:path.join(dir,key+'-'+name+'-error.png')}).catch(()=>{});}
  finally{await p.close()}
 }
 await ctx.close();
 }
 }finally{await b.close()}
 if(errors.length){console.error(errors.slice(0,14));process.exitCode=1}
}
(async()=>{for(const e of arg.includes('--both')?['webkit','chromium']:['webkit'])await run(e)})().catch(e=>{console.error(e);process.exitCode=1});
