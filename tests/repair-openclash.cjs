// WebKit and Chromium, real OpenClash view fragments in a local LuCI shell.
// Only the theme, translations and common/icon scripts run. The status
// response and progress markup below are local, and no action is submitted.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/repair-openclash');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),origin='http://127.0.0.1:8743';
fs.mkdirSync(out,{recursive:true});
async function check(engine){
 const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
 try{
 const failures=[];
 for (const route of ['client','settings','log','config','config-subscribe']){
   const context=await browser.newContext({isMobile:true,hasTouch:true,locale:'zh-CN',colorScheme:'dark',reducedMotion:'reduce',serviceWorkers:'block'});
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const p=await context.newPage();p.setDefaultTimeout(4800);
   p.on('pageerror',e=>failures.push(e.message));
   await p.goto(origin+'/cgi-bin/luci/admin/services/openclash/'+route);
   await p.waitForSelector('.cl-menu-ready');await p.waitForSelector('#maincontent .oc',{state:'attached'});
   await p.evaluate(route=>{
     const container=document.querySelector('#view');
     const tr=s=>s.replace(/\{\{(.*?)\}\}/g,(_,k)=>window._(k));
     for(const el of container.querySelectorAll('*')){
       for(const n of el.childNodes)if(n.nodeType===3&&n.data.includes('{{'))n.data=tr(n.data);
       for(const a of ['title','value','placeholder'])if(el.getAttribute(a)?.includes('{{'))el.setAttribute(a,tr(el.getAttribute(a)));
     }
     const help=document.querySelector('#usage-help-float');
     if(help)help.setAttribute('aria-label',help.title);
     if(route==='client'){
       const get=id=>document.getElementById(id);
       for(const [id,text] of Object.entries({_clash:'运行中',_mode:'TUN',_daip:'192.0.2.1:9090',_mix_proxy:'192.0.2.1:7890','plugin-version-text':'0.47','core-version-text':'v1.19','current-config-name':'home.yaml','subscription-info-text':'2.50 GB / 100 GB'}))if(get(id))get(id).textContent=text;
       get('config_file_select').options[0].text='home.yaml';
       ['plugin-version-display','core-version-display','subscription-info-display','subscription-progress-section'].forEach(k=>get(k)?.classList.remove('oc-hidden'));
       for(const id of ['tun','rule','meta_sniffer_on','oc_setting_oversea_0','stream_unlock_off','plugin_toggle'])if(get(id))get(id).checked=true;
       const labels=['Yacd','MetaCubeXD','Zashboard','Dashboard','关闭连接','重载防火墙','清理 DNS 缓存','检查更新'];
       container.querySelectorAll('button.dashboard-btn').forEach((btn,i)=>{
          const input=document.createElement('input');input.type='button';input.className='dashboard-btn';input.value=labels[i];btn.replaceChildren(input);
       });
     }
     if(route==='config-subscribe'){
       const area=document.querySelector('.sub_tab');
       area.className='sub_tab_show';
       area.style.opacity='1';
       area.innerHTML='<div class="progress_bar_bg"><div class="progress_bar_fill progress_bar_low" style="width:8%"><div class="progress_bar_text"><small class="text_show" style="font-size:8px">8.2 GB / 100 GB (8%)<div class="progress_bar_expire">2027-03-15 (剩余 79 天)</div></small></div></div></div>';
     }
   },route);
   for(const w of (route==='client'?[320,375,390,393,430,768,1024,1440]:[320,393,768,1440])){
     await p.setViewportSize({width:w,height:820});await p.emulateMedia({colorScheme:w>=768?'light':'dark'});
     await p.waitForTimeout(155);
     const id=engine+'-'+route+'-'+w;
     const m=await p.evaluate(route=>{
       const one=s=>document.querySelector(s);
       const bad=[],bounds=el=>el.getBoundingClientRect();
       const verify=(ok,msg)=>{if(!ok)bad.push(msg)};
       verify(document.documentElement.scrollWidth<=innerWidth+1,'document overflow');
       const strip=one('#tabmenu .tabs'), current=strip?.querySelector('li.active');
       if(current)verify(bounds(current).left>=bounds(strip).left-1 && bounds(current).right<=bounds(strip).right+1,'active tab cropped');
       verify(window.oldRules===window.countMotion(),'motion rules lost');
       const reduced=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).filter(rule=>rule.cssText.includes('prefers-reduced-motion: reduce'));
       verify(reduced.length>=7,'lost reduced-motion settings '+reduced.length);
       for(const el of document.querySelectorAll('.oc :is(.icon-btn,.dashboard-btn,.footer-btn,.sub_setting,#usage-help-float)')){
         if(!el.offsetWidth)continue;
         const r=bounds(el);
         const what=el.id||el.className;
         if(r.height<43.5||r.width<38)bad.push(['target',what,r.width,r.height]);
         if(r.right>innerWidth+.5||r.left<-.5)bad.push(['outside',what,r.left,r.right]);
       }
       if(route==='client'){
         const help=one('#usage-help-float'),upl=one('#upload_config');
         for(const b of document.querySelectorAll('.config-file-bottom .card-actions button[title],#restart_core')){
           verify(!['none','normal','""'].includes(getComputedStyle(b,'::after').content),'missing visible name '+b.id);
         }
         const more=one('.cl-oc-more'),wiki=one('#go_wiki');
         verify(more && !wiki.offsetWidth,'links initially collapsed');
         more.click();verify(wiki.offsetWidth>0 && more.getAttribute('aria-expanded')==='true','links expand');
         more.click();verify(!wiki.offsetWidth,'links collapse');
         verify(help.closest('.core-status-row')&&getComputedStyle(help).position!=='fixed','floating help');
         verify(parseFloat(getComputedStyle(one('.oc .card-title')).fontSize)>=15,'heading');
         verify(parseFloat(getComputedStyle(one('#edit_overwrite .btn-text')).fontSize)>=14,'overwrite label');
         const box=bounds(upl);scrollBy(0,box.bottom-innerHeight+36);
         const r=bounds(upl),at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
         verify(upl.contains(at),'covered add control '+at?.id);
         scrollTo(0,0);
       }
       if(route==='settings'){
         const list=one('.addr-list-scroll');verify(list.scrollWidth<=list.clientWidth+2,'url list overflow '+list.scrollWidth+'/'+list.clientWidth);
         const url=one('.addr-row-url');verify(bounds(url).height<48,'fragmented URL '+bounds(url).height);
         const controls=[...document.querySelectorAll('#select-popup-footer button')];
         verify(new Set(controls.map(e=>getComputedStyle(e).backgroundColor)).size===3,'identical backup actions');
       }
       if(route==='log')verify(getComputedStyle(one('#del_log_button')).backgroundColor!==getComputedStyle(one('#down_log_button')).backgroundColor,'destructive log color');
       if(route==='config-subscribe'){
         const text=one('.text_show');
         verify(parseFloat(getComputedStyle(text).fontSize)>=14,'subscription text');
         verify(bounds(text).width>150&&bounds(text).right<=innerWidth,'narrow subscription');
       }
       return bad;
     },route);
     if(m.length)failures.push([id,m]);
     if([320,393,1440].includes(w))await p.screenshot({path:path.join(out,id+'.png'),fullPage:true,animations:'disabled'});
   }
   await context.close();
 }
 fs.writeFileSync(path.join(out,engine+'.json'),JSON.stringify(failures,null,2));
 assert.deepEqual(failures,[]);
 console.log('PASS',engine,'OpenClash OC01–07, 24 layouts');
 }finally{await browser.close()}
}
Promise.all(['webkit','chromium'].map(check)).catch(e=>{console.error(e.message.slice(0,650));process.exitCode=1});
