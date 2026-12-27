/* SPDX-License-Identifier: Apache-2.0
 * Mount an unfamiliar extension on the loopback LuCI fixture, using the same
 * menu cache, view, JSONMap, dependencies and table markup as installed apps.
 * No live router requests, package installation or configuration writes.
 */
'use strict';
const path = require('node:path'), assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname,'../.work/browsers');
const pw = require('playwright'), lab='http://127.0.0.1:8732', cgi='/cgi-bin/luci';
const name='orchard', modulePath='orchard/console';
const view = `'use strict';
'require view';
'require form';
return view.extend({
    render: async function() {
        const m = new form.JSONMap({
            general:{enabled:'0',owner:'one',level:'low'},
            tree:[{'.name':'pear',name:'Sample pear',region:'coast'}]
        },_('Orchard'));
        m.readonly=!L.hasViewPermission();
        const section=m.section(form.NamedSection,'general','general',_('Configuration'));
        section.tab('basic',_('General Settings'));
        section.tab('more',_('Advanced Settings'));
        const flag=section.taboption('basic',form.Flag,'enabled',_('Enable'));
        flag.rmempty=false;
        const owner=section.taboption('basic',form.Value,'owner',_('Name'),_('Owner description'));
        owner.depends('enabled','1');
        const choice=section.taboption('more',form.ListValue,'level',_('Level'));
        choice.value('low',_('Low'));
        choice.value('high',_('High'));
        const grid=m.section(form.GridSection,'tree',_('Trees'));
        grid.anonymous=true;
        grid.option(form.Value,'name',_('Name'));
        grid.option(form.Value,'region',_('Region')).modalonly=true;
        const table=E('table',{id:'sample',class:'table'},[
            E('tr',{class:'tr table-titles'},['Name','Address','Description','Version','Action'].map(s=>E('th',{class:'th'},_(s)))),
            E('tr',{class:'tr'},[
              ...['Guest','2001:db8:100::1234','A very long description of the client network','2.3'].map(s=>E('td',{class:'td'},s)),
              E('td',{class:'td cbi-section-actions'},E('button',{class:'cbi-button',type:'button',click:e=>{ e.currentTarget.dataset.touched='1'; }},_('Details')))
            ])
        ]);
        return E([], [await m.render(), table]);
    },
    handleSaveApply:null, handleSave:null
});`;
function entry(title,order=10,children={},action={type:'view',path:modulePath}){
    return {title,action,order,children,satisfied:true};
}
function extend(tree){
    const groups=tree.children.admin.children;
    const nested=entry('Orchard',15,{
        history:entry('History',20,{archive:entry('Archive')}),
        general:entry('General',1),
        denied:{...entry('Denied'),satisfied:false},
        endpoint:{satisfied:true,children:{},action:{type:'call'}}
    });
    groups.services.children[name]=nested;
    groups.services.children.orchardalias=entry('Orchard alias',22,{},{type:'alias',path:'admin/services/'+name});
    groups.services.children.orchardtools=entry('Orchard tools',23,{
        overview:entry('Orchard overview'),readings:entry('Sample readings')
    },{type:'alias',path:'admin/services/orchardtools/overview'});
    for(const scope of ['status','network'])groups[scope].children[name]=entry('Orchard');
    groups[name]=entry('Orchard',33,{settings:entry('Settings'),summary:entry('Summary')});
    groups.emptyextension=entry('Empty extension',40,{denied:{...entry('Denied'),satisfied:false}},{type:'firstchild'});
}
async function exercise(engine,browser,width) {
    // A new app provides its *own* translations in the LuCI dictionary.
    const lang=width===320?'ar':width===393?'fr':'en';
    const words={
        ar:{Orchard:'البستان',General:'عام',History:'السجل',Archive:'الأرشيف','Sample readings':'القراءات',Trees:'الأشجار'},
        fr:{Orchard:'Verger',General:'Général',History:'Historique',Archive:'Archives','Sample readings':'Mesures',Trees:'Arbres'},
        en:{}
    }[lang];
    const t=s=>words[s]||s;
    const p=await browser.newPage({locale:lang,viewport:{width,height:832},isMobile:width<700,hasTouch:width<700,colorScheme:width<700?'dark':'light'});
    const errors=[];
    let installed=false;
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async r=>{
        const req=r.request(),u=new URL(req.url());
        if(u.origin!==lab){errors.push('External URL');return r.abort()}
        if(u.pathname===cgi+'/admin/menu' && installed){
            const response=await r.fetch(),tree=await response.json();
            extend(tree);return r.fulfill({response,json:tree});
        }
        if(u.pathname==='/luci-static/resources/view/'+modulePath+'.js')
            return r.fulfill({contentType:'application/javascript',body:view});
        if(req.resourceType()==='document'&&u.pathname.includes('/orchard')){
            const route=u.pathname.slice(cgi.length+1).split('/');
            const response=await r.fetch({url:lab+cgi+'/admin/system/system?lang=en'});
            const body=(await response.text())
                .replace('<html lang="en" dir="ltr">','<html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'">')
                .replace('</head>','<script>for(const [k,v] of Object.entries('+JSON.stringify(words)+'))TR[sfh(k)]=v;</script></head>')
                .replace(/data-(page|route)="[^"]+"/g,(_,k)=>'data-'+k+'="'+route.join('-')+'"')
                .replace(/L = new LuCI\((.*)\);/,(_,env)=>{
                    const info=JSON.parse(env);
                    info.dispatchpath=info.requestpath=route;
                    info.pathinfo='/'+route.join('/');
                    info.nodespec={...entry('Orchard'),readonly:u.searchParams.has('ro')};
                    return 'L = new LuCI('+JSON.stringify(info)+');';
                })
                .replace(/instantiateView\(['"]system\/system['"]\)/,"instantiateView('"+modulePath+"')")
                .replace(/^.*\/clair\/(network|tools|inspect|plugins|uplinks|leases|firewall-lists|live-values|readings)\.(css|js)\b.*$/gm,
                    (line,asset)=>({services:['plugins','live-values'],status:['inspect','readings','live-values'],network:['network','tools','readings']}[route[1]]||[]).includes(asset)?line:'');
            return r.fulfill({response,body});
        }
        return r.continue();
    });
    const q=s=>p.locator(s).first();
    const ready=async()=>{
        await q('.cl-menu-ready').waitFor();
        await q('#sample[data-cl-table]').waitFor();
        await p.waitForTimeout(160);
        assert(await p.evaluate(()=>L.env.sessionid==='offline'));
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'document overflow');
    };
    const visit=async route=>{await p.goto(lab+cgi+'/admin/'+route);await ready()};
    const click=async s=>{if(width<700)await q(s).tap();else await q(s).click()};
    try {
        await p.goto(lab+cgi+'/admin/system/system?lang=en');
        await q('#cbi-system').waitFor();await q('.cl-menu-ready').waitFor();
        assert.equal(await p.locator('#topmenu a[href*="orchard"]').count(),0);
        // The standard package manager invalidates the menu before reload.
        installed=true;
        await p.evaluate(async()=>{(await L.require('ui')).menu.flushCache()});
        await visit('services/orchard');
        const nav=await q('#topmenu').textContent();
        assert(!nav.includes('Empty extension')&&!nav.includes('Denied'));
        assert.equal(await p.evaluate(()=>document.documentElement.lang),lang);
        assert.equal(await q('#topmenu a[aria-current]').textContent(),t('Orchard'));
        assert.deepEqual(await p.locator('#tabmenu > ul > li > a').allTextContents(),['Orchard','General','History'].map(t));
        assert.equal(await q('#sample').getAttribute('data-cl-table'),width<600?'list':'wide');
        const input='#cbi-json [data-name=owner] input',flag='#cbi-json [data-name=enabled] input[type=checkbox]';
        assert(!await q(input).isVisible());
        await click(flag);await q(input).waitFor();
        await q(input).fill('test');
        await click('#cbi-json li[data-tab=more] a');
        await click('#cbi-json li[data-tab=basic] a');
        assert.equal(await q(input).inputValue(),'test');
        await click('#sample button');
        assert.equal(await q('#sample button').getAttribute('data-touched'),'1');
        await click('#cbi-json-tree .cbi-button-edit');
        const editor='#modal_overlay .cbi-modal [data-name=region] input';
        await q(editor).waitFor();
        assert.equal(await q(editor).inputValue(),'coast');
        await q(editor).fill('other');
        await click('#modal_overlay .cbi-modal .button-row button');
        await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
        await click('#cbi-json-tree .cbi-button-edit');
        await q(editor).waitFor();
        assert.equal(await q(editor).inputValue(),'coast');
        await p.keyboard.press('Escape');
        await p.waitForSelector('body.modal-overlay-active',{state:'detached'});
        await click('#tabmenu a[href$="/history"]');await ready();
        assert.equal(await p.locator('#tabmenu > ul').count(),2);
        await click('#tabmenu a[href$="/archive"]');await ready();
        assert.equal(await q('#tabmenu > ul:last-child li.active a').textContent(),t('Archive'));
        await visit('services/orchardtools/overview');
        assert.equal(await p.locator('#tabmenu a[href$="/orchardtools/readings"]').count(),1);
        if(width<700)await click('#cl-toggle');
        await q('#cl-search').fill(t('Sample readings'));
        assert.equal(await p.locator('#cl-results a[href$="/orchardtools/readings"]').count(),1,'alias loses registered subpages');
        await q('#cl-search').fill('Orchard alias');
        assert.equal(await p.locator('#cl-results a[href*="/orchardalias/"]').count(),0,'unregistered alias path');
        await visit('orchard');
        assert.equal(await p.locator('#topmenu a[href$="/admin/orchard"][aria-current]').count(),1,'missing section landing page');
        if(width<700)await click('#cl-toggle');
        await q('#cl-search').fill('Orchard');
        assert.equal(await p.locator('#cl-results a[href$="/admin/orchard"]').count(),1,'missing section search');
        await q('#cl-search').fill('Denied');
        assert.equal(await p.locator('#cl-results a').count(),0);
        await q('#cl-search').fill('firewall forwards');
        assert.equal(await p.locator('#cl-results a[href$="/network/firewall/forwards"]').count(),1);
        for(const section of ['services','network','status']) {
            await visit(section+'/orchard?ro');
            assert(await q(flag).isDisabled(),'read-only switch');
            assert(await q('#cbi-json').evaluate(e=>e.classList.contains('cl-panel-map')),section+' panel fallback');
        }
        installed=false;
        await p.evaluate(async()=>{(await L.require('ui')).menu.flushCache()});
        await p.goto(lab+cgi+'/admin/system/system?lang=en');
        await q('#cbi-system').waitFor();await q('.cl-menu-ready').waitFor();
        assert.equal(await p.locator('#topmenu a[href*="orchard"]').count(),0,'uninstalled menu still visible');
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,width,lang,'installation, menu, nested tabs, access, inputs, table, editor, alias, landing page, unknown sections');
    }catch(e){
        console.error(engine,width,errors,(await p.locator('#view').innerText()).slice(0,310));
        throw e;
    }finally{await p.close()}
}
(async()=>{
  for(const engine of ['webkit','chromium']){
    const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
    try{for(const w of [393,320,1440])await exercise(engine,b,w)}finally{await b.close()}
  }
})().catch(e=>{console.error(e);process.exitCode=1});
