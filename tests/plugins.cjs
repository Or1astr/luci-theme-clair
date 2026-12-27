/* SPDX-License-Identifier: Apache-2.0
 * Use only the isolated, synthetic LuCI lab. No package changes, account
 * operations, network diagnostics or live device connections are made.
 */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname,'..');
const out = path.join(root,'.work/plugfix');
fs.mkdirSync(out,{recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const pw = require('playwright');
const base = 'http://127.0.0.1:8738';

async function exercise(browser,engine,width,mode,lang) {
    const context = await browser.newContext({
        viewport:{width,height:width>900?950:880}, locale:lang==='zh'?'zh-CN':'en-US',
        colorScheme:mode, hasTouch:width<700, isMobile:width<700, serviceWorkers:'block'
    });
    const errors = [];
    await context.addInitScript(() => {
        if (location.origin==='http://127.0.0.1:8738')
            localStorage.setItem('tailscale_derp_map_cache', JSON.stringify({timestamp:Date.now(),data:{lab:'Local'}}));
    });
    await context.route('**/*',route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin!==base) {
            errors.push('non-local request');
            return route.abort();
        }
        if (url.pathname==='/cgi-bin/cgi-exec') {
            const cmd = new URLSearchParams(request.postData()).get('command') || '';
            if (!/^\/usr\/libexec\/package-manager-call list-(available|installed)$/.test(cmd)) {
                errors.push('Unexpected CGI action');
                return route.abort();
            }
        }
        return route.continue();
    });
    const p = await context.newPage();
    const label = [engine,width,mode,lang].join('-');
    p.setDefaultTimeout(8000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400) errors.push(r.status()+' '+new URL(r.url()).pathname);});
    const open = async (route,sel) => {
        await p.goto(base+'/cgi-bin/luci/admin/'+route+'?lang='+lang);
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.waitForSelector(sel);
        await p.waitForSelector('.cl-menu-ready');
    };
    const snapshot = async name => {
        await p.mouse.move(1,1);
        await p.waitForTimeout(155);
        await p.screenshot({path:path.join(out,label+'-'+name+'.png'),animations:'disabled',fullPage:true});
        const problems = await p.evaluate(() => {
            const doc = document.documentElement;
            const bad = [];
            if (doc.scrollWidth>doc.clientWidth+1) bad.push(['page',doc.scrollWidth,doc.clientWidth]);
            for(const end of document.querySelectorAll('.cl-tail-endpoint')){
                const range=document.createRange();
                range.selectNodeContents(end);
                const lines=[...range.getClientRects()].filter(r=>r.width>1);
                if(!lines.length)continue;
                const last=end.lastChild, tail=document.createRange();
                tail.selectNodeContents(last);
                if(tail.getClientRects().length>1)bad.push(['split port',end.innerText]);
                if(doc.clientWidth>=393&&new Set(lines.map(r=>Math.round(r.top))).size!==1)bad.push(['split endpoint',end.innerText]);
            }
            for(const peer of document.querySelectorAll('.cl-tail-peer')) {
                if(getComputedStyle(peer).display!=='grid')continue;
                const addresses=peer.cells[2].getBoundingClientRect();
                for(const cell of [peer.cells[3],peer.cells[4]]) {
                    const line=(cell.querySelector('.cl-tail-address')||cell).getBoundingClientRect();
                    if(line.top+1<addresses.bottom)bad.push(['overlap',addresses.bottom,line.top]);
                }
            }
            for (const el of document.querySelectorAll('#service_status_display, .cl-tail-summary, .cl-tail-devices, .cl-tail-peer, .cl-tail-peer td, #packages, #packages .cl-package, #view .controls, #view .control-group, #view .controls input, #view .controls button, #packages .btn, #service_status_display dl')) {
                if(!el.getClientRects().length)continue;
                const box=el.getBoundingClientRect();
                if (box.left < -1 || box.right>doc.clientWidth+1 ||
                   (!el.matches('input,button') && el.clientWidth && el.scrollWidth>el.clientWidth+2))
                    bad.push([el.tagName,el.className,el.scrollWidth,el.clientWidth,box.left,box.right]);
            }
            return bad;
        });
        assert.deepEqual(problems,[],label+' '+name+' '+JSON.stringify(problems.slice(0,5)));
    };
    try {
        await open('services/tailscale','.cl-tail-peer');
        const status = p.locator('#service_status_display');
        await snapshot('tailscale');
        const help=p.locator('.cl-tail-help');
        await help.locator('summary').click();
        assert(await help.locator('.cbi-map-descr').isVisible());
        assert.equal(await help.locator('.cbi-map-descr').textContent(),
                     await p.locator('#cbi-tailscale > .cbi-map-descr').textContent());
        await snapshot('explanation');
        await p.keyboard.press('Escape');
        assert.equal(await help.locator('.cbi-map-descr').isVisible(),false);
        assert(await status.locator('.cl-tail-summary td:nth-child(5) wbr').count()>0);
        const rows = status.locator('.cl-tail-peer');
        const initial = await rows.count();
        assert(initial>0);
        assert.equal(await status.locator('.cl-tail-summary tr:nth-child(2) td:visible').count(),6);
        assert.equal(await rows.locator('td:visible').count(),initial*8);
        const clipped = await rows.evaluateAll(rows => rows.filter(row => {
            const a = row.cells[2], r = row.getBoundingClientRect(), box = a.getBoundingClientRect();
            return box.width < Math.min(155,r.width*.62) || Array.from(row.cells).some(c => c.getBoundingClientRect().width<36);
        }).length);
        assert.equal(clipped,0,label+' narrow address or peer column');
        await p.locator('#cbi-tailscale .cbi-tabmenu [data-tab=account] a').click();
        await p.waitForSelector('#cbi-tailscale [data-tab=account][data-tab-active=true]');
        await snapshot('account');
        await p.locator('#cbi-tailscale .cbi-tabmenu [data-tab=general] a').click();
        // Simulate the upstream poll replacing both tables together. Make
        // one deliberately long hostname and both forms of address breaks.
        await status.evaluate(section => {
            const contents = section.cloneNode(true);
            const devices=contents.querySelector('table.cbi-table');
            const peer=devices.querySelector('tr.cbi-rowstyle-1');
            peer.cells[1].querySelector('strong').textContent='office-with-an-unusually-long-and-unbroken-device-name.example.invalid';
            peer.cells[2].textContent='192.0.2.32<br>2001:db8:ff01:1000:1234:00ab:1001:2002';
            peer.cells[4].textContent='[2001:db8:ff01:1000:1234:00ab:1001:2002]:1234';
            const next=peer.cloneNode(true);
            next.cells[2].replaceChildren('192.0.2.33',document.createElement('br'),'2001:db8::42');
            next.cells[0].querySelector('span').textContent='○';
            next.cells[0].querySelector('span').title='Offline';
            peer.after(next);
            for (const node of contents.querySelectorAll('.cl-tail-peer,.cl-tail-summary,.cl-tail-devices,.cl-tail-state'))
                node.classList.remove('cl-tail-peer','cl-tail-summary','cl-tail-devices','cl-tail-state');
            section.replaceChildren(...contents.childNodes);
        });
        await p.waitForSelector('.cl-tail-peer td:nth-child(3) br',{state:'attached'});
        assert.equal(await rows.count(),initial+1);
        assert.equal(await rows.nth(1).locator('.cl-tail-state').getAttribute('aria-label'),'Offline');
        assert.equal(await rows.nth(0).locator('td:nth-child(3) br').count(),1);
        assert.equal(await rows.nth(0).locator('td:nth-child(3) .cl-tail-address').last().textContent(),
                     '2001:db8:ff01:1000:1234:00ab:1001:2002');
        assert.equal(await rows.nth(1).locator('td:nth-child(3) .cl-tail-address').last().textContent(),
                     '2001:db8::42');
        await snapshot('refresh');
        await status.evaluate(section => {
            const list = document.createElement('dl');
            list.className='cbi-value';
            const key=document.createElement('dt'), value=document.createElement('dd');
            key.textContent='Service Status';value.textContent='Signed out. Use account settings to sign in.';
            list.append(key,value);
            section.replaceChildren(list);
        });
        await snapshot('signed-out');

        await open('system/package-manager','#packages .cl-package');
        await snapshot('packages');
        const names=p.locator('#packages .cl-package td:first-child');
        const chosen=(await names.first().innerText()).trim();
        const count=await names.count();
        assert(count>0 && chosen);
        assert.equal(await p.locator('#packages .cl-package .btn:visible').count(),count);
        const filter=p.locator('#view input[name=filter]');
        await filter.fill(chosen);
        await p.waitForTimeout(340);
        assert((await names.allTextContents()).map(x=>x.trim()).includes(chosen));
        await snapshot('filtered');
        await filter.fill('nonexistent-offline-package-example-abc123');
        await p.waitForSelector('#packages .placeholder');
        await snapshot('empty');
        await p.locator('.controls div:has(> #filter-label) button').first().click();
        assert.equal(await filter.inputValue(),'');
        await p.locator('.mode li[data-mode=installed] a').click();
        await p.waitForSelector('.mode li[data-mode=installed].cbi-tab');
        await snapshot('installed');
        await p.locator('.mode li[data-mode=available] a').click();
        await p.waitForSelector('#packages .cl-package');
        await p.locator('#packages .cl-package').first().evaluate(row => {
            row.cells[0].textContent='package-with-an-extremely-long-name-and-no-short-word.example.invalid';
            row.cells[1].textContent='2026.12.25-20261226082676516423~c651a3e-r13';
            row.cells[3].textContent='Sample description with a long device-specific identifier that must never clip the package action.';
            document.dispatchEvent(new Event('clair-preview-ready'));
        });
        await snapshot('long-package');
        assert.deepEqual(errors,[],label+' errors: '+errors.join(', '));
        console.log('PASS',label,initial,'peers',count,'packages');
    } finally {
        await context.close();
    }
}

(async () => {
    for(const engine of process.argv.length>2 ? process.argv.slice(2) : ['webkit','chromium']){
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            for (const group of [[[390,'dark','zh'],[320,'light','zh'],[1440,'light','zh']],
                                 [[430,'light','en'],[768,'dark','zh'],[1024,'light','en']]]) {
                const results=await Promise.allSettled(group.map(args=>exercise(browser,engine,...args)));
                for(const r of results) if(r.status==='rejected'){console.error(r.reason);process.exitCode=1;}
            }
        } finally {await browser.close();}
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
