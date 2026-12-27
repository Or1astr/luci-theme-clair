// SPDX-License-Identifier: Apache-2.0
// Independent, synthetic LuCI lab contexts. No router, persistent profile,
// configuration changes or service actions are involved.
'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'.work/v015/tables');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright');
const cases = [
    [8732,'network/routes','routes'],
    [8732,'network/firewall/ipsets','ipsets'],
    [8732,'system/leds','leds'],
    [8738,'statistics/collectd','collectd','statistics'],
    [8738,'services/upnp','upnp','upnp'],
    [8738,'services/dockerman/configuration','docker','dockerman'],
    [8732,'status/overview','untouched']
];
const widths=[393,320,1280];
async function run(engine){
    const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{channel:'chrome'}:{})});
    try {
        for(const [port,route,kind,catalog] of cases){
            const origin='http://127.0.0.1:'+port;
            const ctx=await browser.newContext({viewport:{width:393,height:840},locale:'zh-CN',colorScheme:'dark',
                isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
            const errors=[];
            await ctx.route('**/*',async r=>{
                const u=new URL(r.request().url());
                if(u.origin!==origin){errors.push('Unexpected origin'); return r.abort();}
                if(catalog&&u.pathname==='/luci-static/resources/cbi.js'){
                    const data=fs.readFileSync(path.join(root,'.work/plugin-check',catalog+'.zh.json'),'utf8');
                    const reply=await r.fetch({maxRedirects:0});
                    return r.fulfill({response:reply,body:await reply.text()+'\nwindow.TR=window.TR||{};for(const [key,val] of Object.entries('+data+'))TR[sfh(key)]=val;'});
                }
                return r.continue();
            });
            const p=await ctx.newPage(), name=engine+'-'+kind;
            p.setDefaultTimeout(5600);
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),new URL(r.url()).pathname]);});
            const q=selector=>p.locator(selector).first();
            const snap=async key=>{
                await p.waitForTimeout(105);
                await p.screenshot({path:path.join(out,name+'-'+key+'.png'),animations:'disabled'});
            };
            const fit=async()=>{
                const metrics=await p.evaluate(()=>{
                    const gaps=[];
                    const root=document.documentElement;
                    if(root.scrollWidth-root.clientWidth>1)gaps.push(['page',root.scrollWidth,root.clientWidth]);
                    for (const el of document.querySelectorAll('[data-cl-table=list] [data-cl-table-row], [data-cl-table=list] [data-cl-table-col], [data-cl-table=empty] .placeholder .td')){
                        if(!el.getClientRects().length)continue;
                        if(el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)gaps.push(['overflow',el.tagName,el.clientWidth,el.scrollWidth]);
                        if(el.matches('.placeholder .td')&&el.clientWidth<el.closest('.table').clientWidth-2)
                            gaps.push(['narrow placeholder',el.clientWidth,el.closest('.table').clientWidth]);
                    }
                    return gaps.slice(0,6);
                });
                assert.deepEqual(metrics,[]);
            };
            try {
                await p.goto(origin+'/cgi-bin/luci/admin/'+route);
                assert(await p.evaluate(()=>L.env.sessionid==='offline'));
                await q('.cl-menu-ready').waitFor();
                await p.waitForFunction(()=>!document.querySelector('#view > .spinning'));
                if(kind==='untouched'){
                    await q('#status_leases').waitFor();
                    assert.equal(await p.locator('[data-cl-table]').count(),0);
                    console.log('PASS',name);continue;
                }
                if(kind==='collectd'||kind==='docker'){
                    const tab=kind==='collectd'?'statistics_general':'auth';
                    await q('li[data-tab="'+tab+'"] a').click();
                    await q('[data-tab="'+tab+'"][data-tab-active=true] .table').waitFor({state:'attached'});
                }
                if(kind==='collectd'){
                    const t=q('[data-tab-active=true] .table');
                    await p.waitForFunction(()=>document.querySelector('[data-tab-active=true] .table')?.dataset.clTable==='list');
                    assert.equal(await t.getAttribute('data-cl-table-shape'),'toggle');
                    assert(await t.locator('input[type=checkbox]:visible').count());
                    assert(await t.locator('button:visible').count());
                    const firstFlag=t.locator('[data-cl-table-col=flag]').first();
                    const firstSwitch=firstFlag.locator('input[type=checkbox]').first();
                    const original=await firstSwitch.isChecked();
                    const identity=await t.evaluate(table=>{
                        window.savedToggle=table.querySelector('input[type=checkbox]');
                        return [table.rows.length,table.querySelectorAll('td').length];
                    });
                    for(const w of widths) {
                        await p.setViewportSize({width:w,height:850});
                        await snap(w);
                        await fit();
                    }
                    assert.deepEqual(await t.evaluate(table=>[table.rows.length,table.querySelectorAll('td').length]),identity);
                    assert(await t.evaluate(table=>table.querySelector('input[type=checkbox]')===window.savedToggle));
                    assert.equal(await t.getAttribute('data-cl-table'),'wide');
                    await p.setViewportSize({width:393,height:840});
                    await q('[data-tab-active=true] .table[data-cl-table=list]').waitFor();
                    const status=t.locator('[data-cl-table-initial]').first();
                    const caption=()=>status.evaluate(n=>getComputedStyle(n,'::before').content);
                    const before=await caption();
                    await firstSwitch.tap();
                    assert.equal(await firstSwitch.isChecked(),!original);
                    assert(!/^(已启用|Enabled)$/.test(await firstFlag.getAttribute('data-cl-table-label')));
                    assert.match(await caption(),/原配置|Original setting/);
                    await snap('toggled');
                    await firstSwitch.tap();
                    assert.equal(await firstSwitch.isChecked(),original);
                    assert.equal(await caption(),before);
                } else {
                    await q('[data-cl-table=empty] .placeholder .td:visible').waitFor();
                    await fit();
                    await snap('empty');
                }
                if(kind==='upnp'){
                    await p.evaluate(()=>{
                        L.Poll.stop();
                        const table=document.querySelector('#upnp_status_table');
                        const rows=['Reading-Room-TV','Desk-Printer-Second-Floor'].map((name,n)=>[
                            name,'192.0.2.'+(24+n),5500+n,6500+n,'TCP','3h 25m','Demo '+n,
                            E('button',{class:'btn cbi-button-remove',disabled:true},['删除'])
                        ]);
                        cbi_update_table(table,rows);
                        window.upnpRows=rows;
                    });
                    await q('#upnp_status_table[data-cl-table=list]').waitFor();
                    assert.equal(await p.locator('#upnp_status_table button:disabled').count(),2);
                    assert.equal(await p.locator('#upnp_status_table [data-cl-table-row] [data-cl-table-col]:visible').count(),16);
                    await q('#upnp_status_table').scrollIntoViewIfNeeded();
                    await snap('rows');
                    await fit();
                    const picker=q('select.cl-table-order:has(+ #upnp_status_table)');
                    assert.equal(await p.locator('#upnp_status_table th[data-sortable-row]:visible').count(),0);
                    assert((await picker.locator('option:not(:disabled)').count())>=6);
                    await picker.selectOption('0');
                    await q('#upnp_status_table th[data-sort-direction]').waitFor({state:'attached'});
                    const firstDirection=await q('#upnp_status_table th[data-sort-direction]').getAttribute('data-sort-direction');
                    await picker.selectOption('0');
                    await p.waitForFunction(dir=>document.querySelector('#upnp_status_table th[data-sort-direction]')?.dataset.sortDirection!==dir,firstDirection);
                    await p.waitForFunction(()=>/[↓↑]/.test(document.querySelector('.cl-table-order').textContent));
                    await p.waitForTimeout(110);
                    assert.equal(await p.locator('#upnp_status_table [data-cl-table-row]').count(),2);
                    await p.evaluate(()=>cbi_update_table(document.querySelector('#upnp_status_table'),window.upnpRows.slice(0,1)));
                    await p.waitForFunction(()=>document.querySelectorAll('#upnp_status_table [data-cl-table-row]').length===1);
                    assert.equal(await p.locator('select.cl-table-order').count(),1);
                    await fit();
                    await p.setViewportSize({width:1440,height:900});
                    await q('#upnp_status_table[data-cl-table=wide]').waitFor();
                    assert.equal(await p.locator('select.cl-table-order').count(),0);
                    assert(await q('#upnp_status_table th[data-sortable-row]').isVisible());
                }
                if(kind==='routes'){
                    await p.evaluate(()=>{
                        const stage=document.createElement('section');
                        stage.id='example-grid';
                        stage.className='cbi-section cbi-tblsection';
                        const head = ['名称','地址','端口','状态',''].map((s,i)=>E('th',{class:i===4?'th cbi-section-actions':'th'},s));
                        const row=E('tr',{class:'tr cbi-section-table-row'},[
                            E('td',{class:'td'},'Studio-NAS-Desktop-Archive'),
                            E('td',{class:'td'},'2001:db8:9031:1234:59a1:424b:2277:45f5'),
                            E('td',{class:'td'},'443'),
                            E('td',{class:'td'},'已连接'),
                            E('td',{class:'td cbi-section-actions'},E('div',{},[
                                E('button',{class:'btn cbi-button-edit'},'编辑'),
                                E('button',{class:'btn cbi-button-remove',disabled:true},'删除')
                            ]))
                        ]);
                        const t=E('table',{id:'eg-simple',class:'table cbi-section-table'},[
                            E('thead',{},E('tr',{class:'tr cbi-section-table-titles'},head)),E('tbody',{},[row])
                        ]);
                        window.exampleRow=row;
                        window.exampleButton=row.querySelector('button');
                        window.exampleClicks=0;
                        window.exampleButton.addEventListener('click',()=>window.exampleClicks++);
                        stage.append(t);
                        const more=E('div',{class:'table',id:'eg-legacy'},[
                            E('div',{class:'tr table-titles'},['名称','客户端','端口','接口'].map(v=>E('div',{class:'th'},v))),
                            E('div',{class:'tr'},['Workshop','192.0.2.12','80','eth0'].map(v=>E('div',{class:'td'},v)))
                        ]);
                        stage.append(more);
                        document.querySelector('#view').prepend(stage);
                    });
                    await q('#eg-simple[data-cl-table=list]').waitFor();
                    assert.equal(await q('#eg-simple [data-cl-table-ipv6]').textContent(),'2001:db8:9031:1234:59a1:424b:2277:45f5');
                    assert.equal(await p.locator('#eg-simple [data-cl-table-ipv6] wbr').count(),7);
                    await q('#eg-legacy[data-cl-table=list]').waitFor();
                    await q('#eg-simple .cbi-button-edit').click();
                    assert.equal(await p.evaluate(()=>window.exampleClicks),1);
                    for(const width of widths) {
                        await p.setViewportSize({width,height:850});
                        await p.emulateMedia({colorScheme:width===393?'dark':'light'});
                        await snap('simple-'+width);
                        await fit();
                        assert(await p.evaluate(()=>document.querySelector('#eg-simple tbody tr')===window.exampleRow &&
                            document.querySelector('#eg-simple button')===window.exampleButton));
                        assert.equal(await q('#eg-simple').getAttribute('data-cl-table'),width===1280?'wide':'list');
                    }
                    await p.setViewportSize({width:393,height:850});
                    await p.evaluate(()=>{
                        const field=document.querySelector('#eg-simple tbody td:nth-child(3)');
                        const editor=document.createElement('input');
                        editor.type='text';editor.value='local-example';
                        field.append(editor);
                        window.editor=editor;
                    });
                    await q('#eg-simple[data-cl-table=scroll]').waitFor();
                    await p.evaluate(()=>window.editor.remove());
                    await q('#eg-simple[data-cl-table=list]').waitFor();
                    await p.evaluate(()=>document.querySelector('#eg-simple tbody td').setAttribute('rowspan','2'));
                    await q('#eg-simple[data-cl-table=scroll]').waitFor();
                }
                if(kind==='leds') {
                    // Unrecognized, reorderable third-party editor. Real
                    // DockerMan registry input rows live in panels.cjs.
                    await p.evaluate(()=>{
                        const section=E('section',{class:'cbi-section cbi-tblsection',id:'example-scroll'});
                        const t=E('table',{class:'table'},[
                            E('thead',{},E('tr',{class:'tr table-titles'},['名称','模式','地址','备注',''].map(v=>E('th',{class:'th'},v)))),
                            E('tbody',{})]);
                        section.append(t);document.querySelector('#view').prepend(section);
                        const body=t.tBodies[0];
                        const row=E('tr',{class:'tr cbi-section-table-row'},['Office','Preview','example.invalid','Sample',''].map((name,i)=>
                            E('td',{class:'td'},i===4?E('button',{class:'btn drag-handle',draggable:'true'},'☰'):
                           E('input',{type:'text',value:name,readonly:true,style:'width:10rem'}))));
                        body.replaceChildren(row);
                        window.exampleDrag=row.lastElementChild.firstElementChild;
                    });
                    await q('#example-scroll[data-cl-edges=right] table[data-cl-table=scroll]').waitFor();
                    await fit();
                    await snap('scroll-start');
                    const data=await p.evaluate(()=>{
                        const t=document.querySelector('#example-scroll table');
                        const scroll=t.dataset.clTablePan==='parent'?t.parentElement:t;
                        const first=t.tBodies[0].rows[0].cells[0];
                        const width=first.getBoundingClientRect().width;
                        scroll.scrollLeft=80;
                        return [width,scroll.scrollLeft,t.querySelector('.drag-handle')===window.exampleDrag];
                    });
                    assert(data[0]>=95 && data[1]>5 && data[2],JSON.stringify(data));
                    await q('#example-scroll[data-cl-edges=both]').waitFor();
                    await snap('scroll-mid');
                    await q('#example-scroll').evaluate(n=>n.scrollLeft=n.scrollWidth);
                    await q('#example-scroll[data-cl-edges=left]').waitFor();
                    await snap('scroll-end');
                    await p.setViewportSize({width:1440,height:900});
                    await q('#example-scroll:not([data-cl-edges])').waitFor();
                }
                assert.deepEqual(errors,[]);
                console.log('PASS',name);
            } catch(e) {
                await snap('failure').catch(()=>{});
                const html=await p.evaluate(()=>Array.from(document.querySelectorAll('#view .table')).map(t=>t.outerHTML)).catch(()=>[]);
                fs.writeFileSync(path.join(out,name+'-failure.html'),html.join('\n'));
                console.error('FAIL',name,e.stack.slice(0,540),errors.slice(0,4));
                process.exitCode=1;
            } finally {await ctx.close();}
        }
    } finally {await browser.close();}
}
const engines=process.argv.includes('--webkit')?['webkit']:['webkit','chromium'];
Promise.all(engines.map(run)).catch(e=>{console.error(e);process.exitCode=1;});
