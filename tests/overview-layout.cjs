// SPDX-License-Identifier: Apache-2.0
// Real LuCI includes, simulated byte counters. Never send commands to a router.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, '../.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8743', url = origin + '/cgi-bin/luci/admin/';
const routes = { overview: 'status/overview?field=1', system: 'system/system', reboot: 'system/reboot' };
const close = (a, b, name, tolerance = 1.1) => assert(Math.abs(a-b) <= tolerance, name + ': ' + a + ' / ' + b);
async function check(engine) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel:'chrome' } : {});
    const p = await browser.newPage({ viewport:{width:1440,height:900}, locale:'zh-CN', reducedMotion:'no-preference' });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', error => errors.push(error.message));
    let tx = 0, rx = 0, step = 0, bare = false, warning = false;
    await p.route('**/*', async r => {
        const req = r.request();
        if (new URL(req.url()).origin !== origin) { errors.push('external request'); return r.abort(); }
        if (!req.postData() || !req.url().includes('ubus')) return r.continue();
        const batch = [].concat(req.postDataJSON());
        if (batch.some(q => ['set','delete','apply','save','commit','reboot'].includes(q.params?.[2]))) {
            errors.push('unexpected write'); return r.abort();
        }
        if (!batch.some(q => ['list','changes','status'].includes(q.params?.[2]))) return r.continue();
        const response = await r.fetch(), json = await response.json();
        for (const {id, params} of batch) {
            const item = [].concat(json).find(e => e.id === id);
            if (params?.[1]==='network.device' && params[2]==='status' && params[3].name==='eth0') {
                tx+=step===2?3145728:16000;rx+=step===4?10240:1848576;
                item.result=[0,{present:true,statistics:{tx_bytes:tx,rx_bytes:rx}}];
            }
            if (bare && params?.[2] === 'list' && params?.[3]?.path?.endsWith('/status/include'))
                item.result[1].entries = item.result[1].entries.filter(e => e.name !== '29_ports.js');
            if (warning && params?.[2] === 'changes' && params?.[1] === 'uci')
                item.result = [0, {changes: {system:[['set','lab','description','test']]}}];
        }
        return r.fulfill({response, json});
    });
    const viewport = async width => {
        await p.setViewportSize({width, height:900});
        await p.emulateMedia({colorScheme:width === 393 ? 'dark' : 'light'});
        await p.waitForTimeout(170);
    };
    const goto = async key => {
        await p.goto(url + routes[key]);
        await p.waitForSelector('#view.cl-entered');
        assert.equal(await p.evaluate(() => L.env.sessionid), 'offline');
    };
    try {
        await goto('overview');
        // A flat stroke has zero bounding-box height, even when painted.
        await p.waitForSelector('.cl-rate-plot');
        await p.waitForSelector('.cl-rate-line[d]',{state:'attached'});
        await p.evaluate(() => {
            clearInterval(L.Poll.timer);
            window.fetchRate = L.Poll.queue.find(t => t.fn.name === 'pollWAN').fn;
        });
        // Clear the sampler's duplicate-read guard even on a fast local RPC.
        await p.waitForTimeout(1100);
        assert.equal(await p.locator('.cl-rate-ticks > *').count(), 3);
        step = 2;
        const frames = await p.evaluate(async () => {
            const result = [];
            const n = document.querySelector('.cl-rate-plot'), lines = [...n.querySelectorAll('.cl-rate-line')];
            const values = [...document.querySelectorAll('.cl-rate-value')];
            const record = () => {
                const box=n.getBoundingClientRect();
                result.push({ at:performance.now(), left:box.x, width:box.width,
                    paths:lines.map(l=>l.getAttribute('d')), transform:getComputedStyle(n).transform,
                    text:values.map(e=>e.textContent), anchors:values.map(e=>e.getBoundingClientRect().x) });
            };
            record(); await window.fetchRate(); record();
            const start=performance.now();
            while (performance.now()-start<580) {
                await new Promise(r=>requestAnimationFrame(r)); record();
            }
            return result;
        });
        const [before, received] = frames, final = frames.at(-1);
        assert.notDeepEqual(received.text,before.text,'the speed must update immediately');
        assert.deepEqual(received.paths,before.paths,'no jump on receipt');
        for (const i of [0,1]) {
            const traces = frames.map(f=>f.paths[i]);
            assert(new Set(traces).size >= 4,'expected intermediate frames on both traces');
            assert.notEqual(traces[0],traces.at(-1));
            const ends = traces.map(d=>Number(d.split(' ').at(-1)));
            const sign = Math.sign(ends.at(-1)-ends[0]);
            for (let j=1;j<ends.length;j++)
                assert((ends[j]-ends[j-1])*sign>=0,'tip reversed or overshot');
        }
        for (const f of frames.slice(1)) {
            assert.deepEqual(f.text,received.text,'intermediate speed displayed');
            if (f.at-received.at >= 325) assert.deepEqual(f.paths,final.paths,'animation lingered');
        }
        assert.equal(await p.locator('.cl-rate-plot [fill^="url"],.cl-rate-plot linearGradient').count(),0);
        for (const row of frames) {
            close(row.left,before.left,'window edge');
            close(row.width,before.width,'window width');
            assert.equal(row.transform, 'none');
            assert.deepEqual(row.anchors,before.anchors);
            for (const d of row.paths) {
                assert.match(d,/^M[0-9.]+ .*120 [0-9.]+$/);
                assert(!/NaN|Infinity/.test(d));
            }
        }
        await p.emulateMedia({reducedMotion:'reduce'});
        await p.waitForTimeout(550);
        step = 4;
        await p.evaluate(()=>window.fetchRate());
        const after = await p.locator('.cl-rate-line').first().getAttribute('d');
        assert.notEqual(after, final.paths[0], 'motion setting must not suppress fresh data');
        await p.waitForTimeout(220);
        assert.equal(await p.locator('.cl-rate-line').first().getAttribute('d'),after);
        for (const width of [1440,1366,1280,1152,1024,851,768,640,430,393,375,320]) {
            await viewport(width);
            const dims = await p.evaluate(()=>{
                const q=s=>document.querySelector(s), box=n=>n.getBoundingClientRect();
                const section=key=>box(q('[data-cl-section="'+key+'"]'));
                const ports=section('port-status'), mem=section('memory'), disk=section('storage');
                const rates = box(q('.cl-rates')), sys = box(q('[data-cl-section="system"]'));
                const meters=[...document.querySelectorAll('[data-cl-section=network] .cbi-progressbar')].map(n=>{
                    const row=n.closest('.tr'), b=box(row), first=box(row.firstElementChild), last=box(row.lastElementChild);
                    const track=getComputedStyle(row,'::after');
                    return {section:row.closest('[data-cl-section]').dataset.clSection,
                        start:box(n.firstElementChild).left-b.left, end:b.width-parseFloat(track.width),
                        y:last.top-first.top, combined:first.right<=last.left+1,
                        height:parseFloat(track.height), fill:box(n.firstElementChild).height};
                });
                const foot=[...document.querySelectorAll('.cl-up-times')].map(box);
                const dual=!!q('.cl-up-pair');
                const rows=Array.from(document.querySelectorAll('.cl-uplink')).map(half=>
                    ['.cl-up-primary','[data-up=gateway]','[data-up=connected]'].map(sel=>box(half.querySelector(sel)).top));
                const axes=[...document.querySelectorAll('.cl-cap-axis')].map(n=>{
                    const edge=box(n.closest('.cbi-section')), axis=box(n);
                    return [axis.left-edge.left,axis.right-edge.right];
                });
                const barHeights = [...document.querySelectorAll('.cl-cap-axis,.cl-cap-axis > span')].map(n=>box(n).height);
                const edgeGaps = ['uptime','load'].flatMap((field,i)=>{
                    const edge=i?'right':'left', row=q('[data-cl-field="'+field+'"]');
                    return [...row.cells].map(cell=>{
                        const range=document.createRange();
                        range.selectNodeContents(cell);
                        return range.getBoundingClientRect()[edge]-sys[edge];
                    });
                });
                return {x:document.documentElement.scrollWidth-innerWidth, axes, barHeights, edgeGaps,
                    meterHeight:parseFloat(getComputedStyle(document.documentElement).fontSize)/2,
                    ends:rates.bottom<=Math.min(sys.top,mem.top) && disk.top>=mem.bottom &&
                        ports.top>=Math.max(sys.bottom,disk.bottom) && ports.bottom<=section('network').top, meters,
                    dual,rows,split:foot[0].x!==foot[1].x, lines:foot.map(f=>f.top),
                    narrow:[...document.querySelectorAll('.cl-rate-value, .cl-rate-ticks, .cl-rate')].some(n=>n.scrollWidth>n.clientWidth+1)};
            });
            assert(dims.x<=1 && !dims.narrow && dims.ends, width+' '+JSON.stringify(dims));
            assert.equal(dims.axes.length,4,'one memory axis plus each independent filesystem');
            for(const diff of dims.edgeGaps)close(diff,0,'uptime/load text edges '+width);
            for(const height of dims.barHeights)close(height,dims.meterHeight,'capacity height '+width,.1);
            for(const pair of dims.axes)for(const diff of pair)close(diff,0,'capacity edge '+width);
            assert(dims.meters.some(m=>m.section==='network'));
            for (const m of dims.meters) {
                close(m.start,0,'left edge '+width); close(m.end,0,'right edge '+width);
                close(m.height,dims.meterHeight,'connection track height '+width,.1);
                close(m.fill,dims.meterHeight,'connection fill height '+width,.1);
                if(m.combined && m.section==='network')close(m.y,0,'active connections baseline '+width,3);
            }
            assert(dims.dual,'shared upstream missing');
            if (dims.split) {
                close(dims.lines[0],dims.lines[1],'upstream footer '+width);
                for (let j=0;j<3;j++) close(dims.rows[0][j],dims.rows[1][j],'aligned upstream fields '+width);
            }
        }
        await viewport(1440);
        const toggle = p.locator('[data-cl-section="port-status"] .cbi-title [data-clickable]');
        await toggle.evaluate(n=>n.click());
        await p.waitForSelector('.cl-port-list',{state:'hidden'});
        assert(await p.locator('.cl-rate-body').isVisible());
        await toggle.evaluate(n=>n.click());
        await p.locator('.cl-rate-toggle').click();
        await p.waitForSelector('.cl-rate-body',{state:'hidden'});
        await p.reload();
        await p.waitForSelector('.cl-rate-toggle[aria-expanded=false]');
        await p.locator('.cl-rate-toggle').click();
        await p.waitForSelector('.cl-rate-body',{state:'visible'});
        assert.equal(await p.locator('.cl-rates').count(),1);
        bare=true; step=0;
        await goto('overview');
        await p.waitForSelector('#view > .cl-rates .cl-rate-plot');
        await p.waitForSelector('#view > .cl-rates .cl-rate-line[d]',{state:'attached'});
        assert.equal(await p.locator('[data-cl-section="port-status"]').count(),0);
        assert(await p.evaluate(()=>document.querySelector('.cl-rates').getBoundingClientRect().bottom <
            document.querySelector('[data-cl-section="system"]').getBoundingClientRect().top));
        await goto('system');
        await p.waitForSelector('#cbi-system-system.cl-system-layout');
        for(const width of [1440,430,393,320,851,320]) {
            await viewport(width);
            const layout=await p.evaluate(()=>{
                const tabs=document.querySelector('#cbi-system-system > .cbi-tabmenu');
                const commands=[...document.querySelectorAll('#view > .cbi-page-actions > .cbi-button')];
                return {count:commands.length,overflow:tabs.scrollWidth-tabs.clientWidth,fade:tabs.dataset.clEdges,
                    height:commands.map(n=>n.getBoundingClientRect().height),
                    curve:commands.map(n=>parseFloat(getComputedStyle(n).borderTopLeftRadius)),
                    shade:getComputedStyle(document.querySelector('.cbi-page-actions .cbi-button-apply')).backgroundImage};
            });
            assert.equal(layout.count,3);assert(layout.overflow<=1 && !layout.fade,JSON.stringify({width,layout}));
            assert(layout.height.every(v=>v>=44) && layout.curve.every(v=>v>=22), JSON.stringify({width,layout}));
            assert(layout.shade.includes('gradient'));
            const help=p.locator('.cl-help > summary');
            assert.equal(await help.count(),1);await help.click();
            const info=await p.locator('.cl-help .cbi-map-descr').boundingBox();
            assert(info && info.x>=-1 && info.x+info.width<=width+1);
            await p.keyboard.press('Escape');
        }
        for (warning of [false,true]) {
            await goto('reboot');
            const cmd=p.locator('#view > button.cbi-button-action.important');
            await cmd.waitFor();
            assert.equal(await p.locator('#view > .alert-message.warning:visible').count(),warning ? 1 : 0);
            for(const width of [320,1440]) {
                await viewport(width);
                const b=await cmd.boundingBox();
                assert(b.height>=44 && b.x>=0 && b.x+b.width<=width);
                if(warning) {
                    const notice=await p.locator('#view > .alert-message.warning').boundingBox();
                    assert(notice.y+notice.height<=b.y);
                }
            }
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'12 widths, stable plot, no ports, meters, upstream footers, help, command geometry, reboot warning');
    } finally { await browser.close(); }
}
(async()=>{for(const engine of ['webkit','chromium'])await check(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
