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
const mount = '/data/overlay2/' + 'a1b2c3d4'.repeat(8) + '/merged';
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
                        {...block,mount:'/data'}, {...block,mount:'/data/images'},
                        {...block,device:'overlay',mount}
                    ];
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
            assert.equal(await p.locator(disk+' .cl-cap-axis:visible').count(),1);
            assert.equal(await p.locator('.cl-capacity .tr:has(.cbi-progressbar > div)').count(),0);
        };
        const fill=()=>p.locator('.cl-cap-fill').evaluate(el=>parseFloat(el.style.width));
        const active=()=>p.locator('.cl-volume[aria-pressed=true]').innerText();
        const geometries=()=>p.locator('.cl-volumes .tr').evaluateAll(ns=>ns.map(n=>{
            const {x,y,width,height}=n.getBoundingClientRect();
            return [x,y+scrollY,width,height].map(Math.round);
        }));
        await go('zh-cn');
        await axes();
        const segments=()=>p.locator('.cl-ram .cl-cap-axis span').evaluateAll(ns=>ns.map(n=>parseFloat(n.style.width)));
        assert.deepEqual(await segments(),[20,21,4],'available, swap and cached cannot be added to used');
        assert.equal(await p.locator('[data-cap=available] [role=meter]').getAttribute('aria-valuenow'),'78');
        assert.equal(await p.locator('[data-cap=swap] [role=meter]').getAttribute('aria-valuenow'),'40');
        assert.equal(await p.locator('.cl-volumes .tr').count(),4,'do not merge independent volumes');
        assert.deepEqual(await p.locator('.cl-up-path').allTextContents(),['/data','/data/images',mount]);
        assert.equal(await fill(),20);
        const buttons=p.locator('.cl-volume');
        const orig=await geometries();
        for (const [i,w] of [20,0,90,90].entries()) {
            await buttons.nth(i).tap();
            assert.equal(await fill(),w);
            assert.equal(await p.locator('.cl-volume[aria-pressed=true]').count(),1);
            assert.deepEqual(await geometries(),orig,'selecting a volume shifted another row');
        }
        const token=p.locator('button.cl-up-path');
        await token.click();
        assert.equal(await token.getAttribute('aria-expanded'),'true');
        assert.equal(await token.textContent(),mount);
        await buttons.nth(2).focus();
        await p.keyboard.press('Enter');
        assert.equal(await active(),'/dev/sda3');
        const y=await p.evaluate(()=>scrollY);
        await refresh('refreshed');
        assert.equal(await fill(),80);
        assert.equal(await active(),'/dev/sda3');
        assert(await p.evaluate(()=>document.activeElement.matches('.cl-volume[aria-pressed=true]')));
        assert(Math.abs(await p.evaluate(()=>scrollY)-y)<=1,'a poll moved the viewport');
        assert.equal(await token.getAttribute('aria-expanded'),'true');
        await refresh('small');
        assert.equal(await fill(),20,'removed volume did not fall back to the root');
        assert.equal(await p.locator('[data-cap=swap]').count(),0);
        assert.deepEqual(await segments(),[45,0,0]);
        await refresh('missing');
        assert.equal(await p.locator(memory+' .cl-cap-axis').count(),0,'fabricated values for missing RAM');
        assert((await p.locator(memory+' .table').innerText()).includes('?'));
        for(const locale of ['zh-cn','en','de','fr','ar','ja']){
            await go(locale);
            await axes();
            for(const width of [320,393,768,1152,1366,1440]){
                await p.setViewportSize({width,height:880});
                const problems=await p.evaluate(()=>{
                    const issues=[];
                    const rect=n=>n.getBoundingClientRect();
                    for (const el of document.querySelectorAll('.cl-capacity,.cl-capacity .tr,.cl-capacity .td,.cl-up-path,.cl-volume,.cl-rate,.cl-rate-value,.cl-rate-total bdi')){
                        const r=rect(el);
                        if(r.width && (r.left < -1 || r.right>innerWidth+1 || el.clientWidth && el.scrollWidth>el.clientWidth+2))
                            issues.push([el.className,el.innerText.slice(0,25),r.x,r.right,el.scrollWidth,el.clientWidth]);
                    }
                    const row=document.querySelector('.cl-up-mount');
                    const data=rect(row.lastElementChild), paths=[...row.querySelectorAll('.cl-up-path')].map(rect);
                    if(paths.length!==2 || data.bottom>paths[0].top+1 || paths[0].bottom>paths[1].top+1)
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
        console.log('PASS',engine,'RAM, swap, 4 volumes, bind mounts, copy, focus, refresh and 36 localized layouts');
    } finally {await b.close();}
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1;});
