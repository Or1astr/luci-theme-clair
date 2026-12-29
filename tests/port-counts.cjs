// SPDX-License-Identifier: Apache-2.0
// Compare the themed overview with a detached rendering by LuCI's own
// 29_ports.js. Only the local fixture supplies devices, PSE and traffic.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const work = path.join(root,'.work/v0119'), out = path.join(work,'matrix');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8743';
const bank = '#view > [data-cl-section="port-status"]';
const before = process.argv.includes('--before');
const wan = '#view > section.cl-rates:first-child';
const source = before ? 'pppoe-wan' : 'eth0';
const capture = before || process.argv.includes('--capture');
if (capture) fs.mkdirSync(out,{recursive:true});
const unknown = '/luci-static/resources/icons/port_vendor.svg';
const MiB = 1024 ** 2, GiB=1024*MiB;
const rates = {eth0:{tx:1336934,rx:5*MiB},'pppoe-wan':{tx:3*MiB,rx:1.75*MiB}};

// The lab normally injects the working tree's LMO. Use the matching
// translations for the frozen 0.1.18 build.
function frozenCatalog() {
    const data=fs.readFileSync(path.join(work,'base/root/usr/lib/lua/luci/i18n/clair.zh-cn.lmo'));
    const end=data.length-4, labels={};
    for (let i=data.readUInt32BE(end);i<end;i+=16) {
        const start=data.readUInt32BE(i+8),size=data.readUInt32BE(i+12);
        labels[data.toString('hex',i,i+4)]=data.toString('utf8',start,start+size);
    }
    return JSON.stringify(labels).replace(/</g,'\\u003c');
}
const catalog=before && frozenCatalog();

function fixture(count,samples) {
    const devices = {};
    const ports = [];
    const pse = {};
    const speeds = [count>=6?10000:2500,1000,100,0,2500,1000,100,0];
    for (let i=0; i<count; i++) {
        const name = count>=6 && i===count-1 ? 'lan-garage-1234' : 'eth'+i;
        const speed = speeds[i], up = speed>0;
        ports.push({device:name,role:i?'lan':'wan'});
        // An idle/disconnected port can have nonzero historical counters.
        devices[name] = {
            ifindex:10+i, type:1, devtype:'ethernet', mtu:1500, mac:'02:00:00:00:01:0'+i,
            flags:{up:true,running:up,broadcast:true,multicast:true},
            link:{carrier:up,speed,duplex:up ? (speed===100?'half':'full') : ''},
            stats:{tx_bytes:[3.5,102.75,1.2,0.005,0.42,13.7,6.3,0][i]*1024**3,
                rx_bytes:[127.5,2.2,0.72,0.081,1.82,2.05,0,48.5][i]*1024**3,
                tx_packets:202023+i,rx_packets:901011+i,multicast:7,collisions:0,
                rx_errors:0,tx_errors:0,rx_dropped:0,tx_dropped:0}
        };
        for (const k of ['rx_bytes','tx_bytes']) devices[name].stats[k]=Math.round(devices[name].stats[k]);
    }
    if (count>=6) {
        pse.eth1 = {'c33-power-status':'delivering','c33-actual-power':7200,'c33-power-class':3};
        pse['lan-garage-1234'] = {'c33-power-status':'fault'};
        pse.eth3 = {'c33-power-status':'delivering','c33-actual-power':3400};
    }
    if (count===8) {
        pse.eth0 = {'c33-power-status':'delivering','c33-actual-power':4700};
        pse.eth4 = {'c33-power-status':'searching'};
        pse.eth5 = {'c33-power-status':'disabled'};
        devices.eth6.link = {carrier:true}; // link with no negotiated rate available
    }
    const members = ports.slice(1).map(port=>port.device);
    const board = {network:{lan:{ports:members},wan:{device:'eth0'}}};
    // Both native status and WAN sampling read eth0. Time advances its
    // counters, never the number of RPCs. Give the tunnel a different slope
    // and totals so that even a partial mix of the two layers is detectable.
    const start = performance.now();
    function counters(name) {
        const seconds=(performance.now()-start)/1000;
        const tx=name==='eth0'?37.88*GiB:572*MiB, rx=name==='eth0'?62.97*GiB:3892*MiB;
        return {tx_bytes:Math.round(tx+seconds*rates[name].tx),
                rx_bytes:Math.round(rx+seconds*rates[name].rx)};
    }
    return (q,reply)=>{
        const [,obj,method,args] = q.params || [];
        const data = reply.result?.[1];
        switch (obj+'.'+method) {
        case 'luci.getBuiltinEthernetPorts':
            // Exercise both enumeration paths and natural sorting.
            reply.result = [0,{result:count===3?[]:ports.slice().reverse()}];
            break;
        case 'file.read':
            if(args.path==='/etc/board.json') reply.result=[0,{data:JSON.stringify(board)}];
            break;
        case 'luci-rpc.getNetworkDevices':
            for (const name of Object.keys(data)) if (/^eth\d+$/.test(name)) delete data[name];
            Object.assign(data,devices);
            data['br-lan'].ports=members;
            for(const name of ['eth0','pppoe-wan']) Object.assign(data[name].stats,counters(name));
            break;
        case 'network.device.status': {
            const {name}=args;
            const statistics=rates[name]?counters(name):devices[name]?.stats;
            samples.push({name,statistics});
            if (name==='pppoe-wan'||devices[name]) {
                reply.result=[0,{present:true,up:true,carrier:devices[name]?.link.carrier??true,
                    statistics,pse:pse[name]}];
            }
            break;
        }
        case 'uci.get':
            if(args.config==='network') data.values.cfg001.ports=members;
            break;
        }
    };
}

