/* SPDX-License-Identifier: Apache-2.0
 * Refine LuCI's own fields and controls. Inputs keep their names, toolkit
 * instances, dependencies, error messages and save behaviour. */
(() => {
    'use strict';
    const one=(s,scope=document)=>scope.querySelector(s);
    const many=(s,scope=document)=>Array.from(scope.querySelectorAll(s));
    const create=(tag,cls,text)=>{
        const n=document.createElement(tag);
        n.className=cls;
        if(text)n.textContent=text;
        return n;
    };
    const attached=new WeakSet(), observed=new WeakSet();
    const phone=matchMedia('(max-width: 760px)');
    const closeOthers=except=>many('details[data-cl-popup][open]').forEach(n=>{if(n!==except)n.open=false;});
    function disclosure(title,kind,body,icon='') {
        const box=create('details','cl-disclosure '+kind);
        const summary=create('summary','',icon||title);
        if(icon){summary.setAttribute('aria-label',title);summary.title=title;}
        box.dataset.clPopup='';
        box.append(summary,body);
        return box;
    }
    function updateClock() {
        // Reuse exactly the router's localized date, timezone and wall time.
        // Never substitute the computer's clock for the router's clock.
        const field=this.closest('.cl-time-band');
        if(!field)return;
        const val=this.value.replace(/((?:GMT|UTC)[+−-](?:[0-9]|1[0-4]))(?=\d\d:\d\d:\d\d\b)/,'$1 ');
        const part=val.match(/\b(\d{1,2}):(\d\d):(\d\d)(?:\s?(?:[AP]M))?/i);
        const dial=one('.cl-dial',field);
        const date=one('.cl-calendar',field);
        const time=one('.cl-wall-time',field);
        if(!dial||!date||!time)return;
        if(!part){dial.hidden=true;time.textContent='';date.textContent=val;return;}
        dial.hidden=false;
        const hh=Number(part[1]),mm=Number(part[2]),ss=Number(part[3]);
        dial.style.setProperty('--cl-hour',((hh%12)*30+mm/2)+'deg');
        dial.style.setProperty('--cl-minute',(mm*6+ss/10)+'deg');
        time.textContent=part[0];
        date.textContent=val.replace(part[0],'').replace(/^\s*,|,\s*$/g,'').trim();
    }
    function localTime(row){
        const clock=one('#localtime[readonly]',row);
        if(!clock)return;
        const field=clock.parentElement;
        if(!one('.cl-clock-face',field)) {
            const face=create('div','cl-clock-face');
            face.setAttribute('aria-hidden','true');
            const dial=create('i','cl-dial');
            for(const cls of ['cl-hour-hand','cl-minute-hand','cl-hub'])dial.append(create('i',cls));
            const copy=create('div','cl-time-value');
            copy.append(create('span','cl-wall-time'),create('span','cl-calendar'));
            face.append(dial,copy);field.prepend(face);
            const buttons=one(':scope > .control-group',field);
            if(buttons&&buttons.children.length>1){
                const box=disclosure(_('Sync', 'Clair'),'cl-sync',buttons);
                field.append(box);
            }
        }
        row.classList.add('cl-time-band','cl-rounded-surface');
        clock.tabIndex=-1;
        clock.setAttribute('aria-label',one('.cbi-value-title',row)?.textContent.trim()||_('Local Time'));
        if(!attached.has(clock)) {
            attached.add(clock);clock.addEventListener('clair-clock',updateClock);
        }
        updateClock.call(clock);
    }
    function group(section,title,rows,kind){
        if(!rows.length)return;
        const block=create('section','cl-form-group cl-rounded-surface cl-'+kind);
        if(title)block.append(create('h4','cl-group-name',title));
        for(const row of rows)block.append(row);
        section.append(block);
    }
    const compactSystem=matchMedia('(max-width: 430px)');
    function placeSystemHelp(){
        const section=one('#cbi-system-system'), bar=one('#cl-bar #indicators');
        const tabs=section && one(':scope > .cbi-tabmenu',section);
        const local=section && one(':scope > .cl-help',section);
        const moved=bar && one(':scope > .cl-help',bar);
        if(!tabs||local)moved?.remove();
        if(!tabs||!bar)return;
        if(compactSystem.matches && local)bar.append(local);
        else if(!compactSystem.matches && !local && moved)tabs.before(moved);
    }
    compactSystem.addEventListener?.('change',placeSystemHelp);
    function refineSystem(map){
        const section=one('#cbi-system-system',map);
        if(!section)return;
        const tabs=one(':scope > .cbi-tabmenu',section);
        if(!tabs)return;
        const description=one(':scope > .cbi-map-descr',map);
        const heading=one(':scope > h3',section);
        if(description && !one(':scope > .cl-help',section)){
            const info=disclosure(heading?.textContent||_('Help', 'Clair'),'cl-help',description,'i');
            tabs.before(info);
            placeSystemHelp();
        }
        const rules={
            general:[
                [_('Device'),['hostname','description','notes'],'identity'],
                [_('Time zone & format', 'Clair'),['zonename','timezone','clock_timestyle','clock_hourcycle'],'zone']
            ],
            logging:[
                [_('System Log'),['log_size','log_file','conloglevel','cronloglevel'],'logging'],
                [_('Remote logging', 'Clair'),['log_ip','log_port','log_proto'],'remote']
            ],
            timesync:[
                ['', ['enabled','enable_server','interface','use_dhcp'],'sync-settings'],
                ['', ['server'],'servers']
            ],
            language:[['',['_lang','_mediaurlbase','_tablefilters'],'appearance']]
        };
        for(const pane of many(':scope > .cbi-section-node > [data-tab]',section)) {
            const key=pane.dataset.tab;
            if(!rules[key])continue;
            const time=one('[data-name="_systime"]',pane);
            if(time)localTime(time);
            if(pane.hasAttribute('data-cl-grouped'))continue;
            const rows=many(':scope > .cbi-value',pane).filter(n=>n!==time);
            if(!rows.length)continue;
            for(const [title,names,kind] of rules[key]){
                const members=names.flatMap(name=>rows.filter(r=>r.dataset.name===name));
                group(pane,title,members,kind);
            }
            group(pane,'',rows.filter(r=>r.parentNode===pane),'other-fields');
            pane.setAttribute('data-cl-grouped','');
        }
        section.classList.add('cl-system-layout');
    }

    // Keep the original tab list and its next sibling in place. On a narrow
    // screen the same list opens from the current section name.
    function longTabs(tabs){
        const holder=tabs.parentNode;
        if(!holder||tabs.closest('#modal_overlay')||!tabs.nextElementSibling)return;
        const visible=many(':scope > li[data-tab]',tabs).filter(n=>!n.hidden&&n.style.display!=='none');
        if(visible.length<6&&!tabs.classList.contains('cl-topic-tabs'))return;
        let bar=one(':scope > .cl-topic-toolbar',holder);
        if(!bar){
            bar=create('div','cl-topic-toolbar');
            const button=create('button','cl-topic-button');
            button.type='button';button.dataset.clFormAction='topics';
            button.setAttribute('aria-expanded','false');
            const input=create('input','cl-topic-search');
            input.type='search';input.autocomplete='off';
            input.placeholder=_('Search settings', 'Clair');input.setAttribute('aria-label',input.placeholder);
            const list=create('ul','cl-topic-results');
            list.hidden=true;
            bar.append(button,input,list);
            tabs.before(bar);
        }
        holder.classList.add('cl-topic-layout');
        tabs.classList.add('cl-topic-tabs');
        const trigger=one('.cl-topic-button',bar);
        const current=()=>one('li.cbi-tab > a',tabs)?.textContent.trim()||visible[0]?.textContent.trim()||'';
        trigger.textContent=current();
        if(attached.has(bar))return;
        attached.add(bar);
        const field=one('.cl-topic-search',bar),results=one('.cl-topic-results',bar);
        const panes=tabs.nextElementSibling;
        const toggle=open=>{
            holder.classList.toggle('cl-topics-open',open);
            trigger.setAttribute('aria-expanded',String(open));
        };
        const reset=()=>{field.value='';results.hidden=true;results.replaceChildren();};
        function select(tab,row){
            one('a',tab)?.click();reset();toggle(false);
            requestAnimationFrame(()=>{
                if(!row.isConnected||row.classList.contains('hidden'))return;
                row.scrollIntoView({block:'center',behavior:'instant'});
                const control=one('input:not([type=hidden]):not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)',row);
                if(control)control.focus({preventScroll:true});
                row.classList.add('cl-located');setTimeout(()=>row.classList.remove('cl-located'),1300);
            });
        }
        function find(){
            const term=field.value.toLowerCase().trim();
            if(!term)return reset();
            toggle(false);
            results.replaceChildren();
            for(const tab of many(':scope > li[data-tab]',tabs)){
                if(tab.style.display==='none'||tab.hidden)continue;
                const pane=Array.from(panes.children).find(n=>n.dataset.tab===tab.dataset.tab);
                if(!pane)continue;
                const tabName=tab.textContent.trim();
                for(const row of many(':scope > .cbi-value:not(.hidden):not([hidden])',pane)) {
                    const name=one(':scope > .cbi-value-title',row)?.textContent.trim();
                    if(!name||![name,row.dataset.name,tabName].join(' ').toLowerCase().includes(term))continue;
                    const link=create('button','',name);
                    link.append(create('small','',tabName));link.type='button';link.dataset.clFormAction='locate';
                    link.addEventListener('click',()=>select(tab,row));
                    const item=create('li','');item.append(link);results.append(item);
                }
            }
            if(!results.children.length)results.append(create('li','cl-no-setting',_('No results', 'Clair')));
            results.hidden=false;
        }
        trigger.addEventListener('click',()=>{reset();toggle(!holder.classList.contains('cl-topics-open'));});
        tabs.addEventListener('click',e=>{
            if(!e.target.closest('li[data-tab]'))return;
            toggle(false);reset();requestAnimationFrame(()=>{trigger.textContent=current();});
        });
        new MutationObserver(()=>{if(trigger.textContent!==current())trigger.textContent=current();})
            .observe(tabs,{attributes:true,subtree:true,attributeFilter:['class']});
        field.addEventListener('input',find);
        bar.addEventListener('keydown',e=>{
            if(e.isComposing)return;
            const items=many('button',results);
            if(e.key==='Escape'){reset();toggle(false);field.focus();e.preventDefault();}
            else if(e.key==='Enter'&&e.target===field){e.preventDefault();items[0]?.click();}
            else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
                e.preventDefault();
                const i=items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1);
                (i<0?field:items[Math.min(i,items.length-1)])?.focus();
            }
        });
    }

    function foldHelp(body){
        if(body.closest('details')||body.querySelector('input,button,textarea,select')||body.textContent.trim().length<78)return;
        const heading=create('summary','',_('Details', 'Clair'));
        const more=create('details','cl-field-help');
        body.before(more);
        more.append(heading,body);
    }
    function titleWithAction(section,name){
        if(!section||one(':scope > .cl-section-actions',section))return;
        const add=one(':scope > .cbi-section-create',section);
        if(!add||add.querySelector('input[type="text"]'))return;
        const line=create('div','cl-section-actions');
        section.prepend(line);
        line.append(one(':scope > h3',section)||create('h3','',name),add);
    }
    function setupForm(map){
        if(!map.isConnected)return;
        if(map.id==='cbi-system')refineSystem(map);
        if(map.id==='cbi-dhcp'){
            for(const tabs of many('#cbi-dhcp-dnsmasq > .cbi-tabmenu',map))longTabs(tabs);
            for(const body of many('#cbi-dhcp-dnsmasq .cbi-value-description, #cbi-dhcp-host > .cbi-section-descr',map))foldHelp(body);
            titleWithAction(one('#cbi-dhcp-host',map),_('Static leases', 'Clair'));
        }
        if(map.id==='cbi-ap_monitor'){
            titleWithAction(one('#cbi-ap_monitor-ap',map),_('Access points', 'Clair'));
            titleWithAction(one('#cbi-ap_monitor-client',map),_('Client notes', 'Clair'));
        }
        if(!observed.has(map)){
            observed.add(map);
            new MutationObserver(()=>setupForm(map)).observe(map,{childList:true});
        }
    }
    function prepare(){
        const view=one('#view');
        if(!view)return;
        if(!one('#cbi-system-system',view))one('#cl-bar #indicators > .cl-help')?.remove();
        for(const map of many(':scope > .cbi-map',view))setupForm(map);
        if(!observed.has(view)){
            observed.add(view);
            new MutationObserver(prepare).observe(view,{childList:true});
        }
    }
    function dismiss(except){
        for(const wrapper of many('.cl-topic-layout')){
            if(except&&wrapper.contains(except)&&except.closest('.cl-topic-toolbar,.cl-topic-tabs'))continue;
            wrapper.classList.remove('cl-topics-open');
            one('.cl-topic-button',wrapper)?.setAttribute('aria-expanded','false');
            const results=one('.cl-topic-results',wrapper);
            if(results)results.hidden=true;
        }
    }
    document.addEventListener('click',e=>{
        const box=e.target.closest('details[data-cl-popup]');
        closeOthers(box);
        if(e.target.closest('.cl-sync button'))closeOthers();
        dismiss(e.target);
    },true);
    document.addEventListener('keydown',e=>{
        if(e.key!=='Escape')return;
        const open=one('details[data-cl-popup][open]');
        if(open){open.open=false;one('summary',open)?.focus({preventScroll:true});e.preventDefault();}
        const topic=one('.cl-topics-open .cl-topic-button');
        if(topic){dismiss();topic.focus({preventScroll:true});e.preventDefault();}
    });
    document.addEventListener('focusin',e=>{closeOthers(e.target.closest('details[data-cl-popup]'));dismiss(e.target);});
    phone.addEventListener?.('change',()=>dismiss());
    document.addEventListener('clair-preview-ready',prepare);
    prepare();
})();
