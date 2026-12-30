// SPDX-License-Identifier: Apache-2.0
// Real Clair resources and a synthetic LuCI instance on loopback. A sticky
// rectangle alone is insufficient: a solid block can still replace its paint.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'), out=path.join(root,'.work/v0116/scroll');
process.env.PLAYWRIGHT_BROWSERS_PATH ||=path.join(root,'.work/browsers');
const pw=require('playwright'),sharp=require('sharp'),lab='http://127.0.0.1:8743';
const args=process.argv.slice(2),capture=args.includes('--capture');
if(capture)fs.mkdirSync(out,{recursive:true});
const phone={width:393,height:756};

async function check(browser,engine,mode) {
    const ctx=await browser.newContext({viewport:phone,screen:{width:393,height:852},deviceScaleFactor:3,
        locale:'zh-CN',isMobile:true,hasTouch:true,colorScheme:mode,serviceWorkers:'block'});
    const p=await ctx.newPage(),errors=[],tag=engine+'-'+mode;
    p.setDefaultTimeout(7500);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),new URL(r.url()).pathname]);});
    await ctx.route('**/*',r=>{
        if(new URL(r.request().url()).origin===lab)return r.continue();
        errors.push('blocked external request');return r.abort();
    });
    async function load(route,selector) {
        await p.goto(lab+'/cgi-bin/luci/admin/'+route);
        await p.waitForSelector('.cl-menu-ready');
        await p.waitForSelector(selector);
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.waitForTimeout(360);
    }
    const go=async y=>{
        await p.evaluate(y=>scrollTo({top:y,behavior:'instant'}),y);
        await p.waitForTimeout(90);
    };
    let peak=0;
    async function paint(name,reference) {
        const {y,width,height,bar,top,position}=await p.evaluate(()=>{
            const el=document.querySelector('#cl-bar'),r=el.getBoundingClientRect();
            return {y:scrollY,width:innerWidth,height:innerHeight,bar:r.bottom,top:r.top,
                position:getComputedStyle(el).position};
        });
        assert.equal(position,'sticky',name);
        assert(Math.abs(top)<1 && bar>40 && bar<height/3,name+' header displaced');
        const bytes=await p.screenshot({scale:'css',caret:'hide',animations:'disabled',
            path:capture?path.join(out,tag+'-'+name+'.png'):undefined});
        const pixels=await sharp(bytes).removeAlpha().raw().toBuffer();
        // Stay in the gutters so the clock, buttons, data and shadows are
        // excluded. Sample the toolbar and the wallpaper below it separately.
        const sample=[];
        for(const row of [8,23,Math.floor(bar)-12,Math.ceil(bar)+22,Math.ceil(bar)+64]){
            for(const x of [3,8,width-10]){
                const i=3*(row*width+x);
                sample.push(...pixels.subarray(i,i+3));
            }
        }
        if(reference){
            const delta=Math.max(...sample.map((v,i)=>Math.abs(v-reference[i])));
            peak=Math.max(peak,delta);
            assert(delta<=3,tag+' '+name+' changed the backdrop by '+delta+' at scrollY='+y);
        } else {
            const header=sample.slice(0,27);
            assert(Math.max(...header)-Math.min(...header)>6,tag+' '+name+' blank header');
        }
        return sample;
    }
    async function opaque() {
        const result=await p.evaluate(()=>[
            getComputedStyle(document.body,'::before').display,
            getComputedStyle(document.querySelector('#cl-bar')).backgroundImage
        ]);
        assert.deepEqual(result,['none','none'],tag+' opaque appearance');
    }
    try {
        await load('status/overview?field=1','#status_leases tr[data-cl-lease]');
        // Every reading pane needs a translucent fill over the same fixed
        // wallpaper, including those below the first screen.
        const panes = ['.cl-rate-body','.cl-device-table','.cl-ram','.cl-volumes','.cl-port-list','.cl-up-group'];
        await p.waitForFunction(selectors=>selectors.every(s=>document.querySelector(s)),panes);
        const surfaces=()=>p.evaluate(selectors=>selectors.map(s=>{
            const css=getComputedStyle(document.querySelector(s));
            return [css.backgroundColor,css.backdropFilter||css.webkitBackdropFilter];
        }),panes);
        for(const [color,filter] of await surfaces()){
            assert.match(color,/^rgba\(.+, 0\.\d+\)$/,tag+' '+color);
            assert.match(filter,/blur\(/,tag+' '+filter);
        }
        await p.emulateMedia({contrast:'more'});
        if(await p.evaluate(()=>matchMedia('(prefers-contrast:more)').matches)){
            for(const [color,filter] of await surfaces()){
                assert.match(color,/^rgb\(/,tag+' '+color);
                assert.equal(filter,'none');
            }
        }
        await p.emulateMedia({contrast:'no-preference'});
        const original=await paint('top');
        for(const y of [2,3,48,190,460]) {
            await go(y);
            assert(Math.abs(await p.evaluate(()=>scrollY)-y)<1,'overview did not scroll');
            await paint('scroll-'+y,original);
        }
        // Keep the same viewport width while the visible browser area grows
        // and shrinks. The layout must stay anchored at both limits.
        for(const height of [834,704,phone.height]){
            await p.setViewportSize({width:phone.width,height});
            await p.waitForTimeout(130);
            await paint('height-'+height,original);
        }
        const toggle=p.locator('[data-cl-section="memory"] .cbi-title [data-clickable]').first();
        await toggle.evaluate(el=>scrollTo(0,el.getBoundingClientRect().top+scrollY-150));
        await p.waitForTimeout(150);
        const offset=await p.evaluate(()=>scrollY);
        for(const expanded of ['false','true']){
            await toggle.tap();
            await p.waitForTimeout(370);
            assert.equal(await toggle.getAttribute('aria-expanded'),expanded);
            assert(Math.abs(await p.evaluate(()=>scrollY)-offset)<=1,'fold changed scroll position');
            await paint('memory-'+expanded,original);
        }
        await go(0);
        await paint('return',original);
        if(engine==='chromium'){
            // Drive a native touch drag and sample with the finger still down.
            const cdp=await ctx.newCDPSession(p);
            const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',
                {type,touchPoints:y?[{x:185,y,id:0}]:[]});
            await touch('touchStart',600);
            for(let y=580;y>=400;y-=20)await touch('touchMove',y);
            await p.waitForTimeout(180);
            assert(await p.evaluate(()=>scrollY>100),'touch drag did not scroll');
            await paint('drag',original);
            await touch('touchEnd');
            await cdp.detach();
        }
        for(const [width,height] of [[320,640],[430,932]]){
            await p.setViewportSize({width,height});
            await go(0);
            const top=await paint(width+'-top');
            await go(170);
            await paint(width+'-scroll',top);
        }
        // Low landscape viewports already let the toolbar scroll away.
        await p.setViewportSize({width:844,height:390});
        await go(150);
        assert(await p.locator('#cl-bar').evaluate(el=>el.getBoundingClientRect().bottom<0),
            tag+' landscape toolbar obscures content');
        await p.setViewportSize(phone);
        await load('system/startup','#view [data-tab=init] table .btn');
        const start=await paint('startup');
        await go(180);
        assert(await p.evaluate(()=>scrollY>100));
        await paint('startup-scroll',start);
        await p.emulateMedia({contrast:'more'});
        await opaque();
        await p.emulateMedia({contrast:'no-preference'});
        if(engine==='chromium'){
            const cdp=await ctx.newCDPSession(p);
            await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
            await opaque();
            await cdp.send('Emulation.setEmulatedMedia',{features:[]});
            await cdp.detach();
        }
        await load('system/reboot','#view .cbi-button.important');
        assert(await p.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),'short page gained a scrollbar');
        await paint('short',original);
        await p.locator('#cl-toggle').tap();
        await p.waitForSelector('body.cl-drawer');
        await p.locator('#cl-close').tap();
        await p.waitForSelector('#cl-side',{state:'hidden'});
        await paint('drawer-closed',original);
        assert.deepEqual(errors,[]);
        console.log('PASS',tag,'sticky header, toolbar resize, fold, long and short pages, contrast, max RGB delta',peak);
    } finally {await ctx.close();}
}
(async()=>{
    const names=args.filter(s=>['webkit','chromium'].includes(s));
    for(const engine of names.length?names:['webkit','chromium']){
        const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try{for(const mode of ['light','dark'])await check(b,engine,mode);}
        finally{await b.close();}
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
