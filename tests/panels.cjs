/* SPDX-License-Identifier: Apache-2.0
 * Synthetic loopback pages only. No service controls, credentials,
 * configuration commits, package operations or external requests.
 */
'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), out=path.join(root,'.work/panels');
fs.mkdirSync(out,{recursive:true});
if(!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(root,'.work/browsers')))
    process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(root,'.work/browsers');
const pw=require('playwright'), lab='http://127.0.0.1:8738';
const pages={
    adguard:['services/adguardhome','adguardhome',2],
    docker:['services/dockerman/configuration','dockerd',2,'dockerman'],
    mounts:['system/mounts','fstab',0],
    ttyd:['services/ttyd/config','ttyd',4,'ttyd'],
    collectd:['statistics/collectd','luci_statistics',2,'statistics'],
    upnp:['services/upnp','upnpd',0,'upnp'],
    asu:['system/attendedsysupgrade/configuration','attendedsysupgrade',0,'attendedsysupgrade'],
    tailscale:['services/tailscale','tailscale',3]
};
const args=process.argv.slice(2);

// Fill only the synthetic dockerd config in the loopback response. The
// page itself constructs the form.TableSection, combobox and reveal buttons.
async function registryData(route) {
    const data=route.request().postDataJSON();
    const requests=(Array.isArray(data)?data:[data]).filter(r=>
        r.params?.[1]==='uci' && r.params[2]==='get' && r.params[3]?.config==='dockerd');
    if (!requests.length) return route.continue();
    const response=await route.fetch({maxRedirects:0});
    const json=await response.json();
    for (const r of Array.isArray(json)?json:[json]) {
        if (!requests.some(q=>q.id===r.id)) continue;
        const values=r.result?.[1]?.values;
        if (!values) continue;
        values.cfg101={'.type':'auth','.anonymous':true,'.index':1,'.name':'cfg101',
            username:'preview-user',password:'offline-fixture',serveraddress:'registry.example.invalid:5443',token:''};
        values.cfg102={'.type':'auth','.anonymous':true,'.index':2,'.name':'cfg102',
            username:'',password:'',serveraddress:'',token:'offline-fixture'};
    }
    return route.fulfill({response,json});
}

