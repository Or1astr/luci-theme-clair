// SPDX-License-Identifier: Apache-2.0
// Exercise native LuCI status renderers with display-only fixtures. Neither
// view loads system data or starts its poll. Reject CGI requests regardless.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const origin = 'http://127.0.0.1:8743', args = process.argv.slice(2);
const phase = ['before','after'].find(tag=>args.includes('--'+tag));
const out = path.join(root,phase?'.work/v0114/'+phase:'.work/firewall-status');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
const results = [];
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

// In-memory display records, including empty chains, repeated addresses,
// uncounted matches, multiple conditions and long mixed-language comments.
function largeExample() {
    const data=nftExample();
    const records=data[0].nftables;
    const destinations=['office','archive','guest','studio','display','print','audio','meeting'];
    const comments=['办公设备','备份与归档','访客网络','工作室媒体服务','展厅与投影仪','打印机共享','无线音箱','会议室终端'];
    const names=Array.from({length:48},(_,i)=>destinations[i%8]+'_'+String(i+1).padStart(2,'0'));
    const details=['日常访问','文件传输','设备发现','', '工作日同步','文档服务','本地服务'];
    const legacy=[sample.trim()];
    for (let i=0;i<names.length;i++) {
        const chain=names[i], sub=i>=40;
        if(i===40)records.push({table:{family:'bridge',name:'lan'}});
        const base=sub?{family:'bridge',table:'lan'}:{family:'inet',table:'demo'};
        records.push({chain:{...base,name:chain}});
        legacy.push('Chain '+chain+' (0 references)');
        if(i%7===6) continue;
        for (let j=0;j<details.length;j++){
            const comment=details[j]?comments[i%8]+' · '+details[j]:'';
            const packets=(i+2)*(j+1)*7347;
            const bytes=j===2?0:packets*37*(j+1)**3;
            const expr=[{match:{left:{meta:{key:'iifname'}},op:'==',right:'br-'+chain}}];
            if (j%2===0)expr.push({match:{left:{meta:{key:'l4proto'}},op:'==',right:'udp'}});
            if(j!==5)expr.push({counter:{packets,bytes}});
            if(j===1&&i<39)expr.push({jump:{target:names[i+1]}});
            else expr.push({accept:null});
            records.push({rule:{...base,chain,comment,expr}});
            legacy.push([j+1,packets,bytes,'ACCEPT',j%2?'tcp':'udp','--','br-'+chain,'*','192.0.2.'+(i+6),
                '198.51.100.'+(j+3),comment?'/* '+comment+' */':'','example'].join(' '));
        }
    }
    return {data,legacy:legacy.join('\n')+'\n'};
}
const big=phase?largeExample():null;

function mockView(file) {
    const source=fs.readFileSync(path.join(root,'.work/audit/static/resources/view/status/',file),'utf8');
    const legacy=file==='iptables.js';
    const start=source.indexOf('load(){');
    const end=source.indexOf(legacy?',createTableSection(':',isActionExpression(',start);
    assert(start>0 && end>start,'Unrecognized view, refusing to start it');
    const result=source.slice(0,start)+'load(){return Promise.resolve('+
        JSON.stringify(legacy?true:big?.data||nftExample())+');}'+source.slice(end);
    if(!legacy)return result;
    assert(result.includes('this.pollFirewallLists(has_ip6tables);'));
    return result.replace('this.pollFirewallLists(has_ip6tables);','window.demoRenderer=this;');
}

