// SPDX-License-Identifier: Apache-2.0
// Desktop pointer, wheel and browser history against the loopback labs only.
// Deliberately keep Chromium's classic scrollbar visible.
'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'..'), args=process.argv.slice(2);
const before=args.includes('--before'), capture=before||args.includes('--capture');
const out=path.join(root,'.work/v0114/explore',before?'before':'after');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'), prefix='/cgi-bin/luci/admin/';
const overview='status/overview', routing='status/routesj', firewall='status/nftables';
const ready={
    [overview]:'#status_leases tr[data-cl-lease]', [routing]:'#view table.table',
    [firewall]:'#view[data-ci-firewall] .nft-chain table[data-ci-rules]',
    'system/system':'#cbi-system', 'network/network':'#cbi-network-interface',
    'status/betterdpi':'.ns-root', 'services/tailscale':'.cbi-table',
    'system/package-manager':'#packages .tr'
};

// Replace only the native renderer's load method. No nft command or poll.
function firewallView() {
    const file=path.join(root,'.work/audit/static/resources/view/status/nftables.js');
    const source=fs.readFileSync(file,'utf8');
    const start=source.indexOf('load(){'), end=source.indexOf(',isActionExpression(',start);
    assert(start>0 && end>start,'Unexpected local nftables view');
    const base={family:'inet',table:'demo'}, nftables=[{table:{family:'inet',name:'demo'}}];
    for (const name of ['inbound','office','guest','audio','print','backup','media','outbound']) {
        nftables.push({chain:{...base,name}});
        for (let i=0;i<5;i++) nftables.push({rule:{...base,chain:name,comment:name+' '+i,expr:[
            {match:{left:{meta:{key:'iifname'}},op:'==',right:'br-'+name}},
            {counter:{packets:i+1,bytes:(i+1)*320}},
            name==='inbound'&&!i?{jump:{target:'print'}}:{accept:null}
        ]}});
    }
    return source.slice(0,start)+'load(){return Promise.resolve('+JSON.stringify([{nftables},'',''])+');}'+source.slice(end);
}

