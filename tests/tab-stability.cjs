// SPDX-License-Identifier: Apache-2.0
// Real LuCI tabs and synthetic records from tests/lab/repair.py. Sample
// rendered frames, never force a layout inside LuCI's tab-change handler.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
const lab = 'http://127.0.0.1:8743';
const out = path.join(root,'.work/v0115/tabs');
fs.mkdirSync(out,{recursive:true});

async function run(browser,engine,width,height) {
    const phone = width < 680;
    const label = engine+'-'+width, errors=[], traces={};
    const context = await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,
        locale:'zh-CN',colorScheme:phone?'dark':'light',serviceWorkers:'block'});
    await context.addInitScript(()=>{
        localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()}));
    });
    await context.route('**/*',route=>{
        const r=route.request(),url=new URL(r.url());
        if(url.origin!==lab || /"(?:do_login|do_logout|setup_firewall|set_settings|apply|commit)"/.test(r.postData()||'')) {
            errors.push('blocked '+url.pathname);
            return route.abort();
        }
        return route.continue();
    });
    const p=await context.newPage();
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    const bar=p.locator('#view .cbi-tabmenu').first();
    const tab=key=>bar.locator('li[data-tab="'+key+'"] > a');
    const jump=key=>p.locator('[data-cl-tail-tab="'+key+'"]');
    const selected=()=>bar.locator('.cbi-tab').getAttribute('data-tab');
    const top=()=>bar.evaluate(el=>el.getBoundingClientRect().top);
    async function load(route,selector) {
        await p.goto(lab+'/cgi-bin/luci/admin/'+route);
        await p.waitForSelector('.cl-menu-ready');
        await p.waitForSelector(selector);
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.evaluate(()=>L.Poll.stop());
        await p.waitForTimeout(350);
    }
    // Playwright's automatic scrollIntoView would conceal a real jump.
    async function press(link) {
        const [x,y]=await link.evaluate(el=>{
            const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Obscured '+el.textContent+' at '+[x,y]);
            return [x,y];
        });
        if(phone)await p.touchscreen.tap(x,y);
        else await p.mouse.click(x,y);
    }
    async function shortcut(key) {
        await p.evaluate(()=>scrollTo(0,0));
        await p.waitForTimeout(90);
        await press(jump(key));
        await p.waitForFunction(key=>{
            const el=document.querySelector('#view .cbi-tabmenu li[data-tab="'+key+'"] > a');
            const r=el.getBoundingClientRect(),max=document.documentElement.scrollHeight-innerHeight;
            return document.activeElement===el && el.parentElement.classList.contains('cbi-tab') &&
                r.bottom<innerHeight && (scrollY>=max-1 || r.top<=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)+6);
        },key);
        await p.waitForTimeout(380);
    }
    async function stable(name,key,keyboard=false) {
        const link=tab(key);
        if(keyboard)await link.evaluate(el=>el.focus({preventScroll:true}));
        await bar.evaluate(el=>{
            const start=performance.now();
            const read=()=>[Math.round(performance.now()-start),scrollY,el.getBoundingClientRect().top];
            // Keep recording through the actual click, even if the browser
            // is busy and the first frame arrives after the click.
            const track=window.tabTrace={points:[read()]};
            function sample(){
                if(window.tabTrace!==track)return;
                track.points.push(read());
                if(track.end && performance.now()>=track.end && track.points.length>=track.minimum)
                    track.done=true;
                else requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
        });
        if(keyboard)await p.keyboard.press('Enter');
        else await press(link);
        await p.evaluate(()=>{
            window.tabTrace.end=performance.now()+390;
            window.tabTrace.minimum=window.tabTrace.points.length+5;
        });
        await p.waitForFunction(()=>window.tabTrace.done);
        assert.equal(await selected(),key,label+' '+name+' selected');
        if(keyboard)assert(await link.evaluate(el=>document.activeElement===el),label+' lost keyboard focus');
        const track=traces[name]=await p.evaluate(()=>window.tabTrace.points);
        assert(track.length>=6,label+' '+name+' missing samples');
        const shift=Math.max(...track.map(s=>Math.abs(s[2]-track[0][2])),Math.abs(await top()-track[0][2]));
        console.log(label,name,'peak shift',shift.toFixed(2)+'px');
        assert(shift<=1.5,label+' '+name+' moved '+shift+'px');
    }
    async function release() {
        const initial=await p.evaluate(()=>scrollY);
        assert(initial>20,label+' fixture was not scrolled');
        await p.evaluate(()=>scrollBy(0,-20));
        await p.waitForTimeout(110);
        assert(Math.abs((await p.evaluate(()=>scrollY))-initial+20)<=1,label+' scroll was overridden');
        await p.evaluate(()=>scrollTo(0,0));
        await p.waitForTimeout(100);
        assert.equal(await bar.evaluate(el=>el.parentElement.style.minHeight),'',label+' stale height');
        assert.equal(await p.evaluate(()=>scrollY),0);
    }
    try {
        await load('services/tailscale','.cl-tail-peer');
        await shortcut('account');
        const accountHeight=await p.evaluate(()=>document.documentElement.scrollHeight);
        await stable('account-general','general');
        await stable('general-account','account');
        await release();
        await shortcut('general');
        await stable('shorter-account','account');
        await release();
        assert.equal(await p.evaluate(()=>document.documentElement.scrollHeight),accountHeight,label+' extra scroll range');
        await shortcut('account');
        await stable('return-general','general',true);
        await press(tab('account'));
        await press(tab('general'));
        await p.waitForTimeout(390);
        assert.equal(await selected(),'general');
        assert.equal(await bar.evaluate(el=>el.parentElement.style.minHeight),'',label+' rapid switch');
        await p.emulateMedia({reducedMotion:'reduce'});
        await shortcut('account');
        await stable('reduced-general','general');
        await release();

        // The button and first field can both fit in a taller viewport.
        // The page is still scrollable, but no jump is needed here.
        await p.setViewportSize({width,height:phone?1560:1200});
        await p.waitForTimeout(130);
        assert(await p.evaluate(()=>document.documentElement.scrollHeight>innerHeight));
        await press(jump('account'));
        await p.waitForTimeout(130);
        assert.equal(await selected(),'account');
        assert.equal(await p.evaluate(()=>scrollY),0,label+' already visible');
        await p.setViewportSize({width,height});

        // A second plugin uses the same LuCI form API. A long synthetic
        // status area above its actual tabs makes the clamp testable even
        // when the lab has very few records.
        await load('services/adguardhome','#cbi-adguardhome .cbi-tabmenu');
        await bar.evaluate(el=>{
            const status=document.createElement('div');
            status.style.height='100vh';
            el.parentElement.before(status);
            el.scrollIntoView({block:'start'});
        });
        await p.waitForTimeout(120);
        await stable('adguard-files','jail');
        await stable('adguard-general','general',true);
        await release();
        assert.deepEqual(errors,[]);
    } finally {
        fs.writeFileSync(path.join(out,label+'.json'),JSON.stringify(traces));
        await context.close();
    }
}
(async()=>{
    const engines=process.argv.slice(2).filter(x=>['chromium','webkit'].includes(x));
    for(const engine of engines.length?engines:['webkit','chromium']){
        const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try { for(const [w,h] of [[1440,900],[393,852]])await run(b,engine,w,h); }
        finally { await b.close(); }
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