async function checkNavigation(page,legacy,shot,fit) {
    const find=page.locator('.ci-rule-tools input[type=search]');
    const picker=page.locator('.ci-rule-tools select');
    const heading=name=>page.locator('[id="'+(legacy?'rule_ipv4-filter_':'demo.')+name+'"]');
    const first=heading(legacy?'WORKSPACE':'inbound');
    const studio=heading(legacy?'STUDIO':'studio');
    const trigger=header=>legacy?
        header.locator('../..').locator(':scope > .ci-chain-toggle'):header.locator('button');
    const rules=header=>header.locator('..').locator('tr:not(.table-titles,.placeholder):visible');
    const active='[data-tab="iptables"][data-tab-active=true]';
    const scope=legacy?active:'[data-ci-firewall=nft]';
    const count=()=>page.locator(scope+' tr:not(.table-titles,.placeholder):visible').count();
    const verifyTarget=async header=>{
        await page.waitForTimeout(100);
        const box=await header.boundingBox();
        const top=await page.locator('#cl-bar').boundingBox();
        assert(box && box.y>=top.y+top.height-2 && box.y<page.viewportSize().height-4,
            JSON.stringify({box,top}));
        assert.equal(await trigger(header).getAttribute('aria-expanded'),'true');
    };
    const raw=()=>page.locator(scope+' :is(.nft-counter > var,td > [data-format])').allTextContents();
    const original=await raw();
    assert(original.length>1);
    if(!legacy && page.viewportSize().width===1440) {
        const geometry=await first.evaluate(h=>{
            const title=h.querySelector('.ci-match-label'), t=h.parentNode.querySelector('table');
            return {actual:title.innerText,expected:t.rows[0].cells[0].textContent,
                dx:Array.from(t.querySelectorAll('.ci-matches'),n=>
                    Math.abs(n.getBoundingClientRect().x-title.getBoundingClientRect().x))};
        });
        assert.equal(geometry.actual,geometry.expected);
        assert(geometry.dx.length>1 && geometry.dx.every(x=>x<1),JSON.stringify(geometry));
    }
    assert(await find.isVisible() && await picker.isVisible());
    assert((await picker.locator('option').count())>=4);
    if (legacy)assert.equal(await picker.locator('option').count(),phase?52:4);
    if(phase) {
        assert.equal(await picker.getAttribute('aria-label'),'跳转到链');
        assert.equal(await find.getAttribute('aria-label'),'搜索规则和链');
    }
    const total=await count();
    const normal=await rules(first).count();
    await trigger(first).click();
    assert.equal(await rules(first).count(),0);
    await find.fill('打印机与媒体设备   tCp');
    assert.equal(await count(),1,'Search must combine terms on a single visible rule');
    assert.equal(await trigger(first).getAttribute('aria-expanded'),'true');
    if(phase)await shot('find');
    await find.fill('not-in-this-dataset');
    assert(await page.locator('.ci-no-rule').isVisible());
    await find.press('Escape');
    assert.equal(await find.inputValue(),'');
    assert.equal(await rules(first).count(),0,'Clearing search must restore the manual fold');
    await trigger(first).focus();
    await trigger(first).press('Space');
    assert.equal(await rules(first).count(),normal);
    await trigger(studio).click();
    await find.fill(legacy?'打印机 tcp':'br-lab 工作室');
    const target=first.locator('..').locator(legacy?'.target.jump':'a[href="#demo.studio"]').first();
    await target.click();
    await verifyTarget(studio);
    assert.equal(await find.inputValue(),'');
    assert.equal(await count(),total);
    assert.deepEqual(await raw(),original);
    if (phase) {
        await picker.selectOption({label:'print_38'});
        await verifyTarget(heading('print_38'));
        await shot('jump');
        await trigger(heading('archive_02')).click();
        await page.evaluate(id=>{ location.hash=id; },legacy?'rule_ipv4-filter_archive_02':'demo.archive_02');
        await verifyTarget(heading('archive_02'));
        await find.fill('br-meeting_08');
        assert.equal(await count(),7);
        await fit();
        if(legacy){
            await page.evaluate(text=>demoRenderer.parseIptablesDump(false,'Filter',text),big.legacy);
            assert.equal(await count(),7,'Filter survives native row replacement');
        }
        await find.press('Escape');
        if(legacy)await page.locator('button[data-hide-empty]').click();
        await page.evaluate(id=>{location.hash=id;},legacy?'rule_ipv4-filter_EMPTY':'demo.empty');
        const empty=heading(legacy?'EMPTY':'empty');
        await verifyTarget(empty);
        assert(await empty.locator('..').locator('td:only-child').isVisible());
        await trigger(empty).click();
        if(legacy) {
            // Existing empty chains may acquire rows while LuCI is polling.
            await page.evaluate(s=>{
                demoRenderer.parseIptablesDump(false,'Filter',s.replace('Chain EMPTY (0 references)',
                    'Chain EMPTY (0 references)\n1 0 0 ACCEPT tcp -- studio * 192.0.2.1 198.51.100.8 example'));
            },big.legacy);
            assert.equal(await rules(empty).count(),1);
            await page.evaluate(src=>demoRenderer.parseIptablesDump(false,'Filter',src),big.legacy);
        }
        await page.setViewportSize({width:393,height:852});
        await page.locator('#view .ci-rule-tools').waitFor({state:'visible'});
        await fit();
        await page.setViewportSize({width:1440,height:900});
        await page.locator('#cl-bar .ci-rule-tools').waitFor({state:'visible'});
    }
    await picker.selectOption({label:legacy?'WORKSPACE':'inbound'});
    await verifyTarget(first);
    await fit();
    await page.evaluate(()=>window.scrollTo(0,0));
    if(phase){
        // Cold links must work before asynchronous rendering has finished.
        const href=page.url().split('#')[0]+'?readonly=1#'+(legacy?'rule_ipv6-filter_WORKSPACE':'demo.print_38');
        await page.goto(href);
        await page.locator('#view[data-ci-firewall]').waitFor();
        assert(await page.evaluate(()=>L.env.nodespec.readonly && L.env.sessionid==='offline'));
        if(legacy)await page.evaluate(([v4,v6])=>{
            demoRenderer.parseIptablesDump(false,'Filter',v4);
            demoRenderer.parseIptablesDump(true,'Filter',v6);
        },[big.legacy,sample6]);
        await verifyTarget(legacy?page.locator('#rule_ipv6-filter_WORKSPACE'):heading('print_38'));
        assert.equal(await page.locator('.ci-rule-tools').count(),1);
    }
}