async function run(browser,engine,port) {
    const origin='http://127.0.0.1:'+port, key=engine+'-'+port;
    const viewport=port===8732?{width:1280,height:660}:{width:1440,height:900};
    const ctx=await browser.newContext({viewport,locale:'zh-CN',colorScheme:port===8738?'dark':'light',serviceWorkers:'block'});
    const errors=[],samples=[];
    let delayBoard, rateTick=0;
    const start=performance.now();
    // The native port list and rate sampler read at different cadences.
    // Integrate alternating two-second bursts once on the same physical link.
    function eth0Stats() {
        const seconds=(performance.now()-start)/1000;
        const busy=Math.floor(seconds/4)*2+Math.min(seconds%4,2);
        const rx=Math.round(busy*13*1024**2+(seconds-busy)*91);
        return {rx_bytes:rx,tx_bytes:rx*3};
    }
    await ctx.route('**/*',async r=>{
        const req=r.request(), u=new URL(req.url()), body=req.postData()||'';
        const block=why=>{errors.push('Blocked '+why);return r.abort()};
        if(u.origin!==origin)return block(u.origin);
        if(req.method()==='POST'){
            if(u.pathname==='/cgi-bin/cgi-exec' && port===8738){
                const command=new URLSearchParams(body).get('command');
                if(/^\/usr\/libexec\/package-manager-call list-(installed|available)$/.test(command))
                    return r.continue(); // static lists in tests/lab/plugins.py
            }
            if(!/^\/(?:cgi-bin\/luci\/admin\/)?ubus\/?$/.test(u.pathname))return block(u.pathname);
            const calls=[].concat(req.postDataJSON());
            for(const call of calls){
                const [,object,method]=call.params||[];
                if(['set','write','add','delete','apply','save','commit','set_settings','do_login','do_logout','setInitAction'].includes(method))
                    return block(object+'.'+method);
            }
            if(delayBoard && body.includes('"system","board"'))await delayBoard();
            if(port===8732 && /getRealtimeStats|getNetworkDevices|get_proto_handlers|network\.(interface|device)/.test(body)){
                const response=await r.fetch({maxRedirects:0}), json=await response.json();
                for(const {id,params} of calls){
                    const result=[].concat(json).find(row=>row.id===id);
                    const [,obj,method,args]=params||[];
                    if(method==='getRealtimeStats'){
                        if(!before)return block('Unexpected luci-bwc request');
                        const now=Math.floor(Date.now()/1000), bytes=++rateTick%2?91:13*1024**2;
                        result.result=[0,{result:[[now-1,0,0,0,0],[now,bytes,0,bytes*3,0]]}];
                    }
                    // Keep the history URLs unchanged while modeling the
                    // PPPoE parent and DHCPv6 child from the field fixture.
                    const data=result.result?.[1];
                    if(!before && method==='get_proto_handlers')data.pppoe={no_device:false};
                    if(!before && obj==='network.interface' && method==='dump'){
                        for(const iface of data.interface){
                            if(iface.interface==='wan')Object.assign(iface,{proto:'pppoe',l3_device:'pppoe-wan'});
                            if(iface.interface==='wan6')Object.assign(iface,{device:'pppoe-wan',l3_device:'pppoe-wan'});
                        }
                    }
                    if(obj==='network.device' && method==='status' && args?.name==='eth0')
                        Object.assign(data.statistics,eth0Stats());
                    if(method==='getNetworkDevices' && data?.eth0?.stats){
                        if(!before)data['pppoe-wan']={...data.eth0,ifindex:7,type:512,devtype:'tunnel',mtu:1492,
                            stats:{...data.eth0.stats}};
                        Object.assign(data.eth0.stats,eth0Stats());
                    }
                }
                return r.fulfill({response,json});
            }
        } else if(req.method()!=='GET')return block(req.method());
        if(before && /^\/luci-static\/clair\/[\w.-]+$/.test(u.pathname)){
            const file=path.join(root,'.work/v0114/base/htdocs',u.pathname);
            if(fs.existsSync(file))return r.fulfill({path:file});
            if(u.pathname.endsWith('.js'))return r.fulfill({contentType:'application/javascript',body:''});
        }
        if(/\/view\/status\/nftables(?:-legacy-check-v2)?\.js$/.test(u.pathname))
            return r.fulfill({contentType:'application/javascript',body:firewallView()});
        if(port===8732 && req.resourceType()==='document'){
            const response=await r.fetch({maxRedirects:0});
            return r.fulfill({response,body:(await response.text()).replace(/"pollinterval":\s*5/,'"pollinterval":1')});
        }
        return r.continue();
    });
    await ctx.addInitScript(()=>{
        if(location.port==='8738')
            localStorage.setItem('tailscale_derp_map_cache',JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()}));
        const frames=window.widths=[];
        function measure(){
            const box=document.querySelector('#cl-workspace');
            if(box && box.clientWidth && box.clientWidth!==frames.at(-1))frames.push(box.clientWidth);
            if(performance.now()<4000)requestAnimationFrame(measure);
        }
        requestAnimationFrame(measure);
    });
    const p=await ctx.newPage(), first=s=>p.locator(s).first(), wait=t=>p.waitForTimeout(t);
    p.setDefaultTimeout(7000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
    p.on('dialog',async d=>{errors.push(d.type());await d.dismiss()});
    const check=(ok,message)=>{if(!ok)errors.push(message)};
    const shot=tag=>p.screenshot({path:path.join(out,key+'-'+tag+'.png'),caret:'hide'});
    let layout;
    async function inspect(tag,y) {
        const s=await p.evaluate(()=>{
            const root=document.documentElement, get=id=>document.getElementById(id);
            const bar=get('cl-bar'), rect=bar.getBoundingClientRect(), nav=get('cl-nav');
            return {y:scrollY,max:root.scrollHeight-root.clientHeight,overflow:root.scrollWidth-root.clientWidth,
                barY:rect.y,radius:parseFloat(getComputedStyle(bar).borderTopLeftRadius),barWidth:rect.width,
                sideWidth:nav.querySelector('.cl-group').clientWidth,menuY:nav.scrollTop,
                viewEnd:get('view').getBoundingClientRect().bottom,frames:window.widths,
                alert:document.querySelector('.alert-message.danger')?.innerText};
        });
        samples.push({tag,...s});
        check(!s.alert && s.overflow<=1,tag+' '+(s.alert||'overflow '+s.overflow));
        if(y!=null)check(Math.abs(s.y-y)<=1,tag+' expected y='+y+' got '+s.y);
        if(!layout)layout=s;
        check(s.barY>0 && Math.abs(s.barY-layout.barY)<1 && s.radius===layout.radius && s.radius>0,
            tag+' toolbar moved or lost corners');
        if(s.sideWidth){
            check(Math.abs(s.barWidth-layout.barWidth)<=1,tag+' workspace width '+s.barWidth);
            check(s.sideWidth===layout.sideWidth,tag+' menu width '+s.sideWidth);
        }
        return s;
    }
    async function loaded(route,tag,y=0,hash=''){
        await p.waitForURL(origin+prefix+route+hash);
        await first('body.cl-menu-ready').waitFor();
        assert(await p.evaluate(()=>L.env.sessionid==='offline'));
        await first(ready[route]).waitFor({state:'attached'});
        await wait(390);
        assert.equal(await first('#topmenu a[aria-current="page"]').getAttribute('href'),prefix+route);
        const s=await inspect(tag,y);
        check(Math.max(...s.frames)-Math.min(...s.frames)<=1,tag+' asynchronous widths '+s.frames);
        return s;
    }
    async function group(id){
        const button=first('#topmenu .cl-group:has(.cl-'+id+')');
        if(await button.getAttribute('aria-expanded')!=='true'){
            await button.click();await wait(360);
        }
        assert.equal(await p.locator('#topmenu .cl-group[aria-expanded=true]').count(),1);
    }
    async function follow(route){
        await group(route.split('/')[0]);
        const link=first('#topmenu a[href="'+prefix+route+'"]');
        await link.click();
        return loaded(route,'click '+route);
    }
    async function wheel(delta,rail=false){
        const box=await first(rail?'#cl-nav':'#cl-workspace').boundingBox();
        await p.mouse.move(box.x+box.width*(rail ? .5 : .9),viewport.height*.56);
        await p.mouse.wheel(0,delta);
        await wait(230);
    }
    async function edge(bottom){
        const distance=await p.evaluate(end=>end?document.documentElement.scrollHeight-innerHeight-scrollY:-scrollY,bottom);
        const steps=Math.ceil(Math.abs(distance)/480);
        for(let i=0;i<steps;i++)await wheel(Math.round(distance*(i+1)/steps)-Math.round(distance*i/steps));
        await wait(350);
    }
    async function roundtrip(tag){
        await edge(true);
        const bottom=await inspect(tag+' end');
        check(Math.abs(bottom.y-bottom.max)<=4 && bottom.viewEnd>0,tag+' wrong or empty end');
        if(capture)await shot(tag+'-end');
        await wheel(80);await wait(tag==='overview'?2050:600);
        await inspect(tag+' overrun',bottom.y);
        await edge(false);await inspect(tag+' start',0);
    }
    async function liveValues(){
        await first('.cl-rate-value small:not(:empty)').waitFor();
        assert.equal(await first('.cl-rate-toggle > .cl-rate-source').textContent(),'eth0');
        assert.equal(await first('.cl-rates').getAttribute('title'),'WAN · eth0');
        await wheel(40);
        const measured=await p.evaluate(async()=>{
            const frames=[],start=performance.now();
            const result={series:frames,checked:0,redraws:0};
            let previousPort;
            while(performance.now()-start<4300){
                const device=document.querySelector('.cl-rate-source')?.textContent.trim();
                const port=[...document.querySelectorAll('.cl-port-list .ifacebox')].find(n=>
                    n.querySelector('.ifacebox-head')?.textContent.trim()===device);
                const replaced=previousPort && port!==previousPort;
                if(replaced)result.redraws++;
                previousPort=port;
                result.checked++;
                // Compare every rendered frame, including those where LuCI
                // replaces the grid. The first span is a screen-reader label.
                for(const dir of ['tx','rx']){
                    const physical=port?.querySelector('.cl-total[data-direction='+dir+']')?.lastChild?.data;
                    const wan=document.querySelector('.cl-rate[data-direction='+dir+'] .cl-rate-total bdi')?.textContent;
                    if(device!=='eth0'||!physical||physical!==wan){
                        result.mismatch={elapsedMs:Math.round(performance.now()-start),device,dir,physical,wan,
                            replaced:!!replaced,frame:result.checked};
                        return result;
                    }
                }
                const nodes=[...document.querySelectorAll('.cl-rate-value'),...document.querySelectorAll('.cl-total'),
                    ...document.querySelectorAll('.cl-rate-total bdi')];
                const pos=nodes.map(n=>{
                    const box=n.getBoundingClientRect();
                    return [Math.round(box.x),Math.round(box.y)];
                });
                const row=[scrollY,JSON.stringify(pos),...nodes.map(n=>n.matches('.cl-total')?n.lastChild.data:n.textContent)];
                if(String(row)!==String(frames.at(-1)))frames.push(row);
                await new Promise(resolve=>requestAnimationFrame(resolve));
            }
            return result;
        });
        samples.push({tag:'port and WAN values',...measured});
        if(measured.mismatch){
            await shot('counter-mismatch');
            throw new Error('WAN and physical counters differ: '+JSON.stringify(measured.mismatch));
        }
        const {series,checked,redraws}=measured;
        check(checked>0 && redraws>0,'missing live port redraws');
        console.log(key,checked,'matching frames across',redraws,'native grid refreshes');
        check(series.every(row=>row[0]===40 && row[1]===series[0][1] && row.length===14),'counter layout shifted');
        check(new Set(series.map(row=>row[2])).size>1,'WAN rate stayed constant');
        check(new Set(series.map(row=>row[4])).size>1,'port counters stayed constant');
        check(new Set(series.map(row=>row[12])).size>1,'WAN total stayed constant');
        await edge(false);
    }
    try {
        const initial=port===8743?routing:port===8738?'system/system':overview;
        await p.goto(origin+prefix+initial);await loaded(initial,'initial '+initial);
        if(port===8732){
            if(!before)await liveValues();
            await wheel(793);
            const start=await inspect('reading',793);
            await wheel(760,true);await wheel(760,true);
            const rail=await inspect('menu end',start.y);check(rail.menuY>0,'rail did not scroll');
            for(const id of ['network','services','system','status']){
                await group(id);await inspect('group '+id,start.y);
            }
            await p.evaluate(()=>history.replaceState({plugin:{value:'preserve'}},''));
            await follow(routing);await wheel(315);await inspect('route',315);
            await follow(overview);await wheel(523);await inspect('repeat visit',523);
            await p.goBack();await loaded(routing,'first back',315);
            await p.goBack();await loaded(overview,'second back',start.y);
            assert.deepEqual(await p.evaluate(()=>history.state),{plugin:{value:'preserve'}});
            await p.goForward();await loaded(routing,'first forward',315);
            await p.goForward();await loaded(overview,'second forward',523);
            await p.reload();await loaded(overview,'reload',523);
            await p.evaluate(()=>{
                let last=document.getElementById('status_leases');
                window.polls=0;
                new MutationObserver(()=>{
                    const table=document.getElementById('status_leases');
                    if(table && last!==table){last=table;window.polls++}
                }).observe(document.getElementById('view'),{childList:true,subtree:true});
            });
            await p.waitForFunction(()=>window.polls>=2);await inspect('two polls',523);
            await roundtrip('overview');
            await wheel(460);await inspect('before sidebar',460);
            // Raw pointer coordinates avoid Playwright auto-scrolling a sticky control.
            for(const expanded of [false,true]){
                const box=await first('#cl-toggle').boundingBox();
                await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
                await wait(410);
                assert.equal(await first('#cl-toggle').getAttribute('aria-expanded'),String(expanded));
                await inspect('sidebar '+expanded,460);
            }
            await follow(routing);
            // Home must cancel a pending history restore before the data arrives.
            let release,signal;
            const gate=new Promise(resolve=>release=resolve), started=new Promise(resolve=>signal=resolve);
            delayBoard=()=>{signal();return gate};
            let chosen,alarm;
            try{
                await p.goBack({waitUntil:'domcontentloaded'});
                await Promise.race([started,new Promise((_,reject)=>alarm=setTimeout(()=>reject(Error('missing overview request')),5000))]);
                await p.keyboard.press('Home');await wait(320);
                chosen=await p.evaluate(()=>scrollY);
            }finally{clearTimeout(alarm);delayBoard=null;release()}
            assert(chosen<460);
            await loaded(overview,'manual scroll during back',chosen);
            await wheel(445);
            await p.evaluate(()=>history.scrollRestoration='manual');
            await follow('system/system');
            await p.goBack();await loaded(overview,'plugin owns history',0);
            assert.equal(await p.evaluate(()=>history.scrollRestoration),'manual');
            await p.evaluate(()=>history.scrollRestoration='auto');
            await follow('system/system');
            await follow('network/network');await roundtrip('interfaces');
            await follow('status/betterdpi');await roundtrip('traffic');
        } else if(port===8743){
            await roundtrip('routing');
            await follow(firewall);await roundtrip('firewall');
            await first('a[href="#demo.print"]').click();
            for(const stage of ['rule anchor','reload anchor']){
                if(stage==='reload anchor')await p.reload();
                await loaded(firewall,stage,null,'#demo.print');
                const target=await first('[id="demo.print"]').boundingBox();
                const bar=await first('#cl-bar').boundingBox();
                check(target.y>=bar.y+bar.height-1 && target.y<viewport.height,stage+' hidden under toolbar '+target.y);
            }
            await follow(routing);await follow(firewall);await follow(routing);
        } else {
            await follow('system/package-manager');await roundtrip('packages');
            await follow('services/tailscale');await roundtrip('tailscale');
            await follow('system/system');
        }
    } catch(error){errors.push(error.stack.slice(0,850));await shot('error').catch(()=>{})}
    finally{
        fs.writeFileSync(path.join(out,key+'.json'),JSON.stringify({samples,errors},null,2));
        await ctx.close();
    }
    if(errors.length){console.error('FAIL',key,[...new Set(errors)]);process.exitCode=1}
    else console.log('PASS',key,samples.length,'desktop checkpoints');
}
async function test(engine){
    const browser=await pw[engine].launch(engine==='chromium'?{
        channel:'chrome',ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']
    }:{});
    try{
        for(const port of [8732,8743,8738])
            if(!args.some(a=>/^\d+$/.test(a))||args.includes(String(port)))await run(browser,engine,port);
    }finally{await browser.close()}
}
Promise.all(['webkit','chromium'].filter(e=>!args.some(a=>a==='webkit'||a==='chromium')||args.includes(e)).map(test))
    .catch(e=>{console.error(e);process.exitCode=1});
