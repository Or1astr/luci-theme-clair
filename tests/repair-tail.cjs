// SPDX-License-Identifier: Apache-2.0
// TS01–05. Use the local LuCI copy, its real dictionaries and synthetic
// responses. No credentials, login actions or settings writes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root, '.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8743';
const out = path.join(root, '.work/repair-tail');
const args = process.argv.slice(2);
const capture = args.includes('--capture');
if (capture) fs.mkdirSync(out, {recursive:true});
const host = 'office-macbook-pro-studio-backup-01';
const link = 'direct [2001:db8:ff01:1000:1234:00ab:1001:2002]:41641';

async function run(browser, engine) {
    const context = await browser.newContext({
        viewport:{width:393,height:852}, hasTouch:true, isMobile:true, locale:'zh-CN',
        colorScheme:'dark', reducedMotion:'reduce', serviceWorkers:'block'
    });
    let mode;
    const errors = [];
    await context.addInitScript(() => {
        localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()}));
    });
    await context.route('**/*',async route => {
        const req = route.request(), url = new URL(req.url()), body = req.postData() || '';
        if (url.origin !== origin || /"(?:do_login|do_logout|setup_firewall|set_settings|apply|commit)"/.test(body)) {
            errors.push('Unexpected request to '+url.pathname);
            return route.abort();
        }
        if (!url.pathname.endsWith('/ubus/') || !body.includes('get_status')) return route.continue();
        const response = await route.fetch(), data = await response.json();
        for (const entry of [].concat(data)) {
            const status = entry.result?.[1];
            if (!status?.peers) continue;
            if (mode === 'many') {
                const peers = status.peers;
                peers[2].lastseen = new Date(Date.now()-25*3600000).toISOString();
                for (let i=4;i<12;i++) peers[i] = {...peers[1],hostname:'device-'+i,ip:'100.75.10.'+(i+15)};
                Object.assign(peers[0],{hostname:host,linkadress:link,exit_node_option:true,rx:987650000000,tx:456320000000});
                status.domain_name = 'office-network-long-example.ts.net';
            } else {
                status.status = mode === 'empty' ? 'running' : mode;
                status.peers = {};
            }
        }
        await route.fulfill({response,json:data});
    });
    const p = await context.newPage();
    p.setDefaultTimeout(7500);
    p.on('pageerror',e => errors.push(e.message));
    const map = p.locator('#cbi-tailscale');
    const status = map.locator('#service_status_display');
    const login = map.locator('[data-name="_login"] button');
    const tab = id => map.locator('.cbi-tabmenu li[data-tab="'+id+'"] > a');
    const jump = id => map.locator('[data-cl-tail-tab="'+id+'"]');
    const selected = () => map.locator('.cbi-tabmenu .cbi-tab').getAttribute('data-tab');
    async function load(name) {
        mode = name;
        await p.goto(origin+'/cgi-bin/luci/admin/services/tailscale');
        await p.waitForSelector('.cl-menu-ready');
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await status.locator(name==='many'?'.cl-tail-peer':name==='empty'?'p':'dl').first().waitFor();
        await p.evaluate(()=>L.Poll.stop());
        await p.waitForTimeout(100);
    }
    async function sizes(name) {
        for (const w of [320,393,1440]) {
            await p.setViewportSize({width:w,height:w===320?680:w===393?852:900});
            await p.evaluate(()=>scrollTo(0,0));
            await p.waitForTimeout(130);
            const bad = await map.evaluate(root => {
                const errors = [];
                if (document.documentElement.scrollWidth > innerWidth+1) errors.push('page');
                for (const n of root.querySelectorAll('.cl-tail-peer td,.cl-tail-shortcuts,.cl-tail-address,.cbi-value-description')) {
                    if (n.getClientRects().length && n.clientWidth && n.scrollWidth>n.clientWidth+2)
                        errors.push([n.className,n.clientWidth,n.scrollWidth]);
                }
                for (const b of root.querySelectorAll('.cl-tail-shortcuts button,[data-name="_login"] button')) {
                    if (!b.getClientRects().length || b.disabled) continue;
                    const r=b.getBoundingClientRect();
                    if (r.top<0 || r.bottom>innerHeight || r.height<40 || !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
                        errors.push(['offscreen',b.textContent,r.top]);
                }
                return errors;
            });
            assert.deepEqual(bad,[],engine+' '+name+' '+w+' '+JSON.stringify(bad));
            if (capture) await p.screenshot({path:path.join(out,engine+'-'+w+'-'+name+'.png'),animations:'disabled'});
        }
    }
    async function replaceStatus() {
        await status.evaluate(el => el.replaceChildren(...Array.from(el.children,n=>n.cloneNode(true))));
        await p.waitForTimeout(80);
    }
    try {
        await load('logout');
        assert.equal(await selected(),'account');
        assert(await login.isVisible() && await login.isEnabled());
        const hint = await map.locator('[data-name="custom_login_url"] .cbi-value-description').innerText();
        assert(!hint.includes('Optional:') && hint.includes('Headscale') && hint.includes('https://example.com'));
        await sizes('logout');
        await tab('general').click();
        await replaceStatus();
        assert.equal(await selected(),'general','A status update must respect manual tab selection');
        await load('many');
        const rows = status.locator('.cl-tail-peer');
        assert.equal(await rows.count(),12);
        assert.equal(await rows.first().locator('strong').textContent(),host);
        assert.equal(await rows.first().locator('.cl-tail-exit').textContent(),'可用作出口节点');
        assert.equal(await rows.first().locator('td:nth-child(5)').textContent(),link);
        assert.equal(await rows.first().locator('td:last-child').textContent(),await p.evaluate(()=>_('Now')));
        assert.equal(await rows.nth(2).locator('td:last-child').textContent(),'1 天前');
        assert.equal(await rows.locator('td:visible').count(),96);
        await sizes('many');
        await p.setViewportSize({width:393,height:852});
        await jump('account').focus();
        await replaceStatus();
        assert.equal(await status.locator('.cl-tail-shortcuts').count(),1);
        assert(await jump('account').evaluate(el=>el===document.activeElement));
        for (const key of ['account','general']) {
            await jump(key).click();
            await p.waitForTimeout(120);
            assert.equal(await selected(),key);
            assert(await tab(key).evaluate(el=>{
                const r=el.getBoundingClientRect();
                return el===document.activeElement && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }));
            if (key==='account') assert(await login.isVisible() && await login.isDisabled());
        }
        for (const state of ['empty','not_installed','stopped']) {
            await load(state);
            assert.equal(await selected(),'general');
            assert.equal(await status.locator('.cl-tail-shortcuts').count(),0);
            assert(await login.isDisabled());
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'TS01–05, logout, 12 devices, native tabs, focus, refresh, empty, not installed and stopped');
    } finally { await context.close(); }
}

(async () => {
    const names = args.filter(v=>['webkit','chromium'].includes(v));
    for (const name of names.length?names:['webkit','chromium']) {
        const browser = await pw[name].launch(name==='chromium'?{channel:'chrome'}:{});
        try { await run(browser,name); } finally { await browser.close(); }
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
