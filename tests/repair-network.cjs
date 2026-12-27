// Isolated checks for NW01–03, RT01–02, against the local fixture only.
// No configuration, DNS lookup, service action, login or hardware is used.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..'), output = path.join(root,'.work/repair-network');
fs.mkdirSync(output,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright'), origin = 'http://127.0.0.1:8743';
const args = process.argv.slice(2);
const pages = ['network/network','network/dns','network/dhcp','status/realtime/load','status/realtime/bandwidth','status/realtime/connections'];
const widths = args.includes('--quick') ? [393,320] : [393,320,768,1440];

async function run(engine) {
    const browser = await pw[engine].launch(engine==='chromium'?{channel:'chrome',headless:true}:{headless:true});
    const jobs = pages.filter(name => !args.some(a=>!a.startsWith('--')) || args.some(a=>name.endsWith('/'+a)));
    async function worker() {
        while (jobs.length) {
            const route = jobs.shift();
            for (const w of widths) {
                const ctx = await browser.newContext({viewport:{width:w,height:w<340?700:864},
                    isMobile:w<500,hasTouch:w<810,locale:'zh-CN',timezoneId:'Asia/Shanghai',
                    colorScheme:'dark',reducedMotion:'reduce',serviceWorkers:'block'});
                const p=await ctx.newPage(), errors=[], key=[engine,w,route.split('/').at(-1)].join('-');
                const q=selector=>p.locator(selector).first();
                const shot=async title=>{
                    await p.waitForTimeout(110);
                    await p.screenshot({path:path.join(output,key+'-'+title+'.png'),animations:'disabled',
                        fullPage:true,caret:'hide'});
                    const bad=await p.evaluate(()=>{
                        const nodes=[document.documentElement,...document.querySelectorAll(
                            '#view #cbi-network-device, #view table[data-cl-devices], #view .ci-metrics, #view .ci-metrics tr, #view .ci-metrics td, #view .ci-chart, #cbi-dhcp-dnsmasq .cbi-tblsection:has(.placeholder), .cl-tag-description')];
                        return nodes.filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2)
                            .map(n=>[n.id||n.className,n.clientWidth,n.scrollWidth]).slice(0,6);
                    });
                    assert.deepEqual(bad,[],'Horizontal overflow '+JSON.stringify(bad));
                };
                p.setDefaultTimeout(6600);
                p.on('pageerror',e=>errors.push(e.message));
                p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
                await ctx.route('**/*',r=>{
                    if(new URL(r.request().url()).origin===origin) return r.continue();
                    errors.push('External request blocked');
                    return r.abort();
                });
                try {
                    await p.goto(origin+'/cgi-bin/luci/admin/'+route);
                    await q('body.cl-menu-ready').waitFor();
                    assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                    if (route==='network/network') {
                        await q('#cbi-network > ul li[data-tab=device] a').click();
                        await q('#cbi-network-device [data-cl-devices]').waitFor();
                        await shot('devices');
                        const rows=await p.evaluate(()=>Array.from(document.querySelectorAll(
                            '#cbi-network-device [data-cl-devices] tbody tr[data-sid]'),row=>{
                            const name=row.querySelector('[data-name=name] > .ifacebadge > span:last-child');
                            const buttons=Array.from(row.querySelectorAll('.cbi-section-actions button'));
                            const host=row.closest('#cbi-network-device').getBoundingClientRect();
                            const type=row.querySelector('[data-name=type]');
                            // Desktop cells inherit the tallest action button's
                            // row height. Measure the actual text, not that box.
                            const lineCount=cell=>{
                                const r=document.createRange();
                                r.selectNodeContents(cell);
                                return new Set(Array.from(r.getClientRects()).filter(b=>b.width>0).map(b=>Math.round(b.y))).size;
                            };
                            return { text:name.textContent,nameLines:lineCount(name),
                                typeLines:lineCount(type),
                                configured:!row.dataset.sid.startsWith('dev:'),
                                canRemove:!buttons.at(-1).disabled,
                                reachable:buttons.every(b=>{
                                    const r=b.getBoundingClientRect();
                                    return r.width>35 && r.left>=host.left-1 && r.right<=host.right+1;
                                })};
                        }));
                        assert(rows.length>=4 && rows.some(x=>x.text==='eth0'),JSON.stringify(rows));
                        for(const row of rows) {
                            assert(row.reachable && row.nameLines===1 && row.typeLines===1, JSON.stringify(row));
                            assert.equal(row.configured,row.canRemove);
                        }
                    } else if(route.startsWith('network/')) {
                        const dhcp=route.endsWith('dhcp');
                        if(dhcp) await q('#cbi-dhcp > ul > li[data-tab=dnsmasq] a').click();
                        const topic=async name=>{
                            const link=q('#cbi-dhcp-dnsmasq > .cl-topic-tabs > li[data-tab="'+name+'"] a');
                            await link.waitFor({state:'attached'});
                            if(!await link.isVisible()) await q('#cbi-dhcp-dnsmasq .cl-topic-button').click();
                            await link.click();
                            await q('#cbi-dhcp-dnsmasq [data-tab="'+name+'"][data-tab-active=true]').waitFor();
                        };
                        const checkEmpty=async id=>{
                            const cell=q('#cbi-dhcp-'+id+' tbody tr.placeholder td');
                            await cell.waitFor();
                            const dim=await cell.evaluate(n=>[n.clientWidth,n.closest('table').clientWidth,n.clientHeight]);
                            assert(dim[0]>145 && dim[0]>=dim[1]-2 && dim[2]<68, id+' '+dim.join(','));
                            assert(await q('#cbi-dhcp-'+id+' .cbi-button-add').isVisible());
                        };
                        for(const [tab,id] of (dhcp?[['relay','relay'],['pxe_tftp','boot']]:[['ipsets','ipset']])) {
                            await topic(tab);
                            await checkEmpty(id);
                            await shot(id);
                        }
                        if(dhcp) {
                            await topic('tagsparent');
                            for(const [subtab,id] of [['matchtags','tag'],['settags','match']]) {
                                if(id==='match') await q('#cbi-dhcp-dnsmasq li[data-tab='+subtab+'] a').click();
                                await checkEmpty(id);
                                const help=q('#cbi-dhcp-'+id+' .cl-tag-description');
                                await help.waitFor();
                                assert(!/alphanumeric|encountering|matching option|crash silently/i.test(await help.textContent()));
                                assert.equal(await help.locator('details').count(),1);
                                if(id==='tag') {
                                    assert((await help.innerText()).includes('dnsmasq'));
                                    assert(await q('#cbi-dhcp-tag .cbi-section-create-name').isVisible());
                                    assert(await q('#cbi-dhcp-tag .cbi-button-add').isDisabled());
                                }
                                await shot(id);
                                await help.locator('summary').click();
                                assert((await help.innerText()).includes(id==='tag'?'<opt-name>':'option:client-arch,6'));
                                await shot(id+'-help');
                            }
                        }
                    } else {
                        await q('#map[data-ci-realtime] .ci-chart svg:visible').waitFor();
                        await p.waitForFunction(()=>[...document.querySelectorAll('.ci-chart svg polyline')].some(el=>el.getAttribute('points')));
                        await p.evaluate(()=>{
                            const table=document.querySelector('.ci-metrics');
                            window.originalValue=table.rows[0].cells[1];
                            window.originalPlot=document.querySelector('.ci-chart svg polyline');
                        });
                        const metrics=async dark=>{
                            const result=await p.evaluate(()=>{
                                const plot=Array.from(document.querySelectorAll('.ci-chart')).find(n=>n.offsetWidth);
                                const svg=plot.querySelector('svg'), line=svg.querySelector('line'), text=svg.querySelector('text');
                                const rows=Array.from(document.querySelectorAll('tr[data-ci-track]')).filter(n=>n.offsetWidth);
                                const problems=[];
                                for(const row of rows) {
                                    if(row.cells.length!==6)problems.push('missing metrics');
                                    const labels=Array.from(row.cells).map(c=>[c.innerText.trim(), c.offsetWidth, c.offsetHeight]);
                                    for (const [n,c] of Array.from(row.cells).entries()) {
                                        const lines=Math.round(c.getBoundingClientRect().height/parseFloat(getComputedStyle(c).lineHeight));
                                        const expected=c.querySelector('br')?2:1;
                                        if(lines>expected || c.offsetWidth<25 || !c.innerText.trim())problems.push(labels);
                                    }
                                }
                                return {bg:getComputedStyle(plot).backgroundColor, height:plot.offsetHeight,
                                    window:plot.nextElementSibling.textContent.trim(),
                                    samples:svg.querySelector('polyline').points.numberOfItems - 3,
                                    grid:getComputedStyle(line).strokeWidth, shadow:getComputedStyle(text).textShadow,
                                    ink:getComputedStyle(text).fill, rows:rows.length,problems,
                                    same:window.originalValue.isConnected && window.originalPlot.isConnected};
                            });
                            assert(result.rows && result.same && result.height===300 && parseFloat(result.grid)>=.7,
                                JSON.stringify(result));
                            assert.equal(result.shadow,'none');
                            assert.equal(result.bg,dark?'rgb(34, 37, 44)':'rgb(245, 247, 250)');
                            assert.deepEqual(result.problems,[],JSON.stringify(result.problems));
                            if (result.samples>0 && result.samples<60) assert.match(result.window,/不足 1 分钟，每 3 秒刷新/);
                            if (result.samples>=60) assert(!result.window.includes('不足'));
                        };
                        await metrics(true);
                        await shot('dark');
                        if(route.endsWith('bandwidth')){
                            const link=q('#map .cbi-tabmenu .cbi-tab-disabled a');
                            await link.click();
                            await metrics(true);
                        }
                        await p.emulateMedia({colorScheme:'light'});
                        await q('html[data-darkmode=false]').waitFor();
                        await metrics(false);
                        await shot('light');
                        if (w===320 && route.endsWith('load')) {
                            const results=await p.evaluate(async()=>{
                                const plot=document.querySelector('.ci-chart');
                                const src=plot.nextElementSibling.querySelector('small');
                                const node=src.firstChild;
                                const capture=async text=>{
                                    node.data=text;
                                    await new Promise(r=>requestAnimationFrame(r));
                                    return node.data;
                                };
                                return [
                                    await capture('(0 minute window, 7 second interval)'),
                                    await capture('(2 minute window, 7 second interval)'),
                                    await capture('custom scale: 0'),
                                    node===src.firstChild
                                ];
                            });
                            assert.deepEqual(results,['(less than 1 minute, 7 second interval)',
                                '(2 minute window, 7 second interval)','custom scale: 0',true]);
                        }
                        if(route.endsWith('bandwidth')&&w<=393){
                            // Exercise realistic non-zero unit lengths in a detached
                            // copy. Never replace a live cell used by a poll.
                            await p.evaluate(()=>{
                                const live=Array.from(document.querySelectorAll('.ci-metrics')).find(n=>n.offsetWidth);
                                const copy=live.cloneNode(true);
                                for(const td of copy.querySelectorAll('td[id]')){
                                    td.removeAttribute('id');
                                    td.replaceChildren('1023.92 Mbit/s',document.createElement('br'),'(127.99 MB/s)');
                                }
                                live.after(copy);
                            });
                            await metrics(false);
                            await shot('long');
                        }
                    }
                    assert.deepEqual(errors,[]);
                    console.log('PASS',key);
                } catch(err) {
                    await p.screenshot({path:path.join(output,key+'-failed.png'),fullPage:true}).catch(()=>{});
                    console.error('FAIL',key,err.stack.slice(0,640),errors.slice(0,4));
                    process.exitCode=1;
                } finally {await ctx.close();}
            }
        }
    }
    try {await Promise.all([worker(),worker()]);} finally {await browser.close();}
}
Promise.all((args.includes('--webkit')?['webkit']:['webkit','chromium']).map(run))
    .catch(e=>{console.error(e);process.exitCode=1;});
