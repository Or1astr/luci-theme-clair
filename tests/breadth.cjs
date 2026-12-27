// Layout audit across distinct LuCI views, including uncustomized plugins.
// Fresh profiles with synthetic loopback responses only. No settings are saved.
'use strict';
const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v015/breadth'),args=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(root,'.work/browsers');
const pw=require('playwright');
const core=[
 'status/overview?field=1','status/ap-monitor','status/ap-monitor/config','status/betterdpi/traffic','status/betterdpi/anti-pcdn',
 'status/routesj','status/logs/syslog','status/logs/dmesg','status/processes',
 'network/network','network/routes','network/dhcp?field=1','network/dns','network/diagnostics',
 'system/system','system/admin/dropbear','system/admin/uhttpd','system/startup','system/crontab','system/leds','system/mounts',
 'network/firewall/zones','network/firewall/forwards','network/firewall/rules','network/firewall/snats','network/firewall/ipsets'
];
const extra=['services/tailscale','services/adguardhome','services/dockerman/configuration','system/package-manager','services/ttyd/config','services/upnp','statistics/collectd','system/attendedsysupgrade/configuration'];
const catalogs=['','adguardhome','dockerman','package-manager','ttyd','upnp','statistics','attendedsysupgrade'];
const names=args.filter(s=>!s.startsWith('--'));
const scenarios=[...core,...extra].filter(r=>!names.length||names.some(n=>r.includes(n)));
const sampled=args.includes('--quick')?[393,320]:[393,320,430,768,851,1024,1440];
async function run(engine){
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 const results=[];
 try{
 const tasks=scenarios.slice();
 async function inspect(){
   while(tasks.length){
    const route=tasks.shift(),sample=extra.indexOf(route),base='http://127.0.0.1:'+(sample>=0?8738:8732),label=route.split('?')[0].replaceAll('/','-');
    const ctx=await b.newContext({hasTouch:true,locale:'zh-CN',colorScheme:'dark',viewport:{width:393,height:852},serviceWorkers:'block',reducedMotion:'reduce'});
    const p=await ctx.newPage(),issues=[],checks=[];
    await ctx.addInitScript(()=>{localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({timestamp:Date.now(),data:{hkg:'Hong Kong'}}));});
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base){issues.push('nonlocal request blocked');return r.abort();}
      if(catalogs[sample]&&u.pathname==='/luci-static/resources/cbi.js'){
        const src=path.join(root,'.work/plugin-check',catalogs[sample]+'.zh.json');
        if(fs.existsSync(src)){
          const reply=await r.fetch({maxRedirects:0});
          return r.fulfill({response:reply,body:await reply.text()+'\nwindow.TR=window.TR||{};for(const [k,v] of Object.entries('+fs.readFileSync(src,'utf8')+'))TR[sfh(k)]=v;'});
        }
      }
      return r.continue();
    });
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>issues.push(e.message.slice(0,115)));
    p.on('response',r=>{if(r.status()>=400)issues.push(r.status()+' '+new URL(r.url()).pathname)});
    try{
      await p.goto(base+'/cgi-bin/luci/admin/'+route);
      await p.waitForSelector('.cl-menu-ready');
      await p.waitForFunction(()=>L.env.sessionid==='offline'&&!document.querySelector('#view>.spinning'));
      await p.waitForTimeout(210);
      for(const w of sampled){
        await p.setViewportSize({width:w,height:w===320?684:w===393?852:w===430?932:w===768?1024:900});
        await p.emulateMedia({colorScheme:w===320||w===1440?'light':'dark'});
        await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const metrics=await p.evaluate(()=>{
          const doc=document.documentElement,view=document.querySelector('#view');
          const tiny=[],clipped=[],controls=[],broken=[];
          for(const el of document.querySelectorAll('#maincontent :is(td,th,.td,.th,button,select,input,.cbi-button,.cbi-value-title,h2,h3,textarea,.cbi-value-description,strong,span.nowrap)')){
            const r=el.getBoundingClientRect();
            if(r.height<1||r.width<1||el.closest('[hidden],.cbi-tooltip,.cl-duplicate, .cl-join, .cl-user-hidden')||getComputedStyle(el).visibility==='hidden')continue;
            const line=el.closest('tr,.tr');
            if(line&&getComputedStyle(line).clipPath==='inset(50%)'&&Math.min(line.offsetWidth,line.offsetHeight)<=2)continue;
            if(el.closest('details:not([open])')&&!el.closest('summary'))continue;
            const txt=el.textContent.trim().replace(/\s+/g,' ');
            const name=(el.id||el.dataset.name||el.className||el.tagName)+' ('+Math.round(r.width)+'×'+Math.round(r.height)+') '+txt.slice(0,28);
            if(el.matches('td,th,.td,.th,button,label,.cbi-value-title,span.nowrap,strong')&&txt.length>=4&&r.width>3&&r.width<42&&r.height>50){
              // Measure rendered lines. Chart columns can have a short
              // timestamp painted horizontally outside their hit area.
              const range=document.createRange();
              range.selectNodeContents(el);
              const ink=[...range.getClientRects()].filter(b=>b.width&&b.height);
              if(!ink.length||Math.max(...ink.map(b=>b.width))<42)tiny.push(name);
            }
            if(el.matches('button,.btn,.cbi-button,select,input:not([type=hidden],[type=checkbox],[type=radio])')&&(r.left < -1||r.right>doc.clientWidth+1)){
              let parent=el.parentElement;
              while(parent&&!(parent.clientWidth<parent.scrollWidth&&/auto|scroll/.test(getComputedStyle(parent).overflowX)))parent=parent.parentElement;
              if(!parent||parent===doc||parent===document.body)clipped.push(name);
            }
            if(el.matches('button,.cbi-button,select')&&r.height<38&&el.clientWidth>3&&!el.closest('.cbi-dropdown,.cbi-tooltip'))controls.push(name);
          }
          for(const n of view.querySelectorAll('.alert-message.danger,.cbi-input-invalid'))if(n.getClientRects().length)broken.push(n.innerText?.slice(0,70));
          return {width:doc.clientWidth,overflow:doc.scrollWidth-doc.clientWidth,chars:view.innerText.length,tiny:[...new Set(tiny)].slice(0,6),clipped:clipped.slice(0,6),controls:controls.slice(0,6),broken};
        });
        checks.push(metrics);
        if(w===393&&label==='system-mounts'&&args.includes('--markup'))
          fs.writeFileSync(path.join(out,engine+'-'+label+'.html'),await p.locator('#view').evaluate(v=>v.outerHTML));
        if(w===393||metrics.overflow>1||metrics.tiny.length||metrics.clipped.length||w===1440&&args.includes('--wide'))
          await p.screenshot({path:path.join(out,engine+'-'+w+'-'+label+'.png'),animations:'disabled',caret:'hide'});
      }
    }catch(e){issues.push(e.message.slice(0,170))}
    const fail=checks.filter(m=>m.overflow>1||m.tiny.length||m.clipped.length||m.controls.length||m.broken.length||!m.chars);
    if(fail.length||issues.length||checks.length!==sampled.length)process.exitCode=1;
    console.log(engine,label,issues.length||fail.length?'VERIFY':'OK',issues.slice(0,2).join(' '),fail.map(f=>f.width).join(','));
    results.push({engine,route,issues,checks});
    fs.writeFileSync(path.join(out,engine+'-'+label+'.json'),JSON.stringify(results.at(-1),null,2));
    await ctx.close();
   }
 }
 await Promise.all([inspect(),inspect()]);
 }finally{await b.close()}
 if(scenarios.length===core.length+extra.length)fs.writeFileSync(path.join(out,engine+(args.includes('--quick')?'-quick':'')+'.json'),JSON.stringify(results,null,2));
}
(async()=>{for(const engine of args.includes('--both')?['webkit','chromium']:['webkit'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
