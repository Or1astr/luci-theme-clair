// SPDX-License-Identifier: Apache-2.0
// Exercise only the offline lab, using documentation ranges and in-memory
// records. Never save, apply, add, clone, remove or upload anything.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/firewall-lists');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),origin='http://127.0.0.1:8743',args=process.argv.slice(2);
const quick=args.includes('--quick'),capture=args.includes('--capture');
const samples={
    forwards:['redirect',[
        {name:'工作室',proto:['tcp','udp'],src:'wan',src_dport:'4401',dest:'lan',dest_ip:'192.0.2.81',dest_port:'4402',target:'DNAT'},
        {name:'Preview_Collection_2026_Archives_Studio_Backup',family:'ipv6',proto:'tcp',src:'wan',src_ip:'2001:db8:abcd:ef01:abcd:ef01:1234:5678',src_dport:'4903',dest:'lan',dest_ip:'2001:db8:1234:5678:1111:2222:3333:4444',dest_port:'4904',target:'DNAT',enabled:'0'}
    ]],
    rules:['rule',[
        {name:'访客网络',proto:['tcp','udp'],src:'lan',dest:'wan',src_ip:['192.0.2.80','192.0.2.82'],dest_port:'8309',target:'REJECT'},
        {name:'Preview_Collection_2026_Archives_Studio_Backup',family:'ipv6',proto:'icmp',icmp_type:['echo-request','echo-reply'],src:'wan',src_ip:['2001:db8:1234:5678:1111:2222:3333:4444'],target:'DROP',weekdays:'Mon Wed',start_time:'12:00:00',enabled:'0'},
        {name:'媒体库',proto:'udp',dest:'lan',limit:'10/minute',limit_burst:'3',target:'REJECT'}
    ]],
    snats:['nat',[
        {name:'桌面端',proto:'udp',src:'wan',src_ip:'192.0.2.66',dest_ip:'198.51.100.11',target:'SNAT',snat_ip:'192.0.2.28',snat_port:'9309'},
        {name:'Preview_Collection_2026_Archives_Studio_Backup',family:'ipv6',src:'lan',src_ip:'2001:db8:1234:5678:1111:2222:3333:4444',target:'MASQUERADE',enabled:'0'}
    ]],
    ipsets:['ipset',[
        {name:'Desktop',family:'ipv4',match:['src_net'],entry:['192.0.2.0/24','198.51.100.0/24']},
        {name:'Preview_Collection_2026_Archives_Studio_Backup',family:'ipv6',match:['dest_ip'],entry:['2001:db8:1234:5678:1111:2222:3333:4444'],enabled:'0'}
    ]],
    custom:[null,[]]
};
const customText='# Layout preview only\n# 仅用于离线字体和换行检查\n\n# '+'preview '.repeat(12)+'\n';
async function mock(route,sample,errors,filters) {
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin){errors.push('external connection');return route.abort();}
    if(req.method()!=='POST'||url.pathname.replace(/\/$/,'')!=='/ubus')return route.continue();
    const data=req.postDataJSON(),rpc=Array.isArray(data)?data:[data];
    const targets=new Map();
    for(const {params,id} of rpc){
        const [,obj,method,a]=params||[];
        if((obj==='uci'&&!['get','changes','state','configs'].includes(method))||(obj==='file'&&['write','exec','remove'].includes(method))){
            errors.push('unexpected '+obj+'.'+method);
            return route.abort();
        }
        if(obj==='uci'&&method==='get'&&a?.config==='firewall')targets.set(id,'records');
        if(filters && obj==='uci'&&method==='get'&&a?.config==='luci')targets.set(id,'filters');
        if(obj==='file'&&method==='read'&&a?.path==='/etc/firewall.user')targets.set(id,'custom');
    }
    if(!targets.size)return route.continue();
    const response=await route.fetch({maxRedirects:0}),json=await response.json();
    for(const item of Array.isArray(json)?json:[json]){
        if(targets.get(item.id)==='custom')item.result=[0,{data:customText}];
        if(targets.get(item.id)==='filters'&&item.result?.[1]?.values?.main)item.result[1].values.main.tablefilters='1';
        if(targets.get(item.id)!=='records')continue;
        const values=item.result?.[1]?.values;
        if(values)sample[1].forEach((record,i)=>{
            const key='cfg20'+i;
            values[key]={'.anonymous':true,'.name':key,'.type':sample[0],'.index':20+i,enabled:'1',...record};
        });
    }
    return route.fulfill({response,json});
}
async function run(browser,engine) {
    const queue=Object.keys(samples).filter(k=>!args.some(a=>a in samples)||args.includes(k));
    async function worker(){
        while(queue.length){
            const id=queue.shift(),sample=samples[id],prefix=engine+'-'+id,errors=[];
            const ctx=await browser.newContext({viewport:{width:393,height:852},hasTouch:true,isMobile:true,colorScheme:'dark',locale:'zh-CN',
                timezoneId:'Asia/Shanghai',reducedMotion:'reduce',serviceWorkers:'block'});
            let filters=false;
            await ctx.route('**/*',route=>mock(route,sample,errors,filters));
            await ctx.addInitScript(()=>{
                window.originalRows=new WeakMap();
                new MutationObserver(()=>{
                    for(const row of document.querySelectorAll('#view #cbi-firewall tbody tr[data-sid]')){
                        if(window.originalRows.has(row))continue;
                        window.originalRows.set(row,{cells:[...row.cells],controls:[...row.querySelectorAll('input,button')].map(el=>[el,el.disabled])});
                    }
                }).observe(document,{childList:true,subtree:true});
            });
            const p=await ctx.newPage(),area='#view #cbi-firewall-'+sample[0],modal='#modal_overlay .modal';
            p.setDefaultTimeout(6000);
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
            const check=async(stage,scope)=>{
                await p.waitForTimeout(130);
                const key=prefix+'-'+stage;
                fs.writeFileSync(path.join(out,key+'.html'),await p.locator(scope).first().innerHTML());
                for(const w of quick?[393,1440]:[393,320,768,1440]){
                    await p.setViewportSize({width:w,height:w===393?852:920});
                    await p.emulateMedia({colorScheme:w===393||w===768?'dark':'light'});
                    await p.waitForTimeout(115);
                    await p.screenshot({path:path.join(out,key+'-'+w+'.png'),animations:'disabled',fullPage:scope==='#view'});
                    if(capture)continue;
                    const problems=await p.evaluate(({scope,count})=>{
                        const bad=[],doc=document.documentElement,root=document.querySelector(scope);
                        if(doc.scrollWidth>doc.clientWidth+2)bad.push(['page',doc.scrollWidth,doc.clientWidth]);
                        for(const el of root.querySelectorAll('table.cbi-section-table,tbody tr[data-sid],td,.cbi-value,.cbi-value-field,textarea,button,input:not([type=hidden]),select,.cbi-dropdown,.cbi-dynlist')){
                            if(!el.getClientRects().length||getComputedStyle(el).visibility==='hidden'||el.closest('.cbi-tooltip,[data-tab-active=false],.cbi-tabmenu'))continue;
                            const rect=el.getBoundingClientRect();
                            if(rect.left < -2 || rect.right>doc.clientWidth+2)bad.push(['offscreen',el.dataset.name||el.className,rect.left,rect.right]);
                            if(el.matches('table,.cbi-value,.cbi-value-field,td') && el.clientWidth && el.scrollWidth>el.clientWidth+3)
                                bad.push(['overflow',el.dataset.name||el.className,el.scrollWidth,el.clientWidth]);
                        }
                        if(scope==='#view'&&count){
                            const rows=[...root.querySelectorAll('tbody tr[data-sid]')];
                            if(rows.length!==count)bad.push('wrong row count');
                            for(const row of rows){
                                const orig=window.originalRows.get(row);
                                if(!orig||orig.cells.some((cell,i)=>cell!==row.cells[i])||orig.controls.some(([el,d])=>!row.contains(el)||el.disabled!==d))bad.push('lost native controls');
                                if(!row.querySelector('.drag-handle')||!row.querySelector('.cbi-button-edit')||!row.querySelector('.cbi-button-remove'))bad.push('missing actions');
                                const buttons=[...row.querySelectorAll('td.cbi-section-actions button')].map(b=>b.getBoundingClientRect());
                                if(buttons.length!==4||buttons.some(b=>b.width<38||b.height<38||Math.abs(b.top-buttons[0].top)>1))
                                    bad.push(['action bar',buttons.map(b=>[b.width,b.height,b.top])]);
                                if(!row.querySelector('td[data-name=enabled] input').getBoundingClientRect().width)bad.push('missing switch');
                                for(const td of row.cells)if(!td.getBoundingClientRect().width)bad.push(['missing cell',td.dataset.name]);
                            }
                            for(const filter of root.querySelectorAll('input.cbi-section-filter')) {
                                if(filter.clientWidth<54||!filter.hasAttribute('aria-label'))bad.push(['filter',filter.clientWidth,filter.placeholder]);
                            }
                        } else if(scope!=='#view') {
                            const title=root.querySelector('h4')?.getBoundingClientRect();
                            const save=root.querySelector('.button-row > button:last-child')?.getBoundingClientRect();
                            if(title&&save&&save.left-title.right<5)bad.push(['title hits save',title.right,save.left]);
                        }
                        return bad;
                    },{scope,count:sample[1].length});
                    if(problems.length)errors.push(stage+' '+w+' '+JSON.stringify(problems.slice(0,4)));
                }
            };
            try{
                const url=origin+'/cgi-bin/luci/admin/network/firewall/'+id;
                await p.goto(url);
                await p.waitForSelector('.cl-menu-ready');
                assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                await p.waitForSelector(sample[0]?area+' tbody tr[data-sid]':'#view textarea');
                await p.evaluate(()=>L.Poll.stop());
                await check('list','#view');
                if(id==='forwards'){
                    const target=p.locator('.cl-fw-port').filter({hasText:'4402'}).first();
                    assert(await target.isVisible());
                    assert(await target.evaluate(n=>n.offsetHeight<34 && n.scrollWidth<=n.clientWidth+1));
                }
                if(sample[0]){
                    const first=p.locator(area+' tbody tr[data-sid="cfg200"]');
                    if(!capture){
                        await p.setViewportSize({width:320,height:820});
                        await p.evaluate(()=>document.dispatchEvent(new Event('clair-preview-ready')));
                        const help=p.locator(area+' .cl-fw-info > summary'),sort=p.locator(area+' .cl-fw-sort > summary');
                        assert.equal(await help.count(),1);
                        await help.click();
                        const desc=p.locator(area+' .cl-fw-info .cbi-map-descr');
                        assert(await desc.isVisible());
                        assert(await desc.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
                        await help.click();
                        assert.equal(await sort.count(),1);
                        await sort.click();
                        const head=p.locator(area+' thead th[data-sortable-row]').first();
                        await head.click();
                        await p.waitForSelector(area+' th[data-sort-direction]');
                        await sort.click();
                        const toggle=first.locator('[data-name="enabled"] input[type=checkbox]');
                        assert(await toggle.isChecked());
                        await toggle.click();
                        assert(!await toggle.isChecked());
                        await toggle.click();
                        assert(await toggle.isChecked());
                        if(id==='rules'){
                            assert(!/IPv4 and IPv6/.test(await first.innerText()));
                            const delayed=p.locator(area+' tbody tr[data-sid="cfg201"]');
                            const warning=delayed.locator('label.cl-fw-warning'),note=warning.locator('.cbi-tooltip');
                            const flag=delayed.locator('[data-name="enabled"] input[type=checkbox]');
                            assert(!await flag.isChecked());
                            await warning.tap();
                            await note.waitFor();
                            assert(await note.evaluate(el=>{
                                const r=el.getBoundingClientRect();
                                return !!el.textContent.trim()&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;
                            }));
                            assert(!await flag.isChecked());
                            await p.screenshot({path:path.join(out,prefix+'-warning.png'),animations:'disabled'});
                            await delayed.locator('td:first-child').tap();
                            assert(!await flag.isChecked());
                        }
                    }
                    await first.locator('.cbi-button-edit').click();
                    await p.waitForSelector(modal+' .cbi-value');
                    await check('edit',modal);
                    if(!capture){
                        await p.setViewportSize({width:320,height:820});
                        if(id==='ipsets'){
                            await p.locator(modal+' .cl-fw-syntax > summary').click();
                            assert(await p.locator(modal+' .cl-fw-syntax code').first().isVisible());
                        }
                        for(const field of id==='ipsets'?['match']:['proto','src']){
                            const drop=p.locator(modal+' [data-name="'+field+'"] .cbi-dropdown').first();
                            await drop.locator('.open').click();
                            const menu=drop.locator('ul.dropdown');
                            await menu.waitFor();
                            await p.waitForFunction(el=>el.getBoundingClientRect().height>=30,await menu.elementHandle());
                            await p.screenshot({path:path.join(out,prefix+'-menu-'+field+'.png'),animations:'disabled'});
                            const rect=await menu.boundingBox();
                            if(!rect||rect.x < -1 || rect.x+rect.width>321)errors.push(field+' menu '+JSON.stringify(rect));
                            if(field==='src')assert(await menu.locator('.ifacebadge:visible').count()>0);
                            await p.keyboard.press('Escape');
                            await menu.waitFor({state:'hidden'});
                        }
                    }
                    for(const key of ['advanced','timed']){
                        const tab=p.locator(modal+' li[data-tab="'+key+'"] a');
                        if(await tab.count()){await tab.first().click();await check(key,modal);}
                    }
                    if(!capture&&!quick){
                        filters=true;
                        await p.goto(url+'?readonly=1');
                        await p.waitForSelector(area+' tbody tr[data-sid]');
                        await p.evaluate(()=>L.Poll.stop());
                        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                        const inputs=p.locator(area+' thead input.cbi-section-filter');
                        await check('locked','#view');
                        const rows=p.locator(area+' tbody tr[data-sid]');
                        assert.equal(await rows.locator('.cbi-button-remove:disabled').count(),sample[1].length);
                        assert.equal(await rows.locator('.cbi-button-neutral:disabled').count(),sample[1].length);
                        assert.equal(await rows.locator('input[type=checkbox]:disabled').count(),sample[1].length);
                        assert.equal(await p.locator(area+' .cbi-button-add:disabled').count(),1);
                        if(await inputs.count()){
                            await inputs.first().fill('Preview_Collection');
                            assert.equal(await p.locator(area+' tbody tr[data-sid]:visible').count(),1);
                            await inputs.first().fill('');
                            assert.equal(await p.locator(area+' tbody tr[data-sid]:visible').count(),sample[1].length);
                        }
                    }
                }else{
                    const editor=p.locator('#view textarea');
                    await editor.focus();
                    assert.equal(await editor.inputValue(),customText);
                }
            }catch(err){errors.push(err.message.slice(0,400));}
            finally{await ctx.close();}
            if(errors.length){console.error('FAIL',prefix,...errors);process.exitCode=1;}
            else console.log('PASS',prefix);
        }
    }
    await Promise.all([worker(),worker(),worker()]);
}
(async()=>{
    const selected=args.filter(e=>['webkit','chromium'].includes(e));
    for(const engine of selected.length?selected:['webkit','chromium']){
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try{await run(browser,engine);}finally{await browser.close();}
    }
})().catch(err=>{console.error(err);process.exitCode=1;});
