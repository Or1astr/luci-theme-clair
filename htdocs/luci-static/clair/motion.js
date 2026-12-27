/* SPDX-License-Identifier: Apache-2.0
 * Short and interruptible. No preventDefault, synthetic clicks, timers on
 * polls, or delay before submitting forms. All content remains in LuCI. */
(() => {
    'use strict';
    const quiet=matchMedia('(prefers-reduced-motion: reduce)');
    const control=[
        'button','summary','.btn','.cbi-button','a[href]','[role="button"]',
        'input[type="button"]','input[type="submit"]','input[type="reset"]',
        '[data-clickable=true]','.cbi-dropdown li','.cbi-dropdown .open',
        '.cbi-dropdown:not(.btn)','[data-sortable-row]','tr[data-cl-lease]',
        'label.cbi-value-title[for]','.cl-login .cl-credentials label'
    ].join(',');
    const inactive=':disabled,[disabled],[aria-disabled="true"],[inert],[hidden],.disabled,[aria-busy="true"]';
    const reduced=()=>quiet.matches||!Element.prototype.animate;
    const owned=new WeakMap();
    const active=new Set();
    const exitEase='cubic-bezier(.18,.75,.17,1)';
    const spring='cubic-bezier(.21,.82,.28,1.15)';
    let held=null, lastTap=0, glide=null;
    function animate(el,key,frames,options) {
        if(!el?.isConnected||reduced())return;
        let effects=owned.get(el);
        if(!effects){effects=new Map();owned.set(el,effects);}
        effects.get(key)?.cancel();
        let motion;
        try{ motion=el.animate(frames,options); }catch(_){ return; }
        effects.set(key,motion); active.add(motion);
        const clear=()=>{
            active.delete(motion);
            if(effects.get(key)===motion)effects.delete(key);
        };
        motion.oncancel=motion.onfinish=clear;
        return motion;
    }
    function target(event){
        if(!(event.target instanceof Element))return null;
        if(event.target.closest('input:is([type=checkbox],[type=radio]),.cbi-checkbox label:empty'))return null;
        const el=event.target.closest(control);
        if(!el||el.closest(inactive)||el.closest('a[data-pv-src]')||el.matches('[data-no-motion]'))return null;
        if(el.closest('.cl-login .cl-credentials'))return el.closest('label');
        return el;
    }
    function depth(el) {
        if(el.matches('tr, label, .cbi-dropdown, .cbi-value-title, th'))return .986;
        return el.offsetWidth<60?.89:el.offsetWidth<150?.95:.978;
    }
    const softScale=(el,from,to,ms,easing,fill='none')=>animate(el,'press',
      [{scale:String(from)},{scale:String(to)}],{duration:ms,easing,fill});
    function up(cancelled=false) {
        if(!held)return;
        const {el,fx,amount}=held;
        held=null;
        el.removeAttribute('data-cl-down');
        if(!el.isConnected||reduced()){fx?.cancel();return;}
        const current=Number.parseFloat(getComputedStyle(el).scale)||1;
        fx?.cancel();
        if(cancelled){
            if(current<.999)softScale(el,current,1,90,exitEase);
        }else{
            // Even a very quick tap must leave a visible response.
            const start=Math.min(current,1-(1-amount)*.75);
            softScale(el,start,1,235,spring);
        }
    }
    document.addEventListener('pointerdown',e=>{
        up(true);
        if(e.button!==0||e.isPrimary===false||reduced())return;
        const el=target(e);
        if(!el)return;
        lastTap=performance.now();
        const amount=depth(el);
        el.dataset.clDown='';
        const fx=softScale(el,1,amount,95,exitEase,'forwards');
        held={el,fx,amount,id:e.pointerId,x:e.clientX,y:e.clientY};
    },{capture:true,passive:true});
    document.addEventListener('pointermove',e=>{
        if(held?.id!==e.pointerId)return;
        if(Math.abs(e.clientY-held.y)>9||Math.abs(e.clientX-held.x)>14)up(true);
    },{capture:true,passive:true});
    document.addEventListener('pointerup',e=>{if(held?.id===e.pointerId)up();},{capture:true,passive:true});
    for(const name of ['pointercancel','blur','pagehide']) window.addEventListener(name,()=>up(true),{passive:true});
    document.addEventListener('scroll',()=>{if(held)up(true);},{capture:true,passive:true});

    function clearGlide(){
        if(!glide)return;
        const {el,bar,timer}=glide;glide=null;clearTimeout(timer);
        el.removeAttribute('data-cl-glide');
        bar.removeAttribute('data-cl-track');
        for(const key of ['x','scale','bg','shadow','w','h','top','left'])bar.style.removeProperty('--cl-move-'+key);
    }
    function prepareSlide(el) {
        const bar=el.closest('.cbi-tabmenu,.tabs,.cl-tools-tabs');
        if(!bar||bar.matches('.cl-topic-tabs')||bar.closest('.cl-net-nested'))return;
        const from=bar.querySelector(':scope > .cbi-tab > a,:scope > li.active > a,:scope > [role=tab][aria-selected=true]');
        const to=el.closest('li')?.querySelector(':scope > a')||el.closest('[role=tab]');
        if(!from||!to||from===to||!from.offsetWidth||!to.offsetWidth)return;
        clearGlide();
        const start=from.getBoundingClientRect(),left=bar.scrollLeft;
        const pos=[...bar.children].indexOf(to.closest('li')||to);
        const previous=[...bar.children].indexOf(from.closest('li')||from);
        if(Math.abs(start.top-to.getBoundingClientRect().top)>start.height*.5)return;
        requestAnimationFrame(()=>{
            if(!to.isConnected||reduced()||!to.matches('[aria-selected=true],.cbi-tab>a,li.active>a'))return;
            clearGlide();
            const end=to.getBoundingClientRect();
            if(end.width<1)return;
            const style=getComputedStyle(to);
            const diff=start.left-end.left+left-bar.scrollLeft;
            if(style.backgroundColor!=='rgba(0, 0, 0, 0)'&&style.backgroundColor!=='transparent'&&Math.abs(diff)>2){
                const origin=bar.getBoundingClientRect();
                bar.style.setProperty('--cl-move-bg',style.backgroundColor);
                bar.style.setProperty('--cl-move-shadow',style.boxShadow);
                bar.style.setProperty('--cl-move-x',diff+'px');
                bar.style.setProperty('--cl-move-scale',String(start.width/end.width));
                bar.style.setProperty('--cl-move-w',end.width+'px');
                bar.style.setProperty('--cl-move-h',end.height+'px');
                bar.style.setProperty('--cl-move-left',end.left-origin.left+bar.scrollLeft-bar.clientLeft+'px');
                bar.style.setProperty('--cl-move-top',end.top-origin.top+bar.scrollTop-bar.clientTop+'px');
                to.dataset.clGlide='';
                bar.dataset.clTrack='';
                glide={el:to,bar,timer:setTimeout(clearGlide,320)};
            }
            const id=to.closest('li')?.dataset.tab;
            const pane=to.getAttribute('aria-controls')?document.getElementById(to.getAttribute('aria-controls')):
                [...(bar.nextElementSibling?.children||[])].find(n=>n.dataset.tab===id&&n.dataset.tabActive==='true');
            if(pane&&pane.offsetWidth>0){
                const sign=(pos<previous?-1:1)*(document.dir==='rtl'?-1:1);
                animate(pane,'tab',[{opacity:.54,translate:sign*11+'px 0'},{opacity:1,translate:'0 0'}],{duration:228,easing:exitEase});
            }
        });
    }
    // Keep one animation per changing box. Interpolate its actual height
    // and clip the extra rows, so neighbouring lines and footer controls
    // move together rather than crossing a temporary overlay.
    const resizing=new WeakMap();
    const running=new Set();
    function measure(el) {
        const old=resizing.get(el);
        const start=el.offsetHeight;
        if(old)old.finish();
        return {el,start};
    }
    function resize({el,start},end,menu=false) {
        if(reduced()||Math.abs(end-start)<2||!el.isConnected)return;
        const closing=start>end;
        const wasInert=el.hasAttribute('inert');
        el.toggleAttribute('data-cl-shutting',closing);
        el.dataset.clSizing='';
        if(menu&&closing)el.setAttribute('inert','');
        const from={height:start+'px'},to={height:end+'px'};
        if(menu){
            const cs=getComputedStyle(el);
            from.paddingBlockStart=start?cs.paddingBlockStart:'0px';
            from.paddingBlockEnd=start?cs.paddingBlockEnd:'0px';
            to.paddingBlockStart=end?cs.paddingBlockStart:'0px';
            to.paddingBlockEnd=end?cs.paddingBlockEnd:'0px';
            from.opacity=start?1:.1;to.opacity=end?1:.1;
        }
        const options={duration:menu?290:238,easing:'cubic-bezier(.25,.78,.25,1)',fill:'both'};
        const fx=animate(el,'size',[from,to],options);
        const state={finish(){
            if(resizing.get(el)!==state)return;
            resizing.delete(el); running.delete(state);
            el.removeAttribute('data-cl-sizing');el.removeAttribute('data-cl-shutting');
            if(menu&&closing&&!wasInert)el.removeAttribute('inert');
            fx?.cancel();
        }};
        resizing.set(el,state);running.add(state);
        if(fx)fx.finished.then(state.finish,state.finish);
        else state.finish();
    }
    function menuChange(button) {
        const nav=button.closest('#cl-nav');
        if(!nav)return;
        const before=nav.scrollTop;
        const rows=[...nav.querySelectorAll('#topmenu > li > .cl-sub')].map(measure);
        requestAnimationFrame(()=>{
            if(reduced()||!nav.isConnected)return;
            const intended=nav.scrollTop;
            const sizes=rows.map(row=>row.el.hidden?0:row.el.offsetHeight);
            rows.forEach((row,i)=>resize(row,sizes[i],true));
            // Preserve the user's original viewport while the groups expand.
            // The current heading should never leap away from a tap.
            nav.scrollTop=before;
            if(Math.abs(intended-before)>2){
                const start=performance.now();
                const initial=nav.scrollTop;
                let last=initial;
                function scroll(t){
                    if(reduced()||!nav.isConnected||Math.abs(nav.scrollTop-last)>2)return;
                    const k=Math.min(1,(t-start)/280);
                    nav.scrollTop=initial+(intended-initial)*(1-(1-k)**3);
                    last=nav.scrollTop;
                    if(k<1)requestAnimationFrame(scroll);
                }
                requestAnimationFrame(scroll);
            }
        });
    }
    function reveal(el){
        const group=el.closest('#topmenu .cl-group');
        if(group)return menuChange(group);
        const control=el.closest('.cl-net-toggle,.cl-lease-toggle,tr[data-cl-lease],.cbi-title [data-clickable],summary,.ci-more');
        if(!control)return;
        let row=control.closest('.cl-net-row,.cl-net-status,tr[data-cl-lease],details,tr.ci-process,.cbi-section');
        if(!row||row.matches('[data-cl-popup]'))return;
        if(row.matches('details')&&getComputedStyle(row).display==='contents')row=row.closest('.cl-uplink');
        if(!row||row.matches('.cbi-section')&&!control.closest('.cbi-title'))return;
        const before=measure(row);
        requestAnimationFrame(()=>{
            if(!row.isConnected||reduced())return;
            const end=row.offsetHeight;
            resize(before,end);
        });
    }

    document.addEventListener('click',e=>{
        if(reduced())return;
        const el=target(e);if(!el)return;
        if(!e.detail&&performance.now()-lastTap>350)
            animate(el,'press',[{scale:'1'},{scale:String(depth(el)),offset:.32},{scale:'1'}],{duration:245,easing:exitEase});
        if(el.closest('.cbi-tabmenu,.tabs,.cl-tools-tabs'))prepareSlide(el);
        reveal(el);
    },true);
    // On native LuCI navigations fade only the new view, not the entire
    // screen. No view transitions around polls, login or a status refresh.
    let previousView=null;
    function appear(){
        if(reduced())return;
        const view=document.querySelector('.cl-app #maincontent');
        if(!view||previousView===view)return;
        previousView=view;
        animate(view,'page',[{opacity:.62,translate:'0 9px'},{opacity:1,translate:'0 0'}],
             {duration:238,easing:exitEase});
    }
    document.addEventListener('luci-loaded',appear);
    document.addEventListener('clair-preview-ready',appear);
    if(document.body?.dataset.scene)appear();
    // Indicate which edge can reveal more columns or tabs. Observe only
    // native scrolling containers, and remove both fades at full width.
    const rails='.tabs,.cbi-tabmenu,.cl-tools-tabs,[data-cl-table-pan]';
    const watching=new WeakSet();
    const pending=new Set();
    let frame=0;
    function refreshEdges(){
        frame=0;
        for (const el of pending) {
            if (!el.isConnected) { sizes?.unobserve(el); watching.delete(el);continue; }
            const range=el.scrollWidth-el.clientWidth;
            let side='';
            if(el.clientWidth>0 && range>2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
                const rtl=getComputedStyle(el).direction==='rtl';
                const x=rtl?range+el.scrollLeft:el.scrollLeft;
                side=x<=1?'right':x>=range-1?'left':'both';
            }
            if(side && el.dataset.clEdges!==side)el.dataset.clEdges=side;
            if(!side && el.hasAttribute('data-cl-edges'))el.removeAttribute('data-cl-edges');
        }
        pending.clear();
    }
    function queue(el) {
        if (!el) return;
        pending.add(el);
        if (!frame) frame=requestAnimationFrame(refreshEdges);
    }
    const sizes=typeof ResizeObserver==='function' ? new ResizeObserver(items=>{
        for(const entry of items)queue(entry.target);
    }):null;
    function watchRail(el){
        if (!el.matches(rails))return;
        const rail=el.dataset.clTablePan==='parent'?el.parentElement:el;
        if(!rail)return;
        if(!watching.has(rail)){watching.add(rail);sizes?.observe(rail);}
        queue(rail);
    }
    function scanRails(node) {
        if(node.nodeType!==1)return;
        watchRail(node);
        for (const rail of node.querySelectorAll(rails))watchRail(rail);
    }
    function mountRails(){
        if(!document.body?.classList.contains('cl-app'))return;
        scanRails(document.body);
    }
    document.addEventListener('scroll',e=>{if(watching.has(e.target))queue(e.target);},{capture:true,passive:true});
    document.addEventListener('clair-preview-ready',mountRails);
    if (document.body) {
        mountRails();
        new MutationObserver(items=>{
            for (const item of items){
                if(item.type==='attributes'){
                    queue(item.target);queue(item.target.parentElement);
                    watchRail(item.target);
                }else{
                    if(watching.has(item.target))queue(item.target);
                    for(const node of item.addedNodes)scanRails(node);
                }
            }
        }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-cl-table-pan']});
    }
    quiet.addEventListener?.('change',()=>{
        if(!quiet.matches)return;
        up(true);clearGlide();for(const state of running)state.finish();for(const motion of active)motion.cancel();active.clear();
    });
})();
