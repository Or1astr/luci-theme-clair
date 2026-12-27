// SPDX-License-Identifier: Apache-2.0
// Exercise the stock Argon form with synthetic, read-only loopback responses.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'.work/v0115/argon');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),origin='http://127.0.0.1:8743',before=process.argv.includes('--before');
const settings={online_wallpaper:'none',mode:'normal',primary:'#4073cb',transparency:'0.6',
    blur:'8',dark_primary:'#493368',transparency_dark:'0.3',blur_dark:'12'};
const files=['highland-clouds.webp','海边日出 · II.png','mist-on-the-shore-at-low-tide-2026-12-27-live-background.webm']
    .map((name,i)=>({name,type:'file',mtime:1790544000-i*180355,size:[567812,1596524,39512950][i]}));

async function fixture(page,errors,empty) {
    await page.addInitScript(()=>{
        const watch=new MutationObserver(()=>{
            const form=document.getElementById('cbi-argon');
            if (!form?.querySelector('[data-name="primary"] input')) return;
            window.nativeArgon=[...form.querySelectorAll('input,select,button')].map(el=>[el,el.disabled]);
            watch.disconnect();
        });
        watch.observe(document,{childList:true,subtree:true});
    });
    await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==origin){errors.push('nonlocal');return route.abort();}
        if(before && /^\/luci-static\/clair\/[\w-]+\.(?:css|js|svg)$/.test(url.pathname))
            return route.fulfill({path:path.join(out,'../base/htdocs',url.pathname)});
        if(req.method()==='GET')return route.continue();
        if(!url.pathname.startsWith('/ubus')){errors.push('unexpected POST');return route.abort();}
        const batch=[].concat(req.postDataJSON());
        if(batch.some(q=>['set','delete','apply','commit','rename','remove','write'].includes(q.params?.[2]))) {
            errors.push('unexpected write');return route.abort();
        }
        const response=await route.fetch({maxRedirects:0});
        const json=await response.json();
        for (const {id,params} of batch) {
            const [,obj,method,args]=params || [];
            const target=[].concat(json).find(r=>r.id===id);
            const key=obj+'.'+method;
            if(key==='uci.get'&&args.config==='argon')
                target.result=[0,{values:{global:{'.index':0,'.anonymous':false,'.name':'global','.type':'global',...settings}}}];
            if(key==='luci.argon.avail')target.result=[0,{avail:382380}];
            if(key==='file.list'&&args.path?.includes('/argon/background'))
                target.result=[0,{entries:empty?[]:files}];
        }
        return route.fulfill({response,json});
    });
}
async function check(p,width,empty,key) {
    const scope=p.locator('#cbi-argon'),q=sel=>scope.locator(sel);
    const control=name=>q('[data-name="'+name+'"] :is(input[type="text"],select)');
    const help=q('.cl-argon-help summary');
    const verify=async opened=>{
        assert.equal(await q('.cl-argon-form .cbi-value-description:visible').count(),opened?6:0);
        const result=await scope.evaluate(form=>{
            const all=selector=>[...form.querySelectorAll(selector)];
            const rect=el=>el.getBoundingClientRect();
            const bad=[];
            for (const el of [document.documentElement,form,...all(
                '.cl-panel-block,.cl-panel-option,.cbi-value-description,button,table,td,select,input[type=text]')]) {
                const r=rect(el);
                if(!r.width)continue;
                if (r.left<-.5 || r.right>innerWidth+.5 || el.scrollWidth>el.clientWidth+2 && !el.matches('select'))
                    bad.push([el.className,el.id,r.left,r.right,el.scrollWidth,el.clientWidth]);
            }
            for (const input of all('input[type=text],select:not(.cl-table-order)')) {
                const label=input.labels[0];
                if(!label || !rect(label).width || rect(label).right>rect(input).left+1)
                    bad.push('missing or overlapping label '+input.id);
                if (input.hasAttribute('aria-describedby') && !document.getElementById(input.getAttribute('aria-describedby')))
                    bad.push('missing hint '+input.id);
            }
            const save=form.querySelector('[data-name="_save"] button');
            const computed=getComputedStyle(save);
            const labels=all('.cl-argon-form .cl-panel-heading').map(el=>rect(el).top);
            const upload=rect(form.querySelector('.cl-argon-upload button'));
            const saved=rect(save);
            if (saved.height<44 || saved.height>46 || upload.height<38) bad.push('action size');
            const expected=computed.getPropertyValue('--cl-command-ink').trim();
            const probe=document.createElement('span');
            probe.style.color=expected;
            form.append(probe);
            if(!expected || getComputedStyle(probe).color!==computed.color ||
                !computed.backgroundImage.includes('gradient') || computed.boxShadow==='none')bad.push('save appearance');
            probe.remove();
            return {bad,labels,style:[computed.color,computed.backgroundColor,computed.borderTopLeftRadius,saved.height]};
        });
        assert.deepEqual(result.bad,[],JSON.stringify(result));
        assert.equal(result.labels.length,2);
        assert.equal(Math.abs(result.labels[0]-result.labels[1])<1,width>=768);
        return result.style;
    };
    for(const [name,value] of Object.entries(settings)) assert.equal(await control(name).inputValue(),value);
    assert.equal(await q('.cl-argon-form .cl-panel-block').count(),4);
    assert.equal(await q('.cl-argon-form [data-cl-swatch]').count(),2);
    assert.equal(await q('.cl-argon-upload code').textContent(),'/www/luci-static/argon/background/');
    assert.match(await q('.cl-argon-upload h3 > span').textContent(),/373\.42 MiB/);
    assert.equal(await p.getByRole('button',{name:'保存当前设置',exact:true}).count(),1);
    assert(!/Files will be uploaded|Wallpaper source/.test(await scope.innerText()));
    assert.deepEqual(await control('mode').evaluate(el=>[...el.options].map(o=>o.label)),['跟随系统','浅色','深色']);
    const style=await verify(false);
    await help.press('Enter');
    await verify(true);
    if(width===393)await p.screenshot({path:path.join(out,key+'-help.png'),animations:'disabled',fullPage:true});
    await help.press('Enter');
    await verify(false);
    const live=control('primary');
    const swatch=()=>live.evaluate(el=>getComputedStyle(el.parentElement,'::before').backgroundColor);
    assert.equal(await swatch(),'rgb(64, 115, 203)');
    await live.fill('#abc');
    assert.equal(await swatch(),'rgb(170, 187, 204)');
    await live.fill('#abcde');
    await live.press('Tab');
    assert.equal(await q('[data-name=primary] [data-cl-swatch]').count(),0);
    assert(await live.evaluate(el=>el.classList.contains('cbi-input-invalid')),'native color validation');
    await live.fill(settings.primary);
    await live.press('Tab');
    assert(!(await live.evaluate(el=>el.classList.contains('cbi-input-invalid'))));
    await control('mode').selectOption('dark');
    assert.equal(await control('mode').inputValue(),'dark');
    await control('mode').selectOption(settings.mode);
    if (empty) assert.equal(await q('#cbi-filelist tr.placeholder:visible').count(),1);
    else {
        const rows=q('#cbi-filelist tr:has(td)');
        assert.deepEqual(await rows.locator('td:first-child').allTextContents(),files.map(f=>f.name));
        const menu=q('#cbi-filelist .cl-table-order');
        if (await menu.count()) await menu.selectOption('0');
        else await q('#cbi-filelist th').first().click();
        await q('#cbi-filelist th[data-sort-direction]').waitFor({state:'attached'});
        for (const file of files) {
            const row=rows.filter({hasText:file.name});
            assert((await row.locator('button').getAttribute('aria-label'))?.includes(file.name));
        }
    }
    assert(await p.evaluate(()=>window.nativeArgon.every(([el,disabled])=>el.isConnected && el.disabled===disabled)),
        'native widgets or permissions changed');
    return style;
}
async function run(engine) {
    const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    try {
        for(const [width,theme,empty] of [[1440,'light'],[393,'dark'],[320,'light'],[768,'dark',true]]) {
            const key=[before?'before':'after',engine,width,theme].join('-');
            const p=await b.newPage({locale:'zh-CN',viewport:{width,height:width>768?1420:900},
                isMobile:width<670,hasTouch:width<850,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});
            const errors=[];
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
            p.setDefaultTimeout(7200);
            try {
                await fixture(p,errors,empty);
                await p.goto(origin+'/cgi-bin/luci/admin/system/argon-config');
                await p.waitForSelector('body.cl-menu-ready #cbi-argon [data-name=primary] input');
                assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                await p.waitForTimeout(200);
                await p.screenshot({path:path.join(out,key+'.png'),animations:'disabled',fullPage:true});
                fs.writeFileSync(path.join(out,key+'.html'),await p.locator('#view').innerHTML());
                const style=before?null:await check(p,width,empty,key);
                assert.deepEqual(errors,[]);
                console.log('PASS',key,style);
            } catch(e) {
                await p.screenshot({path:path.join(out,key+'-failed.png'),fullPage:true});
                console.error('FAIL',key,errors);
                throw e;
            } finally {await p.close();}
        }
    } finally {await b.close();}
}
Promise.all((before?['webkit']:['webkit','chromium']).map(run)).catch(e=>{console.error(e);process.exitCode=1;});
