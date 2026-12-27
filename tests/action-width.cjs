// SPDX-License-Identifier: Apache-2.0
// Local LuCI only. A synthetic response replaces every rc.init request
// inside Playwright, so no service action reaches even the fixture server.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
const lab='http://127.0.0.1:8732', plugins='http://127.0.0.1:8743';
const out=path.join(root,'.work/v0115/tabs');
fs.mkdirSync(out,{recursive:true});

async function test(browser,engine,lang) {
    // These translations can coexist when multiple LuCI plugin catalogs
    // override the two base keys. Keep the original button and handler.
    const [on,off]=lang==='en'?['Enabled','Disabled']:['开启','已关闭'];
    const key=engine+'-'+lang, problems=[], results=[];
    const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:lang,
        reducedMotion:'reduce',serviceWorkers:'block'});
    let gate;
    await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(![lab,plugins].includes(url.origin)){
            problems.push(url.origin);
            return route.abort();
        }
        if(url.pathname.endsWith('/admin/system/startup')&&lang!=='en'){
            const response=await route.fetch();
            const labels="<script>TR[sfh('Enabled')]='开启';TR[sfh('Disabled')]='已关闭'</script>";
            return route.fulfill({response,body:(await response.text()).replace('</head>',labels+'</head>')});
        }
        if(req.method()==='POST'&&url.pathname==='/ubus/'){
            const data=req.postDataJSON(), calls=[].concat(data);
            if(calls.some(x=>x.params?.[1]==='rc'&&x.params[2]==='init')){
                if(!gate||!calls.every(x=>x.params?.[1]==='rc'&&x.params[2]==='init'&&
                    ['enable','disable'].includes(x.params[3]?.action))){
                    problems.push('unexpected action');
                    return route.abort();
                }
                await gate;
                const replies=calls.map(x=>({jsonrpc:'2.0',id:x.id,result:[0,0]}));
                return route.fulfill({json:Array.isArray(data)?replies:replies[0]});
            }
        }
        return route.continue();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>problems.push(e.message));
    const tick=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    async function load(base,route) {
        await p.goto(base+'/cgi-bin/luci/admin/'+route+'?lang='+lang);
        await p.waitForSelector('.cl-menu-ready');
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.waitForSelector('#view > .spinning',{state:'detached'});
        await p.evaluate(()=>L.Poll.stop());
        await tick();
    }
    async function geometry(buttons) {
        await tick();
        return buttons.evaluateAll(nodes=>nodes.map(el=>{
            const r=el.getBoundingClientRect(),s=getComputedStyle(el);
            if(r.width<1 || r.right>innerWidth+1 || r.left< -1 || el.scrollWidth>el.clientWidth+1 ||
                document.documentElement.scrollWidth>innerWidth+1)throw Error('Overflow '+el.outerHTML);
            return [r.x,r.y+scrollY,r.width,r.height,s.borderTopLeftRadius];
        }));
    }
    async function inPlace(link,a,b) {
        const label=await p.evaluate(name=>_(name),a);
        await link.evaluate((el,name)=>el.firstChild.data=_(name),a);
        const before=await geometry(link);
        await link.evaluate((el,name)=>el.firstChild.data=_(name),b);
        assert.notEqual(await link.textContent(),label);
        assert.deepEqual(await geometry(link),before,key+' '+a);
    }
    try {
        await load(lab,'system/startup');
        const row=p.locator('#view [data-tab=init] table tr:has(button)').first();
        const buttons=row.locator('button'), state=buttons.first();
        await state.waitFor();
        for(const width of [1440,1024,393,320]){
            await p.setViewportSize({width,height:900});
            await p.waitForTimeout(100);
            const current=await state.textContent(), next=current===on?off:on;
            assert([on,off].includes(current));
            const before=await geometry(buttons);
            assert.equal(before.length,5);
            assert(before.every(b=>b[4]==='14px'),key+' corner radius');
            if(width<500)assert(before.every(b=>b[3]>=44));
            const other=row.locator('button').last();
            await other.evaluate(el=>el.classList.add('spinning'));
            assert.deepEqual(await geometry(buttons),before,key+' neighbouring spinner');
            await other.evaluate(el=>el.classList.remove('spinning'));
            let release;
            gate=new Promise(done=>{release=done;});
            try {
                await state.click();
                await row.locator('button.spinning:disabled').waitFor();
                assert.deepEqual(await geometry(buttons),before,key+' busy '+width);
            } finally {release();}
            await row.getByRole('button',{name:next,exact:true}).waitFor();
            assert.deepEqual(await geometry(buttons),before,key+' final '+width);
            results.push({width,button:before[0],current,next});
        }
        gate=null;
        await load(plugins,'status/realtime/connections');
        await inPlace(p.locator('button.toggle-lookups'),'Enable DNS lookups','Disable DNS lookups');
        await load(lab,'network/wireless');
        // The lab has no radios. Reproduce the text-only control from the
        // stock wireless view, with no action attached to the example.
        await p.evaluate(()=>{
            const button=E('button',{class:'cbi-button cbi-button-neutral enable-disable',type:'button'},_('Enable'));
            document.getElementById('view').replaceChildren(button);
        });
        await inPlace(p.locator('button.enable-disable'),'Enable','Disable');
        assert.deepEqual(problems,[]);
        console.log('PASS',key,'startup, pending, replacement, DNS and wireless labels',results.map(x=>x.button[2]));
    } finally {
        fs.writeFileSync(path.join(out,'action-width-'+key+'.json'),JSON.stringify(results));
        await ctx.close();
    }
}
(async()=>{
    const names=process.argv.slice(2).filter(s=>['webkit','chromium'].includes(s));
    for(const engine of names.length?names:['webkit','chromium']){
        const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {for(const lang of ['zh-CN','en'])await test(b,engine,lang);}
        finally{await b.close();}
    }
})().catch(e=>{console.error(e);process.exitCode=1});
