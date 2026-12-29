// Browser regression checks against tests/lab/serve.py only.
// Configuration and service calls are synthetic and cannot leave loopback.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = 'http://127.0.0.1:8732';
const dir = path.join(root,'.work/checks');
fs.mkdirSync(dir,{recursive:true});
let failures = 0, passed = 0;
const names = {
  overview:'status/overview', system:'system/system', log:'status/logs', processes:'status/processes',
  interfaces:'network/network', diagnostics:'network/diagnostics', routes:'status/routesj',
  firewall:'network/firewall', traffic:'status/betterdpi/traffic', anti:'status/betterdpi/anti-pcdn',
  ap:'status/ap-monitor', apset:'status/ap-monitor/config', passwd:'system/admin/password',
  dhcp:'network/dhcp', dns:'network/dns', startup:'system/startup', scheduled:'system/crontab',
  flash:'system/flash', reboot:'system/reboot'
};
const selectors = {
  overview:'[data-cl-section="memory"] .cbi-progressbar',system:'#cbi-system', log:'#syslog',
  interfaces:'#cbi-network-interface .cbi-button-edit', diagnostics:'.diag-action', processes:'.table .td',
  firewall:'#cbi-firewall', traffic:'.ns-root', ap:'.apm-page', routes:'table.table'
};
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function run(engine) {
  const browser = await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
  let testName, page, context, problems;
  async function check(name, fn, size=1366, extra={}) {
    testName=engine+'-'+name;
    problems=[];
    context=await browser.newContext({viewport:{width:size,height:size>500?870:820},colorScheme:'light',
      locale:'zh-CN',isMobile:size<680,hasTouch:size<850,...extra});
    await context.route('**/*',async route=>{
      const url = new URL(route.request().url());
      if (url.origin!==base) {
        problems.push('blocked external request '+url.origin);
        return route.abort();
      }
      await route.continue();
    });
    page=await context.newPage();
    page.setDefaultTimeout(4300);
    page.on('pageerror',e=>problems.push(e.stack || e.message));
    page.on('console',m=>{if(m.type()==='error'||m.text().startsWith('Clair:'))problems.push(m.text().slice(0,300));});
    page.on('response',r=>{if(r.status()>=400)problems.push(r.status()+' '+r.url().split('?')[0]);});
    try {
      await fn();
      assert.deepEqual(problems,[]);
      console.log('PASS',testName);
      passed++;
    } catch(err) {
      failures++;
      await snap('failure').catch(()=>{});
      console.error('FAIL',testName,String(err).slice(0,460),problems.slice(0,5));
    } finally { await context.close(); }
  }

  const loc = q=>page.locator(q).first();
  const val = (q,attr)=>loc(q).getAttribute(attr);
  const snap = async suffix=>{
    await page.screenshot({path:path.join(dir, testName+'-'+suffix+'.png'),animations:'disabled'});
    fs.writeFileSync(path.join(dir,testName+'-'+suffix+'.html'),await page.content());
  };
  async function load(name,query='') {
    const route = '/cgi-bin/luci/admin/'+names[name]+query;
    const res=await page.goto(base+route);
    assert.equal(res.status(),200,route);
    await page.waitForSelector('body.cl-menu-ready');
    await page.waitForFunction(()=>window.L?.loaded && !document.querySelector('#view > .spinning'));
    if (selectors[name]) await loc(selectors[name]).waitFor({state:'attached'});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await page.locator('#maincontent .alert-message.danger').count(),0);
    await noPageScroll(name);
  }

  async function noPageScroll(name) {
    const result=await page.evaluate(()=>{
      const doc=document.documentElement;
      const over=doc.scrollWidth-doc.clientWidth;
      return { over,width:doc.clientWidth, suspects:over>1?[...document.querySelectorAll('body *')].filter(e=>{
        const b=e.getBoundingClientRect();return b.right > doc.clientWidth+2 && b.width && !e.closest('[inert],.cbi-tooltip');
      }).slice(0,6).map(e=>(e.id||e.className||e.tagName)+' '+Math.round(e.getBoundingClientRect().right)):[] };
    });
    assert(result.over<=1,name+' horizontal overflow '+JSON.stringify(result));
  }
  async function inside(q) {
    const result=await loc(q).evaluate(el=>{
      const b=el.getBoundingClientRect();
      return b.left>=-1 && b.top>=-1 && b.right<=innerWidth+1 && b.bottom<=innerHeight+1 && b.height>1 &&
        el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    });
    assert(result,q+' is clipped or obscured');
  }
  async function menu() {
    await load('overview');
    assert.equal(await page.locator('#topmenu .cl-group[aria-expanded=true]').count(),1);
    assert.equal(await loc('#topmenu [aria-current]').innerText(),'概览');
    assert.equal(await loc('#cl-title').textContent(),'概览');
    assert(!/GMT[+-]8\d\d:/.test(await loc('[data-cl-field="time"] .td:last-child').textContent()));
    assert.equal(await page.locator('.cl-overview .cl-paired').count(),1);
    await loc('#cl-toggle').click();
    assert.equal(await val('#cl-toggle','aria-expanded'),'false');
    await page.waitForLoadState('networkidle');
    await page.reload();
    await loc('.cl-menu-ready').waitFor();
    // This case tests retained sidebar state and navigation. Let the
    // reloaded overview finish its initial RPC batch before leaving it.
    // Otherwise WebKit can cancel the previous document's live XHRs.
    await loc('#status_leases').waitFor({state:'attached'});
    await page.waitForLoadState('networkidle');
    assert(await loc('#cl-side').isHidden());
    await page.keyboard.press('Control+k');
    assert(await page.evaluate(()=>document.activeElement.id==='cl-search'));
    await loc('#cl-search').fill('betterdpi');
    assert((await page.locator('#cl-results a').count()) >=2);
    await loc('#cl-search').fill('logout');
    assert.equal(await page.locator('#cl-results a').count(),0);
    await loc('#cl-search').fill('防火墙');
    await page.keyboard.press('ArrowDown');
    assert(await page.evaluate(()=>document.activeElement.closest('#cl-results')!=null));
    await page.keyboard.press('ArrowUp');
    assert(await page.evaluate(()=>document.activeElement.id==='cl-search'));
    await page.keyboard.press('Escape');
    assert.equal(await loc('#cl-search').inputValue(),'');
    assert(await loc('#topmenu').isVisible());
    await loc('#cl-search').fill('接口');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/admin/network/network');
    await loc('#cbi-network-interface').waitFor();
    assert.equal(await loc('#topmenu [aria-current]').innerText(),'接口');
    assert.equal(await page.locator('#cbi-network-interface > h3:visible').count(),0);
    assert.equal(await page.locator('#topmenu .cl-group[aria-expanded=true]').count(),1);
    await page.locator('#topmenu .cl-group').first().click();
    assert.equal(await page.locator('#topmenu .cl-group[aria-expanded=true]').count(),1);
  }

  async function poll() {
    await load('overview');
    const action='#indicators [data-indicator="poll-status"]';
    await loc(action).focus();
    await page.keyboard.press('Enter');
    assert.equal(await val(action,'data-style'),'inactive');
    assert.equal(await val(action,'aria-label'),'恢复自动刷新');
    await page.keyboard.press('Space');
    assert.equal(await val(action,'data-style'),'active');
    const memory='[data-cl-section="memory"]';
    const arrow=memory+' [aria-expanded]';
    await loc(arrow).focus();
    await page.keyboard.press('Space');
    assert.equal(await val(arrow,'aria-expanded'),'false');
    assert(await loc(memory+' .cbi-title + div').isHidden());
    await page.reload();
    await loc(arrow).waitFor();
    // Let the native initial poll finish before asking for another include.
    // The hidden-include race in LuCI's status/index.js has a separate test.
    await page.waitForLoadState('networkidle');
    assert.equal(await val(arrow,'aria-expanded'),'false');
    await loc(arrow).click();
    await loc(memory+' .cbi-progressbar').waitFor({timeout:8000});
    assert.equal(await val(arrow,'aria-expanded'),'true');
    await page.emulateMedia({colorScheme:'dark'});
    await page.waitForSelector('html[data-darkmode="true"]');
    await page.emulateMedia({colorScheme:'light'});
    await page.waitForSelector('html[data-darkmode="false"]');
    await page.evaluate(()=>L.ui.addNotification('Notice',E('p','Example'),'warning'));
    await page.locator('.alert-message .btn').first().click();
    await page.waitForSelector('#maincontent .alert-message',{state:'detached'});
  }

  async function drawer() {
    await load('overview');
    assert(await loc('#cl-side').isHidden());
    await loc('#cl-toggle').tap();
    await loc('#cl-close').waitFor();
    assert(await page.evaluate(()=>document.getElementById('cl-workspace').hasAttribute('inert')));
    await loc('#cl-close').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    assert(await page.evaluate(()=>!!document.activeElement.closest('#cl-side')));
    await loc('#cl-search').fill('dhcp');
    assert(await loc('#cl-results a').isVisible());
    await page.keyboard.press('Escape');
    assert.equal(await loc('#cl-search').inputValue(),'');
    await page.keyboard.press('Escape');
    await loc('#cl-side').waitFor({state:'hidden'});
    assert(await page.evaluate(()=>document.activeElement.id==='cl-toggle'));
    await loc('#cl-toggle').tap();
    await page.touchscreen.tap(378,400);
    await loc('#cl-side').waitFor({state:'hidden'});
    assert.equal(await val('#cl-toggle','aria-expanded'),'false');
    const lease=page.locator('#status_leases tr[data-cl-lease]').first();
    await lease.locator('.cl-lease-toggle').waitFor({state:'attached'});
    assert(await lease.evaluate(row=>{
      const list=row.closest('table').parentElement;
      const host=row.querySelector('[data-cl-lease-field=host]');
      return list.scrollWidth<=list.clientWidth+1 && getComputedStyle(row).display==='grid' &&
        getComputedStyle(host).position!=='sticky' && host.getBoundingClientRect().width>104;
    }),'Lease rows must fit the screen without a sticky sliver');
    await noPageScroll('leases');
    await page.setViewportSize({width:1050,height:760});
    await page.waitForSelector('#cl-toggle[aria-expanded="true"]');
    await page.setViewportSize({width:390,height:815});
    await page.waitForSelector('#cl-toggle[aria-expanded="false"]');
  }

  async function edit() {
    await load('system');
    const host='[data-name="hostname"] input';
    const name=await loc(host).inputValue();
    await loc(host).fill('lab-probe');
    await page.locator('.cbi-tabmenu [data-tab="timesync"] a').click();
    assert(await loc(host).isHidden());
    const checkbox=loc('[data-tab="timesync"] .cbi-checkbox input');
    const state=await checkbox.isChecked();
    await checkbox.focus();
    await page.keyboard.press('Space');
    assert.notEqual(await checkbox.isChecked(),state);
    await page.keyboard.press('Space');
    await page.locator('.cbi-tabmenu [data-tab="general"] a').click();
    assert.equal(await loc(host).inputValue(),'lab-probe');
    await page.locator('.cbi-page-actions .cbi-button-reset').click();
    await page.waitForFunction(([sel,n])=>document.querySelector(sel)?.value===n, [host,name]);
    assert.equal(await page.locator('#view > .cbi-map > h2:visible').count(),0);
    assert(await val('[data-name="clock_timestyle"] input','aria-label'));
    await loc('.cbi-page-actions .open').scrollIntoViewIfNeeded();
    const drop='.cbi-page-actions .cbi-dropdown';
    if (await page.evaluate(()=>'ontouchstart' in window)) await loc(drop+' .open').tap();
    else await loc(drop+' .open').click();
    await loc(drop+' ul.dropdown').waitFor();
    await wait(200);
    await snap('combo');
    await inside(drop+' ul.dropdown > li[data-value="0"]');
    await inside(drop+' ul.dropdown > li[data-value="1"]');
    if (await page.evaluate(()=>'ontouchstart' in window)) await loc('#cl-title').tap();
    else await loc('#cl-title').click();
    await loc(drop+' ul.dropdown').waitFor({state:'detached'});
    assert.equal(await loc(drop+' input[type=hidden]').inputValue(),'0');
    await noPageScroll('form');
    assert(!/GMT[+-]8\d\d:/.test(await loc('#localtime').inputValue()));
  }

  async function pending() {
    await load('system','?pending=1');
    const button='#indicators [data-indicator="uci-changes"]';
    await loc(button).waitFor();
    await loc(button).focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('body.modal-overlay-active #modal_overlay .modal');
    assert(await page.evaluate(()=>document.getElementById('cl-workspace').hasAttribute('inert')));
    await snap('pending');
    await noPageScroll('changes');
    // Close using the existing LuCI UI method, never run an apply action.
    await page.evaluate(()=>L.ui.hideModal());
    await page.waitForFunction(()=>!document.getElementById('cl-workspace').hasAttribute('inert'));
    assert(await page.evaluate(()=>document.activeElement.dataset.indicator==='uci-changes'));
    await load('system','?readonly=1');
    assert.equal(await page.locator('.cbi-page-actions button:not([disabled])').count(),0);
    assert.equal(await loc('.cbi-page-actions .cbi-dropdown[disabled]').count(),1);
  }
  async function interfaceDialog() {
    await load('interfaces');
    await loc('#cbi-network-interface .cbi-button-edit').click();
    await loc('#modal_overlay .modal.cbi-modal').waitFor();
    await page.waitForTimeout(280);
    await snap('editor');
    assert.equal(await page.locator('#modal_overlay .cbi-value:visible').count()>0,true);
    assert.equal(await loc('#modal_overlay').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await page.evaluate(()=>L.ui.hideModal());
    await load('log');
    await loc('#tabmenu a[href$="/dmesg"]').click();
    await page.waitForURL('**/logs/dmesg');
    await loc('#syslog').waitFor();
    await noPageScroll('kernel log');
  }
  async function plugin() {
    await load('ap');
    assert.equal(await page.locator('.apm-title-line h2:visible').count(),0);
    await loc('.apm-clients-button').click();
    await page.waitForSelector('.modal-overlay-active .modal');
    await snap('clients');
    await noPageScroll('AP dialog');
    await page.evaluate(()=>L.ui.hideModal());
    await load('traffic');
    assert.equal(await page.locator('#tabmenu .tabs li').count(),2);
    const summary=loc('.ns-trend-selection');
    const start=await summary.textContent();
    await loc('.ns-trend-group').click();
    assert.notEqual(await summary.textContent(),start);
    await loc('#tabmenu a[href$="/anti-pcdn"]').click();
    await page.waitForURL('**/betterdpi/anti-pcdn');
    await page.waitForSelector('.cl-menu-ready #tabmenu .active');
    assert.equal(await loc('#tabmenu .active a').textContent(),'Anti-PCDN');
  }
  async function linksAndLabels() {
    await load('overview');
    await loc('#indicators [data-indicator="poll-status"]').click();
    assert.equal(await page.locator('.brand img,.cl-product').count(),0);
    const bank='[data-cl-section="port-status"]';
    const links=bank+' [data-cl-link]';
    await loc(links).waitFor();
    assert.equal(await page.locator(links).count(),4);
    assert.equal(await loc(bank+' .cl-jack').getAttribute('role'),'img');
    await page.evaluate(()=>{
      const table=document.querySelector('.cl-device-table');
      const copy=table.cloneNode(true);
      copy.classList.remove('cl-device-table');
      copy.querySelector('[data-cl-field="model"] .td:last-child').textContent='Generic x86 / 64';
      copy.querySelector('[data-cl-field="platform"] .td:last-child').textContent='x86 - 64';
      table.replaceWith(copy);
    });
    await loc('.cl-device-table .cl-arch').waitFor();
    assert.deepEqual(await page.locator('.cl-device-table .cl-arch').allTextContents(),['x86/64','x86-64']);
    for (const count of [1,2,3,5,6,8,12]) {
      await page.evaluate(({count,links})=>{
        const template=document.querySelector(links);
        const row=template.parentElement;
        const group=row.cloneNode(false);
        for(let i=0;i<count;i++){
          const port=template.cloneNode(true);
          port.querySelector('.ifacebox-head').textContent='eth'+i;
          group.append(port);
        }
        row.replaceWith(group);
      },{count,links});
      assert.equal(await page.locator(links).count(),count);
      for (const width of [320,390,768,1170,1440]){
        await page.setViewportSize({width,height:870});
        await noPageScroll(count+' ports at '+width);
        const clipped=await page.locator(links).evaluateAll(ns=>ns.some(port=>{
          const frame=port.getBoundingClientRect(),icon=port.querySelector('.cl-jack').getBoundingClientRect();
          return port.scrollWidth>port.clientWidth+2 || icon.left<frame.left-1 || icon.right>frame.right+1;
        }));
        assert(!clipped,'Port clipping at '+width+' with '+count+' ports');
      }
    }
    await page.goto(base+'/login');
    assert.equal(await page.locator('img,.cl-product').count(),0);
    assert.equal(await page.locator('.cl-credentials input').count(),2);
    assert.equal(await page.locator('.cl-login button[type="submit"]').count(),1);
  }
  async function matrix() {
    const pages=['overview','system','log','routes','diagnostics','processes','interfaces','firewall','traffic','ap','anti','apset'];
    const errs=[];
    for (const item of pages) {
      try { await load(item); } catch(e) { errs.push(e.message.slice(0,230)); continue; }
      for(const w of [320,375,414,768,850,851,1024,1280,1600]) {
        await page.setViewportSize({width:w,height:800});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
        try { await noPageScroll(item); } catch(e) { errs.push(e.message); }
      }
    }
    assert.deepEqual(errs,[]);
  }
  const cases = [
    ['menu',menu],['poll',poll,1366,{reducedMotion:'reduce'}],['drawer',drawer,390,{reducedMotion:'reduce'}],
    ['form',edit],['touchform',edit,390,{colorScheme:'dark'}],['pending',pending,390],
    ['dialog',interfaceDialog],['touchdialog',interfaceDialog,390,{colorScheme:'dark'}],
    ['plugins',plugin,390],['matrix',matrix],['links',linksAndLabels]
  ];
  try {
    for (const c of cases) if (process.argv.length<4 || process.argv.slice(3).includes(c[0])) await check(...c);
  } finally {await browser.close();}
}
(async()=>{
  const engine=process.argv[2];
  if (engine && !['chromium','webkit'].includes(engine)) throw new Error('Use chromium or webkit.');
  for(const e of engine?[engine]:['chromium','webkit']) await run(e);
  console.log({passed,failures});
  process.exitCode=failures?1:0;
})().catch(e=>{console.error(e);process.exitCode=1;});
