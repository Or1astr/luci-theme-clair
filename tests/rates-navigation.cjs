// SPDX-License-Identifier: Apache-2.0
// Full document navigations against the isolated LuCI lab. Only the clock,
// WAN assignment and device counters are synthetic.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8732', base = origin + '/cgi-bin/luci/admin/';
const overview = 'status/overview?field=1';
const tx = '.cl-rate[data-direction=tx] .cl-rate-value';
const plots = '.cl-rate-plot path[d]';

async function check(engine) {
    const b = await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    const p = await b.newPage({viewport:{width:390,height:780},locale:'en-US',isMobile:true,hasTouch:true});
    p.setDefaultTimeout(7000);
    let clock = 1900000000000, counter = 1024, wan = 'eth0', denied = false, abortRead = false;
    const reads = [], errors = [];
    p.on('pageerror', error => errors.push(error.stack || error.message));
    await p.route('**/*', async r => {
        const req=r.request(), url=new URL(req.url());
        if(url.origin!==origin) {errors.push('External request');return r.abort()}
        if(req.resourceType()==='document'){
            const response=await r.fetch();
            const script='<script>window.counterTime='+clock+';Object.defineProperty(performance,"now",{value:()=>window.counterTime-performance.timeOrigin})</script>';
            return r.fulfill({response,body:(await response.text()).replace('</head>',script+'</head>')});
        }
        if (!url.pathname.startsWith('/ubus')||!req.postData()) return r.continue();
        const batch=[].concat(req.postDataJSON());
        if(batch.some(q=>q.params?.[2]==='getRealtimeStats')) errors.push('Unexpected WAN history query');
        const isDevice=q=>q.params?.[1]==='network.device'&&q.params[2]==='status'&&q.params[3]?.name;
        const native=new Set(batch.some(q=>isDevice(q)&&q.params[3].name==='eth3')
            ? ['eth0','eth1','eth2','eth3'] : []);
        if (abortRead && batch.length===1 && isDevice(batch[0])) {
            abortRead=false;
            return r.abort('aborted');
        }
        if(!batch.some(q=>isDevice(q)||['dump','getNetworkDevices'].includes(q.params?.[2]))) return r.continue();
        const response=await r.fetch(), json=await response.json();
        for(const q of batch){
            const item=[].concat(json).find(x=>x.id===q.id);
            const [,obj,method,args]=q.params||[];
            if(obj==='network.interface'&&method==='dump') {
                const link=item.result[1].interface.find(i=>i.interface==='wan');
                if(link) link.device=wan;
            }
            const statistics={tx_bytes:counter,rx_bytes:counter*2};
            if(method==='getNetworkDevices') Object.assign(item.result[1][wan].stats,statistics);
            if(isDevice(q)){
                // LuCI can coalesce the native four PoE queries and a theme
                // sample in one batch. Both must see the same counters.
                if (!native.delete(args.name)) reads.push(args.name);
                item.result = denied ? [6] : [0,{present:true,statistics}];
            }
        }
        return r.fulfill({response,json});
    });
    async function open(route,warm=true) {
        await p.waitForLoadState('networkidle');
        await p.goto(base+route);
        await p.waitForFunction(()=>L.loaded && document.querySelector('#view > :not(.spinning)'));
        if (warm) await p.waitForFunction(()=>L.Poll.queue.some(x=>x.fn.name==='pollWAN'));
        await p.evaluate(()=>clearInterval(L.Poll.timer));
        if (warm) assert.equal(await p.evaluate(()=>L.Poll.queue.find(x=>x.fn.name==='pollWAN').i),route.startsWith(overview)?1:2);
        if (route===overview) await p.locator('.cl-rates[title*="'+wan+'"]').waitFor();
        else if (route.startsWith(overview)) await p.locator('.cl-rate-toggle[aria-expanded=false]').waitFor();
        else assert.equal(await p.locator('.cl-rates').count(),0);
    }
    async function sample(bytes) {
        clock+=2000;
        counter+=bytes;
        await p.evaluate(async now=>{
            window.counterTime=now;
            await L.Poll.queue.find(x=>x.fn.name==='pollWAN').fn();
        },clock);
    }
    const speed=async()=> (await p.locator(tx).textContent()).trim();
    try {
        await open('system/system',false);
        assert(!await p.evaluate(()=>L.Poll.queue.some(x=>x.fn.name==='pollWAN')));
        assert.deepEqual(reads,[], 'a cold settings page must not start sampling');
        await open(overview);
        assert.equal(await speed(),'—');
        await sample(4096);
        assert.equal(await speed(),'2 KiB/s');
        await open('system/system');
        assert.equal(reads.length,2,'extra sample on fast navigation');
        await sample(8192);
        await open('status/routesj');
        await sample(16384);
        await open(overview);
        assert.equal(await speed(),'8 KiB/s','last sample missing on first paint');
        assert.deepEqual(reads,Array(4).fill('eth0'),'duplicate or unrelated port reads');
        assert.equal(await p.locator(plots).count(),2);
        assert.match(await p.locator(plots).first().getAttribute('d'),/^M108 /,'lost seconds of history');
        await p.waitForLoadState('networkidle');
        await p.reload();
        await p.waitForSelector('.cl-rate-plot path[d]',{state:'attached'});
        await p.evaluate(()=>clearInterval(L.Poll.timer));
        assert.equal(await speed(),'8 KiB/s');
        // On WebKit an unfinished XHR may be aborted before pagehide.
        // A rejected read must not erase the last complete measurement.
        await open('system/system');
        await p.waitForLoadState('networkidle');
        abortRead=true;
        await sample(16384);
        assert.equal(abortRead,false);
        await open(overview);
        assert.equal(await speed(),'8 KiB/s','history lost on request cancellation');
        await p.waitForFunction(()=>document.querySelector('.cl-rate-line')?.getAttribute('d')?.startsWith('M104 '));
        await open('system/system');
        await sample(2048);
        wan='eth2';
        await open(overview);
        assert.equal(await speed(),'—','old WAN shown after failover');
        assert.equal(await p.locator(plots).count(),0);
        assert.equal(reads.at(-1),wan);
        await sample(4096);
        await open('system/system');
        clock+=9500;
        await open(overview);
        assert.equal(await speed(),'—','expired history survived');
        await sample(6144);
        await p.locator('.cl-rate-toggle').click();
        await open('system/system',false);
        assert(!await p.evaluate(()=>L.Poll.queue.some(x=>x.fn.name==='pollWAN')));
        await open('status/overview?field=1&folded=1');
        await p.locator('.cl-rate-toggle').click();
        await p.waitForSelector('.cl-rates[title*="eth2"]');
        await sample(2048);
        await open('system/system');
        denied=true;
        await sample(2048);
        assert(!await p.evaluate(()=>L.Poll.queue.some(x=>x.fn.name==='pollWAN')));
        const n=reads.length;
        await open('status/routesj',false);
        assert.equal(reads.length,n);
        // The chart must survive more than one full history window on a
        // settings page. Only the latest 60 seconds should be rendered.
        denied=false;
        await open(overview);
        await open('system/system');
        for(let i=0;i<36;i++) await sample(6144);
        await open(overview);
        assert.equal(await speed(),'3 KiB/s');
        assert.match(await p.locator(plots).first().getAttribute('d'),/^M0 /);
        const stored=await p.evaluate(async()=>(await L.require('session')).getLocalData('clair.wan'));
        assert.equal(stored.series.length,32,'31 visible points and one slope neighbour');
        assert.equal(stored.previous.time-stored.series[1].time,60000);
        assert.deepEqual(Object.keys(stored.previous.bytes[0]).sort(),['rx_bytes','tx_bytes']);
        await open('network/network');
        await p.evaluate(()=>document.dispatchEvent(new CustomEvent('uci-applied')));
        const last=reads.length;
        await sample(2048);
        assert.equal(reads.length,last,'old device read after network changes');
        await open('system/system',false);
        assert(!await p.evaluate(()=>L.Poll.queue.some(x=>x.fn.name==='pollWAN')));
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'cold, first paint, reload, failover, expiry, fold, denied, 72s off-page, reconfiguration');
    } finally { await b.close() }
}
(async()=>{for(const engine of ['webkit','chromium'])await check(engine)})().catch(e=>{console.error(e);process.exitCode=1});