async function routeFixture(page,count,errors) {
    const samples=[],apply=fixture(count,samples);
    // Observe the first painted totals without delaying a subsequent RPC.
    await page.addInitScript(()=>{
        const observer=new MutationObserver(()=>{
            const panel=document.querySelector('#view > section.cl-rates');
            if (!panel) return;
            const totals=['tx','rx'].map(d=>panel.querySelector(
                '[data-direction="'+d+'"].cl-rate .cl-rate-total bdi')?.textContent);
            if (!totals.every(t=>t && /\d/.test(t))) return;
            const eth0=[...document.querySelectorAll('.cl-port-list .ifacebox')].find(row=>
                row.querySelector('.ifacebox-head')?.textContent.trim()==='eth0');
            window.firstBandwidth={totals,lines:panel.querySelectorAll('.cl-rate-line[d]').length,
                physical:['tx','rx'].map(d=>eth0?.querySelector('.cl-total[data-direction='+d+']')?.lastChild.data),
                values:[...panel.querySelectorAll('.cl-rate-value b')].map(el=>el.textContent)};
            observer.disconnect();
        });
        observer.observe(document,{subtree:true,childList:true,characterData:true});
    });
    await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if (url.origin!==origin) { errors.push('Non-loopback URL'); return route.abort(); }
        if (url.pathname===unknown)
            return route.fulfill({path:path.join(root,'.work/lab/www/luci-static/resources/icons/port_up.svg')});
        if (before && req.resourceType()==='document') {
            const response=await route.fetch({maxRedirects:0});
            return route.fulfill({response,body:(await response.text()).replace('</head>',()=>
                '<script>Object.assign(window.TR,'+catalog+')</script></head>')});
        }
        if (before && /^\/luci-static\/clair\/[\w-]+\.(css|js|svg|webp)$/.test(url.pathname))
            return route.fulfill({path:path.join(work,'base/htdocs',url.pathname)});
        if (req.method()==='GET') return route.continue();
        if (!url.pathname.startsWith('/ubus')) { errors.push('Unexpected POST'); return route.abort(); }
        const calls=[].concat(req.postDataJSON());
        if (calls.some(q=>q.params?.[2]==='getRealtimeStats')) {
            errors.push('Unexpected luci-bwc request');return route.abort();
        }
        if (calls.some(q=>['set','apply','delete','save','commit','reboot'].includes(q.params?.[2]))) {
            errors.push('Unexpected write'); return route.abort();
        }
        const response=await route.fetch({maxRedirects:0}), json=await response.json();
        for(const reply of [].concat(json)) apply(calls.find(q=>q.id===reply.id),reply);
        return route.fulfill({response,json});
    });
    return samples;
}

