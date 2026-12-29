/* Render the actual offline LuCI lab with sample data. No profile or real
 * device is connected to the temporary WebKit contexts used here. */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const { webkit } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = 'http://127.0.0.1:8732';
const out = path.join(root,'review');
const cache = path.join(root,'.work','review');
for (const d of [out,cache]) fs.mkdirSync(d,{recursive:true});
const cases = [
  ['overview','概览','status/overview?field=1','[data-cl-field="host"]'],
  ['network','上游网络','status/overview?field=1','.cl-uplink'],
  ['leases','DHCP 租约','status/overview?field=1','#status_leases [data-cl-lease]'],
  ['tailscale','Tailscale','services/tailscale','.cl-tail-peer'],
  ['packages','软件包','system/package-manager','.cl-package-list'],
  ['startup','启动项','system/startup','.table tr.cbi-rowstyle-1'],
  ['ttyd','终端设置','services/ttyd/config','#cbi-ttyd .cl-panel-block'],
  ['collectd','Collectd','statistics/collectd','#cbi-luci_statistics .cl-panel-block'],
  ['upnp','UPnP','services/upnp','#cbi-upnpd .cl-panel-option'],
  ['interfaces','接口','network/network','#cbi-network-lan'],
  ['editor','接口编辑','network/network','#cbi-network-lan'],
  ['editor-ipv6','DHCP 服务器 · IPv6','network/network','#cbi-network-lan'],
  ['settings','系统设置','system/system','#cbi-system-system'],
  ['switches','时间同步','system/system','#cbi-system-system'],
  ['options','保存选项','system/system','.cbi-page-actions'],
  ['changes','变更确认','system/system?pending=1','#indicators [data-indicator="uci-changes"]'],
  ['traffic','BetterDPI','status/betterdpi/traffic','.ns-trend-chart'],
  ['anti','Anti-PCDN','status/betterdpi/anti-pcdn','.ap-settings'],
  ['ap','AP 监控','status/ap-monitor','.apm-card'],
  ['apconfig','监控设置','status/ap-monitor/config','#cbi-ap_monitor-roaming'],
  ['dns','DNS','network/dns','#cbi-dhcp-dnsmasq .cl-topic-search'],
  ['dhcp','DHCP','network/dhcp?field=1','#lease_status_table [data-cl-lease]'],
  ['firewall','防火墙','network/firewall','#cbi-firewall'],
  ['zone-lan','防火墙区域编辑','network/firewall','#cbi-firewall-cfg001 button.cbi-button-edit'],
  ['diagnostics','网络诊断','network/diagnostics','.diag-action'],
  ['logs','系统日志','status/logs','#syslog'],
  ['routes','路由','status/routesj','#view .table'],
  ['processes','进程','status/processes','#view .table'],
  ['menu','导航','status/overview','#topmenu .cl-current'],
  ['login','登录','login','.cl-login']
];
const extraScenes = [
  ['zone-wan','WAN 区域','network/firewall','#cbi-firewall-cfg002 button.cbi-button-edit'],
  ['clients','AP 客户端','status/ap-monitor','.apm-clients-button'],
  ['kernel','内核日志','status/logs/dmesg','#syslog'],
  ['editor-wan','编辑 wan','network/network','#cbi-network-wan'],
  ['editor-wan6','编辑 wan6','network/network','#cbi-network-wan6']
];
const screens={
 desktop:{width:1440,height:900}, phone:{width:440,height:956}
};
const scale={desktop:32/9,phone:3};
const sharp = require('sharp');
const file=(scene,screen,scheme)=>path.join(cache,[scene,screen,scheme].join('-')+'.png');
const asset=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const catalogs={tailscale:null,packages:'package-manager',ttyd:'ttyd',collectd:'statistics',upnp:'upnp'};
async function pageFor(browser,screen,scheme,origin,scene) {
  const context=await browser.newContext({viewport:screens[screen],locale:'zh-CN',deviceScaleFactor:process.argv.includes('--dom')?1:scale[screen],
    hasTouch:screen==='phone',isMobile:screen==='phone',colorScheme:scheme,timezoneId:'Asia/Shanghai'});
  await context.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if (url.origin!==origin) return r.abort();
    return r.continue();
  });
  const page=await context.newPage();
  if(origin!==base){
    await context.addInitScript(()=>{try{localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()}))}catch{}});
    if(catalogs[scene]) await page.route(origin+'/luci-static/resources/cbi.js',async r=>{
      const response=await r.fetch({maxRedirects:0});
      const lang=JSON.parse(fs.readFileSync(path.join(root,'.work/plugin-check',catalogs[scene]+'.zh.json'),'utf8'));
      return r.fulfill({response,body:await response.text()+'\nwindow.TR=window.TR||{};for (const [key,v] of Object.entries('+JSON.stringify(lang)+'))TR[sfh(key)]=v;\n'});
    });
  }
  page.setDefaultTimeout(8000);
  return {context,page};
}
async function frame(browser,record,screen,scheme) {
  const [scene,caption,route,selector]=record;
  const origin=Object.hasOwn(catalogs,scene)?'http://127.0.0.1:8738':base;
  const {page,context}=await pageFor(browser,screen,scheme,origin,scene);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400) errors.push(r.url());});
  const mobile=screen==='phone';
  try{
    await page.goto(origin+(scene==='login'?'/login':'/cgi-bin/luci/admin/'+route));
    await page.waitForSelector(selector,{state:'attached'});
    if(scene!=='login') await page.waitForSelector('.cl-menu-ready');
    const click=async s=>{
      const button=page.locator(s).first();
      await button.scrollIntoViewIfNeeded();
      if(mobile) await button.tap();else await button.click();
    };
    switch(scene) {
      case 'zone-lan':
      case 'zone-wan':
        await click(selector);
        await page.waitForSelector('.modal-overlay-active .modal .cbi-value');
        break;
      case 'clients':
        await click(selector);
        await page.waitForSelector('.modal-overlay-active .modal');
        break;
      case 'switches':
        await click('.cbi-tabmenu [data-tab="timesync"] a');
        await page.waitForSelector('[data-tab="timesync"][data-tab-active="true"] input[type=checkbox]');
        break;
      case 'menu':
        if (mobile) await click('#cl-toggle');
        else await click('#topmenu button:has(.cl-services)');
        break;
      case 'changes':
        await click(selector);
        await page.waitForSelector('.modal.uci-dialog .cl-legend');
        break;
      case 'options':
        await click('.cbi-page-actions .open');
        await page.waitForSelector('.cbi-page-actions .dropdown');
        break;
      case 'editor':
      case 'editor-ipv6':
      case 'editor-wan':
      case 'editor-wan6':
        await click(selector+' button.cbi-button-edit');
        await page.waitForSelector('.modal.cl-sheet .cbi-value');
        if(scene==='editor-ipv6'){
          await click('.cl-net-map > .cbi-section > .cbi-tabmenu > li[data-tab="dhcp"] a');
          await click('.cl-net-map #cbi-dhcp-dhcp > .cbi-tabmenu > li[data-tab="ipv6"] a');
          await page.waitForSelector('.cl-net-map #cbi-dhcp-dhcp [data-tab="ipv6"][data-tab-active=true]');
        }
        break;
    }
    if(!mobile) await page.mouse.move(1,1);
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode().catch(()=>{})));
    });
    if (scene==='login') await page.waitForSelector('.cl-login canvas.cl-optical-edge[data-ready]');
    else if (!mobile) await page.waitForSelector('#cl-side > .cl-backdrop',{state:'attached'});
    await delay(460);
    if (scene==='network' || scene==='leases') {
      const place=await page.evaluate(async isLease=>{
        const bar=document.querySelector('#cl-bar');
        const area=isLease?document.querySelector('#status_leases').closest('.cbi-section'):document.querySelector('[data-cl-section="network"]');
        window.scrollTo({top:scrollY+area.getBoundingClientRect().top-bar.offsetHeight-8,behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const item=area.querySelector(isLease?'[data-cl-lease]':'.cl-uplink');
        return {top:area.getBoundingClientRect().top,first:item.getBoundingClientRect().top,bar:bar.offsetHeight};
      },scene==='leases');
      assert(place.first>=place.bar-1&&place.first<320,scene+' section did not reach the top '+JSON.stringify(place));
      await delay(180);
    }
    assert.deepEqual(errors,[],[scene,screen,scheme,errors].join(' '));
    assert.equal(await page.locator('.brand img, .cl-product, .cl-login img').count(),0);
    if (scene==='overview') {
      assert.equal(await page.locator('.cl-jack:visible').count(),4);
      assert.equal(await page.locator('[data-cl-link="up"]').count(),3);
      assert.equal(await page.locator('[data-cl-link="down"]').count(),1);
      assert.deepEqual(await page.locator('.cl-arch').allTextContents(),['x86/64','x86/64']);
    }
    const metrics=await page.evaluate(()=>{
      const doc=document.documentElement;
      return {bad:doc.scrollWidth>doc.clientWidth+1,sw:doc.scrollWidth,w:doc.clientWidth,
              status:document.querySelector('#maincontent .alert-message.danger')?.innerText?.slice(0,80),
              nullValue:document.querySelector('#maincontent')?.innerText.match(/(?:\[object HTML\w+\]|(?:^|\s)(?:null|undefined|NaN)\b)/g)?.length||0};
    });
    assert(!metrics.status && !metrics.bad && !metrics.nullValue,scene+' '+JSON.stringify(metrics));
    if (screen==='desktop' && scheme==='light') {
      fs.writeFileSync(path.join(cache,scene+'.html'),await page.content());
    }
    if (process.argv.includes('--dom')) return;
    const target=file(scene,screen,scheme);
    await page.screenshot({path:target,animations:'disabled',caret:'hide'});
    const meta=await sharp(target).metadata();
    const size=screen==='desktop'?[5120,3200]:[1320,2868];
    assert.deepEqual([meta.width,meta.height],size,'Review pixel size '+meta.width+'x'+meta.height);
    console.log('OK',scene,screen,scheme,Math.round(fs.statSync(target).size/1024)+' KiB');
  } finally { await context.close(); }
}

