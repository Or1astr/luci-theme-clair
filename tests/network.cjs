// SPDX-License-Identifier: Apache-2.0
// Browser checks only against the loopback LuCI lab and synthetic fixtures.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.work', 'network');
fs.mkdirSync(output, {recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const pw = require('playwright');
const lab = 'http://127.0.0.1:8732';
const src = lab + '/cgi-bin/luci/admin/network/network';
const row = '#view #cbi-network-lan';
const map = '#modal_overlay .cl-net-map';

async function run(engine) {
    const browser = await pw[engine].launch({headless:true,...(engine==='chromium' ? {channel:'chrome'} : {})});
    const errors = [];
    try {
        for (const [width, height, theme, lang] of [[1344,890,'light','zh'],[390,844,'dark','zh'],[320,675,'light','en']]) {
            const mobile = width < 671;
            const ctx = await browser.newContext({viewport:{width,height},colorScheme:theme,
                locale:lang==='zh'?'zh-CN':'en-US',isMobile:mobile,hasTouch:mobile});
            await ctx.route('**/*',r => {
                const u = new URL(r.request().url());
                if (u.origin !== lab) { errors.push(u.origin); return r.abort(); }
                return r.continue();
            });
            const page = await ctx.newPage();
            page.setDefaultTimeout(7000);
            page.on('pageerror',e=>errors.push(e.message));
            page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
            const capture = async name => {
                await page.waitForTimeout(110);
                await page.screenshot({path:path.join(output,[engine,width,name].join('-')+'.png'),animations:'disabled'});
                const bad = await page.evaluate(() =>
                    [document.documentElement,...document.querySelectorAll('#cbi-network-interface, .cl-net-row, .cl-net-map')]
                      .filter(e=>e.scrollWidth > e.clientWidth + 2).map(e=>[e.id,e.className,e.scrollWidth,e.clientWidth]));
                assert.deepEqual(bad,[],name+' overflows '+JSON.stringify(bad));
            };
            const tab = async (name, nested=false) => {
                const scope=nested?map+' #cbi-dhcp-dhcp':map+' > .cbi-section';
                await page.locator(scope+' > .cbi-tabmenu > li[data-tab="'+name+'"] a').click();
                await page.waitForSelector(scope+' > .cbi-section-node > [data-tab="'+name+'"][data-tab-active=true]');
            };
            try {
                await page.goto(src+'?lang='+lang);
                assert.equal(await page.evaluate(()=>L.env.sessionid),'offline');
                await page.waitForSelector(row+' .cl-net-toggle');
                await page.waitForSelector('body.cl-menu-ready');
                assert.equal(await page.locator('#cbi-network-interface .cl-net-row').count(),3);
                assert.equal(await page.locator(row+' .cl-net-controls button:visible').count(),0);
                await capture('list');
                const trigger=page.locator(row+' .cl-net-toggle');
                await trigger.click();
                await capture('expanded');
                assert.equal(await page.locator(row+' .cl-net-controls button:visible').count(),3);
                assert.equal(await page.locator(row+' [data-cl-net-extra]:visible').count(),3);
                if (!mobile) {
                    // Reproduce LuCI replacing status nodes in place while expanded.
                    await page.locator(row+' .cl-net-values').evaluate(info=>{
                        const children = [...info.childNodes].map(n=>n.cloneNode(true));
                        for (const child of children) if(child.nodeType===1) {
                            child.removeAttribute('data-cl-net-extra'); child.removeAttribute('data-cl-net-field');
                        }
                        info.replaceChildren(...children);
                        document.dispatchEvent(new CustomEvent('clair-preview-ready'));
                        document.dispatchEvent(new CustomEvent('clair-preview-ready'));
                    });
                    assert.equal(await page.locator(row+' .cl-net-toggle').count(),1);
                    assert.equal(await page.locator(row+' [data-cl-net-extra]:visible').count(),3);
                    await trigger.focus();
                    await page.keyboard.press('Escape');
                } else await trigger.click();
                assert.equal(await trigger.getAttribute('aria-expanded'),'false');
                await page.locator(row+' .cbi-button-edit').click();
                await page.waitForSelector(map+' .cl-net-status');
                await capture('editor');
                const details=page.locator(map+' .cl-net-toggle');
                await details.click();
                assert.equal(await page.locator(map+' .cl-net-status [data-cl-net-extra]:visible').count(),4);
                await capture('editor-details');
                await details.click();
                const device=page.locator(map+' [data-name="_net_device"] .cbi-dropdown').first();
                await device.click();
                await capture('device-picker');
                await page.locator(map+' .cbi-dropdown[open] .open').first().click();
                await tab('advanced');
                await capture('advanced');
                await tab('dhcp');
                await capture('dhcp');
                await tab('ipv4',true);
                await capture('ipv4');
                await tab('ipv6',true);
                await capture('ipv6');
                await tab('general');
                assert.equal(await page.locator(map+' [data-name="ipaddr"] input[type=text]:visible').count(),1);
                await page.locator('#modal_overlay .modal > .button-row button:first-child').click();
                await page.waitForSelector('body.modal-overlay-active',{state:'detached'});
                console.log(engine, width, 'PASS');
            } catch (e) {
                await page.screenshot({path:path.join(output,engine+'-'+width+'-failure.png')});
                fs.writeFileSync(path.join(output,engine+'-'+width+'-failure.html'),await page.content());
                throw e;
            } finally { await ctx.close(); }
        }
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
}

(async()=>{
    for (const engine of ['webkit','chromium']) await run(engine);
})().catch(e=>{console.error(e);process.exitCode=1;});
