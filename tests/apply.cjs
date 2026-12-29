// SPDX-License-Identifier: Apache-2.0
// Exercise the stock LuCI save, confirm and rollback UI, including real
// same-address navigation. Every action is answered by this loopback fixture.
'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw=require('playwright'), origin='http://127.0.0.1:8732',base=origin+'/cgi-bin/luci/admin/';
const output=path.resolve(__dirname,'../.work/apply');
const capture=process.argv.includes('--capture');
if(capture) fs.mkdirSync(output,{recursive:true});

async function run(browser,engine,width,lang,mode){
    const key=[engine,width,lang,mode].join('-'),mobile=width<720;
    const p=await browser.newPage({viewport:{width,height:mobile?730:618},isMobile:mobile,hasTouch:mobile,
        deviceScaleFactor:capture?(mobile?3:2):1,
        locale:lang==='zh-cn'?'zh-CN':lang,colorScheme:mode,reducedMotion:width===320?'reduce':'no-preference'});
    p.setDefaultTimeout(9000);
    const q=selector=>p.locator(selector).first(),modal='#modal_overlay > .modal';
    const action='.cbi-page-actions > .cbi-button-apply > ul:not(.dropdown)';
    const errors=[],requests=[];
    let scenario='success',documents=0;
    const shot=async name=>{if(capture)await p.screenshot({path:path.join(output,key+'-'+name+'.png')})};
    p.on('pageerror',err=>errors.push(err.message));
    await p.route('**/*',async r=>{
        const req=r.request(),url=new URL(req.url());
        if(url.origin!==origin){errors.push('Non-local request');return r.abort()}
        if(req.resourceType()==='document'){
            documents++;
            const response=await r.fetch();
            let body=(await response.text()).replace('"apply_holdoff": 4','"apply_holdoff": 1.25')
                .replace('"apply_display": 1.5','"apply_display": 0.72');
            if(scenario==='rollback')body=body.replace('"apply_rollback": 90','"apply_rollback": 1');
            return r.fulfill({response,body});
        }
        if(url.pathname.startsWith('/cgi-bin/luci/admin/uci/')){
            const kind=url.pathname.split('/').pop();
            requests.push(kind);
            if(kind==='confirm') return r.fulfill({status:204});
            if(kind==='apply_rollback'){
                if(scenario==='empty') return r.fulfill({status:204});
                if(scenario==='error') return r.fulfill({status:409,body:'conflict'});
                return r.fulfill({status:200,json:{}});
            }
            errors.push('Unexpected apply operation '+kind);
            return r.abort();
        }
        if(url.pathname==='/cgi-bin/cgi-exec'){
            const cmd=new URLSearchParams(req.postData()).get('command');
            if(cmd==='/usr/libexec/luci-peeraddr')return r.fulfill({
                json:{inbound_interfaces:scenario==='risk'?['lan']:[]}
            });
            errors.push('Unexpected command');
            return r.abort();
        }
        if(!url.pathname.startsWith('/ubus')||!req.postData())return r.continue();
        const changes=[].concat(req.postDataJSON()).filter(x=>x.params?.[1]==='uci'&&
            ['changes','add','set','delete','order'].includes(x.params[2]));
        if(!changes.length)return r.continue();
        const response=await r.fetch(),json=await response.json();
        for(const item of changes){
            const answer=[].concat(json).find(x=>x.id===item.id);
            if(item.params[2]!=='changes') answer.result=[0,{}];
            else if(scenario==='risk')answer.result=[0,{changes:{network:[['set','lan','proto','dhcp']]}}];
        }
        return r.fulfill({response,json});
    });
    const ready=async()=>{
        await q(action).waitFor();
        await p.waitForFunction(()=>window.L?.loaded);
        await p.waitForTimeout(240);
    };
    const fit=async()=>{
        const issue=await q(modal).evaluate(dialog=>{
            const r=dialog.getBoundingClientRect();
            return r.x<0 || r.right>innerWidth+1 || dialog.scrollWidth>dialog.clientWidth+1 ||
                Array.from(dialog.querySelectorAll('button')).some(b=>{
                    const t=b.getBoundingClientRect();
                    return t.left<r.left-1 || t.right>r.right+1 || t.height<43;
                });
        });
        assert(!issue,key+' dialog overflow');
    };
    const open=async(route,type)=>{
        scenario=type;requests.length=0;
        await p.goto(base+route+'?pending=1&catalog=1&lang='+lang);
        await ready();
        if(route==='system/system')await q('#view .cbi-tabmenu [data-tab="logging"] a').click();
        await p.waitForTimeout(200);
        await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
        await p.waitForTimeout(160);
        return p.evaluate(()=>({url:location.href,y:scrollY,tabs:Array.from(document.querySelectorAll('#view .cbi-tab')).map(n=>n.dataset.tab)}));
    };
    try{
        for(const route of (width===390?['system/system','network/dhcp','network/firewall/zones']:['system/system'])){
            const before=await open(route,'success');
            const old=documents;
            assert(before.y>0,key+' needs a scrollable form');
            if(route==='system/system')await shot('before');
            await q(action).click();
            await q(modal+' .cl-timeout time').waitFor();
            await p.waitForTimeout(230);
            await fit();
            const clock=await q(modal+' time').innerText();
            assert.match(clock,/^1:(29|30)$/,key);
            assert.equal(await p.evaluate(()=>L.Poll.active()),false);
            assert(Math.abs(before.y-await p.evaluate(()=>scrollY))<2,key+' moved before confirmation');
            if(route==='system/system')await shot('confirm');
            await q(modal+'.cl-complete').waitFor();
            assert.equal(await q(modal+' .cl-timeout').count(),0);
            if(route==='system/system')await shot('complete');
            await p.waitForEvent('load');await ready();
            await p.waitForTimeout(480);
            const after=await p.evaluate(()=>({url:location.href,y:scrollY,tabs:Array.from(document.querySelectorAll('#view .cbi-tab')).map(n=>n.dataset.tab)}));
            assert.equal(documents,old+1,'native refresh retained');
            assert.equal(after.url,before.url);
            assert.deepEqual(after.tabs,before.tabs);
            assert(Math.abs(after.y-before.y)<=1,JSON.stringify({before,after}));
            if(route==='system/system')await shot('after');
            assert.deepEqual(requests,['apply_rollback','confirm']);
            console.log('PASS',key,route,before.y,'→',after.y);
        }
        if(width===390) {
            for(const example of ['empty','error','risk','rollback']){
                const before=await open('system/system',example),old=documents;
                await q(action).click();
                await q('body.modal-overlay-active '+modal).waitFor();
                if(example==='risk'||example==='rollback'){
                    const buttons=q(modal+'.warning > .button-row');
                    await buttons.waitFor();await fit();
                    assert.equal(await buttons.locator('button').count(),3);
                    await p.waitForTimeout(220);await shot(example);
                    if(example==='risk')assert.deepEqual(requests,[]);
                    else assert.deepEqual(requests,['apply_rollback','confirm']);
                    await buttons.locator('button').first().click();
                } else {
                    await q(modal+'.alert-message:not(.spinning)').waitFor();await p.waitForTimeout(215);
                    await fit();await shot(example);
                    assert.equal(await q(modal+'.cl-complete').count(),0);
                }
                await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
                assert.equal(await p.evaluate(()=>L.Poll.active()),true);
                assert.equal(documents,old,key+' failed or cancelled apply navigated');
                assert.equal(await q('#view').evaluate(el=>el.style.minHeight),'');
                assert.equal(await p.evaluate(()=>sessionStorage.getItem('clair.reload')),null);
                assert(Math.abs(before.y-await p.evaluate(()=>scrollY))<=1,key+' moved after '+example);
                console.log('PASS',key,example);
            }
        }
        assert.deepEqual(errors,[]);
    }catch(e){
        const html=await q(modal).evaluate(n=>n.outerHTML.slice(0,475)).catch(()=>'');
        console.error(key,scenario,requests,errors,html);
        await shot('failure').catch(()=>{});throw e;
    }finally{await p.close()}
}
(async()=>{
    for(const engine of ['webkit','chromium']){
        const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            await run(b,engine,390,'zh-cn','dark');
            await run(b,engine,1280,'en','light');
            await run(b,engine,320,'de','light');
            await run(b,engine,360,'ar','dark');
        }finally{await b.close()}
    }
})().catch(e=>{console.error(e);process.exitCode=1});
