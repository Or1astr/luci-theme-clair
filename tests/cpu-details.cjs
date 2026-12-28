// SPDX-License-Identifier: Apache-2.0
// Exercise the real LuCI file API in the loopback lab. All measurement
// sources are synthetic. The overview must stay passive until a user asks.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.work/v0117/cpu');
fs.mkdirSync(dir,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),lab='http://127.0.0.1:8743';
const cpus='/sys/devices/system/cpu/cpu',pkg='/sys/class/powercap/intel-rapl:0/';
async function test(engine) {
    const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    try {
        const p=await b.newPage({viewport:{width:393,height:852},locale:'zh-CN',isMobile:true,hasTouch:true});
        p.setDefaultTimeout(8000);
        let mode='full',round=-1;
        const calls=[],errors=[];
        p.on('pageerror',e=>errors.push(e.message));
        const q=s=>p.locator(s).first();
        await p.route('**/*',async r=>{
            const req=r.request(),url=new URL(req.url());
            if(url.origin!==lab){errors.push('external request');return r.abort();}
            if(!req.postData()||!url.pathname.includes('ubus'))return r.continue();
            const batch=[].concat(req.postDataJSON());
            if(!batch.some(c=>c.params?.[1]==='file'))return r.continue();
            const res=await r.fetch(),payload=await res.json();
            for(const {id,params} of batch) {
                if(params?.[1]!=='file')continue;
                const file=params[3]?.path||'',method=params[2];
                if(file!=='/proc/stat'&&!file.startsWith(pkg)&&!/^\/sys\/devices\/system\/cpu\/cpu\d+\/cpuidle/.test(file))continue;
                calls.push(file);
                const row=[].concat(payload).find(o=>o.id===id);
                if(mode==='denied'||mode==='basic'&&file!=='/proc/stat'){row.result=[6];continue;}
                let value;
                if(file==='/proc/stat') {
                    round++;
                    value='cpu  '+(round>=2?'136 2 107 1899 0 0 0 0':'100 2 100 1742 0 0 0 0')+'\ncpu0 1 2 3\ncpu1 1 2 3\n';
                } else if(file===pkg+'name')value='package-0';
                else if(file===pkg+'max_energy_range_uj')value=100000000;
                else if(file===pkg+'energy_uj')value=round>=2?3000000:96000000;
                else if(method==='list') {
                    row.result=[0,{entries:['state0','state1','state2','state3'].map(name=>({name,type:'directory'}))}];
                    continue;
                } else if(file.endsWith('/name'))value=['POLL','C1E','C6','C10'][Number(file.match(/state(\d+)/)[1])];
                else if(file.endsWith('/time')){
                    assert.match(file,/state[23]\/time$/);
                    value=round>=2?2225000:1100000;
                } else errors.push('unknown file '+file);
                row.result=[0,{data:String(value)+'\n'}];
            }
            return r.fulfill({response:res,json:payload});
        });
        await p.goto(lab+'/cgi-bin/luci/admin/status/overview?field=1');
        const button=q('button.cl-sensors'),out=q('.cl-cpu-result'),close=q('.cl-cpu-dialog .button-row button');
        await button.waitFor();
        assert(await p.evaluate(()=>L.env.sessionid==='offline'));
        await button.evaluate(el=>el.scrollIntoView({block:'center'}));
        const label=await button.innerText();
        assert.match(label,/采样时主频/);
        assert.match(label,/1600/);
        await p.waitForTimeout(900);
        assert.equal(calls.length,0,'CPU sensor readers started before a click');
        const snap=async tag=>{
            await p.waitForTimeout(300);
            assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
            await p.screenshot({path:path.join(dir,engine+'-'+tag+'.png'),caret:'hide'});
        };
        await snap('compact');
        await button.click();
        await q('.cl-cpu-result bdi').waitFor();
        const vals=await p.locator('.cl-cpu-result bdi').allTextContents();
        assert.equal(vals.length,3);
        assert.equal(vals[0],'21.5%');
        assert(Math.abs(parseFloat(vals[1])-7/3)<.3,vals);
        assert(Math.abs(parseFloat(vals[2])-75)<8,vals);
        const fullCount=calls.length;
        await snap('full');
        await p.setViewportSize({width:320,height:690});await p.emulateMedia({colorScheme:'dark'});
        await snap('narrow');
        assert.equal(calls.length,fullCount,'polling repeated without input');
        round=-1;mode='basic';
        await q('.cl-cpu-dialog .button-row button:last-child').click();
        await p.waitForFunction(()=>document.querySelectorAll('.cl-cpu-result bdi').length===1);
        assert.equal(await q('.cl-cpu-result bdi').textContent(),'21.5%');
        assert(await p.evaluate(()=>document.querySelector('#modal_overlay').contains(document.activeElement)));
        await p.keyboard.press('Escape');
        await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
        mode='denied';await button.click();
        await p.waitForFunction(()=>document.querySelector('.cl-cpu-result')?.textContent==='暂无可用数据');
        assert.equal(await p.locator('.cl-cpu-result bdi').count(),0);
        await close.click();
        round=-1;mode='full';await button.click();
        await out.waitFor();
        await p.waitForTimeout(600);await close.click();
        const aborted=calls.length;
        await p.waitForTimeout(3350);
        assert.equal(calls.length,aborted,'closed dialog still sampled counters');
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'no passive queries, CPU ticks, package wrap, C6+, denied reads, retry, close',vals);
    } finally { await b.close(); }
}
(async()=>{for(const e of ['webkit','chromium'])await test(e)})().catch(err=>{console.error(err);process.exitCode=1});
