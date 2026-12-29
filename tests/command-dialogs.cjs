// SPDX-License-Identifier: Apache-2.0
// Use LuCI's actual command dialogs. Serve all command and system responses
// in the browser, with no process execution, even on the local lab server.
'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw=require('playwright');
const manager='http://127.0.0.1:8738',main='http://127.0.0.1:8732';
const out=path.resolve(__dirname,'../.work/apply'),capture=process.argv.includes('--capture');
if(capture)fs.mkdirSync(out,{recursive:true});
async function run(browser,engine,width,lang,mode) {
    const name=[engine,width,lang,mode].join('-');
    const p=await browser.newPage({viewport:{width,height:width===320?568:780},isMobile:width<768,hasTouch:width<768,
        deviceScaleFactor:capture?(width<768?3:2):1,
        colorScheme:mode,locale:lang==='zh'?'zh-CN':lang,reducedMotion:width===320?'reduce':'no-preference'});
    const q=s=>p.locator(s).first(), modal=q('body.modal-overlay-active #modal_overlay > .modal');
    const shots=async state=>{if(capture)await p.screenshot({path:path.join(out,name+'-'+state+'.png')})};
    const errors=[];
    let pending,fail=false,calls=0;
    const pluginCalls=[];
    await p.addInitScript(()=>{
        if (location.origin==='http://127.0.0.1:8738')
            localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Example'},timestamp:Date.now()}));
    });
    const stdout='Fetching package index…\n18 packages available.';
    const failure='Repository unavailable at https://example.invalid/'+'sample'.repeat(30);
    p.setDefaultTimeout(8500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(![main,manager].includes(url.origin)) {errors.push('Non-local request');return route.abort()}
        if(req.resourceType()==='document' && url.origin===manager && lang==='zh'){
            const res=await route.fetch();
            const dict=require('../.work/plugin-check/package-manager.zh.json');
            const labels='<script>for(const [k,v] of Object.entries('+JSON.stringify(dict).replaceAll('</','<\\/')+')) TR[sfh(k)]=v;</script>';
            return route.fulfill({response:res,body:(await res.text()).replace('</head>',labels+'</head>')});
        }
        if(url.pathname==='/cgi-bin/luci/admin/uci/revert'){
            pluginCalls.push('revert');
            return route.fulfill({status:200,json:{}});
        }
        if(url.pathname==='/cgi-bin/cgi-exec'){
            const cmd=new URLSearchParams(req.postData()).get('command')||'';
            if(/^\/usr\/libexec\/package-manager-call list-(available|installed)$/.test(cmd)) return route.continue();
            if(cmd!=='/usr/libexec/package-manager-call update'){
                errors.push('Unexpected CGI request: '+cmd);return route.abort();
            }
            calls++;
            await new Promise(resolve=>{pending=resolve});
            return route.fulfill({json:{pkmcmd:'apk update',stdout:fail?(stdout+'\n').repeat(35):stdout,
                stderr:fail?failure:'',code:fail?1:0}});
        }
        if(url.pathname.startsWith('/ubus')&&req.postData()){
            const body=req.postDataJSON(),batch=[].concat(body);
            if (batch.some(t=>t.params?.[1]==='uci'&&['set','delete','add','order'].includes(t.params[2]))) {
                const rows=batch.map(t=>({id:t.id,jsonrpc:'2.0',result:[0,{}]}));
                return route.fulfill({json:Array.isArray(body)?rows:rows[0]});
            }
            if(batch.some(t=>t.params?.[1]==='tailscale'&&t.params[2]==='set_settings')){
                pluginCalls.push('settings');
                await new Promise(resolve=>{pending=resolve});
                const rows=batch.map(t=>({id:t.id,jsonrpc:'2.0',result:[0,{success:true}]}));
                return route.fulfill({json:Array.isArray(body)?rows:rows[0]});
            }
            if(batch.some(t=>t.params?.[2]==='reboot')){
                const responses=batch.map(t=>({id:t.id,jsonrpc:'2.0',result:[0,{result:0}]}));
                return route.fulfill({json:Array.isArray(body)?responses:responses[0]});
            }
        }
        return route.continue();
    });
    const bounds=async()=>{
        const m=await modal.evaluate(n=>{
            const box=n.getBoundingClientRect();
            return [box.left,innerWidth-box.right,box.top,innerHeight-box.bottom,n.clientWidth-n.scrollWidth];
        });
        assert(m.every(x=>x>=-1),name+' bounds '+m.join(' '));
    };
    try {
        await p.goto(manager+'/cgi-bin/luci/admin/system/package-manager?lang='+lang);
        const update=q('#view button[data-command=update]');
        await update.waitFor();
        for(const error of [false,true]){
            fail=error;
            await update.click();
            await modal.locator('p.spinning').waitFor();
            await p.waitForTimeout(280);await bounds();
            assert(pending,'command was not intercepted');
            if(!error)await shots('running');
            pending();pending=null;
            const close=modal.locator('.button-row > .btn');
            await close.waitFor();
            await p.waitForTimeout(180);
            assert.equal(await modal.locator('p.spinning').count(),0);
            assert.equal(await modal.locator('pre').first().textContent(),'apk update');
            assert((await modal.locator('pre').nth(1).textContent()).includes(stdout));
            if(error){
                await modal.evaluate(n=>n.scrollTop=n.scrollHeight);
                assert.equal(await modal.locator('pre.errors').textContent(),failure);
                assert(await modal.locator('pre.errors').evaluate(n=>n.clientWidth>=n.scrollWidth-1));
            }
            await bounds();
            assert(await close.evaluate(b=>{
                const r=b.getBoundingClientRect();
                return r.height>=44&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }));
            await shots(error?'output-error':'output');
            if(error) await p.keyboard.press('Escape');
            else{
                await close.focus();
                assert(await close.evaluate(el=>document.activeElement===el));
                await p.keyboard.press('Enter');
            }
            await modal.waitFor({state:'hidden'});
            await q('#packages .cl-package').waitFor();
            await p.waitForLoadState('networkidle');
        }
        assert.equal(calls,2);
        // LuCI issues its own error when a command reports a non-zero result.
        assert.deepEqual(errors.filter(e=>!e.includes(failure.slice(0,60))),[]);
        errors.length=0;
        if(width===390) {
            await p.goto(manager+'/cgi-bin/luci/admin/services/tailscale?lang=zh');
            const tab='#cbi-tailscale .cbi-tabmenu [data-tab=general] a';
            await q(tab).click();
            const go=q('.cbi-page-actions .cbi-button-apply > ul:not(.dropdown)');
            await go.waitFor();
            await p.waitForTimeout(300);
            const y=await p.evaluate(()=>{scrollTo(0,document.documentElement.scrollHeight);return scrollY});
            assert(y>0);
            await go.click();
            await modal.locator('em.spinning').waitFor();
            await p.waitForTimeout(280);await bounds();await shots('plugin');
            assert(pending);
            pending();pending=null;
            await p.waitForEvent('load');
            await q(tab).waitFor();
            await p.waitForTimeout(650);
            assert.deepEqual(pluginCalls,['settings','revert']);
            assert.equal(await q('#cbi-tailscale .cbi-tab').getAttribute('data-tab'),'general');
            assert(Math.abs(y-await p.evaluate(()=>scrollY))<=1,'plugin apply position');
            assert.deepEqual(errors,[]);
            console.log('PASS',name,'simulated Tailscale apply, cleanup, tab and scroll position');
        }
        await p.goto(main+'/cgi-bin/luci/admin/system/reboot?catalog=1&lang='+lang);
        await q('#view button.cbi-button-action').click();
        await modal.locator('p.spinning').waitFor();
        await p.waitForTimeout(280);await bounds();await shots('reboot');
        assert.deepEqual(errors,[]);
        console.log('PASS',name,'pending, command output, long stderr, keyboard, simulated reboot');
    }catch(e){
        await shots('failure').catch(()=>{});
        console.error(name,errors,pluginCalls,await p.evaluate(()=>document.querySelector('#modal_overlay > .modal')?.outerHTML.slice(0,500)));
        throw e;
    }finally{pending?.();await p.close()}
}
(async()=>{
    for(const engine of ['webkit','chromium']){
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try{
            await run(browser,engine,390,'zh','dark');
            await run(browser,engine,1280,'en','light');
            await run(browser,engine,320,'zh','light');
        }finally{await browser.close()}
    }
})().catch(e=>{console.error(e);process.exitCode=1});