async function board(browser,kind) {
  const phone=kind==='mobile';
  const list=kind==='field'?[['tailscale','phone','dark'],['network','phone','dark'],['leases','phone','dark']]:
    kind==='field-light'?[['tailscale','phone','light'],['network','phone','light'],['leases','phone','light']]:
    kind==='system'?[['startup','phone','light'],['collectd','phone','light'],['ttyd','phone','light']]:
    kind==='configurations'?[['settings','phone','light'],['editor','phone','dark'],['firewall','phone','light']]:
    kind==='controls'?[['login','phone','light'],['menu','phone','light'],['switches','phone','dark']]:
    phone?[['login','phone','light'],['overview','phone','light'],['menu','phone','dark']]:
     [['changes','phone','light'],['options','phone','light'],['editor','phone','dark']];
  const page=await browser.newPage({viewport:{width:1500,height:1056},deviceScaleFactor:3});
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:1500px;height:1056px;display:flex;gap:46px;align-items:center;justify-content:center;background:#eff0f3}img{width:440px;height:956px;border-radius:39px;display:block;box-shadow:0 16px 40px #11223a1a,0 3px 8px #11223a0c,0 0 0 1px #33456c1f}</style><body>'+
    list.map(parts=>'<img src="'+asset(file(...parts))+'" alt="">').join('')+'</body>');
  await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
  await page.screenshot({path:path.join(out,kind+'.png')});
  await page.screenshot({path:path.join(cache,'proof-'+kind+'.png'),scale:'css'});
  await page.close();
}