async function verifyTotals(page,texts,sample) {
    assert(sample,'Missing WAN sample');
    if (!before) {
        const native=await page.evaluate(bytes=>[bytes.tx_bytes,bytes.rx_bytes].map(
            n=>String.format('%1024.1mB',n)),sample);
        assert.deepEqual(texts,native,'WAN totals must use the native one-decimal port format');
        return;
    }
    for (const [i,dir] of ['tx','rx'].entries()) {
        const value=/^(\d+(?:\.\d{1,2})?)\s*(B|[KMGTP]iB)$/.exec(texts[i]?.trim());
        assert(value,'Invalid '+dir+' total '+texts[i]);
        const divisor=1024**['B','KiB','MiB','GiB','TiB','PiB'].indexOf(value[2]);
        assert(Math.abs(sample[dir+'_bytes']/divisor-Number(value[1]))<=.0051,
            dir+' total '+texts[i]+' does not match '+sample[dir+'_bytes']);
    }
}

async function foldPorts(page) {
    // The native disclosure must not hide the independent WAN or stop its
    // polling. Activate it without scrolling the WAN out of the viewport.
    const toggle=page.locator(bank+' .cbi-title [data-clickable]');
    const chart=page.locator(wan);
    const previous=await chart.locator('.cl-rate-line').evaluateAll(lines=>lines.map(n=>n.getAttribute('d')));
    await toggle.evaluate(el=>el.click());
    await page.locator(bank+' .cl-port-list').waitFor({state:'hidden'});
    assert(await chart.isVisible());
    await page.waitForFunction(old=>{
        // Tens of GiB rounded to 0.1 GiB need not change every two seconds.
        const lines=[...document.querySelectorAll('#view > .cl-rates .cl-rate-line[d]')];
        return lines.length===2 && lines.every((n,i)=>n.getAttribute('d')!==old[i]) &&
            document.querySelectorAll('#view > .cl-rates .cl-rate-value small:not(:empty)').length===2;
    },previous);
    await toggle.evaluate(el=>el.click());
    await page.locator(bank+' .cl-port-list').waitFor({timeout:10000});
    assert.equal(await chart.count(),1);
}

// Use the stock module, including its localized formatter and both native
// tooltips. Never reconstruct the TX/RX byte strings from the theme's DOM.
async function nativeRows(page) {
    return page.evaluate(async()=>{
        const view=await L.require('view.status.include.29_ports');
        const grid=view.render(await view.load());
        window.portGrid=grid;
        return [...grid.querySelectorAll('.ifacebox')].map(row=>{
            const icon=row.querySelector('.ifacebox-body > img');
            const stats=row.querySelector('.ifacebox-body:last-child > .cbi-tooltip-container');
            const values=[...stats.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE);
            const counter=direction=>values.find(n=>n.data.startsWith(direction)).data.slice(1).trim();
            return {name:row.firstElementChild.textContent.trim(),speed:icon.parentElement.textContent.trim(),
                image:icon.getAttribute('src'),tx:counter('▲'),rx:counter('▼'),
                tips:[...row.querySelectorAll('.cbi-tooltip')].map(n=>n.textContent.trim()),
                power:stats.querySelector(':scope > span:not(.cbi-tooltip)')?.textContent.trim()};
        });
    });
}