async function registryChecks(p,url,activate,check,readonly) {
    await p.goto(url+(readonly?'&readonly=1':''));
    assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
    await p.waitForSelector('.cl-menu-ready');
    await activate('auth');
    const area=p.locator('#cbi-dockerd-auth.cl-registry-editor');
    const rows=area.locator('tbody tr[data-sid]');
    await area.waitFor();
    await rows.first().locator('input.cbi-input-password[type=password]').first().waitFor();
    await check(readonly?'registry-locked':'registry');
    assert.equal(await rows.count(),2);
    const compact=await area.evaluate(a=>a.clientWidth<=58*parseFloat(getComputedStyle(document.documentElement).fontSize));
    assert.equal(await area.locator('thead th[data-sortable-row]:visible').count(),compact?0:4);
    assert.equal(await area.locator('.cl-table-order:visible').count(),compact?1:0);
    if(compact)assert.equal(await area.locator('.cl-table-order option:not(:disabled)').count(),4);
    assert.equal(await rows.locator('.cbi-input-password[type=password]:visible').count(),4);
    assert.equal(await rows.locator('.cbi-input-password + button:visible').count(),4);
    assert.equal(await rows.locator('.drag-handle:visible').count(),2);
    assert.equal(await rows.locator('.cbi-button-remove:visible').count(),2);
    assert.equal(await area.locator('.cbi-section-create .cbi-button-add:visible').count(),1);
    assert.equal(await rows.locator('.cbi-button-remove:disabled').count(),readonly?2:0);
    assert.equal(await area.locator('.cbi-section-create .cbi-button-add:disabled').count(),readonly?1:0);
    assert.equal(await rows.locator('input.cbi-input-password:disabled').count(),readonly?4:0);
    assert.equal(await rows.locator('[data-name=username] input:disabled').count(),readonly?2:0);
    assert.equal(await rows.locator('[data-name=serveraddress] .cbi-dropdown[disabled]').count(),readonly?2:0);
    assert(await rows.last().locator('[data-name=username] input').evaluate(el=>!el.value));
    assert(await rows.first().locator('[data-name=token] input.cbi-input-password').evaluate(el=>!el.value));
    assert(await rows.last().locator('[data-name=password] input.cbi-input-password').evaluate(el=>!el.value));

    const geometry=async()=>area.evaluate(root=>{
        const problems=[];
        const doc=document.documentElement, table=root.querySelector('table');
        for(const el of [root,table,table.tBodies[0],...root.querySelectorAll('tbody tr,tbody td')])
            if(el.clientWidth && el.scrollWidth>el.clientWidth+2)
                problems.push(['scroll',el.tagName,el.className,el.scrollWidth,el.clientWidth]);
        const order=root.querySelector('.cl-table-order')?'.cl-table-order':'th[data-sortable-row]';
        for(const el of root.querySelectorAll('tbody input.cbi-input-text, input.cbi-input-password, .cbi-dropdown, button, '+order)){
            const rect=el.getBoundingClientRect();
            if(rect.left<-1||rect.right>doc.clientWidth+1||rect.width<20||rect.height<20)
                problems.push(['position',el.tagName,el.className,rect.left,rect.width,rect.height]);
            if(el.matches('.cbi-dropdown,input') && rect.width<106)
                problems.push(['narrow',el.className,rect.width]);
            if(el.matches('.cbi-input-password + button')) {
                const box=el.previousElementSibling.getBoundingClientRect();
                if(rect.left<box.left || rect.right>box.right+1 || rect.height>box.height+1)
                    problems.push(['reveal button',rect.width,box.width]);
            }
        }
        for(const row of table.tBodies[0].rows){
            const fields=[...row.cells];
            if(fields.map(td=>td.dataset.name).join(',')!=='username,password,serveraddress,token,')
                problems.push(['cell order changed']);
            for(let i=0;i<fields.length;i++)for(let j=i+1;j<fields.length;j++){
                const a=fields[i].getBoundingClientRect(), b=fields[j].getBoundingClientRect();
                if(Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1)
                    problems.push(['overlap',i,j]);
            }
        }
        if (!window.originalRegistry?.length || window.originalRegistry.some(({row,cells,buttons},i)=>
            table.tBodies[0].rows[i]!==row || cells.some((c,k)=>c!==row.cells[k]) ||
            buttons.some(button=>!button.isConnected)))problems.push(['node or index changed']);
        return problems;
    });
    assert.deepEqual(await geometry(),[]);
    if(!readonly){
        for (const key of ['password','token']) {
            const field=rows.nth(key==='password'?0:1).locator('[data-name="'+key+'"]');
            const action=field.locator('.cbi-input-password + button');
            const box=field.locator('.cbi-input-password');
            await action.click();
            assert.equal(await box.getAttribute('type'),'text');
            assert(await box.evaluate(el=>el.value==='offline-fixture'));
            await action.click();
            assert.equal(await box.getAttribute('type'),'password');
        }
        const drop=rows.first().locator('[data-name=serveraddress] .cbi-dropdown');
        await drop.click();
        const menu=drop.locator('ul.dropdown');
        await menu.waitFor();
        // ui.js starts a non-touch dropdown at max-height:1px. Wait
        // for its native placement animation before measuring the menu.
        await p.waitForFunction(el=>el.getBoundingClientRect().height>=30,await menu.elementHandle());
        assert(await menu.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return r.left>=-1 && r.right<=innerWidth+1 && r.height>=30;
        }));
        await p.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
    }
    await activate('globals'); await activate('auth');
    await p.evaluate(()=>document.dispatchEvent(new Event('clair-preview-ready')));
    assert.deepEqual(await geometry(),[]);
    await activate('globals');
}

