// SPDX-License-Identifier: Apache-2.0
// Use real LuCI RPC decoding with cumulative counters and a monotonic clock.
// The WAN test must not invoke the router-wide history collector.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, '../.work/browsers');
const playwright = require('playwright');
const base = 'http://127.0.0.1:8732';
const status = base + '/cgi-bin/luci/admin/status/';
const MiB = 1024 ** 2;
const totals = (tx, rx) => [0, {present:true, statistics:{tx_bytes:tx, rx_bytes:rx}}];

async function run(engine) {
    const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: 'chrome'} : {});
    const p = await browser.newPage({viewport:{width:1280,height:800},locale:'zh-CN',reducedMotion:'reduce'});
    p.setDefaultTimeout(9000);
    const errors = [], calls = [];
    p.on('pageerror', error => errors.push(error.message));
    let dumps = 0, tx = 100, rx = 500, reply = () => totals(tx,rx);
    const isWAN = q => q.params?.[1] === 'network.device' && q.params[2] === 'status' &&
        ['eth0','wan-a','wan-b'].includes(q.params[3]?.name);
    await p.addInitScript(() => {
        window.rateTime = 1000000;
        Object.defineProperty(performance,'now',{value:()=>window.rateTime});
    });
    await p.route('**/*', async route => {
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==base) {errors.push('External request');return route.abort();}
        if(!url.pathname.startsWith('/ubus')||!req.postData())return route.continue();
        const batch=[].concat(req.postDataJSON());
        if(batch.some(q=>q.params?.[2]==='getRealtimeStats'))errors.push('Unexpected history query');
        dumps+=batch.filter(q=>q.params?.[1]==='network.interface'&&q.params[2]==='dump').length;
        if (batch.some(q=>q.params?.[1]==='network.device' && q.params[3]?.name==='pppoe-wan'))
            errors.push('The upper PPP counter was read');
        // The native 29_ports module queries all ports together for PoE.
        const ports=batch.some(q=>q.params?.[3]?.name==='eth1');
        const list=batch.find(q=>q.params?.[2]==='getNetworkDevices');
        if (!list && (ports || !batch.some(isWAN)))return route.continue();
        const response=await route.fetch(),json=await response.json();
        if (list) {
            const devices=[].concat(json).find(row=>row.id===list.id).result[1];
            Object.assign(devices.eth0.stats,{tx_bytes:tx,rx_bytes:rx});
            Object.assign(devices['pppoe-wan'].stats,{tx_bytes:1234567890,rx_bytes:2222222222});
        }
        if (ports) return route.fulfill({response,json});
        for (const q of batch.filter(isWAN)) {
            const name=q.params[3].name;
            calls.push(name);
            [].concat(json).find(row=>row.id===q.id).result=await reply(name);
        }
        return route.fulfill({response,json});
    });
    const values=()=>p.locator('.cl-rate-value').evaluateAll(ns=>ns.map(n=>n.textContent.trim()));
    const amounts=()=>p.locator('.cl-rate-total bdi').allTextContents();
    const sample=(ms=2000)=>p.evaluate(async ms=>{window.rateTime+=ms;await window.sampleRates();},ms);
    const unavailable=async()=>{
        assert.deepEqual(await values(),['—','—']);
        assert.equal(await p.locator('.cl-rate-plot path[d]').count(),0);
    };
    try {
        await p.goto(status+'overview?field=1');
        await p.waitForSelector('#view > .cl-rates:first-child[title*="eth0"]');
        await p.evaluate(()=>{
            clearInterval(L.Poll.timer);
            const tasks=L.Poll.queue.filter(e=>e.fn.name==='pollWAN');
            if(tasks.length!==1||tasks[0].i!==2||L.env.pollinterval!==5)throw Error('Unexpected task interval');
            window.sampleRates=tasks[0].fn;
        });
        const initialDumps=dumps;
        await unavailable();
        assert.deepEqual(await amounts(),['100 B','500 B'],'totals are available immediately');
        assert.deepEqual(calls,['eth0'],'shared IPv4/IPv6 physical device');
        assert.equal(await p.locator('.cl-rate-source').textContent(),'eth0');
        assert.deepEqual(await p.locator('.cl-rate-label').allTextContents(),['上传','下载']);
        assert.deepEqual(await p.locator('.cl-rate-total span').allTextContents(),['累计','累计']);
        assert.equal(await p.locator('.cl-rates [style]').count(),0);

        // Accumulate a complete, rolling 30-second series. There must be no
        // invented history before a pair of counters and no change of scale.
        for(let i=0;i<18;i++){
            tx+=2*1336934;rx+=25*MiB;
            await sample();
            assert.deepEqual(await values(),['1.27 MiB/s','12.5 MiB/s']);
            if(!i)assert.match(await p.locator('.cl-rate-line').first().getAttribute('d'),/^M112 /);
        }
        const traces=await p.locator('.cl-rate-line').evaluateAll(ns=>ns.map(n=>n.getAttribute('d')));
        for(const [i,d] of traces.entries()){
            const y=i?'2.00':(30-28*1336934/(12.5*MiB)).toFixed(2);
            assert.equal(d,Array.from({length:16},(_,n)=>(n?'L':'M')+n*8+' '+y).join(''));
        }
        tx+=6144;rx+=3*1024**3;
        await sample(3000);
        assert.deepEqual(await values(),['2 KiB/s','1 GiB/s']);
        await sample();
        assert.deepEqual(await values(),['0 B/s','0 B/s']);
        tx+=128;rx+=256;
        await sample(100);
        assert.deepEqual(await values(),['0 B/s','0 B/s'],'coincident callbacks');
        await sample(1900);
        assert.deepEqual(await values(),['64 B/s','128 B/s']);
        await sample(10000);await unavailable();
        tx=0;rx+=512;
        await sample();await unavailable();
        assert.equal((await amounts())[0],'0 B','reset counter was not carried forward');
        tx=100;rx=0;
        await sample();await unavailable();
        for (const result of [[0,{}],[0,{present:false,statistics:{rx_bytes:4,tx_bytes:1}}],
              totals(null,0),totals(0,-1),totals(3,1.2),totals(Number.MAX_SAFE_INTEGER+1,0),[2],[4],[5]]){
            reply=()=>result;await sample();await unavailable();
            assert.deepEqual(await amounts(),['—','—']);
            reply=()=>totals(tx,rx);await sample();await unavailable();
        }
        assert.equal(dumps,initialDumps,'extra network cache rebuild');
        // Keep both directions unavailable if even one egress is missing.
        await p.evaluate(async()=>{
            const net=await L.require('network');
            const original=[net.getWANNetworks,net.getWAN6Networks,net.getNetworks];
            window.restoreWAN=()=>{[net.getWANNetworks,net.getWAN6Networks,net.getNetworks]=original};
            const iface=(name,up=true)=>({isUp:()=>up,getL3Device:()=>name?{getName:()=>name}:null});
            window.setWans=(v4,v6)=>{
                net.getWANNetworks=async()=>[...v4.map(n=>iface(n)),iface('down',false)];
                net.getWAN6Networks=async()=>v6.map(n=>iface(n));
            };
            // The WAN must not depend on a route being IPv4, a device
            // being called eth0, or the address families arriving in order.
            const port={getName:()=>'wan-a',getType:()=>'switch',getParent:()=>{throw Error('CPU parent')}};
            const tunnel={getName:()=>'pppoe-dial',getType:()=>'tunnel'};
            const vlan={getName:()=>'wan-a.35',getType:()=>'vlan',getParent:()=>port};
            const owner={isUp:()=>true,getL3Device:()=>tunnel,getL2Device:()=>vlan};
            const child={...owner,getL2Device:()=>tunnel};
            net.getWANNetworks=async()=>[];
            net.getWAN6Networks=async()=>[child];
            net.getNetworks=async()=>[child,owner,iface('wan-b')];
            window.reverseWAN=()=>{
                net.getWANNetworks=async()=>[child];
                net.getWAN6Networks=async()=>[owner];
            };
        });
        reply=()=>totals(1024,1024**2);
        await sample();await unavailable();
        assert.equal(await p.locator('.cl-rate-source').textContent(),'wan-a');
        assert.deepEqual(await amounts(),['1024 B','1024.0 KiB']);
        await p.evaluate(()=>reverseWAN());
        reply=()=>totals(2048,2*1024**2);
        await sample();
        assert.deepEqual(await amounts(),['2.0 KiB','2.0 MiB']);
        assert.deepEqual(calls.slice(-2),['wan-a','wan-a']);
        assert.deepEqual(await values(),['512 B/s','512 KiB/s']);
        await p.evaluate(()=>setWans(['wan-a'],['wan-b','wan-a']));
        let a=8000,b=6000;
        reply=name=>name==='wan-a'?totals(a,500):totals(b,800);
        await sample();await unavailable();
        assert.deepEqual(await amounts(),['13.7 KiB','1.3 KiB'],'one total per distinct L3 device');
        a+=2000;b+=4000;
        await sample();
        assert.deepEqual(calls.slice(-2),['wan-a','wan-b']);
        assert.deepEqual(await values(),['2.93 KiB/s','0 B/s']);
        a=1;b+=99999;await sample();await unavailable();
        assert.deepEqual(await amounts(),['107.4 KiB','1.3 KiB'],'reset one device only');
        reply=name=>name==='wan-b'?[4]:totals(123,456);
        await sample();await unavailable();
        assert.deepEqual(await amounts(),['—','—'],'never display partial totals');
        const count=calls.length;
        await p.evaluate(()=>setWans(['wan-a'],[null]));
        await sample();await unavailable();
        await p.evaluate(()=>setWans([],[]));
        await sample();await unavailable();
        assert.deepEqual(await amounts(),['—','—']);
        assert.equal(calls.length,count);
        await p.evaluate(()=>restoreWAN());

        let release;
        const pending=new Promise(resolve=>{release=resolve});
        reply=async()=>{await pending;return totals(64,32)};
        const started=p.waitForRequest(r=>r.url().startsWith(base+'/ubus')&&
            r.postData()&&[].concat(r.postDataJSON()).some(isWAN));
        const slow=sample();
        await started;
        await Promise.all([sample(),sample()]);
        await p.evaluate(()=>L.Poll.stop());
        release();await slow;await sample();await unavailable();
        assert.equal(calls.length,count+1,'paused or in-flight request');
        reply=()=>totals(4000,1000);
        const resumed=p.waitForResponse(r=>r.url().startsWith(base+'/ubus')&&
            r.request().postData()&&[].concat(r.request().postDataJSON()).some(isWAN));
        await p.evaluate(()=>{L.Poll.start();clearInterval(L.Poll.timer)});
        await resumed;
        await p.waitForTimeout(125);await unavailable();
        reply=()=>totals(6048,5096);
        await sample();
        assert.deepEqual(await values(),['1 KiB/s','2 KiB/s']);
        const n=calls.length;
        await p.evaluate(()=>{
            Object.defineProperty(document,'hidden',{configurable:true,value:true});
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await sample();
        assert.equal(calls.length,n);
        await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
        await p.waitForTimeout(220);
        assert.equal(calls.length,n+1);
        await unavailable();
        reply=()=>totals(6128,5120);await sample();
        assert.deepEqual(await values(),['40 B/s','12 B/s']);
        await p.waitForFunction(()=>document.querySelector('.cl-rate-value b')?.textContent==='—');
        await unavailable();
        assert.deepEqual(await amounts(),['—','—'],'expired data purged');
        const fold=p.locator('.cl-rate-toggle');
        await fold.focus();await p.keyboard.press('Enter');
        await p.waitForSelector('.cl-rate-body',{state:'hidden'});
        const folded=calls.length;
        await sample();
        assert.equal(calls.length,folded,'folded WAN fetched data');
        await p.keyboard.press('Space');
        await p.waitForSelector('.cl-rate-body',{state:'visible'});
        await p.waitForFunction(()=>document.querySelector('.cl-rate-total bdi').textContent!=='—');
        assert.equal(calls.length,folded+1,'reopening samples once');
        await unavailable();
        await p.evaluate(()=>scrollTo(0,document.body.scrollHeight));
        await p.waitForFunction(()=>document.querySelector('.cl-rates').getBoundingClientRect().bottom<0);
        await p.waitForTimeout(150);
        const off=calls.length;
        await sample();assert.equal(calls.length,off);
        reply=()=>[6];await p.evaluate(()=>scrollTo(0,0));
        await p.waitForSelector('.cl-rates',{state:'detached'});
        assert(await p.evaluate(()=>L.Poll.active()&&!L.Poll.queue.some(e=>e.fn===window.sampleRates)));
        const end=calls.length;
        await sample();await p.goto(status+'routesj');
        await p.waitForSelector('#view table.table');
        assert.equal(await p.locator('.cl-rates').count(),0);
        assert.equal(calls.length,end);
        assert.deepEqual(errors,[]);
        console.log(engine,'direct WAN counters, shared history, reset, failover, pause, expiry and ACL passed');
    } finally {await browser.close()}
}
(async()=>{for(const e of ['chromium','webkit'])await run(e)})().catch(e=>{console.error(e);process.exitCode=1});
