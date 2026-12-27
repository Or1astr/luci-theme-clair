// SPDX-License-Identifier: Apache-2.0
// Exercise native LuCI status renderers with display-only fixtures. Neither
// view loads system data or starts its poll. Reject CGI requests regardless.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const out = path.join(root,'.work/firewall-status');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8743', args = process.argv.slice(2);
const widths = args.includes('--quick') ? [393,320] : [393,320,768,1440];

function nftExample() {
    const table={family:'inet',name:'demo'};
    const base={family:table.family,table:table.name};
    const chain=(name,other={})=>({chain:{...base,name,...other}});
    const row=(name,comment,...expr)=>({rule:{...base,chain:name,comment,expr}});
    const size=(packets,bytes)=>({counter:{packets,bytes}});
    const match=(key,right)=>({match:{left:{meta:{key}},op:'==',right}});
    return [{nftables:[
        {table},chain('inbound',{type:'filter',hook:'input',prio:0,policy:'accept'}),
        row('inbound','工作室',match('iifname','br-lab'),size(89352,345678921),
            {jump:{target:'studio'}}),
        row('inbound','打印机与媒体设备',match('l4proto','tcp'),
            match('iifname',{set:['studio','guest','display','meeting-room','workbench']}),
            size(987654321,12345678901234),{accept:null}),
        row('inbound','',size(0,0),{drop:null}),
        row('inbound','文档示例',match('iifname','workroom-long-display-name'),{accept:null}),
        chain('studio'),row('studio','',match('oifname','br-lab'),size(268,178534),
            {log:{prefix:'Example'}},{accept:null}),chain('empty')
    ]},'',''];
}
const sample = [
    'Chain WORKSPACE (policy ACCEPT 623649 packets, 812456374 bytes)',
    '1 1234567890 1234567890123 STUDIO tcp -- br-lab * 192.0.2.0/24 198.51.100.8 /* 打印机与媒体设备 */ example',
    '2 842 854431 ACCEPT udp -- * lab 192.0.2.12 198.51.100.12 /* 打印机 */ example',
    'Chain STUDIO (1 references)',
    '1 15 8823 ACCEPT tcp -- guest * 192.0.2.103 203.0.113.4 /* 工作室 */ example',
    'Chain EMPTY (0 references)',''
].join('\n');
const sample6 = [
    'Chain WORKSPACE (policy ACCEPT 678 packets, 74632 bytes)',
    '1 313 32356 ACCEPT tcp -- studio * 2001:db8:abcd:1234:5678:99ab:cdef:1234 2001:db8:55:6::1 /* 工作室 */ example',''
].join('\n');

function mockView(file) {
    const source=fs.readFileSync(path.join(root,'.work/audit/static/resources/view/status/',file),'utf8');
    const legacy=file==='iptables.js';
    const start=source.indexOf('load(){');
    const end=source.indexOf(legacy?',createTableSection(':',isActionExpression(',start);
    assert(start>0 && end>start,'Unrecognized view, refusing to start it');
    const result=source.slice(0,start)+'load(){return Promise.resolve('+
        JSON.stringify(legacy?true:nftExample())+');}'+source.slice(end);
    if(!legacy)return result;
    assert(result.includes('this.pollFirewallLists(has_ip6tables);'));
    return result.replace('this.pollFirewallLists(has_ip6tables);','window.demoRenderer=this;');
}

