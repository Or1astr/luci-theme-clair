// Capture only the synthetic, loopback LuCI lab. No device access.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const engine = process.argv[2] === '--webkit' ? process.argv.splice(2,1)[0].slice(2) : 'chromium';
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(__dirname,'../.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve(__dirname, '../.work/browsers');
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const shots = path.join(root, '.work/shots');
fs.mkdirSync(shots, {recursive: true});
const base = 'http://127.0.0.1:8732';
const routes = {
  overview: '/', settings: '/cgi-bin/luci/admin/system/system',
  interfaces: '/cgi-bin/luci/admin/network/network', logs:'/cgi-bin/luci/admin/status/logs',
  routing:'/cgi-bin/luci/admin/status/routesj', traffic: '/cgi-bin/luci/admin/status/betterdpi/traffic',
  pcdn:'/cgi-bin/luci/admin/status/betterdpi/anti-pcdn', apconfig: '/cgi-bin/luci/admin/status/ap-monitor/config',
  monitor: '/cgi-bin/luci/admin/status/ap-monitor', time: '/cgi-bin/luci/admin/system/system',
  nav: '/', search:'/', login:'/login', diagnostics:'/cgi-bin/luci/admin/network/diagnostics',
  firewall:'/cgi-bin/luci/admin/network/firewall', processes: '/cgi-bin/luci/admin/status/processes',
  dhcp:'/cgi-bin/luci/admin/network/dhcp',dns:'/cgi-bin/luci/admin/network/dns',
  systemlog:'/cgi-bin/luci/admin/system/system', appearance:'/cgi-bin/luci/admin/system/system',
  startup:'/cgi-bin/luci/admin/system/startup', scheduled:'/cgi-bin/luci/admin/system/crontab',
  password:'/cgi-bin/luci/admin/system/admin/password', ssh:'/cgi-bin/luci/admin/system/admin/dropbear'
};
async function capture(browser, params) {
  const [view, w='1366', h='900', color='light', lang='zh', scale='1'] = params.split(':');
  const context = await browser.newContext({
    viewport:{width:Number(w),height:h==='full'?900:Number(h)}, colorScheme:color, locale:lang==='zh'?'zh-CN':'en-US',
    deviceScaleFactor: Number(scale), isMobile:Number(w)<650,hasTouch:Number(w)<850
  });
  await context.route('**/*',route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/login') return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fs.readFileSync(path.join(root,'.work/login.html'))});
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error=> errors.push(String(error)));
  page.on('console', ev=>{if(['warning','error'].includes(ev.type()))errors.push(ev.text().slice(0,250))});
  page.on('response',r=>{if(r.status()>=400) errors.push(r.status()+' '+r.url())});
  await page.goto(base + (routes[view] || routes.overview) + '?lang=' + lang);
  if (view !== 'login') {
    await page.waitForSelector('#topmenu a', {state:'attached', timeout:4000}).catch(()=>{});
    await page.waitForFunction(()=> !document.querySelector('#view > .spinning'),null,{timeout:4500}).catch(()=>{});
  }
  if (view === 'nav' || view === 'search') {
    if (Number(w)<=850) await page.click('#cl-toggle', {timeout:2000});
    if (view === 'search') await page.fill('#cl-search',lang === 'en' ? 'net' : '网络',{timeout:2000});
  }
  if(view === 'time') await page.click('.cbi-tabmenu [data-tab="timesync"] > a',{timeout:3000});
  if(view === 'systemlog') await page.click('.cbi-tabmenu [data-tab="logging"] > a',{timeout:3000});
  if(view === 'appearance') await page.click('.cbi-tabmenu [data-tab="language"] > a',{timeout:3000});
  await page.waitForTimeout(430);
  const data = await page.evaluate(() => ({
    t:document.title,
    w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,
    texts:document.querySelector('#maincontent')?.innerText.slice(0,68),
    overflow:[...document.querySelectorAll('body *')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.width>0 && r.right > innerWidth+1 && getComputedStyle(el).visibility!=='hidden' &&
             !el.closest('.cbi-tooltip,template,script,[inert]');
    }).slice(0,4).map(el=>el.id||el.className||el.nodeName)
  }));
  const name = (engine === 'webkit' ? 'wk-' : '')+[view,w,color,lang].join('-');
  fs.writeFileSync(path.join(shots,name+'.html'),await page.content());
  await page.screenshot({path:path.join(shots,name+'.png'),fullPage:h==='full', animations:'disabled'});
  console.log(name,JSON.stringify(data), errors);
  await context.close();
}
(async()=>{
   const browser=await playwright[engine].launch(engine === 'webkit'?{headless:true}:{channel:'chrome',headless:true});
   try {
     const cases = process.argv.slice(2);
     while (cases.length) await Promise.all(cases.splice(0,2).map(p=>capture(browser,p)));
   }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
