/* SPDX-License-Identifier: Apache-2.0
 * Use the unmodified LuCI statistics view from the local audit, with a
 * synthetic RRD backend. Never connect to the router or run rrdtool.
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..'), lab = 'http://127.0.0.1:8732';
const out = path.join(root,'.work/v0110/stats');
const url = '/cgi-bin/luci/admin/statistics/graphs';
const before = process.argv.includes('--before');
const read = f=>fs.readFileSync(path.join(root, f),'utf8');
const view = read('.work/audit/static/resources/view/statistics/graphs.js');
const catalog = read('.work/plugin-check/statistics.zh.json');
const markup = read('.work/lab/usr/share/ucode/luci/template/view.ut')
    .replace(/{%.*?%}/g,'').replace('{{ view }}','statistics/graphs').replace("{{ _('Loading view…') }}",'');
const data = `'use strict';'require baseclass';'require uci';'require poll';
    return baseclass.extend({
        opts: {host:'OpenWrt',timespan:'1day'},
        load(){
            uci.state.values.luci_statistics = {collectd_rrdtool:{RRATimespans:['1hour','1day','1week','3months','12h30m']}};
            window.testEvents = [];
            for(const method of ['add','remove']) {
                const native = poll[method].bind(poll);
                poll[method] = (f,i)=>{window.testEvents.push([method,i]);return native(f,i)};
            }
            return Promise.resolve();
        },
        hostInstances(){return ['OpenWrt','Studio','a'.repeat(63)]},
        pluginNames(){return ['cpu','memory']}, pluginInstances(){return ['0']},
        hasDefinition(){return true}, hasInstanceDetails(){return true},
        pluginTitle(plugin){return plugin==='cpu'?'CPU':_('Memory')},
        render(plugin,instance,overview,host,span) {
            window.testEvents.push(['draw',host,span]);
            return Promise.resolve([]);
        }
    });`;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright');
fs.mkdirSync(out,{recursive:true});

async function check(engine, browser, lang, colorScheme, phone) {
    const id = [before?'before':'after',engine,lang,colorScheme].join('-');
    const sizes = phone ? [393,320,360,430,768,850] : [1440,851,1024,1280];
    const height = phone ? 852 : 900;
    const p = await browser.newPage({viewport:{width:sizes[0],height},colorScheme,isMobile:phone,hasTouch:phone,
        deviceScaleFactor:phone?2:1,locale:lang==='zh'?'zh-CN':'en-US'});
    const errors = [];
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async r=>{
        const u = new URL(r.request().url());
        if(u.origin!==lab){errors.push('external '+u.origin);return r.abort()}
        if(u.pathname===url) {
            const response = await r.fetch();
            const source = await response.text();
            // The shared lab shell normally includes every page type. Restrict
            // this document to the same styles as admin/statistics/graphs.
            const body = source.replace(/^.*\/clair\/(network|tools|inspect|plugins|uplinks|leases|firewall-lists|live-values|readings)\.(?:css|js)\b.*$/gm,'')
                .replace(/<div id="view">[\s\S]*?<\/div>\s*<\/main>/,markup+'</main>')
                .replace('</head>',(lang==='zh' ? '<script>for(const [k,v] of Object.entries('+catalog+'))TR[sfh(k)]=v;</script>':'')+'</head>');
            return r.fulfill({response,body});
        }
        if(u.pathname==='/luci-static/resources/view/statistics/graphs.js')
            return r.fulfill({contentType:'application/javascript',body:view});
        if(u.pathname==='/luci-static/resources/statistics/rrdtool.js')
            return r.fulfill({contentType:'application/javascript',body:data});
        return r.continue();
    });
    try {
        await p.goto(lab+url+'?lang='+(lang==='zh'?'zh-cn':'en'));
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.waitForSelector('#view [data-plugin="cpu"]',{state:'attached'});
        const group=p.locator('#view p.controls');
        const buttons=group.locator('button'), choices=group.locator('select');
        assert.equal(await buttons.count(),3);
        assert.equal(await choices.count(),3);
        if(!before) {
            const actions=lang==='zh' ? ['显示主机','显示时间段','应用间隔'] :
                ['Display Host','Display timespan','Apply interval'];
            assert.deepEqual(await buttons.allTextContents(),actions);
            assert.deepEqual(await choices.evaluateAll(items=>items.map(el=>el.getAttribute('aria-label'))),actions);
            assert.deepEqual(await choices.nth(1).evaluate(s=>Array.from(s.options,o=>[o.value,o.label])),[
                ['1hour',lang==='zh'?'1 小时':'1 hour'],['1day',lang==='zh'?'1 天':'1 day'],
                ['1week',lang==='zh'?'1 周':'1 week'],['3months',lang==='zh'?'3 个月':'3 months'],['12h30m','12h30m']
            ]);
        }
        for(const width of sizes) {
            await p.setViewportSize({width,height});
            await p.waitForTimeout(130);
            const rows=await group.evaluate(el=>{
                function geometry(e) {
                    const r=e.getBoundingClientRect();
                    return [r.x,r.y,r.width,r.height,e.scrollWidth-e.clientWidth].map(Math.round);
                }
                return [...el.querySelectorAll('span.nowrap')].map(s=>[geometry(s.querySelector('select')),geometry(s.querySelector('button'))]);
            });
            if([320,393,851,1440].includes(width)){
                const rect=await group.boundingBox();
                await p.screenshot({path:path.join(out,id+'-'+width+'.png'),clip:{x:0,y:0,width,height:Math.ceil(rect.y+rect.height+98)},caret:'hide'});
            }
            if(before)continue;
            const label=id+' '+width+' '+JSON.stringify(rows);
            assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),label);
            assert.equal(rows.length,3);
            if(lang==='zh'||width>=393)assert(await buttons.evaluateAll(items=>items.every(el=>{
                const range=document.createRange();range.selectNodeContents(el);
                return range.getBoundingClientRect().height<1.7*parseFloat(getComputedStyle(el).fontSize);
            })),label+' wrapped button');
            for(const [select,btn] of rows){
                assert(Math.abs(select[1]-btn[1])<=1 && Math.abs(select[3]-btn[3])<=1,label);
                assert(select[0]+select[2]<=btn[0]+1 && btn[0]+btn[2]<=width,label);
                assert(select[3]>=(phone?44:34) && btn[4]<=1,label);
                assert(select[2]>=110 && btn[2]>=72,label);
            }
            for(let i=1;i<3;i++){
                const [prev,prevBtn]=rows[i-1], [now,btn]=rows[i];
                if(width===1440) {
                    assert(Math.abs(prev[1]-now[1])<=1&&now[0]>=prevBtn[0]+prevBtn[2]-1,label);
                } else if(width<=850||width===851) {
                    assert(prev[1]+prev[3]<=now[1]+1 && Math.abs(btn[0]-prevBtn[0])<=1,label);
                }
            }
        }
        await p.setViewportSize({width:sizes[0],height});
        await choices.nth(0).selectOption('Studio');
        await buttons.nth(0).click();
        await p.waitForFunction(()=>testEvents.some(e=>e.join()==='draw,Studio,1day'));
        await choices.nth(1).selectOption('1week');
        await buttons.nth(1).click();
        await p.waitForFunction(()=>testEvents.some(e=>e.join()==='draw,Studio,1week'));
        await choices.nth(2).selectOption('30');
        await buttons.nth(2).click();
        await p.waitForFunction(()=>testEvents.some(e=>e.join()==='add,30'));
        await choices.nth(2).selectOption('0');
        await buttons.nth(2).click();
        await p.waitForFunction(()=>testEvents.some(e=>e[0]==='remove'));
        await choices.nth(0).selectOption('a'.repeat(63));
        if(!before) {
            await p.waitForTimeout(240);
            const state=await p.evaluate(()=>({
                w:document.documentElement.clientWidth, full:document.documentElement.scrollWidth,
                spill:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1)
                    .slice(0,6).map(e=>[e.tagName,e.className,e.id,e.getBoundingClientRect().right]),
                fields:[...document.querySelectorAll('p.controls select')].map(e=>[e.clientWidth,e.scrollWidth])
            }));
            assert(state.full<=state.w+1,JSON.stringify(state));
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',id,sizes.join(','));
    } catch(e) {
        console.error(id,errors,(await p.locator('#view').innerText()).slice(0,270));
        throw e;
    } finally { await p.close(); }
}
(async()=>{
    for(const engine of (before?['webkit']:['webkit','chromium'])) {
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            for(const lang of (before?['zh']:['zh','en']))
                for(const scheme of (before?['dark']:['dark','light']))
                    for(const phone of [true,false])await check(engine,browser,lang,scheme,phone);
        } finally {await browser.close()}
    }
})().catch(e=>{console.error(e);process.exitCode=1});
