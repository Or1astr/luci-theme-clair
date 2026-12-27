// Regression checks for Clair's presentation of native checkbox inputs.
// Uses only the synthetic loopback lab and fresh, temporary browser contexts.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, '.work/switches');
fs.mkdirSync(dir, {recursive:true});
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root,'.work/browsers');
const playwright = require('playwright');
const lab = 'http://127.0.0.1:8732';
const main = '[data-name="clock_timestyle"] input[type=checkbox]';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run(engine) {
    const browser = await playwright[engine].launch({headless:true, ...(engine === 'chromium' ? {channel:'chrome'} : {})});
    let ctx, page, input;
    const errors = [];
    const shot = async name => page.screenshot({path:path.join(dir,engine+'-'+name+'.png'),animations:'disabled'});
    const fixture = async (name, selector, touch = false, dark = false) => {
        if (ctx) await ctx.close();
        ctx = await browser.newContext({
            viewport: touch ? {width:390,height:760} : {width:1180,height:850},
            locale:'zh-CN', isMobile:touch, hasTouch:touch, colorScheme:dark?'dark':'light'
        });
        await ctx.route('**/*',route => {
            if (new URL(route.request().url()).origin !== lab) {
                errors.push('Unexpected origin');
                return route.abort();
            }
            return route.continue();
        });
        page = await ctx.newPage();
        page.setDefaultTimeout(6500);
        page.on('pageerror', err => errors.push(err.message));
        page.on('response', r => { if (r.status()>=400) errors.push(r.status()+' '+r.url().split('?')[0]); });
        await page.goto(lab+'/cgi-bin/luci/admin/'+name);
        await page.waitForSelector('body.cl-menu-ready');
        input = page.locator(selector).first();
        await input.waitFor();
        assert.equal(await page.evaluate(() => L.env.sessionid), 'offline');
        await input.scrollIntoViewIfNeeded();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name+' overflow');
    };
    const inspect = async (el, widths) => {
        const info = await el.evaluate(e => {
            const base = getComputedStyle(e), rail = getComputedStyle(e,'::before'), knob = getComputedStyle(e,'::after');
            return {widths:[base.width,base.height,rail.width,rail.height,knob.width,knob.height].map(parseFloat),
                    native:base.appearance, track:rail.backgroundColor, knob:knob.backgroundImage,
                    base:base.backgroundColor, transform:knob.transform, motion:knob.transitionDuration};
        });
        assert.equal(info.native,'none');
        assert.deepEqual(info.widths,widths);
        assert.equal(info.base,'rgba(0, 0, 0, 0)');
        assert.notEqual(info.knob, 'none');
        return info;
    };
    const track = async el => el.evaluate(e => {
        window.swEvents = [];
        for (const type of ['click','input','change']) e.addEventListener(type, () => window.swEvents.push(type));
    });
    const verify = async (el, expected, events = 1) => {
        await sleep(70);
        const state = await el.evaluate(e => ({checked:e.checked, mixed:e.indeterminate, events:window.swEvents.splice(0),
            style:e.style.getPropertyValue('--cl-sw-drag'), sliding:e.hasAttribute('data-cl-sliding')}));
        assert.deepEqual(state,{checked:expected,mixed:false,events:events ? ['click','input','change'] : [], style:'',sliding:false});
    };
    const drag = async (el, from, to, vertical = 0) => {
        await el.scrollIntoViewIfNeeded();
        const b = await el.boundingBox();
        await page.mouse.move(b.x+b.width*from,b.y+b.height/2);
        await page.mouse.down();
        await page.mouse.move(b.x+b.width*to,b.y+b.height/2+vertical,{steps:9});
        await page.mouse.up();
    };
    const nativeTouch = async (el, from, to, vertical = 0) => {
        const b = await el.boundingBox();
        const cdp = await ctx.newCDPSession(page);
        const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent',{
            type,touchPoints: type==='touchEnd'?[]:[{x:Math.round(x),y:Math.round(y),id:1}]
        });
        const y = b.y+b.height/2;
        await send('touchStart', b.x+b.width*from, y);
        for (let i=1;i<=7;i++) {
            await send('touchMove', b.x+b.width*(from+(to-from)*i/7), y+vertical*i/7);
            await sleep(12);
        }
        await send('touchEnd');
        await cdp.detach();
    };
    const syntheticTouch = async (el, dx, dy, cancel=false) => el.evaluate((e, [dx,dy,cancel])=>{
        const b=e.getBoundingClientRect();
        const emit=(type,x,y)=>e.dispatchEvent(new PointerEvent(type,{
            bubbles:true, isPrimary:true, pointerType:'touch', pointerId:777,button:0,
            clientX:b.x+b.width/2+x,clientY:b.y+b.height/2+y
        }));
        emit('pointerdown',0,0);
        emit('pointermove',dx,dy);
        emit(cancel?'pointercancel':'pointerup',dx,dy);
    },[dx,dy,cancel]);
    const normal = [50,40,50,22,28,18], mobile = [54,44,54,24,31,20], compact = [44,44,44,20,25,16];
    try {
        await fixture('system/system',main);
        const off=await inspect(input,normal);
        await track(input);
        await input.click();
        await verify(input,true);
        await sleep(250);
        const on=await inspect(input,normal);
        assert.notEqual(off.track,on.track);
        assert.notEqual(off.transform,on.transform);
        await shot('settings');
        await input.focus();
        await page.keyboard.press('Space');
        await verify(input,false);
        await page.locator('[data-name="clock_timestyle"] .cbi-value-title').click();
        await verify(input,true);
        await drag(input,.78,.2);
        await verify(input,false);
        await drag(input,.15,.85);
        await verify(input,true);
        await drag(input,.55,.9);
        await verify(input,true,0);
        await drag(input,.6,.6,-15);
        await verify(input,true,0);
        await input.evaluate(e=>e.dir='rtl');
        await drag(input,.15,.8);
        await verify(input,false);
        await input.evaluate(e=>{e.dir='ltr';e.indeterminate=true;});
        await sleep(260);
        await shot('mixed');
        await drag(input,.48,.1);
        await verify(input,false);
        await input.evaluate(e=>{e.indeterminate=true;});
        await drag(input,.48,.9);
        await verify(input,true);
        for(const attr of ['readonly','aria-disabled','aria-readonly','disabled']){
            await input.evaluate((e,a)=>{e.setAttribute(a,'true');e.click();},attr);
            await verify(input,true,0);
            await input.evaluate((e,a)=>e.removeAttribute(a),attr);
        }
        await page.emulateMedia({reducedMotion:'reduce'});
        assert.equal((await inspect(input,normal)).motion,'0s');
        await page.locator('[data-tab="timesync"] a').first().click();
        await shot('ntp');
        assert(await page.locator('[data-tab="timesync"] .cbi-checkbox input').first().isChecked());
        await fixture('system/system',main,true,true);
        await inspect(input,mobile);
        await track(input);
        await input.tap();
        await verify(input,true);
        await shot('phone');
        await syntheticTouch(input,-23,2,true);
        await verify(input,true,0);
        await syntheticTouch(input,3,-65);
        await verify(input,true,0);
        if (engine==='chromium') {
            await nativeTouch(input,.8,.1);
            await verify(input,false);
            await nativeTouch(input,.1,.9);
            await verify(input,true);
            const before = await page.evaluate(()=>scrollY);
            await nativeTouch(input,.52,.5,before>32 ? 64 : -64);
            await verify(input,true,0);
            assert.notEqual(before,await page.evaluate(()=>scrollY),'Vertical touch should scroll');
        } else {
            await syntheticTouch(input,-25,0);
            await verify(input,false);
            await syntheticTouch(input,25,0);
            await verify(input,true);
        }
        await fixture('status/logs','#logTextFilter',true);
        if (await page.locator('#cl-inspect-filter').count()) await page.locator('#cl-inspect-filter').click();
        input=page.locator('#invertLogFacilitySearch');
        await inspect(input,compact);
        await shot('logs');
        await fixture('status/betterdpi/traffic','.ns-switch');
        await inspect(input,normal);
        await shot('traffic');
        await fixture('status/betterdpi/anti-pcdn','.ap-root input[type=checkbox]',true);
        await inspect(input,mobile);
        await shot('anti');
        await fixture('network/network','#cbi-network-lan button.cbi-button-edit');
        await input.click();
        input = page.locator('#modal_overlay [data-tab-active=true] .cbi-checkbox input:visible').first();
        await input.waitFor();
        await inspect(input,normal);
        await shot('editor');
        await fixture('network/firewall','#cbi-firewall input[type=checkbox]',true,true);
        await inspect(input,mobile);
        await shot('firewall');
        await page.evaluate(() => {
            const f=document.createElement('div');
            f.id='sw-extra';
            f.innerHTML='<label><input type="checkbox" id="plain">原生选项</label><input type="radio"><table><tbody><tr><td><input id="cell" type="checkbox"></td></tr></tbody></table>';
            document.getElementById('maincontent').prepend(f);
        });
        await inspect(page.locator('#cell'),compact);
        await inspect(page.locator('#plain'),mobile);
        assert.notEqual(await page.locator('#sw-extra input[type=radio]').evaluate(e=>getComputedStyle(e).appearance),'none');
        await page.locator('#sw-extra label').tap();
        assert(await page.locator('#plain').isChecked());
        assert.deepEqual(errors,[]);
        console.log('PASS '+engine+': settings, label, gestures, keyboard, mixed, locks, RTL, motion, phone, logs, plugins, sheet, firewall, dynamic controls');
    } catch(error) {
        if (page) await shot('failure').catch(()=>{});
        console.error('FAIL '+engine,error,errors);
        process.exitCode = 1;
    } finally {
        if (ctx) await ctx.close();
        await browser.close();
    }
}
(async()=>{for(const engine of ['chromium','webkit']) await run(engine);})().catch(error=>{console.error(error);process.exitCode=1;});
