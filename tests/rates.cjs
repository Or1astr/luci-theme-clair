// SPDX-License-Identifier: Apache-2.0
// Exercise the real LuCI poll queue, network cache and RPC decoder in the local lab.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, '../.work/browsers');
const playwright = require('playwright');
const base = 'http://127.0.0.1:8732';
const status = base + '/cgi-bin/luci/admin/status/';
const MiB = 1024 ** 2;
const ok = rows => [0, {result: rows}];
const pair = (rx, tx, dt = 1, age = 0) => {
    const now = Math.floor(Date.now() / 1000) - age;
    return ok([[now - dt, 900, 1, 200, 2], [now, 900 + rx, 9, 200 + tx, 4]]);
};

async function run(engine) {
    const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: 'chrome'} : {});
    const p = await browser.newPage({viewport: {width: 1280, height: 800}, locale: 'zh-CN'});
    p.setDefaultTimeout(7000);
    const errors = [], calls = [];
    p.on('pageerror', error => errors.push(error.message));
    let reply = () => {
        const now = Math.floor(Date.now() / 1000);
        return ok(Array.from({length: 35}, (_, i) => [now - 34 + i, i * 12.5 * MiB, i, i * 1336934, i]));
    };
    let dumps = 0;
    await p.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== base) {
            errors.push('External request ' + url.origin);
            return route.abort();
        }
        if (!url.pathname.startsWith('/ubus') || !req.postData()) return route.continue();
        const batch = [].concat(req.postDataJSON());
        dumps += batch.filter(q => q.params?.[1] === 'network.interface' && q.params[2] === 'dump').length;
        const stats = batch.filter(q => q.params?.[1] === 'luci' && q.params[2] === 'getRealtimeStats');
        if (!stats.length) return route.continue();
        const response = await route.fetch(), json = await response.json();
        for (const {id, params} of stats) {
            calls.push(params[3]);
            const item = [].concat(json).find(row => row.id === id);
            item.result = await reply(params[3].device);
        }
        return route.fulfill({response, json});
    });
    const values = () => p.locator('.cl-rate-value').evaluateAll(nodes => nodes.map(n => n.textContent.trim()));
    const sample = () => p.evaluate(() => window.sampleRates());
    const unavailable = async () => {
        assert.deepEqual(await values(), ['—', '—']);
        assert.equal(await p.locator('.cl-rate-plot path[d]').count(), 0);
    };
    try {
        await p.goto(status + 'overview?field=1');
        await p.waitForSelector('#view > [data-cl-section="port-status"] > .cl-rates');
        await p.waitForFunction(() => document.querySelector('.cl-rate-value b')?.textContent === '1.27');
        assert.deepEqual(await values(), ['1.27 MiB/s', '12.5 MiB/s']);
        assert.deepEqual(await p.locator('.cl-rate-label').allTextContents(), ['上传', '下载']);
        assert.equal(await p.locator('.cl-rates [style]').count(), 0);
        const traces = await p.locator('.cl-rate-plot .cl-rate-line').evaluateAll(paths => paths.map(s => s.getAttribute('d')));
        assert.equal(traces.length, 2);
        const txY = (30 - 28 * 1336934 / (12.5 * MiB)).toFixed(2);
        for (const [i, d] of traces.entries()) {
            assert.equal(d, Array.from({length: 31}, (_, n) =>
                (n ? 'L' : 'M') + n * 4 + ' ' + (i ? '2.00' : txY)).join(''), 'same scale, distinct directions');
        }
        assert.deepEqual(calls, [{mode: 'interface', device: 'pppoe-wan'}], 'shared IPv4/IPv6 device');

        // Step just the new task explicitly, so malformed samples and slow replies
        // can be tested deterministically without racing unrelated status updates.
        await p.evaluate(() => {
            clearInterval(L.Poll.timer);
            const tasks = L.Poll.queue.filter(e => e.fn.name === 'pollWAN');
            if (tasks.length !== 1 || tasks[0].i !== L.env.pollinterval || tasks[0].i !== 5)
                throw new Error('Expected one WAN task on the native five-second schedule');
            window.sampleRates = tasks[0].fn;
        });
        const initialDumps = dumps;
        reply = () => pair(3 * 1024 ** 3, 6144, 3);
        await sample();
        assert.deepEqual(await values(), ['2 KiB/s', '1 GiB/s']);
        reply = () => pair(0, 70, 2);
        await sample();
        assert.deepEqual(await values(), ['35 B/s', '0 B/s']);
        const t = Math.floor(Date.now() / 1000);
        for (const result of [
            ok([]), ok([[t, 0, 0, 0, 0]]), pair(10, 40, 1, 60), pair(100, 0, 18),
            pair(-5, 100), pair(50, -1), pair(22, 25, 0), pair(30, 20, -1),
            ok([[t - 1, 50, 3, 60, 4], [t, null, 5, 80, 6]]),
            ok([[t - 1, 50, 3, 60, 4], [t, 60, 4, 80, 5], [t, 70, 5, 90, 6]]),
            [5]
        ]) {
            reply = () => result;
            await sample();
            await unavailable();
        }
        assert.equal(dumps, initialDumps, 'WAN refresh should use the existing network cache');

        // A router without NTP may be hours behind. The first old result
        // cannot prove freshness. The next advancing result can.
        const old = t - 3600;
        let end = old;
        reply = () => ok([[end - 1, 300, 5, 400, 6], [end, 350, 8, 430, 9]]);
        await sample();
        await unavailable();
        end += 2;
        await sample();
        assert.deepEqual(await values(), ['30 B/s', '50 B/s']);
        await p.waitForTimeout(2500);
        await sample();
        await p.waitForFunction(() => document.querySelector('.cl-rate-value b')?.textContent === '—');
        await sample();
        await unavailable();

        // Simulate a failover and separate IPv6 egress inside the lab's network model.
        await p.evaluate(async () => {
            const net = await L.require('network');
            const original = [net.getWANNetworks, net.getWAN6Networks];
            const iface = (name, up = true) => ({
                isUp: () => up, getL3Device: () => name ? {getName: () => name} : null
            });
            net.getWANNetworks = async () => [iface('wan-a'), iface('down', false)];
            net.getWAN6Networks = async () => [iface('wan-b'), iface('wan-a')];
            window.restoreWAN = () => { [net.getWANNetworks, net.getWAN6Networks] = original; };
        });
        const time = Math.floor(Date.now() / 1000);
        reply = name => ok([[time - 1, 0, 0, 0, 0], [time, name === 'wan-a' ? 1024 : 2048, 1, 2048, 2]]);
        await sample();
        assert.deepEqual(await values(), ['4 KiB/s', '3 KiB/s']);
        assert.deepEqual(calls.slice(-2).map(call => call.device), ['wan-a', 'wan-b']);
        reply = name => name === 'wan-b' ? ok([]) : pair(240, 150);
        await sample();
        await unavailable();
        let count = calls.length;
        await p.evaluate(async () => {
            const net = await L.require('network');
            net.getWAN6Networks = async () => [{isUp: () => true, getL3Device: () => null}];
        });
        await sample();
        await unavailable();
        assert.equal(calls.length, count, 'a missing WAN device cannot produce a partial total');
        await p.evaluate(async () => {
            const net = await L.require('network');
            net.getWANNetworks = net.getWAN6Networks = async () => [];
        });
        await sample();
        await unavailable();
        assert.equal(calls.length, count);
        await p.evaluate(() => window.restoreWAN());

        let release;
        const pending = new Promise(resolve => { release = resolve; });
        reply = async () => { await pending; return pair(64, 32); };
        const started = p.waitForRequest(r => r.postData()?.includes('getRealtimeStats'));
        const slow = sample();
        await started;
        await Promise.all([sample(), sample()]);
        await p.evaluate(() => L.Poll.stop());
        release();
        await slow;
        await sample();
        await unavailable();
        assert.equal(calls.length, count + 1, 'in-flight and paused requests must not overlap');
        reply = () => pair(2048, 1024);
        await p.evaluate(() => { L.Poll.start(); clearInterval(L.Poll.timer); });
        await p.waitForFunction(() => document.querySelector('.cl-rate-value b')?.textContent === '1');
        assert.deepEqual(await values(), ['1 KiB/s', '2 KiB/s']);

        count = calls.length;
        await p.evaluate(() => {
            Object.defineProperty(document, 'hidden', {configurable: true, value: true});
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await sample();
        assert.equal(calls.length, count, 'hidden tab');
        reply = () => pair(40, 12);
        await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
        await p.waitForFunction(() => document.querySelector('.cl-rate-value b')?.textContent === '12');
        await p.evaluate(() => scrollTo(0, document.body.scrollHeight));
        await p.waitForFunction(() => document.querySelector('.cl-rates').getBoundingClientRect().bottom < 0);
        await p.waitForTimeout(120);
        count = calls.length;
        await sample();
        assert.equal(calls.length, count, 'off-screen panel');
        reply = () => [6];
        await p.evaluate(() => scrollTo(0, 0));
        await p.waitForSelector('.cl-rates', {state: 'detached'});
        assert.ok(await p.locator('#view .cbi-section').count());
        assert.ok(await p.evaluate(() => L.Poll.active() && !L.Poll.queue.some(e => e.fn === window.sampleRates)));
        count = calls.length;
        await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await sample();
        assert.equal(calls.length, count);
        await p.goto(status + 'routesj');
        await p.waitForSelector('#view table.table');
        assert.equal(await p.locator('.cl-rates').count(), 0);
        assert.equal(calls.length, count);
        assert.deepEqual(errors, []);
        console.log(engine, 'WAN rates, real history, missing counters, multiple WANs, pause, visibility and ACL passed');
    } finally {
        await browser.close();
    }
}

(async () => {
    for (const engine of ['chromium', 'webkit']) await run(engine);
})().catch(error => { console.error(error); process.exitCode = 1; });