async function inspect(page,expected,key) {
    const issues=await page.locator(bank).evaluate((section,{expected,before,wan,source,rate,MiB})=>{
        const bad=[],q=(host,s)=>host.querySelector(s),all=(host,s)=>[...host.querySelectorAll(s)];
        const rect=el=>el.getBoundingClientRect();
        const compact=s=>s.replace(/[\s⚡\ufe0e\ufe0f]/g,'');
        const rows=all(section,'.ifacebox');
        const check=(ok,why)=>{if(!ok)bad.push(why)};
        const inside=(el,host,where)=>{
            if (!el) return bad.push(where+' missing');
            const a=rect(el),b=rect(host);
            check(a.width>0 && a.height>0 && a.left>=b.left-1 && a.right<=b.right+1 &&
                  a.top>=b.top-1 && a.bottom<=b.bottom+1 && (!el.clientWidth || el.scrollWidth<=el.clientWidth+2),
                  [where,a.x,a.y,a.width,a.height,b.x,b.y,b.width,b.height]);
        };
        check(document.documentElement.scrollWidth<=innerWidth+1,'document overflow');
        check(rows.length===expected.length,'port count');
        const panel=q(document,wan);
        if (!panel) return ['Missing WAN at '+wan];
        const values=all(panel,'.cl-rate-value');
        check(all(document,'.cl-rates').length===1 && values.length===2,'WAN count');
        const plots=all(panel,'.cl-rate-plot'),lines=all(panel,'.cl-rate-line[d]');
        check([1,2].includes(plots.length) && lines.length===2 && lines.every(n=>n.getTotalLength()>0),'WAN charts');
        for (const plot of plots) inside(plot,panel,'WAN plot');
        check(panel.title==='WAN · '+source,'WAN device '+panel.title);
        const title=q(panel,'.cl-rate-title > .cl-rate-toggle');
        check(title?.textContent.includes(_('WAN traffic','Clair')),'WAN title');
        if (!before) {
            const device=q(title,'bdi.cl-rate-source');
            check(device?.textContent.trim()===source,'WAN source');
            inside(device,title,'WAN source');
            const port=expected.find(row=>row.name===source);
            for (const dir of ['tx','rx']) {
                const sum=q(panel,'.cl-rate[data-direction='+dir+'] .cl-rate-total bdi');
                check(sum?.textContent===port?.[dir],dir+' WAN/physical totals differ');
            }
        }
        const system=['system','memory','storage'].map(key=>q(document,'#view > [data-cl-section="'+key+'"]'));
        check(!section.contains(panel) && system.every(n=>n && rect(n).top>=rect(panel).bottom-1 &&
            rect(n).bottom<=rect(section).top+1 && (n.compareDocumentPosition(section)&Node.DOCUMENT_POSITION_FOLLOWING)),
            'WAN must precede system, memory and storage; ports must follow them');
        for (const dir of ['tx','rx']) {
            const card=q(panel,'.cl-rate[data-direction='+dir+']');
            if (!card) { bad.push('missing '+dir);continue; }
            check(q(card,'.cl-rate-label')?.textContent===(dir==='tx'?_('Upload'):_('Download')),dir+' label');
            check(q(card,'.cl-rate-total')?.textContent.includes(_('Total','Clair')),dir+' cumulative label');
            for (const s of ['.cl-rate-value','.cl-rate-total bdi']) inside(q(card,s),panel,dir+' '+s);
        }
        const [sent,received]=values.map(el=>Number(q(el,'b')?.textContent));
        // Browser request midpoints and the fixture clock can differ by a
        // network scheduling delay. Their TX/RX ratio must still match.
        check(values.every(el=>q(el,'small')?.textContent==='MiB/s') &&
            Math.abs(sent*MiB/rate.tx-1)<.18 && Math.abs(received*MiB/rate.rx-1)<.18 &&
            Math.abs((received/sent)/(rate.rx/rate.tx)-1)<.015,
            ['WAN counters counted twice or swapped',sent,received]);
        const head=q(section,'.cl-port-head');
        const table=head && rect(head).width>0 && rows.every(n=>Math.abs(rect(n).width-rect(head).width)<2);
        if (table) {
            check(all(section,'.cl-port-head').length===1,'head count');
            const labels=[_('Port'),_('Link speed','Clair'),_('Total sent','Clair'),_('Total received','Clair')];
            check(head && Array.from(head.children).every((el,i)=>el.textContent===labels[i]) &&
                head.children.length===labels.length,'port column labels');
        }
        const columns = {tx:[],rx:[]};
        const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
            Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
        for(const [i,row] of rows.entries()) {
            const exp=expected[i],name=q(row,'.ifacebox-head:first-child');
            const image=q(row,'.ifacebox-body > img'),symbol=q(row,'.cl-jack');
            const state=exp.image.endsWith('_up.svg')?'up':'down';
            const powered=exp.image.includes('/port_pse_');
            const totals=all(row,'.cl-total');
            check(name?.textContent.trim()===exp.name,exp.name+' order/name');
            check(row.dataset.clLink===state && image?.getAttribute('src')===exp.image,exp.name+' state');
            const label=exp.name+' '+(state==='up'?_('Connected'):_('Not connected'))+(powered?' PoE':'');
            check(symbol?.getAttribute('role')==='img' && symbol.getAttribute('aria-label')===label,
                exp.name+' accessible link state');
            check(compact(row.innerText).includes(compact(exp.speed)),exp.name+' speed');
            if (exp.power) check(compact(row.innerText).includes(compact(exp.power)),exp.name+' PoE reading');
            check(totals.length===2,exp.name+' counter count');
            const tips=all(row,'.cbi-tooltip').map(t=>t.textContent.trim());
            check(tips.length===2 && exp.tips.every((s,j)=>s===tips[j]),exp.name+' native tips');
            for (const [j,dir] of ['tx','rx'].entries())
                check(compact(totals[j]?.textContent || '').includes(compact(exp[dir])),exp.name+' '+dir+' value');
            const tx=q(row,'.cl-total[data-direction=tx]'),rx=q(row,'.cl-total[data-direction=rx]');
            for(const [el,dir] of [[tx,'tx'],[rx,'rx']]) {
                const direction=dir==='tx'?_('Transmitted bytes'):_('Received bytes');
                check(el && el.textContent.trim().startsWith(direction) &&
                    compact(el.textContent.slice(direction.length))===compact(exp[dir]),exp.name+' '+dir+' '+exp[dir]);
                inside(el,row,exp.name+' '+dir);
                if (el) columns[dir].push(rect(el));
            }
            inside(name,row,exp.name+' label');
            inside(symbol,row,exp.name+' symbol');
            const labelBox=rect(name);
            if (table) {
                check(Math.abs(rect(head.firstElementChild).left-labelBox.left)<1,exp.name+' port heading alignment');
                check(labelBox.left-rect(symbol).right>=(innerWidth<390?11:14),exp.name+' symbol gap');
            }
            inside(row,section,exp.name+' row');
            check(!rows.slice(0,i).some(prev=>overlaps(rect(prev),rect(row))),exp.name+' row overlap');
            if (!tx || !rx) continue;
            const speed=q(row,'.ifacebox-body:nth-child(2) > span');
            inside(speed,row,exp.name+' speed');
            const content=[name,symbol,speed,tx,rx].filter(Boolean);
            if (exp.power) {
                const power=all(row,'span').find(el=>!el.closest('.cbi-tooltip') &&
                    compact(el.textContent)===compact(exp.power));
                inside(power,row,exp.name+' PoE');
                if (power) content.push(power);
                if (power && document.documentElement.dataset.darkmode==='true')
                    check(getComputedStyle(power).color!=='rgb(0, 0, 0)',exp.name+' dark PoE label');
            }
            for(const [i,node] of content.entries())
                check(!content.slice(i+1).some(other=>overlaps(rect(node),rect(other))),exp.name+' overlapping '+node.className);
        }
        if (table) for (const [dir,boxes] of Object.entries(columns)) {
            if (boxes.length) {
                const title=head.children[dir==='tx'?2:3];
                check(title && Math.abs(rect(title).left-boxes[0].left)<2,dir+' heading alignment');
            }
            if (boxes.length<2) continue;
            const align=[r=>r.left,r=>r.right,r=>(r.left+r.right)/2];
            check(align.some(edge=>boxes.every(r=>Math.abs(edge(r)-edge(boxes[0]))<2)),dir+' column drifts');
        }
        return bad;
    },{expected,before,wan,source,rate:rates[source],MiB});
    assert.deepEqual(issues,[],key+' '+JSON.stringify(issues));
}

