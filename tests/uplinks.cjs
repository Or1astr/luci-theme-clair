// SPDX-License-Identifier: Apache-2.0
// Only synthetic LuCI pages on loopback. No physical router, profile or clipboard.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, '.work/uplinks');
fs.mkdirSync(dir, {recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const pw = require('playwright');
const host = 'http://127.0.0.1:8732';
const overview = host + '/cgi-bin/luci/admin/status/overview';
const ipv6 = '2001:db8:9020:1fee:5cb1:5996:5ebd:76dc/64';
const net = '#view > [data-cl-section="network"]';
const disk = '#view > [data-cl-section="storage"]';
const up = net + ' .cl-uplink';

async function scenario(browser,engine,width,height,mode,lang,field) {
    const mobile = width < 680;
    const ctx = await browser.newContext({
        viewport:{width,height}, isMobile:mobile, hasTouch:mobile,
        colorScheme:mode, locale:lang==='zh'?'zh-CN':'en-US', deviceScaleFactor:width===393 ? 2 : 1
    });
    const errors = [];
    await ctx.route('**/*',r => {
        const req = new URL(r.request().url());
        if (req.origin === host) return r.continue();
        errors.push('external request ' + req.origin);
        return r.abort();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8500);
    const file = name => path.join(dir,[engine,width,mode,field?'field':'plain',name].join('-'));
    const snap = async name => {
        await page.waitForTimeout(120);
        await page.screenshot({path:file(name)+'.png',animations:'disabled'});
    };
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
    const focusSection = async selector => page.locator(selector).evaluate(n=>{
        const bar = document.querySelector('#cl-bar')?.getBoundingClientRect().bottom || 0;
        window.scrollTo(0,Math.round(n.getBoundingClientRect().top + scrollY - bar - 4));
    });
    const widths = async () => {
        const overflow = await page.evaluate(({net,disk})=>{
            // Check the content container, not LuCI's intentionally oversized
            // tap target at the trailing edge of the disclosure heading.
            const nodes=[document.documentElement, ...document.querySelectorAll(
                net+' > .cbi-title + div, '+net+' :is(.network-status-table,.cl-uplink,.ifacebox-head,.ifacebox-body,.cl-up-value,.cl-up-field,.cl-up-packets,summary), '+
                disk+' :is(.tr,.td,.cl-up-storage-device,.cl-up-path)')];
            return nodes.filter(n=>n.getClientRects().length && n.clientWidth &&
                (n.scrollWidth > n.clientWidth+2 || n.getBoundingClientRect().right>innerWidth+1 ||
                 n.getBoundingClientRect().left < -1))
                .map(n=>[n.nodeName,n.className,n.clientWidth,n.scrollWidth,n.textContent.trim().slice(0,45)]);
        },{net,disk});
        assert.deepEqual(overflow,[],'overflow '+JSON.stringify(overflow));
    };
    const verifyCopy = async (locator,expected) => {
        const data = await locator.evaluate(el=>{
            const range=document.createRange(),selection=getSelection();
            range.selectNodeContents(el);
            selection.removeAllRanges();
            selection.addRange(range);
            const selected=selection.toString();
            selection.removeAllRanges();
            const split=[];
            // A soft wrap can follow a complete IPv6 group, never a nibble.
            if(el.textContent.includes(':')){
                const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
                let prev='',top=null;
                while(walker.nextNode()){
                    const node=walker.currentNode;
                    for(let i=0;i<node.length;i++){
                        range.setStart(node,i);
                        range.setEnd(node,i+1);
                        const rect=range.getBoundingClientRect();
                        if(top!==null && Math.abs(rect.top-top)>4 && prev!==':')split.push(i);
                        prev=node.data[i];top=rect.top;
                    }
                }
            }
            return {selected,split,raw:el.textContent};
        });
        assert.equal(data.raw,expected);
        assert.equal(data.selected,expected);
        assert.deepEqual(data.split,[]);
    };
    try{
        await page.goto(overview+'?lang='+lang+(field?'&field=1':''));
        assert.equal(await page.evaluate(()=>L.env.sessionid),'offline');
        await page.waitForSelector(up+' .cl-up-primary');
        await page.waitForSelector('body.cl-menu-ready');
        await page.waitForTimeout(250);
        assert.equal(await page.locator(up).count(),2);
        await focusSection(net);
        await snap('network');
        await widths();
        assert.equal(await page.locator(up+' .cl-up-primary:visible').count(),2);
        assert.equal(await page.locator(up+' [data-up=protocol]:visible').count(),2);
        assert.equal(await page.locator(net+' .cl-up-pair').count(),1);
        assert.equal(await page.locator(net+' [data-up=device]:visible').count(),1);
        assert.equal(await page.locator(net+' .cl-up-link .cl-up-interface').textContent(),field?'pppoe-wan':'eth0');
        assert.equal(await page.locator(up+' [data-up=gateway]:visible').count(),2);
        assert.equal(await page.locator(up+' [data-up=connected]:visible').count(),2);
        assert.equal(await page.locator(up+' [data-up=dns]:visible').count(),field?2:3);
        if(!field){
            assert.equal(await page.locator(net+' [data-up=mac]:visible').count(),1);
            assert.equal(await page.locator(net+' .cl-up-stat').count(),0);
        }else{
            const main6=page.locator(up).nth(1).locator('.cl-up-primary .cl-up-value');
            await verifyCopy(main6,ipv6);
            assert.equal(await page.locator(up+' [data-up=prefix]:visible').count(),1);
            assert.equal(await page.locator(net+' img[data-cl-device="pppoe"]:visible').count(),1);
            assert.equal(await page.locator(net+' .cl-up-chart:visible').count(),1);
            assert(!/📊|📈/.test(await page.locator(net).innerText()));
            const labels=await page.locator(up).first().locator('[data-up=dns] > strong').allTextContents();
            assert.deepEqual(labels,['DNS 1','DNS 2']);
            const summary=page.locator(net+' .cl-up-stat > summary');
            assert((await summary.boundingBox()).height>=44);
            await summary.click();
            const stats=page.locator(net+' .cl-up-stat[open] .cl-up-packets');
            await stats.waitFor({state:'visible'});
            assert.equal(await stats.locator('.cl-up-field:visible').count(),5);
            assert((await stats.innerText()).includes('83'));
            await snap('dhcp6');
            await widths();
            if(width===393){
                // A native poll replaces every network include. The open
                // disclosure must survive without accumulating controls.
                const old = await stats.elementHandle();
                await page.waitForFunction(n=>!n.isConnected,old,{timeout:12000});
                await stats.waitFor({state:'visible'});
                assert.equal(await summary.count(),1);
                assert.equal(await stats.locator('.cl-up-field:visible').count(),5);
                await verifyCopy(main6,ipv6);
            }
            await summary.focus();
            await page.keyboard.press('Enter');
            await stats.waitFor({state:'hidden'});
            await focusSection(disk);
            await snap('storage');
            assert.equal(await page.locator(disk+' .cl-up-mount').count(),1);
            assert((await page.locator(disk+' .cl-up-path').innerText()).includes('/mnt/storage/usb-sample-volume'));
            await page.evaluate(()=>{
                document.dispatchEvent(new CustomEvent('clair-preview-ready'));
                document.dispatchEvent(new CustomEvent('clair-preview-ready'));
            });
            assert.equal(await page.locator(up+' .cl-up-primary').count(),2);
            assert.equal(await summary.count(),1);
            await widths();
            if (width===320) {
                // Exercise the narrowest layout with full-length IPv6,
                // additional addresses and a long, unspaced mount name.
                const primary='2001:0db8:acab:0042:1234:dead:beef:cafe/128';
                const secondary='2001:0db8:acab:0042:1234:dead:beef:abcd/128';
                const mount='/mnt/pool/docker/overlay2/'+'0123456789abcdef'.repeat(4)+'/merged';
                await page.evaluate(({primary,secondary,mount,net,disk})=>{
                    L.Poll.stop();
                    const node=(tag,cls,text)=>{
                        const el=document.createElement(tag);
                        if(cls) el.className=cls;
                        if(text) el.textContent=text;
                        return el;
                    };
                    const box=node('div','ifacebox');
                    const head=node('div','ifacebox-head active');
                    head.append(node('strong',null,'IPv6 Upstream'));
                    const body=node('div','ifacebox-body');
                    const fields=node('span');
                    const field=(name,text)=>{
                        const row=node('span','nowrap');
                        row.append(node('strong',null,name+': '),text);
                        return row;
                    };
                    fields.append(field('Protocol','DHCPv6'),field('Address',primary),
                        field('Address',secondary),field('Gateway','fe80::1234:5678:90ab:cdef'),
                        field('DNS','2001:0db8:abab:0304:beef:0000:0000:0053'),
                        field('DNS','2001:0db8:abab:0304:beef:0000:0000:0054'),
                        field('DNS','2001:db8::55'));
                    const device=node('div'),badge=node('span','ifacebadge'),items=node('span');
                    items.append(field('Device','Tunnel Interface: "tunnel-lab"'));
                    badge.append(items);
                    device.append(badge);
                    body.append(fields,device);
                    box.append(head,body);
                    document.querySelector(net+' .network-status-table').append(box);
                    const row=document.querySelector(disk+' .cl-up-mount').cloneNode(true);
                    row.firstElementChild.textContent='/dev/nvme0n1p7 ('+mount+')';
                    document.querySelector(disk+' .table').append(row);
                    document.dispatchEvent(new CustomEvent('clair-preview-ready'));
                },{primary,secondary,mount,net,disk});
                const last=page.locator(up).last();
                await verifyCopy(last.locator('[data-up=address] .cl-up-value').first(),primary);
                await verifyCopy(last.locator('[data-up=address] .cl-up-value').last(),secondary);
                await verifyCopy(page.locator(disk+' .cl-up-path').last(),mount);
                assert.equal(await last.locator('[data-up=dns]:visible').count(),3);
                await focusSection(disk);
                await snap('long-storage');
                await last.scrollIntoViewIfNeeded();
                await snap('long-uplink');
                await widths();
            }
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,width,mode,lang,field?'field':'plain');
    }catch(error){
        await snap('failure');
        fs.writeFileSync(file('failure')+'.html',await page.content());
        throw error;
    }finally{await ctx.close();}
}
async function run(engine){
    const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{channel:'chrome'}:{})});
    try{
        for(const args of [[393,852,'dark','zh',true],[320,724,'light','en',true],
                           [1340,880,'light','zh',true],[390,844,'light','zh',false]])
            await scenario(browser,engine,...args);
    }finally{await browser.close();}
}
Promise.all(['webkit','chromium'].map(run)).catch(e=>{console.error(e);process.exitCode=1;});