async function run(engine) {
    const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome',headless:true}:{headless:true});
    async function inspect(legacy) {
        const view=legacy?'iptables':'nftables';
        for(const width of widths){
            const ctx=await browser.newContext({viewport:{width,height:width<340?700:864},
                colorScheme:width===320||width===1440?'light':'dark',locale:'zh-CN',
                reducedMotion:'reduce',serviceWorkers:'block',hasTouch:width<810,isMobile:width<500});
            const page=await ctx.newPage(), errors=[];
            const key=[engine,width,view].join('-');
            const first=s=>page.locator(s).first();
            const shot=async name=>{
                await page.waitForTimeout(80);
                await page.screenshot({path:path.join(out,key+'-'+name+'.png'),fullPage:true,animations:'disabled'});
            };
            const fit=async()=>{
                const overflow=await page.evaluate(()=>{
                    const items=[document.documentElement,...document.querySelectorAll(
                        '#view .nft-chain,#view [data-chain],#view table,#view tr:not(.table-titles),#view td,#view td > [data-format],#view .nft-comment')];
                    return items.filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2)
                        .map(n=>[n.tagName,n.className,n.clientWidth,n.scrollWidth,n.innerText.slice(0,40)]).slice(0,6);
                });
                assert.deepEqual(overflow,[],'Overflow '+JSON.stringify(overflow));
            };
            page.on('pageerror',e=>errors.push(e.message));
            page.setDefaultTimeout(5700);
            await ctx.route('**/*',async r=>{
                const u=new URL(r.request().url());
                if(u.origin!==origin||u.pathname.startsWith('/cgi-bin/cgi-')){
                    errors.push('Blocked '+u.pathname);return r.abort();
                }
                const file=u.pathname.match(/^\/luci-static\/resources\/view\/status\/((?:nftables(?:-legacy-check-v2)?|iptables)\.js)$/);
                if(file)return r.fulfill({contentType:'application/javascript;charset=utf-8',body:mockView(file[1])});
                return r.continue();
            });
            try{
                await page.goto(origin+'/cgi-bin/luci/admin/status/'+view);
                await first('body.cl-menu-ready').waitFor();
                assert.equal(await page.evaluate(()=>L.env.sessionid),'offline');
                await first('#view[data-ci-firewall]').waitFor();
                if(legacy){
                    const paint=()=>page.evaluate(([ipv4,ipv6])=>{
                        demoRenderer.parseIptablesDump(false,'Filter',ipv4);
                        demoRenderer.parseIptablesDump(true,'Filter',ipv6);
                    },[sample,sample6]);
                    await paint();
                    const box='[data-tab="iptables"] [data-chain="WORKSPACE"]';
                    const order=first(box+' + .ci-sort');
                    await order.waitFor({state:'attached'});
                    await shot('normal'); await fit();
                    const before=await page.locator('#view [data-chain] + .ci-sort').count();
                    await paint();
                    assert.equal(await page.locator('#view [data-chain] + .ci-sort').count(),before);
                    assert.equal(await first(box).evaluate(n=>n.firstElementChild.nextElementSibling === n.lastElementChild),true);
                    assert.equal(await first(box+' > h4 + table tr:nth-child(2) td:first-child').getAttribute('data-title')!==null,true);
                    if(await order.isVisible())await order.selectOption('0');
                    else await first(box+' th[data-sortable-row]').click();
                    await first(box+' th[data-sort-direction=asc]').waitFor({state:'attached'});
                    await first('[data-hide-empty]').click();
                    assert(await first('[data-chain=EMPTY]').isHidden());
                    await first('[data-hide-empty]').click();
                    assert(await first('[data-chain=EMPTY]').isVisible());
                    await first('[data-raw-counters]').click();
                    await paint();
                    assert.equal(await first(box+' [data-value="1234567890123"]').innerText(),'1234567890123');
                    await shot('raw'); await fit();
                    await first('li[data-tab=ip6tables] a').click();
                    await first('[data-tab="ip6tables"][data-tab-active="true"] [data-chain]').waitFor();
                    await shot('ipv6'); await fit();
                } else {
                    const table='.nft-chain table[data-ci-rules]';
                    await first(table).waitFor();
                    assert.equal(await page.locator(table).count(),3);
                    await shot('normal'); await fit();
                    assert((await first('.nft-comment').innerText()).includes('工作室'));
                    const counts=await page.locator('.nft-chain:first-child .nft-counter').evaluateAll(
                        nodes=>nodes.map(n=>n.getBoundingClientRect().right));
                    assert.equal(counts.length,3);
                    assert(Math.max(...counts)-Math.min(...counts)<2,JSON.stringify(counts));
                    const count=first('.nft-counter');
                    if(width<500)await count.tap();else await count.focus();
                    const tip=first('.nft-counter > .cbi-tooltip');
                    await tip.waitFor();
                    const bb=await tip.boundingBox();
                    assert(bb.x>=-1 && bb.x+bb.width<=width+1,JSON.stringify(bb));
                    await first('.nft-rules a[href="#demo.studio"]').click();
                    assert.equal(new URL(page.url()).hash,'#demo.studio');
                }
                assert.deepEqual(errors,[]);
                console.log('PASS',key);
            }catch(e){
                await shot('failed').catch(()=>{});
                console.error('FAIL',key,e.stack.slice(0,780),errors.slice(0,4));process.exitCode=1;
            }finally{await ctx.close();}
        }
    }
    try{await Promise.all([inspect(false),inspect(true)]);}finally{await browser.close();}
}
Promise.all((args.includes('--webkit')?['webkit']:['webkit','chromium']).map(run))
    .catch(e=>{console.error(e);process.exitCode=1;});
