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
    let uplinks, dumps = 0, tx = 100, rx = 500, reply = () => totals(tx,rx);
    const isWAN = q => q.params?.[1] === 'network.device' && q.params[2] === 'status' &&
        q.params[3]?.name;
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
        const dump=batch.find(q=>q.params?.[1]==='network.interface'&&q.params[2]==='dump');
        if (dump) dumps++;
        if (batch.some(q=>q.params?.[1]==='network.device' && q.params[3]?.name==='pppoe-wan'))
            errors.push('The upper PPP counter was read');
        // The native 29_ports module queries all ports together for PoE.
        const devicesInBatch=new Set(batch.filter(isWAN).map(q=>q.params[3].name));
        const ports=['eth0','eth1','eth2','eth3'].every(name=>devicesInBatch.has(name));
        const list=batch.find(q=>q.params?.[2]==='getNetworkDevices');
        if (!list && !(dump && uplinks) && (ports || !devicesInBatch.size))return route.continue();
        const response=await route.fetch(),json=await response.json();
        if (dump && uplinks) {
            const state=[].concat(json).find(row=>row.id===dump.id).result[1];
            state.interface=[state.interface[0], ...uplinks];
        }
        if (list) {
            const devices=[].concat(json).find(row=>row.id===list.id).result[1];
            Object.assign(devices.eth0.stats,{tx_bytes:tx,rx_bytes:rx});
            Object.assign(devices['pppoe-wan'].stats,{tx_bytes:1234567890,rx_bytes:2222222222});
            if (uplinks) devices.wg0={...devices.eth2,name:'wg0',devtype:'wireguard',ifindex:9};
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
            if(tasks.length!==1||tasks[0].i!==1||L.env.pollinterval!==5)throw Error('Unexpected task interval');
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

        assert.deepEqual(await p.locator('.cl-rate-ticks bdi').allTextContents(),
            [-60,-30,0].map(t=>new Intl.RelativeTimeFormat('zh-CN',{numeric:'auto',style:'short'}).format(t,'second')));
        // Accumulate a complete, rolling 60-second series. There must be no
        // invented history before a pair of counters and no change of scale.
        for(let i=0;i<33;i++){
            tx+=2*1336934;rx+=25*MiB;
            await sample();
            assert.deepEqual(await values(),['1.27 MiB/s','12.5 MiB/s']);
            if(!i)assert.match(await p.locator('.cl-rate-line').first().getAttribute('d'),/^M116 /);
        }
        const traces=await p.locator('.cl-rate-line').evaluateAll(ns=>ns.map(n=>n.getAttribute('d')));
        for(const [i,d] of traces.entries()){
            const y=i?'2.00':(30-28*1336934/(12.5*MiB)).toFixed(2);
            assert.equal(d,Array.from({length:31},(_,n)=>(n?'L':'M')+n*4+' '+y).join(''));
        }
        // A full window must roll by one interval even as the shared scale
        // changes sharply. Use actual browser frames and synthetic RPC time.
        await p.setViewportSize({width:390,height:844});
        const roll=async(expected, event)=>{
            const reads=calls.length;
            const frames=await p.evaluate(async()=>{
                const lines=[...document.querySelectorAll('.cl-rate-line')];
                const capture=()=>lines.map(line=>line.getAttribute('d'));
                const before=capture();
                window.rateTime+=2000;
                await window.sampleRates();
                const frames=[before,capture()], start=document.timeline.currentTime;
                while(document.timeline.currentTime-start<460) {
                    await new Promise(resolve=>requestAnimationFrame(resolve));
                    frames.push(capture());
                }
                return frames;
            });
            assert.equal(calls.length,reads+1,'motion must not sample the WAN');
            assert.deepEqual(await values(),expected);
            assert.deepEqual(frames[0],frames[1]);
            const unique=[...new Set(frames.map(f=>f[0]))];
            if (event==='steady') return assert.equal(unique.length,1,'flat history moved');
            assert(unique.length>=4,'no intermediate history');
            let x=120;
            for (const d of unique.slice(1)) {
                const points=[...d.matchAll(/(-?[\d.]+) ([\d.]+)(?=[MLC]|$)/g)];
                const prev=Number(points.at(-2)[1]);
                assert(prev<=x && prev>=116,'the previous tip jumped or reversed');
                assert.equal(Number(points.at(-1)[1]),120);
                assert(points.every(m=>+m[2]>=2 && +m[2]<=30),'scale overflow');
                if (event==='exit' && prev>116) {
                    assert.equal(+points[0][2],2,'departing peak collapsed before leaving the clip');
                    assert(Math.abs(+points[0][1]-(prev-120))<.001,'left and right moved differently');
                }
                x=prev;
            }
            assert.equal(x,116);
            assert(frames.at(-1).every(d=>d.startsWith('M0 ')),'expired sample still painted');
        };
        await p.emulateMedia({reducedMotion:'no-preference'});
        tx+=2*1336934;rx+=25*MiB;
        await roll(['1.27 MiB/s','12.5 MiB/s'],'steady');
        tx+=2*1024*MiB;
        await roll(['1 GiB/s','0 B/s'],'arrival');
        await p.emulateMedia({reducedMotion:'reduce'});
        for(let i=0;i<30;i++){tx+=2*MiB*([1.75,1.25][i]??1);rx+=4*MiB;await sample();}
        await p.emulateMedia({reducedMotion:'no-preference'});
        tx+=2*MiB;rx+=4*MiB;
        await roll(['1 MiB/s','2 MiB/s'],'exit');
        await p.emulateMedia({reducedMotion:'reduce'});
        // Move the viewport edge partway along the first cubic. Its slope
        // still depends on the off-screen peak. Only x may change.
        const left=async()=> (await p.locator('.cl-rate-line').first().getAttribute('d'))
            .split(/[LC]/).slice(0,2).join(' ').slice(1).split(' ').map(Number);
        const start=await left();
        assert.equal(start.length,8);
        assert.notEqual(start[1],start[3],'first visible tangent flattened');
        tx+=1.75*MiB;rx+=3.5*MiB;
        await sample(1750);
        const shifted=await left();
        assert.equal(shifted.length,start.length);
        start.forEach((n,i)=>assert(Math.abs(n-shifted[i]-(i%2?0:3.5))<.011,'warped left edge'));
        await p.setViewportSize({width:1280,height:800});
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

        // Refresh the real LuCI cache without navigating or changing the
        // static UCI fixture (which still says PPPoE on eth0).
        const link=(name,device,metric,proto='dhcp')=>({
            interface:name,device,l3_device:proto==='pppoe'?'pppoe-'+name:device,
            proto,metric,up:true,route:[{target:proto==='dhcpv6'?'::':'0.0.0.0',mask:0}]
        });
        const switchTo=async (interfaces,ports)=>{
            uplinks=interfaces;
            await p.evaluate(async()=>{await (await L.require('network')).flushCache()});
            const before=calls.length,cache=dumps;
            await sample();
            assert.equal(dumps,cache,'WAN selection rebuilt the network cache');
            assert.deepEqual(calls.slice(before),ports,'unexpected WAN counter requests');
            assert.equal(await p.locator('.cl-rate-source').textContent(),ports.join(' · '));
        };
        const fiber=link('fiber','eth1',10), spare=link('wan','eth0',50,'pppoe');
        const dial=link('wan','eth2',10,'pppoe'), child=link('wan_6','pppoe-wan',512,'dhcpv6');
        reply=name=>totals({eth0:100,eth1:200,eth2:300}[name],800);
        await switchTo([fiber],['eth1']);await unavailable();
        assert.deepEqual(await amounts(),['200 B','800 B']);
        await switchTo([spare,fiber],['eth1']);
        assert.deepEqual(await values(),['0 B/s','0 B/s']);
        const vpn=link('vpn','wg0',0,'wireguard');
        await switchTo([vpn,spare,fiber],['eth1']);
        await switchTo([{...fiber,up:false},spare],['eth0']);await unavailable();
        await switchTo([child,dial],['eth2']);await unavailable();
        assert.deepEqual(await amounts(),['300 B','800 B']);
        await switchTo([{...dial,route:[]},child],['eth2']);
        await switchTo([fiber,dial,child],['eth1','eth2']);
        await switchTo([fiber,spare,link('ipv6','eth2',512,'dhcpv6')],['eth1','eth2']);
        await switchTo([fiber,{...spare,route:[{target:'0.0.0.0',mask:0,metric:5}]}],['eth0']);
        await switchTo([{...fiber,route:[{target:'0.0.0.0',mask:0,table:42}]}],[]);
        await switchTo([vpn],[]);
        await unavailable();
        assert.deepEqual(await amounts(),['—','—']);
        await switchTo(undefined,['eth0']);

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
            const bridge={getName:()=>'br-wan',getType:()=>'bridge',getPorts:()=>[vlan]};
            const owner={isUp:()=>true,getL3Device:()=>tunnel,getL2Device:()=>bridge};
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
        assert.deepEqual(await values(),['0 B/s','0 B/s'],'short visibility gap retained');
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
        await sample(1000);
        assert.equal(calls.length,off,'offscreen chart must skip the one-second tick');
        reply=()=>totals(8176,9216);
        await sample(1000);assert.equal(calls.length,off+1,'scrolling should keep the WAN warm');
        assert.deepEqual(await values(),['1 KiB/s','2 KiB/s']);
        await p.evaluate(()=>scrollTo(0,0));
        await p.waitForFunction(()=>document.querySelector('.cl-rate-plot').getBoundingClientRect().top<innerHeight);
        await sample(985);
        assert.equal(calls.length,off+2,'visible chart should tolerate a slightly early tick');
        // Let a minute of one-second readings replace the slower history.
        for (let i=0;i<61;i++) await sample(1000);
        assert.equal(calls.length,off+63);
        const anchors=await p.locator('.cl-rate-line').evaluateAll(lines=>
            lines.map(line=>line.getAttribute('d').match(/[MLC]/g).length));
        assert.deepEqual(anchors,[61,61]);
        reply=()=>[6];await sample();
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
