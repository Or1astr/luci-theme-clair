/* SPDX-License-Identifier: Apache-2.0
 * LuCI network tools in the synthetic, loopback-only lab. All diagnostics
 * result requests are intercepted in memory, including their sample text.
 */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const out = path.join(root, '.work/detail-tools');
fs.mkdirSync(out, {recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const pw = require('playwright');
const lab = 'http://127.0.0.1:8732';

async function run(browser, engine, width, lang = 'zh', mode = 'light') {
    const mobile = width <= 600;
    const context = await browser.newContext({
        viewport:{width,height:900}, locale:lang === 'zh' ? 'zh-CN' : 'en-US',
        isMobile:mobile, hasTouch:mobile, colorScheme:mode, serviceWorkers:'block'
    });
    const errors = [];
    let extended = false, executions = 0;
    await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== lab) {
            errors.push('non-local request');
            return route.abort();
        }
        if (url.pathname === '/cgi-bin/cgi-exec') {
            executions++;
            return route.fulfill({status:200,contentType:'text/plain',body:'Local sample output'});
        }
        if (req.method() === 'POST' && url.pathname === '/ubus/') {
            const body = req.postDataJSON();
            const batch = Array.isArray(body) ? body : [body];
            const files = batch.filter(x => x.params?.[1] === 'file' && x.params?.[2] === 'stat');
            if (files.length) {
                const response = await route.fetch({maxRedirects:0});
                const data = await response.json();
                for (const reply of Array.isArray(data) ? data : [data]) {
                    const file = files.find(f => f.id === reply.id);
                    if (file && /\/(ping6|traceroute6|arp-scan)$/.test(file.params[3].path))
                        reply.result = extended ? [0,{type:'file'}] : [4];
                }
                return route.fulfill({response,json:data});
            }
        }
        return route.continue();
    });
    const p = await context.newPage();
    p.setDefaultTimeout(6500);
    p.on('pageerror',e => errors.push(e.message));
    p.on('response',r => { if (r.status()>=400) errors.push(r.status()+' '+r.url().split('?')[0]); });
    const open = async (name, sel, query='') => {
        await p.goto(lab + '/cgi-bin/luci/admin/network/' + name + '?lang=' + lang + query);
        await p.waitForSelector(sel);
        assert.equal(await p.evaluate(() => window.L?.env.sessionid), 'offline');
        await p.waitForSelector('.cl-menu-ready');
    };
    const shot = async (name) => {
        await p.mouse.move(0,0);
        await p.waitForTimeout(220);
        const overflow = await p.evaluate(() => {
            const doc = document.documentElement;
            const bad = [...document.querySelectorAll(
              '#cbi-firewall-zone table, #cbi-firewall-zone tbody > tr, .cl-tools-map td:not([hidden]), .cl-zone-editor'
            )].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 2)
               .map(el => [el.tagName, el.className,el.scrollWidth,el.clientWidth]);
            if (doc.scrollWidth > doc.clientWidth + 1) bad.push(['page', doc.scrollWidth, doc.clientWidth]);
            return bad;
        });
        const label = [engine,width,name].join('-');
        await p.screenshot({path:path.join(out,label+'.png'),animations:'disabled',fullPage:!name.startsWith('editor')});
        assert.deepEqual(overflow,[], label+' '+JSON.stringify(overflow));
    };
    try {
        await open('firewall', '.cl-zones-map .cl-zone-title');
        const zones = p.locator('#view #cbi-firewall-zone');
        const rows = zones.locator('.cbi-section-table-row');
        assert.equal(await rows.count(),2);
        assert.equal(await zones.locator('.cbi-button-add').count(),1);
        assert.equal(await zones.locator('.cbi-button-edit:visible').count(),2);
        assert.equal(await zones.locator('.cbi-button-remove:visible').count(),2);
        assert.equal(await zones.locator('tbody input[type=checkbox]:visible').count(),2);
        assert.equal(await zones.locator('tbody select[aria-label]:visible').count(),6);
        assert.equal(await p.locator('#view .cl-zone-defaults select:visible').count(),3);
        await shot('zones');
        const sort = zones.locator('.cl-zone-sort summary');
        if (await sort.isVisible()) {
            assert.equal(await zones.locator('th[data-sortable-row]:visible').count(),0);
            await sort.click();
            assert.equal(await zones.locator('th[data-sortable-row]:visible').count(),5);
            await shot('sort');
            await sort.click();
        }
        const input = rows.first().locator('[data-name=input] select');
        await input.selectOption('DROP');
        assert.equal(await input.inputValue(),'DROP');
        await input.selectOption('ACCEPT');
        const editor = p.locator('.cl-zone-editor');
        await rows.first().locator('.cbi-button-edit').click();
        await editor.locator('.cl-zone-explain').first().waitFor();
        await shot('editor');
        const info = editor.locator('.cl-zone-explain').first();
        await info.locator('summary').click();
        assert(await info.locator('output').isVisible());
        await info.locator('summary').click();
        assert.equal(await editor.locator('[data-name=name] input').first().inputValue(),'lan');
        for (const item of ['input','output','forward','network','out','in']) {
            assert(await editor.locator('[data-name="'+item+'"]').first().isVisible(),item);
        }
        const bottom=editor.locator('[data-name="in"] .cbi-dropdown').first();
        await bottom.scrollIntoViewIfNeeded();
        await p.waitForTimeout(190);
        assert(await bottom.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }),'Inbound forwarding selector is covered');
        await p.screenshot({path:path.join(out,engine+'-'+width+'-forwarding.png'),animations:'disabled'});
        await editor.locator('li[data-tab=advanced] a').click();
        await editor.locator('[data-tab=advanced][data-tab-active=true]').waitFor();
        await shot('editor-advanced');
        await editor.locator('li[data-tab=conntrack] a').click();
        await editor.locator('[data-tab=conntrack][data-tab-active=true]').waitFor();
        await shot('editor-conntrack');
        await p.locator('.modal.cl-sheet .button-row > button').first().click();
        await p.locator('body.modal-overlay-active').waitFor({state:'detached'});
        await open('firewall/zones', '.cl-zones-map .cl-zone-title','&readonly=1');
        assert.equal(await p.locator('#view #cbi-firewall-zone select:enabled').count(),0);

        for (const rich of [false,true]) {
            extended=rich;
            await open('diagnostics', '.cl-tools-tabs [aria-selected=true]');
            const tabs = p.locator('[data-cl-tool-tab]');
            const row = p.locator('.cl-tools-map [role=tabpanel]:visible');
            assert.equal(await tabs.count(), rich ? 4 : 3);
            assert.equal(await row.count(),1);
            const field = row.locator(':scope > input');
            await field.fill('example.invalid');
            const first = await field.elementHandle();
            const before = executions;
            await tabs.first().focus();
            await p.keyboard.press('ArrowRight');
            assert.equal(await tabs.nth(1).getAttribute('aria-selected'),'true');
            assert.notEqual(await field.inputValue(),'example.invalid');
            await p.keyboard.press('Home');
            assert.equal(await field.inputValue(),'example.invalid');
            assert(await field.evaluate((el,saved) => el === saved,first));
            assert(await p.locator('.diag-action').evaluateAll(items =>
                items.every(el => el.previousSibling?.matches('input,select') && el.firstElementChild?.classList.contains('cbi-button'))));
            await shot(rich ? 'combo' : 'simple');
            if (rich) {
                const dropdown = row.locator('.cbi-dropdown');
                await dropdown.locator('.open').click();
                await dropdown.locator('ul.dropdown').waitFor();
                await shot('protocols');
                await p.locator('#cl-title').click();
                await tabs.last().click();
                assert(await row.locator(':scope > select').isVisible());
                await shot('device');
            }
            await tabs.nth(2).click();
            assert.equal(executions,before,'tab changes must not launch a command');
            await field.fill('example.invalid');
            await row.locator('.diag-action button').click();
            await p.waitForFunction(() => document.querySelector('#command-output textarea')?.value === 'Local sample output');
            assert.equal(executions,before+1);
            await shot('result');
            await p.evaluate(() => document.dispatchEvent(new Event('clair-preview-ready')));
            assert.equal(await p.locator('.cl-tools-tabs').count(),1);
        }
        await open('network', '#cbi-network-interface');
        assert.equal(await p.locator('.cl-tools-map,.cl-zones-map,.cl-zone-editor').count(),0);
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,width,lang,mode,'zones, edit, readonly, 3/4 tools, keyboard, result, route isolation');
    } finally { await context.close(); }
}

(async () => {
    for (const engine of process.argv.length > 2 ? process.argv.slice(2) : ['webkit','chromium']) {
        const browser = await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            await Promise.all([run(browser,engine,1440),run(browser,engine,390),run(browser,engine,320,'en','dark')]);
        } finally { await browser.close(); }
    }
})().catch(e=>{ console.error(e);process.exitCode=1; });