async function gallery(){
  const frames={};
  for(const [scene,label] of cases) {
    const frame={label};
    await Promise.all(Object.keys(screens).flatMap(screen=>['light','dark'].map(async scheme=>{
      const source=file(scene,screen,scheme), target=source+'.webp';
      if(!fs.existsSync(target)||fs.statSync(source).mtimeMs>fs.statSync(target).mtimeMs)
        await sharp(source).webp({quality:95,smartSubsample:true,effort:4}).toFile(target);
      frame[screen+'-'+scheme]='data:image/webp;base64,'+fs.readFileSync(target).toString('base64');
    })));
    frames[scene]=frame;
  }
  const html=fs.readFileSync(path.join(__dirname,'gallery.html'),'utf8')
      .replace('/*FRAMES*/{}',()=>JSON.stringify(frames));
  const name=path.join(out,'Gallery.html');
  fs.writeFileSync(name+'.tmp',html);
  fs.renameSync(name+'.tmp',name);
  const exportList = [
    ['tailscale','phone','dark','tailscale-phone'],['tailscale','desktop','light','tailscale'],
    ['network','phone','dark','uplinks-phone'],['network','desktop','light','uplinks'],
    ['leases','phone','dark','leases-phone'],['leases','desktop','light','leases'],
    ['packages','phone','dark','packages-phone'],['packages','desktop','light','packages'],
    ['overview','desktop','light','overview'],['overview','desktop','dark','overview-dark'],
    ['overview','phone','light','overview-phone'],['overview','phone','dark','overview-phone-dark'],
    ['login','desktop','light','login'],['login','desktop','dark','login-dark'],
    ['login','phone','light','login-phone'],['login','phone','dark','login-phone-dark'],
    ['switches','desktop','light','switches'],['switches','desktop','dark','switches-dark'],
    ['switches','phone','light','switches-phone'],['switches','phone','dark','switches-phone-dark'],
    ['dns','desktop','light','dns'],['dhcp','desktop','light','dhcp'],
    ['editor-ipv6','phone','dark','dhcpv6'],['zone-lan','desktop','light','zone-lan'],
    ['zone-lan','phone','dark','zone-phone'],['apconfig','desktop','light','apconfig'],
    ['anti','desktop','dark','anti'],['settings','phone','light','settings-phone'],
    ['firewall','desktop','light','firewall'],['diagnostics','desktop','light','diagnostics'],
    ['logs','desktop','dark','logs'],['routes','desktop','light','routes'],
    ['processes','desktop','light','processes'],
    ['editor','phone','dark','interface-sheet'],
    ['editor','desktop','light','editor'],['traffic','desktop','light','traffic'],
    ['changes','phone','light','changes'],['settings','desktop','light','settings'],
    ['interfaces','desktop','light','interfaces'],['ap','desktop','light','ap']
  ];
  for (const [scene,screen,scheme,name] of exportList)fs.copyFileSync(file(scene,screen,scheme),path.join(out,name+'.png'));
  console.log('Gallery',Object.keys(frames).length*4,'frames', (html.length/1048576).toFixed(1)+' MiB');
}

(async()=>{
  const args=process.argv.slice(2);
  const browser=await webkit.launch({headless:true});
  try{
    if (!args.includes('--assemble')) {
      const queue=[];
      const domOnly=args.includes('--dom');
      const group=args.find(a=>a.startsWith('--variant='))?.slice('--variant='.length);
      const selected=args.filter(a=>!a.startsWith('--'));
      for (const record of (domOnly ? [...extraScenes,...cases] : cases))
        if(!selected.length||selected.includes(record[0]))
          for(const device of (domOnly?['desktop']:['desktop','phone']))
            for(const scheme of (domOnly?['light']:['light','dark']))
              if(!group || group===device+'-'+scheme) queue.push([record,device,scheme]);
      while(queue.length) await Promise.all(queue.splice(0,domOnly?3:2).map(params=>frame(browser,...params)));
    }
    if (!args.length||args.includes('--assemble')) {
      await gallery();
      for(const group of ['mobile','details','controls','configurations','field','field-light','system'])await board(browser,group);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
