// SPDX-License-Identifier: Apache-2.0
// Isolated LuCI fixtures and simulated poll updates only.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, '.work/v0115/interfaces');
fs.mkdirSync(out, {recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root, '.work/browsers');
const pw = require('playwright');
const before = process.argv.includes('--before');
const basic = {lan:'br-lan', wan:'pppoe-wan', wan6:'pppoe-wan'};
const extras = {
    guest:['eth0.42','vlan'], transit:['6in4-transit','tunnel'],
    office:['wg0','wireguard'], lan4:['lan4','dsa'], radio:['ap0','wlan'],
    route:['vrf-blue','vrf'], backup:['br-spare','bridge']
};

// Alter only loopback fixture replies. Render the additional devices with
// the unmodified LuCI network model, status renderer and device selector.
function extendSample(request, reply) {
    const [,object,method,params] = request.params || [];
    const data = reply.result?.[1];
    if (!data) return;
    const call = object + '.' + method;
    if (call === 'network.get_proto_handlers') data['6in4'] = {no_device:true};
    let index = 8;
    for (const [sid,[name,type]] of Object.entries(extras)) {
        const up = sid !== 'backup';
        const proto = sid === 'transit' ? '6in4' : 'static';
        const address = '198.51.100.' + index;
        const device = {device:name,proto};
        if (call === 'luci-rpc.getNetworkDevices') {
            data[name] = {...data[up ? 'eth0' : 'eth3'], ifindex:index, devtype:type,
                mac:'02:00:00:00:01:'+String(index).padStart(2,'0')};
        }
        if (call === 'network.interface.dump') {
            data.interface.push({...data.interface[0], ...device, interface:sid, l3_device:name, up,
                'ipv4-address':up ? [{address,mask:24}] : []});
        }
        if (call === 'uci.get' && params.config === 'network') {
            data.values[sid] = {'.name':sid,'.index':index,'.type':'interface', ...device};
            if (type === 'vrf') data.values.cfgVRF = {'.name':'cfgVRF','.index':20,
                '.type':'device','.anonymous':true,name,type};
        }
        index++;
    }
}

async function checkLayout(page, section, width) {
    const result = await page.locator('#cbi-network-'+section).evaluate(list => {
        const style = el => getComputedStyle(el);
        const table = list.querySelector('.table');
        const rows = [...table.querySelectorAll('tr[data-sid]')];
        const problems = [];
        const r = n => n.getBoundingClientRect();
        for (const el of [document.documentElement, list, table, ...rows, ...table.querySelectorAll(
            '.cl-net-values > span, td, button, .ifacebadge > span:last-child')]) {
            if (el.clientWidth && el.scrollWidth > el.clientWidth+2)
                problems.push([el.id || el.className,el.scrollWidth,el.clientWidth]);
        }
        const buttons = [...list.querySelectorAll('button.cbi-button')].filter(el => r(el).width);
        const sizes = [...new Set(buttons.map(el => style(el).borderTopLeftRadius))];
        for (const el of buttons) {
            const b = r(el);
            if (b.x<r(list).x-1 || b.right>r(list).right+1 || b.width<38)
                problems.push(['unreachable',el.textContent,b.x,b.right]);
        }
        const icons = rows.map(el => {
            const img = el.querySelector('td .cbi-tooltip-container > img');
            const rect = r(img);
            return [Math.round(rect.x),rect.width,rect.height];
        });
        return {problems,sizes,icons,corner:style(table).borderTopLeftRadius,
            minHeight:Math.min(...buttons.map(el=>r(el).height))};
    });
    assert.deepEqual(result.problems,[],section+' overflow '+JSON.stringify(result.problems));
    assert.deepEqual(result.sizes,['14px']);
    assert.equal(result.corner,'22px');
    assert(result.minHeight>=(width<671?44:37));
    assert.equal(new Set(result.icons.map(a=>a.join(','))).size,1,'device symbol alignment');
    return result.icons[0];
}

async function symbol(image) {
    return image.evaluate(icon=>{
        const style = getComputedStyle(icon);
        return {glyph:style.maskImage || style.webkitMaskImage, ink:style.backgroundColor,
            kind:icon.dataset.clDevice || '', source:icon.getAttribute('src').split('/').pop()};
    });
}

async function test(browser, engine, port, width) {
    const origin = 'http://127.0.0.1:' + port;
    const key = [before ? 'before' : 'after',engine,port,width].join('-');
    const mobile = width < 671;
    const page = await browser.newPage({viewport:{width,height:port===8732 && !mobile?1680:920}, isMobile:mobile,
        hasTouch:mobile, locale:'zh-CN', colorScheme:mobile?'dark':'light',
        reducedMotion:'reduce', serviceWorkers:'block'});
    const errors = [];
    page.setDefaultTimeout(7500);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if (r.status()>=400) errors.push(r.status()+' '+r.url());});
    const extended = port===8732;
    let carrier = false;
    await page.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) {
            errors.push('Non-local origin');
            return route.abort();
        }
        if (before && /^\/luci-static\/clair\/[\w-]+\.(?:css|js|svg)$/.test(url.pathname))
            return route.fulfill({path:path.join(out,'../base/htdocs',url.pathname)});
        if (!extended || req.method()!=='POST' || !url.pathname.startsWith('/ubus'))
            return route.continue();
        const resp=await route.fetch({maxRedirects:0});
        const payload=await resp.json();
        const requests=[].concat(req.postDataJSON());
        for (const reply of [].concat(payload)) {
            const request=requests.find(q=>q.id===reply.id);
            extendSample(request,reply);
            if (request.params?.[2]==='getNetworkDevices') {
                const ports=reply.result[1];
                // Administrative flags are intentionally unchanged. A missing
                // physical link bit and a disconnected bridge are not ports.
                ports.eth3.link.carrier=carrier;
                delete ports.eth2.link.carrier;
            }
        }
        return route.fulfill({response:resp,json:payload});
    });
    const capture = async name => {
        await page.waitForTimeout(110);
        await page.screenshot({path:path.join(out,key+'-'+name+'.png'),animations:'disabled',fullPage:true});
    };
    try {
        await page.goto(origin+'/cgi-bin/luci/admin/network/network?field=1');
        await page.waitForSelector('body.cl-menu-ready #cbi-network-interface .cl-net-row');
        assert.equal(await page.evaluate(()=>L.env.sessionid),'offline');
        await capture('interfaces');
        const ifc = sid => page.locator('#cbi-network-'+sid+' .ifacebox-body');
        const icon = sid => ifc(sid).locator(':scope > .cbi-tooltip-container > img');
        const devices = extended ? {...basic,...Object.fromEntries(Object.entries(extras).map(([k,v])=>[k,v[0]]))} : basic;
        const symbols = new Map();
        for (const [sid, name] of Object.entries(devices)) {
            assert.equal(await ifc(sid).locator('small').textContent(),name);
            const sym = await symbol(icon(sid));
            if (!before) {
                assert(sym.glyph && sym.glyph!=='none',sid+' unstyled');
                if (symbols.has(name)) assert.deepEqual(symbols.get(name),sym);
                assert.deepEqual(sym,await symbol(ifc(sid).locator(':scope > .cbi-tooltip-container > .cbi-tooltip > img')));
            }
            symbols.set(name,sym);
        }
        if (!before) {
            assert.equal(symbols.get('pppoe-wan').kind,'pppoe');
            if (extended) {
                assert.equal(symbols.get('6in4-transit').source,'tunnel.svg');
                assert.notEqual(symbols.get('6in4-transit').glyph,symbols.get('pppoe-wan').glyph);
                assert.equal(symbols.get('br-spare').glyph,symbols.get('br-lan').glyph);
                assert.notEqual(symbols.get('br-spare').ink,symbols.get('br-lan').ink);
                assert.equal(await ifc('lan4').locator('small').isVisible(),false);
            }
        }
        await page.locator('#cbi-network-lan .cl-net-toggle').click();
        await capture('expanded');
        let alignment;
        if (!before) {
            alignment = await checkLayout(page,'interface',width);
            const ports = ifc('lan').locator('[data-cl-member]');
            assert.deepEqual(await ports.evaluateAll(els=>els.map(e=>e.dataset.clMember)),['eth1','eth2','eth3']);
            for (const name of ['eth1','eth2','eth3']) {
                const sym = await symbol(ifc('lan').locator('[data-cl-member="'+name+'"] > img'));
                assert(sym.glyph.includes(name==='eth3'?'port-down.svg':'ethernet.svg'));
                symbols.set(name,sym);
            }
            const value = page.locator('#cbi-network-wan6 [data-cl-net-field="address"]');
            assert((await value.textContent()).endsWith('2001:db8:9020:1fee:5cb1:5996:5ebd:76dc/64'));
            assert(await value.locator('wbr').count());
            // LuCI replaces the children of each live badge on a poll.
            await page.evaluate(()=> {
                L.Poll.stop();
                for (const host of document.querySelectorAll('.cl-net-row .ifacebox-body')) {
                    host.replaceChildren(...[...host.childNodes].map(el=>el.cloneNode(true)));
                    for (const img of host.querySelectorAll('[data-cl-device]')) delete img.dataset.clDevice;
                    for (const member of host.querySelectorAll('[data-cl-member]')) delete member.dataset.clMember;
                }
            });
            assert.deepEqual(await symbol(icon('wan')),symbols.get('pppoe-wan'));
            assert.equal(await ports.count(),3);
            assert.equal(await page.locator('#cbi-network-lan .cl-net-toggle').getAttribute('aria-expanded'),'true');
            await page.evaluate(()=>L.Poll.start());
        }
        await page.locator('#cbi-network > ul li[data-tab=device] a').click();
        await page.waitForSelector('#cbi-network-device table[data-cl-devices]');
        await capture('devices');
        if (!before) {
            assert.deepEqual(await checkLayout(page,'device',width),alignment);
            const rows = page.locator('#cbi-network-device tr[data-sid]');
            for (const [name,sym] of symbols) {
                const row = rows.filter({has:page.getByText(name,{exact:true})});
                assert.equal(await row.count(),1,'expected one device row for '+name);
                assert.deepEqual(await symbol(row.locator('.cbi-tooltip-container > img')),sym,name);
            }
            const offline=page.locator('#cbi-network-device .cl-device-down');
            const eth3=page.locator('#cbi-network-device [data-sid="dev:eth3"]');
            const text=await page.evaluate(()=>_('Not connected'));
            assert.equal(await offline.count(),1);
            assert.equal(await eth3.locator('.cl-device-down').textContent(),' · '+text);
            assert((await eth3.ariaSnapshot()).includes(text),'missing accessible carrier text');
            if (extended && width===393) {
                await page.evaluate(()=>L.Poll.stop());
                for (const bit of [true,undefined,0,false,false]) {
                    carrier=bit;
                    await page.evaluate(async()=>{
                        await L.network.flushCache();
                        await Promise.all(L.Poll.queue.filter(task=>task.i===5).map(task=>task.fn()));
                    });
                    assert.equal(await offline.count(),bit===false?1:0,'carrier '+String(bit));
                }
            }
            if (port===8743 && width!==320) {
                await page.locator('#cbi-network > ul li[data-tab=interface] a').click();
                await page.locator('#cbi-network-wan .cbi-button-edit').click();
                const status = page.locator('#modal_overlay .cl-net-status .ifacebadge > img');
                assert.deepEqual(await symbol(status),symbols.get('pppoe-wan'));
                const picker = page.locator('#modal_overlay [data-name="_net_device"] .cbi-dropdown').first();
                await picker.click();
                const entry = picker.locator('li[data-value="pppoe-wan"] > img').first();
                assert.equal((await symbol(entry)).glyph,symbols.get('pppoe-wan').glyph);
                await capture('picker');
            }
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',key);
    } catch (err) {
        await capture('failed');
        console.error(key,errors);
        throw err;
    } finally { await page.close(); }
}

async function run(engine) {
    const browser = await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    try {
        for (const port of [8732,8743])
            for (const width of [1344,393,320]) await test(browser,engine,port,width);
    } finally { await browser.close(); }
}
Promise.all((before ? ['webkit'] : ['webkit','chromium']).map(run))
    .catch(e=>{console.error(e);process.exitCode=1;});
