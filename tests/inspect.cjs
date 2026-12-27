// Isolated read-only tests against the local LuCI fixture, or an exported file.
// No signal button, configuration action or external navigation is invoked.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '..'), out = path.join(root, '.work/inspect');
fs.mkdirSync(out,{recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const playwright = require('playwright');
const base = 'http://127.0.0.1:8732';
const fileArg = process.argv.indexOf('--file');
const file = fileArg < 0 ? '' : pathToFileURL(path.resolve(process.argv[fileArg+1])).href;
const pages = { logs:'status/logs', kernel:'status/logs/dmesg', routes:'status/routesj', processes:'status/processes' };
const engines = process.argv.includes('--webkit') ? ['webkit'] : ['chromium','webkit'];

async function run(engine) {
    const browser = await playwright[engine].launch({headless:true, ...(engine==='chromium'?{channel:'chrome'}:{})});
    try {
        for (const [width, color, lang] of [[390,'light','zh'],[1210,'dark','zh'],[320,'dark','en']]) {
            const context=await browser.newContext({
                colorScheme:color,viewport:{width,height:width<500?810:860},locale:lang==='zh'?'zh-CN':'en-US',
                hasTouch:width<500,isMobile:width<500
            });
            const errors=[];
            await context.route('**/*', r => {
                const url = new URL(r.request().url());
                if (url.protocol==='data:' || (file ? url.href.split('#')[0]===file : url.origin===base)) return r.continue();
                errors.push('External URL blocked');
                return r.abort();
            });
            for (const [key, route] of Object.entries(pages)) {
                const page=await context.newPage();
                const name = [file?'sample':'lab',engine,key,width].join('-');
                const shot = (suffix='') => page.screenshot({path:path.join(out,name+suffix+'.png'),animations:'disabled'});
                const q = selector => page.locator(selector).first();
                const escape = async () => {
                    await page.evaluate(()=>{
                        window.inspectKeys = [];
                        const state = (phase,event) => {
                            const name = n => n && (n.tagName+'#'+(n.id||'')+'.'+(n.className||''));
                            window.inspectKeys.push({
                                phase,key:event?.key,prevented:event?.defaultPrevented,
                                target:name(event?.target),active:name(document.activeElement),
                                panel:document.querySelector('.ci-filters')?.hidden,
                                expanded:document.querySelector('[data-ci-open]')?.tagName
                            });
                        };
                        state('start');
                        window.addEventListener('keydown',e=>state('capture',e),{capture:true,once:true});
                        window.addEventListener('keydown',e=>state('bubble',e),{once:true});
                        window.addEventListener('keyup',e=>state('end',e),{once:true});
                    });
                    await page.keyboard.press('Escape');
                    await page.waitForTimeout(65);
                };
                const fit = async () => {
                    const overflow = await page.evaluate(() => ({
                        document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        lists: Array.from(document.querySelectorAll('.ci-list,.ci-tools,.ci-field')).filter(n=>n.clientWidth)
                            .map(n=>[n.className,n.scrollWidth-n.clientWidth]).filter(([_,value])=>value>2)
                    }));
                    assert(overflow.document < 2, 'Body overflow '+JSON.stringify(overflow));
                    if (width<500) assert(!overflow.lists.length, 'Panel overflow '+JSON.stringify(overflow));
                };
                try {
                    page.setDefaultTimeout(4800);
                    page.on('pageerror', err => errors.push(err.message));
                    page.on('response', r => {if (r.status()>=400) errors.push([r.status(),r.url().split('?')[0]]);});
                    await page.goto(file ? file+'#'+key : base+'/cgi-bin/luci/admin/'+route+'?lang='+lang);
                    await q('#view[data-cl-inspect] .ci-find input').waitFor();
                    if (!file) assert(await page.evaluate(()=>L.env.sessionid==='offline'));
                    await page.evaluate(()=>{for (let i=0;i<2;i++)document.dispatchEvent(new CustomEvent('clair-preview-ready'));});
                    assert.equal(await page.locator('#view .ci-tools').count(),1);
                    await shot();
                    await fit();
                    const field=q('.ci-find input');
                    if (key==='logs'||key==='kernel') {
                        const filter=q('#cl-inspect-filter');
                        assert(await q('.ci-filters').isHidden());
                        await filter.click();
                        assert(await q('.ci-filters').isVisible());
                        assert.equal(await page.locator('.ci-filters input[type="checkbox"]').count(),key==='logs'?3:4);
                        const labels = await page.locator('.ci-filters label').evaluateAll(labels => labels.map(l=>[l.htmlFor,!!l.control]));
                        assert(labels.every(([,resolved])=>resolved),'Filter labels '+JSON.stringify(labels));
                        await fit();
                        await shot('-filters');
                        await q('.ci-filters input[type=checkbox]').click();
                        assert(await q('.ci-filter.ci-applied').count());
                        await q('.ci-filters input[type=checkbox]').click();
                        await escape();
                        assert(await q('.ci-filters').isHidden());
                        if (key==='logs') {
                            const display=q('.ci-records');
                            await display.waitFor();
                            assert(await display.evaluate(n=>n.textContent===document.getElementById('syslog').value));
                            const same=await display.evaluate(n=>{
                                const s=getSelection();s.selectAllChildren(n);
                                const selected=s.toString();s.removeAllRanges();
                                return [selected===n.textContent,selected.slice(0,230),n.textContent.slice(0,230)];
                            });
                            assert(same[0],JSON.stringify(same.slice(1)));
                            await field.fill('dnsmasq');
                            await page.waitForFunction(()=>{const v=document.getElementById('syslog').value;return v.includes('dnsmasq')&&!v.includes('netifd');});
                            await page.waitForFunction(()=>document.querySelector('.ci-records').textContent===document.getElementById('syslog').value);
                            await field.fill('');
                            await page.waitForFunction(()=>document.getElementById('syslog').value.includes('netifd'));
                            await q('#scrollDownButton').click();
                            assert(await display.evaluate(a=>a.scrollHeight>a.clientHeight&&a.scrollHeight-a.scrollTop-a.clientHeight<=3));
                            await q('#scrollUpButton').click();
                            assert(await display.evaluate(a=>a.scrollTop===0));
                        }
                    } else if(key==='processes') {
                        const rows='table[data-ci-type="process"] tr:has(td)';
                        assert.equal(await page.locator(rows).count(),7);
                        assert.equal(await page.locator('.cbi-section-actions .btn:visible').count(),0);
                        await field.fill('uhttpd');
                        assert.equal(await page.locator(rows+':visible').count(),1);
                        await q('tr:visible .ci-more').click();
                        assert.equal(await page.locator('.cbi-section-actions .btn:visible').count(),3);
                        await fit();
                        await shot('-actions');
                        await escape();
                        assert.equal(await page.locator('tr[data-ci-open]').count(),0);
                        await field.fill('');
                        if (width<500) await q('.ci-sort').selectOption('3');
                        else await q('th:nth-child(4)').click();
                        await page.waitForTimeout(110);
                        assert.equal(await page.locator('tr .ci-more').count(),7);
                        if (!file) assert(await q('th[data-sort-direction]').count());
                    } else {
                        const panel = '#view [data-tab-active="true"] ';
                        await q(panel+'.ci-group').click();
                        assert(await q(panel+'.ci-list').isHidden());
                        await q(panel+'.ci-group').click();
                        await field.fill('192.168.1.101');
                        assert.equal(await page.locator(panel+'tr:visible:has(td)').count(),1);
                        await field.fill('');
                        if (width<500) {
                            await q(panel+'[data-ci-type=rule] .ci-more').click();
                            assert.equal(await page.locator(panel+'tr[data-ci-open] td:visible').count(),11);
                            await shot('-detail');
                            await fit();
                        }
                        await q('li[data-tab="ipv6routing"] a').click();
                        await q('div[data-tab="ipv6routing"][data-tab-active=true]').waitFor();
                        await fit();
                    }
                    assert.deepEqual(errors,[]);
                    console.log('PASS',name);
                } catch (error) {
                    await shot('-failure').catch(()=>{});
                    const keys=await page.evaluate(()=>window.inspectKeys).catch(()=>null);
                    console.error('FAIL',name,error.stack.slice(0,460),errors.slice(0,3),JSON.stringify(keys));
                    fs.writeFileSync(path.join(out,name+'-failure.json'),JSON.stringify({keys,error:error.stack,errors},null,2));
                    process.exitCode=1;
                } finally { await page.close(); }
            }
            await context.close();
        }
    } finally { await browser.close(); }
}
Promise.all(engines.map(run)).catch(e=>{console.error(e);process.exitCode=1;});