async function test(browser,engine,width,mode,lang) {
    const ctx=await browser.newContext({viewport:{width,height:920},hasTouch:width<700,isMobile:width<700,
        locale:lang==='zh'?'zh-CN':'en-US',serviceWorkers:'block',colorScheme:mode});
    const prefix=[engine,width,mode,lang].join('-');
    await ctx.addInitScript(()=>{
        if(location.origin!=='http://127.0.0.1:8738') return;
        localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({timestamp:Date.now(),data:{hkg:'Hong Kong'}}));
        // Capture node identities before the theme progressively enhances
        // fields. This catches dropped/duplicated inputs even on inactive tabs.
        const observer=new MutationObserver(()=>{
            const map=document.querySelector('#view > .cbi-map');
            if(!map?.querySelector('.cbi-value[data-widget]'))return;
            window.originalOptions=[...map.querySelectorAll('.cbi-value[data-widget]')].filter(el=>!el.closest('table,.table'));
            window.originalRegistry=[...map.querySelectorAll('#cbi-dockerd-auth tbody tr[data-sid]')].map(row=>({
                row,cells:[...row.cells],buttons:[...row.querySelectorAll('button,input.cbi-input-password,input.cbi-input-text,.cbi-dropdown')]
            }));
            observer.disconnect();
        });
        observer.observe(document,{childList:true,subtree:true});
    });
    const chosen=Object.keys(pages).filter(key=>args.includes('--'+key));
    const tasks=Object.entries(pages).filter(([key])=>!chosen.length||chosen.includes(key));
    const failures=[];
    const worker=async()=>{
        while(tasks.length){
            const [name,[url,config,expected,catalog]]=tasks.shift();
            const errors=[], p=await ctx.newPage(), map='#view > #cbi-'+config;
            const filename=prefix+'-'+name;
            let useRegistry=false;
            const row=field=>p.locator(map+' .cbi-value[data-name="'+field+'"]').first();
            p.setDefaultTimeout(6500);
            p.on('pageerror',e=>errors.push(e.message));
            p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
            await p.route('**/*',async route=>{
                const req=route.request(), u=new URL(req.url());
                if(u.origin!==lab){errors.push('outside the loopback lab');return route.abort();}
                if(useRegistry && u.pathname.replace(/\/$/,'')==='/ubus' && req.method()==='POST')
                    return registryData(route);
                if(lang==='zh' && catalog && u.pathname==='/luci-static/resources/cbi.js'){
                    const dictionary=path.join(root,'.work/plugin-check',catalog+'.zh.json');
                    if(fs.existsSync(dictionary)){
                        const response=await route.fetch({maxRedirects:0});
                        const translations=JSON.parse(fs.readFileSync(dictionary,'utf8'));
                        const body=await response.text()+'\nwindow.TR=window.TR||{};for(const [k,v] of Object.entries('+JSON.stringify(translations)+'))TR[sfh(k)]=v;\n';
                        return route.fulfill({response,body});
                    }
                }
                return route.continue();
            });
            const activate=async tab=>{
                const option=p.locator(map+' .cbi-tabmenu li[data-tab="'+tab+'"] > a').first();
                await option.click();
                await p.locator(map+' [data-tab="'+tab+'"][data-tab-active=true]').first().waitFor();
            };
            const toggle=async key=>{
                const input=row(key).locator('input[type=checkbox]').first();
                const checked=await input.isChecked();
                await input.click();
                assert.notEqual(await input.isChecked(),checked);
            };
            const check=async stage=>{
                await p.mouse.move(2,2);
                await p.evaluate(()=>window.scrollTo(0,0));
                await p.waitForTimeout(170);
                const issues=await p.evaluate(()=>{
                    const bad=[], doc=document.documentElement;
                    const vis=el=>el && el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
                    if(doc.scrollWidth>doc.clientWidth+1)bad.push(['page',doc.scrollWidth,doc.clientWidth]);
                    if(!window.originalOptions?.length || window.originalOptions.some(n=>!n.isConnected))bad.push('removed native field');
                    if(document.querySelector('table .cl-panel-option,.cbi-tblsection .cl-panel-option,.cl-panel-block table'))bad.push('table touched');
                    for(const field of document.querySelectorAll('#view .cl-panel-option')){
                        if(!vis(field))continue;
                        const label=field.querySelector('.cbi-value-title');
                        const control=field.querySelector('.cl-panel-control');
                        const help=field.querySelector('.cbi-value-description');
                        const parts=[label,control,help].filter(el=>vis(el)&&el.offsetWidth>4);
                        for(const el of [field,...parts,...field.querySelectorAll('input:not([type=hidden]),button,select,textarea,.cbi-dropdown,.cbi-dynlist')]){
                            if(!vis(el))continue;
                            const b=el.getBoundingClientRect();
                            if(b.left<-1 || b.right>doc.clientWidth+1)bad.push(['offscreen',field.dataset.name,el.className,Math.round(b.left),Math.round(b.right)]);
                            if(el.matches('select,input:not([type=radio],[type=checkbox])') && b.width<48)
                                bad.push(['squeezed',field.dataset.name,b.width]);
                        }
                        for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){
                            const a=parts[i].getBoundingClientRect(),b=parts[j].getBoundingClientRect();
                            if(Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2 && Math.min(a.right,b.right)-Math.max(a.left,b.left)>2)
                                bad.push(['overlap',field.dataset.name,parts[i].className,parts[j].className]);
                        }
                    }
                    return bad;
                });
                await p.screenshot({path:path.join(out,filename+'-'+stage+'.png'),animations:'disabled',fullPage:true});
                if(width===1440 && lang==='zh' && !useRegistry)
                    fs.writeFileSync(path.join(out,filename+'-'+stage+'.html'),await p.locator(map).innerHTML());
                assert.deepEqual(issues,[],filename+' '+stage+' '+JSON.stringify(issues.slice(0,6)));
            };
            try {
                await p.goto(lab+'/cgi-bin/luci/admin/'+url+'?lang='+lang);
                assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
                await p.waitForSelector('.cl-menu-ready');
                await p.waitForSelector(map+' .cl-panel-option');
                await check('initial');
                if(expected)assert.equal(await p.locator(map+' .cl-panel-block:visible').count(),expected,filename+' sections');
                if(name==='adguard'){
                    await row('config_file').locator('input').fill('/etc/example/config.yaml');
                    await toggle('advanced_settings'); await activate('advanced');
                    await row('gc').waitFor(); await check('advanced');
                    await activate('jail');await check('access');
                    await activate('general');await toggle('advanced_settings');
                    await p.locator(map+' li[data-tab="advanced"]').waitFor({state:'hidden'});
                    assert.equal(await row('config_file').locator('input').inputValue(),'/etc/example/config.yaml');
                }else if(name==='ttyd'){
                    await toggle('unix_sock');await row('_unix_sock_path').waitFor();assert(!await row('port').isVisible());
                    await toggle('ssl');await row('ssl_cert').waitFor();await check('socket');
                    await toggle('unix_sock');await toggle('ssl');await row('port').waitFor();
                }else if(name==='tailscale'){
                    await activate('account');await check('account');await activate('general');
                }else if(name==='upnp'){
                    await toggle('enable_upnp');await row('download').waitFor();
                    await activate('advanced');await toggle('use_stun');await row('stun_host').waitFor();
                    await check('advanced');await toggle('use_stun');await activate('setup');await toggle('enable_upnp');
                }else if(name==='docker'){
                    await activate('auth');await check('auth');
                    assert.equal(await p.locator('#cbi-dockerd-auth .placeholder:visible').count(),1);
                    await activate('globals');
                    await row('api_version').locator('.cbi-dropdown').first().click();
                    await row('api_version').locator('ul.dropdown').waitFor();
                    await p.keyboard.press('Escape');
                    useRegistry=true;
                    for (const readonly of [false,true])
                        await registryChecks(p,lab+'/cgi-bin/luci/admin/'+url+'?lang='+lang,activate,check,readonly);
                }else if(name==='collectd'){
                    const field=row('Hostname').locator('input');
                    await field.fill('node-test');
                    await field.blur();
                    await row('FQDNLookup').waitFor({state:'hidden'});
                    await field.fill('');
                    await field.blur();
                    await row('FQDNLookup').waitFor();
                }else if(name==='mounts'){
                    for(const field of ['_detect','_mountall']){
                        const operation=row(field);
                        assert(await operation.locator('output button').isVisible());
                        assert(!await operation.locator('.cbi-value-title').isVisible());
                        assert(await operation.locator('.cbi-value-description').isVisible());
                        assert(await operation.evaluate(el=>{
                            const text=n=>n.textContent.trim().replace(/\s+/g,' ');
                            return text(el.querySelector('.cbi-value-title'))===text(el.querySelector('button')) &&
                                !!text(el.querySelector('.cbi-value-description'));
                        }));
                    }
                }else if(name==='asu'){
                    await toggle('advanced_mode');await toggle('advanced_mode');
                }
                await p.evaluate(()=>document.dispatchEvent(new Event('clair-preview-ready')));
                if(expected)assert.equal(await p.locator(map+' .cl-panel-block:visible').count(),expected);
                assert.deepEqual(errors,[],filename+' '+errors.join(', '));
                console.log('PASS',filename);
            }catch(error){
                failures.push(filename+' '+error.message.slice(0,670)+' '+errors.join(' '));
                await p.screenshot({path:path.join(out,filename+'-failure.png'),fullPage:true,animations:'disabled'}).catch(()=>{});
            }finally{await p.close();}
        }
    };
    try{await Promise.all([worker(),worker(),worker()]);}
    finally{await ctx.close();}
    for(const failure of failures){console.error('FAIL',failure);process.exitCode=1;}
}
(async()=>{
    const selected=args.filter(a=>['webkit','chromium'].includes(a));
    for(const engine of selected.length?selected:['webkit','chromium']){
        const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try{
            const screens=[[1440,'light','zh'],[390,'dark','zh'],[320,'light','en'],[1024,'dark','en']];
            for(const params of args.includes('--quick')?screens.slice(0,2):screens)await test(b,engine,...params);
        }finally{await b.close();}
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