async function fallback(page,expected) {
    await page.locator(bank).evaluate((section,src)=>{
        // Replace the original grid exactly as the native poll would, but
        // with one vendor-specific image the theme has never decorated.
        const grid=window.portGrid;
        grid.querySelector('.ifacebox-body > img').setAttribute('src',src);
        section.querySelector('.ifacebox').parentElement.replaceWith(grid);
    },unknown);
    const first=page.locator(bank+' .ifacebox').first();
    const image=first.locator('.ifacebox-body > img').first();
    const set=async src=>image.evaluate((img,url)=>img.setAttribute('src',url),src);
    const native=async()=>{
        await image.waitFor({state:'visible'});
        assert.equal(await first.locator('.cl-jack:visible').count(),0);
        assert(!['up','down'].includes(await first.getAttribute('data-cl-link')));
        assert.equal(await first.locator('.cbi-tooltip').count(),2);
        for(const d of ['tx','rx']) assert((await first.innerText()).replace(/\s/g,'').includes(expected[0][d].replace(/\s/g,'')));
    };
    await native();
    await set(expected[0].image);
    await first.locator('.cl-jack').waitFor();
    await set(unknown);
    await native();
    await set(expected[0].image);
    await first.locator('.cl-jack').waitFor();
    await inspect(page,expected,'restored');
}

