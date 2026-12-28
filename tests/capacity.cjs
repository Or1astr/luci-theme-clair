// SPDX-License-Identifier: Apache-2.0
// Render the native LuCI memory and storage modules with synthetic data.
// Exercise independent disks, duplicate mounts and overlapping RAM values.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, '../.work/browsers');
const pw = require('playwright');
const origin = 'http://127.0.0.1:8732';
const MiB = 1024 ** 2;
const mount = '/data/docker/rootfs/overlayfs/' + 'a1b2c3d4'.repeat(8);
const names = ['/', '/rom', '/tmp', '/dev', '/overlay'];
const memory = '[data-cl-section="memory"]', disk = '[data-cl-section="storage"]';
async function run(engine) {
    const b = await pw[engine].launch(engine === 'chromium' ? {channel:'chrome'} : {});
    try {
        const p = await b.newPage({viewport:{width:393,height:852},locale:'zh-CN',hasTouch:true});
        p.setDefaultTimeout(8000);
        let mode='full', reads=0, info=0, cycles=0;
        const errors=[];
        p.on('pageerror',e=>errors.push(e.message));
        await p.route('**/*',async route=>{
            const req=route.request(), url=new URL(req.url());
            if(url.origin!==origin) { errors.push(url.origin);return route.abort(); }
            if(!url.pathname.startsWith('/ubus')||!req.postData())return route.continue();
            const batch=[].concat(req.postDataJSON());
            cycles+=batch.filter(c=>c.params?.[1]==='system' && c.params[2]==='board').length;
            if(!batch.some(c=>['info','getMountPoints'].includes(c.params?.[2])))return route.continue();
            const response=await route.fetch(),json=await response.json();
            for (const {params,id} of batch) {
                const data=[].concat(json).find(d=>d.id===id)?.result?.[1];
                if(params?.[1]==='system' && params[2]==='info') {
                    info++;
                    const ram={total:1000*MiB,free:550*MiB,available:780*MiB,cached:210*MiB,buffered:40*MiB};
                    data.swap={total:200*MiB,free:80*MiB};
                    if(mode==='small') {
                        ram.cached=ram.buffered=0;
                        data.swap={};
                    }
                    data.memory=mode==='missing'?{}:ram;
                    data.root={total:100000,used:20000};
                    data.tmp={total:50000,used:0};
                } else if(params?.[1]==='luci' && params[2]==='getMountPoints') {
                    reads++;
                    const block={device:'/dev/sda3',size:1000*MiB,free:(mode==='refreshed'?200:100)*MiB};
                    data.result=[
                        ...names.map(mount=>({...block,mount})),
                        {...block,mount:'/data'}, {...block,mount:'/data/docker'},
                        {...block,device:'overlay',mount}
                    ];
                    if (mode==='independent') {
                        data.result.reverse();
                        data.result.push({...block,device:'/dev/sdb1',mount:'/other'},
                            {...block,device:'overlay',mount:'/database/overlay/independent'},
                            {...block,device:'overlay',mount:'/data/docker/different',free:75*MiB});
                    }
                    if(mode==='small')data.result=[];
                }
            }
            return route.fulfill({response,json});
        });
        const go = async lang=>{
            cycles=reads=info=0;mode='full';
            await p.goto(origin+'/cgi-bin/luci/admin/status/overview?field=1&catalog=1&lang='+lang);
            await p.waitForSelector('.cl-volumes .cl-cap-axis');
            assert(await p.evaluate(()=>L.env.sessionid==='offline'));
            await p.evaluate(()=>L.Poll.stop());
            // A native poll can run between the first paint and stop().
            // Use the system include's single board read to count cycles.
            await p.waitForLoadState('networkidle');
            assert(cycles>0);
            assert.equal(reads,cycles,'extra mounts request');
            assert.equal(info,3*cycles,'extra system request');
        };
        const refresh=async state=>{
            const prior=await p.locator(disk+' table').elementHandle();
            const old=[reads,info];mode=state;
            await p.evaluate(()=>L.Poll.start());
            await p.waitForFunction(n=>!n.isConnected,prior);
            await p.evaluate(()=>L.Poll.stop());
            await p.waitForTimeout(150);
            assert.deepEqual([reads-old[0],info-old[1]],[1,3]);
        };
        const axes = async ()=>{
            assert.equal(await p.locator(memory+' .cl-cap-axis:visible').count(),1);
            assert.equal(await p.locator(disk+' .cl-cap-axis:visible').count(),3);
            assert.equal(await p.locator(memory+' [data-cap=available]').count(),0);
            assert(!(await p.locator(memory+' .table').evaluate(t=>
                [...t.rows].some(r=>r.cells[0].textContent.trim()===_('Total Available')))));
            assert.equal(await p.locator(disk+' [aria-pressed]').count(),0);
            assert.equal(await p.locator('.cl-capacity .tr:has(.cbi-progressbar > div)').count(),0);
        };
        const fills=()=>p.locator('.cl-cap-fill').evaluateAll(els=>els.map(el=>parseFloat(el.style.width)));
        await go('zh-cn');
        await axes();
        const segments=()=>p.locator('.cl-ram .cl-cap-axis span').evaluateAll(ns=>ns.map(n=>parseFloat(n.style.width)));
        assert.deepEqual(await segments(),[20,21,4],'available, swap and cached cannot be added to used');
        assert.equal(await p.locator('[data-cap=available]').count(),0);
        assert.equal(await p.locator('[data-cap=swap] [role=meter]').getAttribute('aria-valuenow'),'40');
        assert.equal(await p.locator('.cl-volumes .tr').count(),3,'root, temp and backing volume');
        const paths=p.locator('.cl-up-path');
        assert.deepEqual(await paths.allTextContents(),['/data','/data/docker',mount]);
        assert.deepEqual(await fills(),[20,0,90]);
        const toggle=p.locator('.cl-mount-toggle').first();
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        await toggle.tap();
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        assert.equal(await paths.last().innerText(),mount);
        assert.equal(await paths.last().getAttribute('data-layer'),'overlay');
        await toggle.focus();
        const y=await p.evaluate(()=>scrollY);
        await refresh('refreshed');
        assert.deepEqual(await fills(),[20,0,80]);
        assert(await p.evaluate(()=>document.activeElement.matches('.cl-mount-toggle')));
        assert(Math.abs(await p.evaluate(()=>scrollY)-y)<=1,'a poll moved the viewport');
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        await p.keyboard.press('Enter');
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        await refresh('independent');
        assert.deepEqual((await fills()).sort((a,b)=>a-b),[0,20,90,90,90,92],
            'equal-sized disks, unrelated paths, or different readings must not be combined');
        await refresh('small');
        assert.deepEqual(await fills(),[20,0]);
        assert.equal(await p.locator('[data-cap=swap]').count(),0);
        assert.deepEqual(await segments(),[45,0,0]);
        await refresh('missing');
        assert.equal(await p.locator(memory+' .cl-cap-axis').count(),0,'fabricated values for missing RAM');
        assert((await p.locator(memory+' .table').innerText()).includes('?'));
        for(const locale of ['zh-cn','en','de','fr','ar','ja']){
            await go(locale);
            await axes();
            await toggle.click();
            for(const width of [320,393,768,1152,1366,1440]){
                await p.setViewportSize({width,height:880});
                const problems=await p.evaluate(()=>{
                    const issues=[];
                    const rect=n=>n.getBoundingClientRect();
                    for (const el of document.querySelectorAll('.cl-capacity,.cl-capacity .tr,.cl-capacity .td,.cl-up-path,.cl-mount-toggle,.cl-rate,.cl-rate-value,.cl-rate-total bdi')){
                        const r=rect(el);
                        if(r.width && (r.left < -1 || r.right>innerWidth+1 || el.clientWidth && el.scrollWidth>el.clientWidth+2))
                            issues.push([el.className,el.innerText.slice(0,25),r.x,r.right,el.scrollWidth,el.clientWidth]);
                    }
                    const row=document.querySelector('.cl-up-mount');
                    const data=rect(row.querySelector('.cl-cap-axis')), paths=[...row.querySelectorAll('.cl-up-path')].map(rect);
                    if(paths.length!==3 || data.bottom>paths[0].top+1 || paths.some((p,i)=>i && paths[i-1].bottom>p.top+1))
                        issues.push(['paths mixed with usage',data,paths]);
                    for(const scale of document.querySelectorAll('.cl-cap-axis')){
                        const s=rect(scale), host=rect(scale.closest('.cbi-section'));
                        if(Math.abs(s.width-host.width)>1 || Math.abs(s.x-host.x)>1)issues.push(['axis alignment',s,host]);
                    }
                    return issues;
                });
                assert.deepEqual(problems,[],engine+' '+locale+' '+width+' '+JSON.stringify(problems));
            }
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'RAM, swap, independent bars, bind mounts, overlays, focus, refresh and 36 localized layouts');
    } finally {await b.close();}
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