async function run(engine) {
    const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome',headless:true}:{headless:true});
    async function inspect(legacy) {
        const view=legacy?'iptables':'nftables';
        const sizes=phase?[[1440,'light'],[1440,'dark']]:widths.map(w=>[w,w===320||w===1440?'light':'dark']);
        for(const [width,colorScheme] of sizes){
            const ctx=await browser.newContext({viewport:{width,height:phase?900:width<340?700:864},
                colorScheme,deviceScaleFactor:1,locale:'zh-CN',
                reducedMotion:'reduce',serviceWorkers:'block',hasTouch:width<810,isMobile:width<500});
            const page=await ctx.newPage(), errors=[];
            const key=phase?['firewall-status',view,engine,colorScheme].join('-'):[engine,width,view].join('-');
            const first=s=>page.locator(s).first();
            const shot=async name=>{
                await page.waitForTimeout(80);
                await page.screenshot({path:path.join(out,key+(name?'-'+name:'')+'.png'),fullPage:!phase,animations:'disabled'});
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
                if(phase==='before' && /^\/luci-static\/clair\/[\w.-]+$/.test(u.pathname)) {
                    const pathToAsset=path.join(root,'.work/v0114/base/htdocs',u.pathname);
                    if(fs.existsSync(pathToAsset))return r.fulfill({path:pathToAsset});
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
                if(phase){
                    if(legacy)await page.evaluate(([v4,v6])=>{
                        demoRenderer.parseIptablesDump(false,'Filter',v4);
                        demoRenderer.parseIptablesDump(true,'Filter',v6);
                    },[big.legacy,sample6]);
                    await page.evaluate(()=>document.fonts.ready);
                    await page.waitForTimeout(300);
                    const chains=await page.locator(legacy?'#view [data-chain]':'#view .nft-chain').count();
                    const shown=await page.locator('#view tr:not(.table-titles,.placeholder):visible:has(> td:nth-child(2))').count();
                    assert(chains>=51 && shown>=290);
                    await shot('');
                    await fit();
                    if(phase==='after')await checkNavigation(page,legacy,shot,fit);
                    assert.deepEqual(errors,[]);
                    results.push({key,chains,rulesInInitialTab:shown,passed:true});
                    console.log('PASS',key);
                    continue;
                }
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
                    await checkNavigation(page,true,shot,fit);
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
                    await checkNavigation(page,false,shot,fit);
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
                results.push({key,passed:true});
                console.log('PASS',key);
            }catch(e){
                await shot('failed').catch(()=>{});
                results.push({key,passed:false,error:e.message.slice(0,400)});
                console.error('FAIL',key,e.stack.slice(0,780),errors.slice(0,4));process.exitCode=1;
            }finally{await ctx.close();}
        }
    }
    try{await Promise.all([inspect(false),inspect(true)]);}finally{await browser.close();}
}
Promise.all((args.includes('--webkit')?['webkit']:['webkit','chromium']).map(run))
    .then(()=>fs.writeFileSync(path.join(out,'firewall-status.json'),JSON.stringify({
        phase:phase||'responsive',origin,viewports:phase?['1440x900 @1x']:widths,results
    },null,2)+'\n'))
    .catch(e=>{console.error(e);process.exitCode=1;});
