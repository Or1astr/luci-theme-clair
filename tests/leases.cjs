// Overview lease layout and native refresh checks. Only the local fixture or
// its offline export is loaded. A reservation button is never activated.
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'), out=path.join(root,'.work/leases');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'), args=process.argv.slice(2);
const origin='http://127.0.0.1:8732', route=origin+'/cgi-bin/luci/admin/status/overview';
const sample=args.includes('--file') ? pathToFileURL(path.resolve(args[args.indexOf('--file')+1])).href : '';
const value=name=>'[data-cl-lease-field="'+name+'"]';
const selector='#status_leases tr[data-cl-lease]';
const selected=selector+'[data-cl-lease-open]';
async function run(engine) {
    const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome',headless:true}:{headless:true});
    try {
        const scenarios=sample ? [[393,'dark'],[1250,'light']] :
            [[393,'dark'],[320,'light'],[820,'light'],[1440,'dark'],[393,'light','readonly'],[390,'dark','stock']];
        for (const [width,scheme,mode='field'] of scenarios) {
            const name=[sample?'sample':'lab',engine,width,mode].join('-');
            const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',
                viewport:{width,height:width<400?850:900},hasTouch:width<850,isMobile:width<680,
                colorScheme:scheme,serviceWorkers:'block'});
            const errors=[];
            await ctx.route('**/*',r=>{
                const url=new URL(r.request().url());
                if (url.protocol==='data:' || (sample ? url.href.split('#')[0]===sample : url.origin===origin))
                    return r.continue();
                errors.push('Unexpected request blocked');
                return r.abort();
            });
            const page=await ctx.newPage();
            page.setDefaultTimeout(6500);
            page.on('pageerror',e=>errors.push(e.message));
            page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url().split('?')[0]);});
            const first=q=>page.locator(q).first();
            const snap=async label=>{
                await page.waitForTimeout(120);
                await page.screenshot({path:path.join(out,name+'-'+label+'.png'),animations:'disabled'});
            };
            const at=async q=>{
                await first(q).evaluate(el=>{
                    const t=el.closest('table') || el;
                    const head=t.previousElementSibling?.classList.contains('cl-lease-head')?t.previousElementSibling:t;
                    const y=document.getElementById('cl-bar').offsetHeight+12;
                    scrollTo(0,scrollY+head.getBoundingClientRect().top-y);
                });
            };
            const fit=async()=>{
                const bad=await page.evaluate(()=>{
                    const problems=[];
                    for (const n of document.querySelectorAll('html,#status_leases,#status_leases6, .cl-lease-head,[data-cl-lease-table]:first-of-type,[data-cl-lease]')) {
                        if (n.clientWidth>0 && n.scrollWidth>n.clientWidth+1)
                            problems.push([n.id||n.tagName,n.clientWidth,n.scrollWidth]);
                    }
                    const host=document.querySelector('#status_leases')?.parentElement;
                    if(host && host.scrollWidth>host.clientWidth+1) problems.push(['group',host.clientWidth,host.scrollWidth]);
                    for (const row of document.querySelectorAll('tr[data-cl-lease]')) {
                        const boxes=[...row.cells].filter(c=>c.getClientRects().length).map(c=>c.getBoundingClientRect());
                        for(let i=0;i<boxes.length;i++) for(let j=i+1;j<boxes.length;j++) {
                            const a=boxes[i],b=boxes[j];
                            if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)
                                problems.push(['overlapping cells',i,j]);
                        }
                        for (const c of row.cells) {
                            if (!c.getClientRects().length) continue;
                            if (getComputedStyle(c).position==='sticky') problems.push('sticky column');
                            if (c.clientWidth<55 && c.textContent.trim().length>9) problems.push(['narrow cell',c.dataset.clLeaseField,c.clientWidth]);
                        }
                    }
                    return problems;
                });
                assert.deepEqual(bad,[]);
            };
            try {
                const url=sample?sample+'#overview':route+'?field='+(mode==='stock'?'0':'1')+(mode==='readonly'?'&readonly=1':'');
                await page.goto(url);
                await first(selector).waitFor();
                if(!sample)assert(await page.evaluate(()=>L.env.sessionid==='offline'));
                await page.evaluate(()=>{ for(let i=0;i<3;i++)document.dispatchEvent(new CustomEvent('clair-preview-ready')); });
                await at('#status_leases');
                await snap('v4');
                await fit();
                const records=page.locator(selector), row=records.first();
                assert.equal(await row.evaluate(n=>getComputedStyle(n).display),'grid');
                for(const field of ['host','address','time','mac']) assert(await row.locator(value(field)).isVisible(),field);
                if(!sample&&mode!=='stock'){
                    assert.equal(await records.count(),8);
                    assert(await row.locator('.cl-lease-alias').count(), 'Missing duplicate sample');
                    assert(await row.locator('.cl-lease-alias').isHidden());
                    assert(!(await row.locator(value('host')).innerText()).includes('.lan'));
                    const anon=records.nth(1);
                    assert(await anon.locator(value('host')).isHidden());
                    assert(await anon.locator(value('mac')).isVisible());
                    assert(await anon.locator(value('address')).isVisible());
                    assert(await anon.locator(value('duid')).isHidden());
                    await anon.locator(value('address')).click();
                    await anon.locator(value('duid')).waitFor();
                    assert(await anon.locator(value('iaid')).isVisible());
                    await fit();
                    await snap('identifiers');
                    await anon.locator('.cl-lease-toggle').click();
                }
                const active=row.locator('.cl-lease-toggle');
                await active.focus();
                await page.keyboard.press('Space');
                assert.equal(await active.getAttribute('aria-expanded'),'true');
                if (mode==='readonly') {
                    assert.equal(await page.locator('tr[data-cl-lease] .cbi-section-actions').count(),0);
                } else {
                    assert(await row.locator('button.cbi-button-apply').isVisible());
                }
                await page.keyboard.press('Escape');
                assert.equal(await active.getAttribute('aria-expanded'),'false');
                const choice=mode==='field' && !sample?records.nth(3):row;
                const stable=await choice.locator(value('address')).textContent();
                await choice.locator(value('host')).click();
                await fit();
                assert.equal(await first(selected+' '+value('address')).textContent(),stable);
                const sort=first('.cl-lease-head select.cl-lease-sort');
                await sort.selectOption('0');
                await page.waitForTimeout(180);
                assert.equal(await first(selected+' '+value('address')).textContent(),stable);
                assert(await first('#status_leases th[aria-sort], #status_leases th[data-sort-direction]').count());
                assert.equal(await page.locator('#status_leases .cl-lease-sort').count(),0);
                if(!sample&&mode==='field'&&width===393){
                    // Simulate the native wholesale refresh once, then wait
                    // for LuCI itself to supply a subsequent fresh table.
                    await first(selected+' .cl-lease-toggle').focus();
                    await page.evaluate(()=>{
                        const table=document.getElementById('status_leases');
                        window.oldLeaseTable=table;
                    });
                    await page.waitForFunction(()=>!window.oldLeaseTable.isConnected,null,{timeout:8500});
                    await first(selected).waitFor();
                    assert.equal(await first(selected+' '+value('address')).textContent(),stable);
                    assert(await page.evaluate(()=>document.activeElement?.classList.contains('cl-lease-toggle')),'Focus was lost during refresh');
                }
                if (!sample && mode !== 'stock'){
                    const v6=first('#status_leases6 tr[data-cl-lease]');
                    await at('#status_leases6');
                    assert(await v6.locator(value('address')).isVisible());
                    assert.equal(await v6.locator(value('address')+' br').count(),1);
                    await v6.locator('.cl-lease-toggle').click();
                    assert(await v6.locator(value('duid')).isVisible());
                    await fit();
                    await snap('v6');
                }
                assert.deepEqual(errors,[]);
                console.log('PASS',name);
            } catch(err) {
                await snap('failure').catch(()=>{});
                const d=await page.evaluate(()=>document.querySelector('#status_leases')?.parentElement.outerHTML || '').catch(()=>'');
                fs.writeFileSync(path.join(out,name+'-failure.html'),d);
                console.error('FAIL',name,err.stack.slice(0,640),errors.slice(0,3));
                process.exitCode=1;
            } finally { await ctx.close(); }
        }
    } finally {await browser.close();}
}
Promise.all((args.includes('--webkit')?['webkit']:['webkit','chromium']).map(run)).catch(e=>{console.error(e);process.exitCode=1;});
