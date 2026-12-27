// SPDX-License-Identifier: Apache-2.0
// Audit repairs DK01-05 and SY01-03. Only a loopback lab with synthetic
// records is permitted. No container action, file upload or backup is run.
'use strict';
const path=require('node:path'), fs=require('node:fs'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), out=path.join(root,'.work/repair-panels');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),origin='http://127.0.0.1:8743',args=process.argv.slice(2);
const cases={
    overview:['services/dockerman/overview','#containers-table'],
    containers:['services/dockerman/containers','#cbi-json-container','container'],
    images:['services/dockerman/images','#cbi-json-image','image'],
    networks:['services/dockerman/networks','#cbi-json-network','network'],
    volumes:['services/dockerman/volumes','#cbi-json-volume','volume'],
    events:['services/dockerman/events','#event-from-date'],
    flash:['system/flash','[data-name="restore"] button'],
    leds:['system/leds','#cbi-system-led'],
    forwards:['network/firewall/forwards','#cbi-firewall-redirect'],
    adguard:['services/adguardhome','#cbi-adguardhome'],
    argon:['system/argon-config','#cbi-argon']
};
const capture=args.includes('--capture'),quick=args.includes('--quick');
async function test(browser,engine) {
    const queue=Object.entries(cases).filter(([id])=>!args.some(a=>a in cases)||args.includes(id));
    const work=async()=>{
        while(queue.length) {
            const [name,[url,selector,kind]]=queue.shift();
            const errors=[], mobile={width:393,height:852};
            const context=await browser.newContext({
                viewport:mobile,hasTouch:true,isMobile:true,reducedMotion:'reduce',colorScheme:'dark',
                locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'
            });
            await context.route('**/*',request=>{
                const r=request.request(),u=new URL(r.url());
                if(u.origin!==origin) {errors.push('non-local request');return request.abort();}
                return request.continue();
            });
            await context.addInitScript(()=>{
                // The native image and container views replace their entire
                // TableSection on the first poll. A replacement table has its
                // own baseline. Never reset the baseline for an existing one.
                window.nativeTables=new WeakMap();
                const observer=new MutationObserver(()=>{
                    const view=document.getElementById('view');
                    if(!view?.querySelector('.cbi-map')) return;
                    for (const table of view.querySelectorAll('table.cbi-section-table')) {
                        if (window.nativeTables.has(table)) continue;
                        const native=[...table.querySelectorAll('tbody tr[data-sid]')].map(row=>({
                            row,cells:[...row.cells],buttons:[...row.querySelectorAll('button')].map(b=>[b,b.disabled])
                        }));
                        if (native.length) window.nativeTables.set(table,native);
                    }
                });
                observer.observe(document,{childList:true,subtree:true});
            });
            const p=await context.newPage(), prefix=engine+'-'+name;
            p.setDefaultTimeout(7000);
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
            try{
                await p.goto(origin+'/cgi-bin/luci/admin/'+url);
                await p.waitForSelector('.cl-menu-ready');
                assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                await p.waitForSelector('#view '+selector,{state:'attached'});
                await p.waitForTimeout(220);
                await p.evaluate(()=>L.Poll.stop());
                fs.writeFileSync(path.join(out,prefix+'.html'),await p.locator('#view').innerHTML());
                for(const w of quick?[393,1440]:[393,320,768,1440]) {
                    await p.setViewportSize({width:w,height:w===393?852:920});
                    await p.emulateMedia({colorScheme:w===393||w===768?'dark':'light'});
                    await p.waitForTimeout(145);
                    const key=prefix+'-'+w;
                    await p.screenshot({path:path.join(out,key+'.png'),animations:'disabled',fullPage:true});
                    if(capture)continue;
                    const problems=await p.evaluate(({name,kind})=>{
                        const bad=[],doc=document.documentElement;
                        const query=s=>document.querySelector('#view '+s);
                        const many=s=>[...document.querySelectorAll(s)];
                        const visible=e=>!!e?.getClientRects().length && getComputedStyle(e).visibility!=='hidden';
                        const same=el=>el&&el.getBoundingClientRect().width;
                        if(doc.scrollWidth>doc.clientWidth+2)bad.push(['page width',doc.scrollWidth,doc.clientWidth]);
                        for (const node of many('#view .cbi-section, #view table, #view td, #view input:not([type=hidden]), #view select, #view button')) {
                            if(!visible(node))continue;
                            const r=node.getBoundingClientRect();
                            if(r.left<-1.5||r.right>doc.clientWidth+1.5)
                                bad.push(['outside',node.tagName,node.id||node.dataset.name||node.className,r.left,r.right]);
                            if(node.matches('table, .cbi-section') && node.scrollWidth>node.clientWidth+3)
                                bad.push(['local scroll',node.id||node.className,node.scrollWidth,node.clientWidth]);
                        }
                        if(kind){
                            const host=query('#cbi-json-'+kind);
                            const row=host?.querySelector('tbody tr[data-sid]');
                            if(!row||!visible(row.querySelector('button')))bad.push('missing actions');
                            if(!host?.querySelector('[data-sortable-row]'))bad.push('lost sorting');
                            if(name==='containers'&&row){
                                if(row.cells[0].getBoundingClientRect().height>220)bad.push('empty space before container');
                                if(row.querySelectorAll('button.remove').length!==2||!row.querySelector('button.kill'))bad.push('lost destructive command');
                            }
                            for(const table of many('#view table.cbi-section-table:has(tbody tr[data-sid])')) {
                                const original=window.nativeTables.get(table);
                                if (!original || original.length!==table.querySelectorAll('tbody tr[data-sid]').length)
                                    bad.push('missing native row');
                                for(const {row,cells,buttons} of original||[]) {
                                    if(!row.isConnected||!table.contains(row)||cells.some((c,i)=>c!==row.cells[i])||
                                       buttons.some(([b,d])=>!row.contains(b)||b.disabled!==d))bad.push('controls or cell indices changed');
                                }
                            }
                        }
                        if(name==='overview'){
                            const badges=many('#view a img[src*="/dockerman/"]');
                            if(badges.length!==4)bad.push('missing badges');
                            for(const icon of badges){
                                const text=icon.parentElement.nextElementSibling?.firstElementChild;
                                if(!text||getComputedStyle(text).color==='rgb(51, 51, 51)')bad.push('hardcoded dark heading');
                                if(doc.dataset.darkmode==='true'&&!icon.src.endsWith('/containers.svg')&&getComputedStyle(icon).filter==='none')
                                    bad.push('unadjusted dark icon');
                            }
                        }
                        if(name==='images'){
                            for(const id of ['build','import']){
                                const buttons=many('#cbi-json-'+id+' button');
                                if(!buttons.length||buttons.some(b=>same(b)<40))bad.push('missing '+id);
                            }
                        }
                        if(name==='events'){
                            const controls=many('#event-type-filter,#event-subtype-filter,#event-from-date,#event-to-date');
                            const heights=controls.map(el=>el.getBoundingClientRect().height);
                            if(heights.length!==4||Math.min(...heights)<40||Math.max(...heights)-Math.min(...heights)>1)bad.push(['filter sizes',heights]);
                            const date=query('#event-from-date').getBoundingClientRect();
                            const now=query('#event-from-date + button').getBoundingClientRect();
                            if(now.top-date.bottom<4&&now.left-date.right<4)bad.push('date shortcuts too close');
                            if(query('#event-from-date').parentElement.innerText.trim().split(/\s+/).includes('0'))bad.push('ambiguous epoch shortcut');
                        }
                        if(name==='flash'){
                            const r=query('[data-name="restore"]');
                            if(!visible(r.querySelector('button'))||same(r.querySelector('.cbi-value-description'))<same(r)*.89)
                                bad.push('restore note squeezed');
                        }
                        if((name==='leds'||name==='forwards')&&visible(query('.cbi-map > h2')))bad.push('duplicate title');
                        if(name==='forwards'&&visible(query('#cbi-firewall-redirect > h3')))bad.push('duplicate section title');
                        if(name==='adguard'||name==='argon'){
                            const body=document.getElementById('view').innerText;
                            if(/Configuration file|Service user|Working directory|Argon theme configuration|Upload background|File System Access|No files found|Background file list|Not running/i.test(body))
                                bad.push('missing translated labels');
                        }
                        return bad;
                    },{name,kind});
                    if(problems.length)errors.push(w+' '+JSON.stringify(problems.slice(0,5)));
                    if (kind && w<=393) {
                        const group=p.locator('#cbi-json-'+kind);
                        const picker=group.locator('select.cl-table-order');
                        await picker.waitFor({timeout:1800});
                        const key=await picker.evaluate(s=>s.options[1].value);
                        await picker.selectOption(key);
                        await group.locator('th[data-sort-direction]').first().waitFor({state:'attached'});
                        if (kind==='container') {
                            const toggle=group.locator('.cl-docker-more').first();
                            assert.equal(await group.locator('button.kill:visible,button.remove:visible').count(),0);
                            await toggle.click();
                            assert.equal(await group.locator('button.kill:visible,button.remove:visible').count(),3);
                            assert(await group.locator('button.export').first().isVisible());
                            await toggle.press('Escape');
                            assert.equal(await toggle.getAttribute('aria-expanded'),'false');
                        }
                    }
                }
                if(!capture&&kind){
                    const header=p.locator('#cbi-json-'+kind+' th[data-sortable-row]').first();
                    await header.click();
                    await p.waitForFunction(k=>!!document.querySelector('#cbi-json-'+k+' th[data-sort-direction]'),kind);
                }
                if(!capture&&name==='events'){
                    const date=p.locator('#event-from-date');
                    await date.fill('2026-01-02T13:00');
                    await p.locator('#event-from-date ~ button').last().click();
                    assert.equal(await date.inputValue(),'1970-01-01T00:00');
                }
                if(!capture&&name==='adguard'){
                    await p.locator('[data-name=advanced_settings] input[type=checkbox]').click();
                    await p.locator('li[data-tab=advanced] a').click();
                    await p.locator('[data-name=gc]').waitFor();
                    assert(!/Tunes the garbage collector|memory cap for the Go runtime/.test(await p.locator('#view').innerText()));
                }
            }catch(error){ errors.push(error.message.slice(0,480)); }
            finally {await context.close();}
            if(errors.length){console.error('FAIL',prefix,...errors);process.exitCode=1;}
            else console.log('PASS',prefix);
        }
    };
    await Promise.all([work(),work(),work()]);
}
(async()=>{
    const selected=args.filter(e=>['webkit','chromium'].includes(e));
    for(const engine of selected.length?selected:['webkit','chromium']){
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try{await test(browser,engine);}finally{await browser.close();}
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
