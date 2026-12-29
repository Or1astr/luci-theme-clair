/* SPDX-License-Identifier: Apache-2.0
 * Run against tests/lab/serve.py, or use --catalog with tests/lab/repair.py
 * to exercise the real Simplified Chinese base and firewall translations. */
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), before = process.argv.includes('--before');
const out = path.join(root, '.work/v0115/zones', before ? 'before' : 'after');
fs.mkdirSync(out, {recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root, '.work/browsers');
const catalog = process.argv.includes('--catalog');
const pw = require('playwright'), origin = 'http://127.0.0.1:'+(catalog?8743:8732);

function geometry(section) {
    const rect = el => {
        const {x,y,width,height} = el.getBoundingClientRect();
        return {x,y,width,height,cx:x+width/2,cy:y+height/2};
    };
    const one = (row,sel) => row.querySelector(sel);
    const rows = [...section.querySelectorAll('tr[data-sid]')].map(row => {
        const arrow = one(row,'.zone-forwards > span');
        const named = one(row,'.zone-dest > .zonebadge:not(.zonebadge-empty)');
        const fallback = one(row,'.zone-dest .zonebadge-empty');
        return {
            source:rect(one(row,'.zone-src .zonebadge')), arrow:rect(arrow),
            flipped:getComputedStyle(arrow).transform.startsWith('matrix(-1'),
            destination:named && rect(named), fallback:rect(fallback),
            text:one(fallback,'strong').dataset.clPolicy,
            selectors:[...row.querySelectorAll('select')].map(rect)
        };
    });
    const controls = document.querySelectorAll(
        '#view .cl-zone-defaults select, #view #cbi-firewall-zone :is(select,.zonebadge:not(.zonebadge-empty),.cbi-button-edit,.cbi-button-add)'
    );
    const radius = [...controls].map(el=>getComputedStyle(el).borderTopLeftRadius);
    const measure = document.createElement('canvas').getContext('2d');
    const clipped = [...section.querySelectorAll('tbody select')].filter(el=>{
        const style = getComputedStyle(el);
        measure.font = style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
        const available = el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
        return [...el.options].some(o=>measure.measureText(o.textContent).width>available+1);
    }).map(el=>[el.id,el.clientWidth]);
    const compact = getComputedStyle(section.querySelector('table')).display === 'block';
    const names = ['input','output','forward'];
    const defaults = names.map(k=>document.querySelector('.cl-zone-defaults [data-name='+k+'] > label').textContent.trim());
    const headers = section.querySelector('.cbi-section-table-titles');
    const captions = [...section.querySelectorAll('tr[data-sid]')].map(row=>{
        const cells = names.map(k=>one(row,'td[data-name='+k+']'));
        return {
            name:one(row,'.zone-src strong').textContent,
            headings:cells.map(td=>headers.cells[td.cellIndex].textContent.trim()),
            compact:cells.map(td=>td.dataset.title),
            labels:cells.map(td=>one(td,'select').getAttribute('aria-label'))
        };
    });
    const native = ['Input','Output','Forward'].map(key=>window._(key));
    const spill = [document.documentElement,...section.querySelectorAll('table,tbody tr,tbody td,.zone-forwards,.zone-dest,.zonebadge')]
        .filter(el=>el.getClientRects().length && el.scrollWidth>el.clientWidth+2)
        .map(el=>[el.tagName,el.dataset.name || el.className,el.scrollWidth,el.clientWidth]);
    return {rows,compact,radius,spill,clipped,defaults,captions,native};
}

function verify(data,lang,id) {
    const {rows,compact,radius,spill} = data;
    const near = (a,b,msg) => assert(Math.abs(a-b)<1.1,id+' '+msg+' '+a+' vs '+b);
    assert.deepEqual(spill,[],id+' overflow');
    assert.deepEqual(data.clipped,[],id+' clipped policy');
    assert.deepEqual([...new Set(radius)],['14px'],id+' controls');
    assert.equal(rows.length,2);
    if (catalog) assert.deepEqual(data.native,['输入','出站数据','转发'],id+' original translations');
    const expected = lang==='zh' ? ['入站','出站','转发'] : data.native;
    assert.deepEqual(data.defaults,expected,id+' default policies');
    for (const {name,headings,compact,labels} of data.captions) {
        assert.deepEqual(headings.slice(0,2),expected.slice(0,2),id+' directions');
        if (lang==='zh') assert.equal(headings[2],'区域内转发');
        assert.deepEqual(compact,headings,id+' compact labels');
        assert.deepEqual(labels,headings.map(s=>s+' · '+name),id+' accessible labels');
    }
    near(rows[0].arrow.cx,rows[1].arrow.cx,'arrow column');
    if(lang==='zh') {
        assert.equal(rows[0].text,'拒绝其他流量');
        assert.equal(rows[1].text,'拒绝');
        near(rows[0].fallback.x,rows[1].fallback.x,'fallback column');
    }
    for(const {source,arrow,flipped,destination,fallback,selectors} of rows) {
        assert.equal(flipped,lang==='ar');
        assert(arrow.width>0 && arrow.height>0,id+' missing arrow');
        near(source.cy,arrow.cy,'source and arrow');
        if(destination || lang!=='de') near(fallback.cy,arrow.cy,'fallback and arrow');
        if(destination) {
            near(source.height,destination.height,'badge height');
            near(source.width,destination.width,'badge width');
            near(destination.cy,arrow.cy,'destination and arrow');
            near(arrow.cx,(source.cx+destination.cx)/2,'arrow spacing');
        }
        assert.equal(selectors.length,3);
        for (const select of selectors) {
            assert(select.height>=44,id+' hit area');
            near(select.cy,selectors[0].cy,'policy controls');
            if(!compact) near(select.cy,source.cy,'row center');
        }
    }
}

async function sample(browser, engine, width, lang='zh', colorScheme='light') {
    const mobile = width < 700, id = (catalog?'catalog-':'')+[engine,width,lang,colorScheme].join('-');
    const height = catalog && mobile ? (width===320?680:852) : 900;
    const context = await browser.newContext({viewport:{width,height}, locale:lang==='zh'?'zh-CN':lang,
        colorScheme, isMobile:mobile, hasTouch:mobile, reducedMotion:'reduce', serviceWorkers:'block'});
    const errors = [];
    let extra = false;
    await context.route('**/*', async r => {
        const req = r.request(), url = new URL(req.url());
        if (url.origin !== origin) { errors.push('non-local request'); return r.abort(); }
        if (before && /^\/luci-static\/clair\/[\w-]+\.(?:css|js|svg)$/.test(url.pathname))
            return r.fulfill({path:path.join(root,'.work/v0115/base/htdocs',url.pathname)});
        if (!extra || req.method()!=='POST' || url.pathname!=='/ubus/') return r.continue();
        const calls = [req.postDataJSON()].flat().filter(c=>c.params?.[1]==='uci' &&
            c.params[2]==='get' && c.params[3]?.config==='firewall');
        if (!calls.length) return r.continue();
        const response = await r.fetch({maxRedirects:0}), json = await response.json();
        for (const reply of [json].flat()) {
            if (!calls.some(c=>c.id===reply.id)) continue;
            const values = reply.result[1].values;
            const name = 'guest_network_0123456789';
            values.cfg004 = {...values.cfg002,'.name':'cfg004','.index':4,name,network:[]};
            values.cfg005 = {...values.cfg003,'.name':'cfg005','.index':5,dest:name};
        }
        return r.fulfill({response,json});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    const zones = page.locator('#view #cbi-firewall-zone');
    const editor = page.locator('#modal_overlay .cl-zone-editor');
    const shot = async (name,fullPage=false) => {
        await page.mouse.move(0,0);
        await page.screenshot({path:path.join(out,id+'-'+name+'.png'),animations:'disabled',fullPage});
    };
    try {
        await page.goto(origin+'/cgi-bin/luci/admin/network/firewall/zones?lang='+lang+(lang==='zh'?'':'&catalog=1'));
        await page.locator('.cl-menu-ready').waitFor();
        await zones.locator('.cl-zone-title').waitFor();
        assert.equal(await page.evaluate(() => window.L?.env.sessionid),'offline');
        await shot('zones',true);
        const bounds = await zones.evaluate(geometry);
        fs.writeFileSync(path.join(out,id+'.json'),JSON.stringify(bounds,null,2));
        if(!before) verify(bounds,lang,id);
        const input = zones.locator('tbody [data-name=input] select').first();
        await input.selectOption('DROP');
        assert.equal(await input.inputValue(),'DROP');
        await input.selectOption('ACCEPT');
        const sort = zones.locator('.cl-zone-sort summary');
        if(await sort.isVisible()) {
            await sort.click();
            assert.equal(await zones.locator('th[data-sortable-row]:visible').count(),5);
            await sort.click();
        }
        await zones.locator('.cbi-button-edit').first().click();
        await editor.locator('.cl-zone-explain').first().waitFor();
        await shot('editor');
        if(!before) {
            const details = await editor.evaluate(map => {
                const dlg = map.parentNode;
                const title = dlg.querySelector('h4').getBoundingClientRect();
                const buttons = [...dlg.querySelectorAll('.button-row > button')].map(b=>b.getBoundingClientRect());
                const arrows = ['out','in'].map(name=>getComputedStyle(
                    map.querySelector('[data-name='+name+'] > label'),'::before').transform.startsWith('matrix(-1'));
                const radii = [...map.querySelectorAll(
                    '[data-tab-active=true] :is(select,.cbi-dropdown,.zonebadge)'
                )].filter(el=>el.getClientRects().length).map(el=>getComputedStyle(el).borderTopLeftRadius);
                const spill = [dlg,map].some(el=>el.scrollWidth>el.clientWidth+2);
                const captions = ['input','output','forward'].map(k=>map.querySelector('[data-name='+k+'] > label').textContent.trim());
                return {arrows,radii,spill,captions,overlap:buttons.some(b=>b.left<title.right && b.right>title.left)};
            });
            assert.deepEqual(details.captions,bounds.captions[0].headings,id+' editor labels');
            assert.deepEqual(details.arrows,[lang==='ar',lang!=='ar'],id+' direction');
            assert.deepEqual([...new Set(details.radii)],['14px'],id+' editor');
            assert(!details.overlap,id+' title overlaps action');
            assert(!details.spill,id+' editor overflow');
        }
        await editor.locator('[data-name=in] .cbi-dropdown').first().scrollIntoViewIfNeeded();
        if (mobile) await shot('forwarding');
        const forward = editor.locator('[data-name=out] .cbi-dropdown').first();
        await forward.click();
        await forward.locator('ul.dropdown [data-value=wan]').first().waitFor();
        await page.locator('#modal_overlay h4').click();
        await page.locator('#modal_overlay .button-row > button').first().click();
        await editor.waitFor({state:'hidden'});
        if(!before && lang==='zh' && (width===390 || width===1440)) {
            extra = true;
            await page.goto(origin+'/cgi-bin/luci/admin/network/firewall?lang=zh&readonly=1');
            await zones.locator('.zone-src').nth(2).waitFor();
            assert.equal(await zones.locator('tbody select:enabled').count(),0);
            assert.equal(await zones.locator('.zone-dest').first().locator('.zonebadge').count(),3);
            await shot('multiple',true);
            const many = await zones.evaluate(geometry);
            assert.deepEqual(many.spill,[],id+' long names');
            const first = many.rows[0];
            assert(Math.abs(first.arrow.cy-first.destination.cy)<1,id+' multi-zone direction');
            await zones.locator('.cbi-button-edit').last().click();
            await editor.locator('[data-name=name] input').first().waitFor();
            assert.equal(await editor.locator('[data-tab-active=true] select:enabled').count(),0);
            assert(await editor.evaluate(map=>map.scrollWidth<=map.clientWidth+2),id+' readonly editor');
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',id);
    } finally { await context.close(); }
}

(async () => {
    for (const engine of ['webkit','chromium']) {
        const browser = await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            for (const cases of catalog ? [
                [[1440],[1440,'zh','dark']], [[393,'zh','dark'],[320]]
            ] : [
                [[1440],[390],[320,'en','dark']], [[1152],[844,'de'],[390,'ar','dark']],
                [[320],[1240],[360,'de','dark']], [[620,'de'],[1440,'en'],[1280,'zh','dark']],
                [[1240,'en'],[1280,'de'],[375,'zh','dark']]
            ])
                await Promise.all(cases.map(args => sample(browser,engine,...args)));
        } finally { await browser.close(); }
    }
})().catch(e => { console.error(e); process.exitCode=1; });