async function run(engine) {
    const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    try {
        for(const count of [2,4,6,1,3,5,8]) for(const width of [393,1440]) {
            const key=[before?'before':'after',engine,count].join('-');
            const mobile=width===393;
            const p=await browser.newPage({viewport:{width,height:mobile?900:960},isMobile:mobile,hasTouch:mobile,
                locale:'zh-CN',colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'});
            const errors=[];
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
            p.setDefaultTimeout(7500);
            try {
                const samples=await routeFixture(p,count,errors);
                await p.goto(origin+'/cgi-bin/luci/admin/status/overview?field=1&lang=zh-cn');
                await p.locator(wan).scrollIntoViewIfNeeded();
                await p.locator(wan+' .cl-rate-plot').first().waitFor();
                await p.waitForFunction(()=>{
                    const lines=[...document.querySelectorAll('.cl-rate-line[d]')];
                    return lines.length===2 && lines.every(line=>line.getTotalLength()>0) &&
                        document.querySelectorAll('.cl-rate-value small:not(:empty)').length===2;
                },null,{timeout:10000});
                assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                const first=await p.evaluate(()=>window.firstBandwidth);
                assert(first,'The first sample must show both cumulative values');
                if (before) await verifyTotals(p,first.totals,samples.find(s=>s.name===source)?.statistics);
                else {
                    assert.deepEqual(first.totals,first.physical,'first WAN totals differ from eth0');
                    assert(!samples.some(s=>s.name==='pppoe-wan'),'upper tunnel queried alongside the physical port');
                }
                assert.deepEqual(first.values,['—','—'],'speed before a second sample');
                assert.equal(first.lines,0,'history was prefilled');
                if (count===4) await foldPorts(p);
                await p.evaluate(()=>{clearInterval(L.Poll.timer);scrollTo(0,0);});
                await p.waitForFunction(()=>L.Poll.queue.every(t=>t.r));
                const expected=await nativeRows(p);
                assert.equal(expected.length,count);
                // 29_ports asks for status(eth0) too, even on single-port
                // boards. Let the one-second duplicate-read guard expire
                // before isolating one WAN callback after the PSE reads.
                await p.waitForTimeout(1100);
                const checkpoint=samples.length;
                await p.evaluate(()=>L.Poll.queue.find(t=>t.fn.name==='pollWAN').fn());
                assert.deepEqual(samples.slice(checkpoint).map(s=>s.name),[source],'one shared dual-stack WAN');
                const totals=await p.locator(wan).evaluate(panel=>['tx','rx'].map(dir=>
                    panel.querySelector('.cl-rate[data-direction='+dir+'] .cl-rate-total bdi')?.textContent));
                await verifyTotals(p,totals,samples.at(-1).statistics);
                for(const w of [width,mobile?320:768]) {
                    await p.setViewportSize({width:w,height:mobile?900:960});
                    for (const mode of ['light','dark']) {
                        await p.emulateMedia({colorScheme:mode});
                        await p.waitForSelector('html[data-darkmode='+(mode==='dark')+']');
                        await p.waitForTimeout(220);
                        const name=key+'-'+w+'-'+mode;
                        await inspect(p,expected,name);
                        if (capture && [2,4,6].includes(count)) {
                            // Include the actual port list even on a short phone.
                            const height=await p.locator(bank).evaluate(el=>Math.ceil(el.getBoundingClientRect().bottom+20));
                            if (height>p.viewportSize().height) await p.setViewportSize({width:w,height});
                            await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled',caret:'hide'});
                        }
                    }
                }
                if (!before && count===6) {
                    await fallback(p,expected);
                    const accessible=await p.locator(bank+' .ifacebox').first().ariaSnapshot();
                    for (const direction of await p.evaluate(()=>[_('Transmitted bytes'),_('Received bytes')]))
                        assert(accessible.includes(direction),'Counter direction missing from accessibility tree');
                }
                assert.deepEqual(errors,[]);
                console.log('PASS',key,width,mobile?320:768,'light + dark');
            } catch(e) {
                console.error('FAIL',key,errors);
                throw e;
            } finally { await p.close(); }
        }
    } finally { await browser.close(); }
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine);})()
    .catch(e=>{console.error(e);process.exitCode=1;});
