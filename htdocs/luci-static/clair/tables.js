/* SPDX-License-Identifier: Apache-2.0
 * Responsive fallback for uncustomized LuCI tables. No rows, cells, buttons
 * or callbacks are cloned, moved or replaced. Only presentation attributes
 * are assigned to known field layouts. A compact sort picker delegates
 * to the matching original heading for multi-column lists.
 */
(() => {
    'use strict';
    const candidate = 'table.table, table.cbi-section-table, div.table, div.cbi-section-table';
    const specialized = [
        '.cl-overview', '#packages', '#cbi-tailscale', '#cbi-firewall-zone',
        '.cl-zones-map', '.cl-net-map', '#cbi-network-interface', '#cbi-dhcp', '#lease_status_table',
        '.ci-list', '[data-cl-inspect]', '#content_syslog', '.apm-page', '.apm-client-list',
        '#cbi-ap_monitor', '.ns-root', '.ap-root', '.cbi-dropdown', '.cbi-tooltip',
        '.cbi-filebrowser', '.touchsort-element', '.diag-action', '[data-cl-native-table]'
    ].join(',');
    const excluded = /^admin-(?:status-(?:overview|logs|dmesg|syslog|processes|routesj?|firewall|nftables|iptables|ap-monitor|xiaomi-ap-monitor|betterdpi|anti-pcdn|netify-stats)|network-(?:network|interfaces|dhcp|diagnostics)|system-(?:package-manager|opkg|software)|services-(?:tailscale|ap-monitor|betterdpi))(?:-|$)/;
    const complex = [
        'table', 'div.table', 'select', 'textarea', 'form', 'input:not([type="checkbox"],[type="hidden"],[type="button"],[type="submit"],[type="reset"])',
        '.cbi-dropdown', '.cbi-dynlist', '.cbi-filebrowser', '.cbi-progressbar', '.drag-handle',
        '.cbi-section-table-filter', '.cbi-section-table-descr', '.cbi-section-table-footer',
        '[draggable="true"]', '[contenteditable]:not([contenteditable="false"])',
        '[rowspan]:not([rowspan="1"])', '[colspan]:not([colspan="1"])',
        'br', 'pre', 'details', 'svg', 'canvas', 'img', 'video', 'iframe', 'ul', 'ol', 'dl'
    ].join(',');
    const buttons = 'button, .btn, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]';
    const rowSelector = ':scope > .tr, :scope > :is(.thead,.tbody,.tfoot) > .tr';
    const clean = s => s.trim().replace(/\s+/g,' ');
    const states = new Map();
    const orders = new WeakMap();
    function clearOrder(table) {
        orders.get(table)?.remove();
        orders.delete(table);
    }
    function listOrder(table,plan) {
        const sortKey='th[data-sortable-row]:not([data-sortable-row="false"])';
        const headings=plan.columns.filter(c=>c.name && c.header.matches(sortKey));
        if (!headings.length) { clearOrder(table); return; }
        let picker=orders.get(table);
        if (!picker) {
            const text=_('Sort', 'Clair');
            picker=document.createElement('select');
            picker.className='cl-table-order';
            picker.setAttribute('aria-label',text);
            const prompt=new Option(text,'',true,true);
            prompt.disabled=true;
            picker.append(prompt);
            picker.addEventListener('change',()=>{
                if (!picker.value || !table.isConnected) return;
                const target=table.querySelector('[data-cl-table-head="sort"]')?.cells?.[Number(picker.value)];
                picker.selectedIndex=0;
                if (target?.matches(sortKey)) target.click();
            });
            orders.set(table,picker);
        }
        headings.forEach(({header,name},i)=>{
            const dir=header.getAttribute('data-sort-direction');
            const label=name+(dir==='desc'?' ↓':dir==='asc'?' ↑':'');
            const option=picker.options[i+1];
            if (!option) picker.append(new Option(label,String(header.cellIndex)));
            else {
                if (option.textContent!==label) option.textContent=label;
                option.value=String(header.cellIndex);
            }
        });
        while (picker.options.length>headings.length+1) picker.remove(picker.options.length-1);
        if (table.previousElementSibling!==picker) table.before(picker);
    }
    const set = (node,name,value) => {
        const attr = 'data-cl-table' + (name ? '-' + name : '');
        if (value == null) node.removeAttribute(attr);
        else if (node.getAttribute(attr) !== value) node.setAttribute(attr,value);
    };
    const cells = row => Array.from(row.cells || row.children);

    // Estimate a readable column budget in rem. This avoids alternating
    // between a squeezed table and a stacked layout on successive resizes.
    function units(text) {
        let n = 0;
        for (const ch of text) {
            n += ch.codePointAt(0)>255 ? 1 : /[A-Z0-9@#%]/.test(ch) ? .63 : .5;
            if (n >= 30) break;
        }
        return n;
    }

    function inspect(table, emptyOnly) {
        const rows = Array.from(table.rows || table.querySelectorAll(rowSelector));
        if (!rows.length) return {mode:'native'};
        const body = [], headers = [];
        let placeholder = false;
        for (const row of rows) {
            if (row.matches('.placeholder')) placeholder = true;
            else if (row.matches('.table-titles,.cbi-section-table-titles,.cbi-section-table-descr,.cbi-section-table-filter') ||
                row.parentElement.matches('thead,.thead') || row.firstElementChild?.matches('th,.th')) headers.push(row);
            else body.push(row);
        }
        if (placeholder && !body.length && !table.querySelector('.placeholder :is(table,.table)')) {
            const controls = headers.some(h => h.querySelector('input, button, a, select, textarea, [role="button"]'));
            return {mode:controls ? 'empty-controls' : 'empty'};
        }
        if (emptyOnly) return {mode:'native'};
        if (headers.length > 1 || !body.length || placeholder || table.querySelector(complex))
            return {mode:'scroll'};

        // Some old, DIV-based modules label every field with data-title
        // instead of emitting an actual heading row. Accept only unanimous
        // column names; an irregular matrix is safer left as a table.
        const head = headers[0];
        const header = cells(head || body[0]);
        if (header.length < 2 || header.length > 12 || head && header.some(h =>
            !h.matches('th,.th') || h.querySelector('input,button,a,[role="button"]'))) return {mode:'scroll'};
        const names = header.map(h => clean(head ? h.textContent : h.dataset.title || ''));
        const columns = header.map((h,index) => ({
            header: h, name:names[index], size:Math.max(4.4,units(names[index])+1.6),
            type:h.classList.contains('cbi-section-actions') ? 'actions' : '',
        }));
        const items = [];
        for (const row of body) {
            const fields = cells(row);
            if (fields.length !== header.length) return {mode:'scroll'};
            const line = [];
            for (let i=0;i<columns.length;i++) {
                const col=columns[i], field=fields[i];
                if (!field.matches('td,.td') || field.matches('[hidden],.hidden')) return {mode:'scroll'};
                const checkbox=field.querySelector('input[type="checkbox"]');
                const action=field.querySelector(buttons);
                const heading=col.name || field.dataset.title?.trim();
                const text=clean(field.textContent);
                if (!head && clean(field.dataset.title||'')!==col.name) return {mode:'scroll'};
                if (field.querySelector('p + p, div + div:not(.cbi-value-description), .cbi-section')) return {mode:'scroll'};
                let kind = 'value';
                if (checkbox) {
                    if (action || field.querySelectorAll('input[type="checkbox"]').length!==1) return {mode:'scroll'};
                    kind='flag';
                } else if (action || field.matches('.cbi-section-actions')) {
                    if (!field.matches('.cbi-section-actions') && !col.header.matches('.cbi-section-actions') &&
                        i!==columns.length-1) return {mode:'scroll'};
                    kind='actions';
                }
                if ((!heading && kind!=='actions') || (col.type && col.type!==kind)) return {mode:'scroll'};
                col.type=kind;
                const length=units(text);
                const width=kind==='flag' ? 4.4 : kind==='actions' ?
                    Math.max(5, length+field.querySelectorAll(buttons).length*2.1) :
                    Math.min(i===0 ? 19 : 15, length + 1.45);
                col.size=Math.max(col.size,width);
                line.push({field,heading,length});
            }
            items.push({row,line});
        }
        const values=columns.filter(c=>c.type==='value');
        const flags=columns.filter(c=>c.type==='flag').length;
        const actions=columns.filter(c=>c.type==='actions').length;
        if (!values.length || actions>1) return {mode:'scroll'};
        const startup = document.body.dataset.route==='admin-system-startup' &&
            columns.length===3 && values.length===2 && columns[2].type==='actions' &&
            items.every(({row})=>row.matches(':has(> :last-child > div > button:nth-child(5):last-child)'));
        const primary=startup ? 1 : columns.indexOf(values[0]);
        columns[primary].size=Math.max(8.6,columns[primary].size);
        const budget=columns.reduce((n,c)=>n+c.size,0);
        const sortable=head && header.some(h=>h.hasAttribute('data-sortable-row'));
        const shortControls=columns.every(c=>c.type==='value'||c.size<=9.5);
        const shape=startup ? 'startup' : flags===1 && values.length<=2 && shortControls ? 'toggle' :
            (values.length>=5 && !flags ? 'pairs' : 'fields');
        return {mode:'auto',table,head,items,columns,primary,budget,shape,sortable};
    }

    function decorate(plan) {
        if (plan.decorated) return;
        plan.decorated=true;
        const role=(el,value)=>{if (!el.hasAttribute('role')) el.setAttribute('role',value);};
        role(plan.table,'table');
        if (plan.head) {
            set(plan.head,'head',plan.sortable?'sort':'labels');
            role(plan.head,'row');
        }
        for (const col of plan.columns) {
            if (plan.head) role(col.header,'columnheader');
            if (col.header.matches('th[data-sortable-row]:not([tabindex])')) col.header.tabIndex=0;
        }
        for (const {row,line} of plan.items) {
            set(row,'row','');
            role(row,'row');
            for (let i=0;i<line.length;i++) {
                const {field,heading,length}=line[i];
                const kind=i===plan.primary?'primary':plan.columns[i].type;
                role(field,'cell');
                set(field,'col',kind);
                const neutral=kind==='flag' && [_('Enabled'),'Enabled'].includes(heading);
                const caption=neutral ? _('Enable') : heading;
                set(field,'label',caption||null);
                // The Collectd summary refers to the initial UCI section,
                // not a draft checkbox. Keep the original status verbatim.
                if (field.dataset.name==='_dummy' && field.closest('#cbi-luci_statistics')) {
                    set(field,'initial',_('Original setting', 'Clair'));
                }
                if (neutral) {
                    const toggle=field.querySelector('input[type="checkbox"]');
                    const label=toggle?.getAttribute('aria-label');
                    if (toggle && !toggle.hasAttribute('aria-labelledby') && (!label || label===heading))
                        toggle.setAttribute('aria-label',[line[plan.primary].field.textContent.trim(),caption].filter(Boolean).join(' · '));
                }
                // Limit soft breaks to plain, unadorned IPv6 literals. Keep
                // every original character for copying and native sorting.
                const ip=kind==='value' && /^[\da-f:]{12,}(?:\/\d{1,3})?$/i.test(field.textContent) &&
                    field.textContent.split(':').length>=4;
                set(field,'ipv6',ip?'':null);
                if(ip && !field.children.length && field.childNodes.length===1){
                    const node=field.firstChild;
                    for(const m of [...node.data.matchAll(/:+(?=[\da-f])/gi)].reverse()){
                        const tail=node.splitText(m.index+m[0].length);
                        tail.before(document.createElement('wbr'));
                    }
                }
                set(field,'long',length>15 || (heading && units(heading)>13) ? '' : null);
            }
        }
    }

    function apply(table,plan,box) {
        const owner=table.parentElement;
        const width=Math.max(0,box.width);
        const flow=plan.mode==='auto' && width>0 && width<plan.budget*box.rem;
        const mode=flow?'list':plan.mode==='auto'?'wide':plan.mode;
        const registry=owner.classList.contains('cl-registry-editor');
        const scroll=!registry && (mode==='scroll' || mode==='empty-controls' || mode==='wide');
        if (mode==='list') decorate(plan);
        if ((registry || plan.docker) && width && width<= (plan.docker?53:58)*box.rem) {
            const head=table.querySelector('thead > tr.cbi-section-table-titles:not(.cbi-section-table-filter)');
            if (head && !head.querySelector('input,select,button,a')) {
                set(head,'head','sort');
                listOrder(table,{columns:cells(head).map(header=>({header,name:clean(header.textContent)}))});
            } else clearOrder(table);
        } else if (mode==='list' && plan.sortable) listOrder(table,plan);
        else clearOrder(table);
        set(table,'',mode==='native'?null:mode);
        set(table,'shape',mode==='list'?plan.shape:null);
        // Prefer the existing native scroll container. This keeps the DOM
        // relationship LuCI uses to measure editors, popups and drag handles.
        set(table,'pan',scroll ? owner.matches('.cbi-section,.cbi-tblsection,.cbi-section-node,.cbi-tabcontainer,.cbi-value-field')
            ? 'parent':'self' : null);
    }

    function monitor(root,emptyOnly) {
        const plans=new Map(),owners=new Map(),dirty=new Set();
        const sizes=new WeakMap();
        let frame=0;
        const schedule=()=>{if (!frame) frame=requestAnimationFrame(draw);};
        const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(entries=>{
            for (const entry of entries) {
                const width=entry.contentRect.width;
                if (sizes.get(entry.target)!==width) { sizes.set(entry.target,width); schedule(); }
            }
        });
        const find=node=>{
            if (node.nodeType!==Node.ELEMENT_NODE) return;
            if (node.matches(candidate)) dirty.add(node);
            for (const table of node.querySelectorAll(candidate)) dirty.add(table);
        };
        function draw() {
            frame=0;
            for (const [table,info] of plans) {
                if (!root.contains(table) || table.parentElement!==info.owner) {
                    clearOrder(table);
                    plans.delete(table);
                    const count=owners.get(info.owner)-1;
                    if (count===0) { owners.delete(info.owner); resize?.unobserve(info.owner); }
                    else owners.set(info.owner,count);
                }
            }
            for (const table of dirty) {
                const docker=table.matches('[data-cl-docker-list] > table[data-cl-native-table="docker"]');
                if (!root.contains(table) || (!docker && table.closest(specialized)) || table.parentElement.closest(candidate)) continue;
                const owner=table.parentElement;
                if (!plans.has(table)) {
                    owners.set(owner,(owners.get(owner)||0)+1);
                    if (owners.get(owner)===1) resize?.observe(owner);
                }
                plans.set(table,{owner,plan:docker ? {mode:'native',docker:true} : inspect(table,emptyOnly)});
            }
            dirty.clear();
            if (!plans.size) return;
            const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
            const boxes=new Map();
            for (const owner of owners.keys()) {
                const style=getComputedStyle(owner);
                const width=owner.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0);
                boxes.set(owner,{width,rem});
            }
            for (const [table,info] of plans) apply(table,info.plan,boxes.get(info.owner));
        }
        const observer=new MutationObserver(changes=>{
            let removed=false;
            for (const m of changes) {
                const target=m.target.nodeType===Node.ELEMENT_NODE?m.target:m.target.parentElement;
                const table=target?.closest(candidate);
                if (table) dirty.add(table);
                if (m.type==='childList') {
                    for (const el of m.addedNodes) find(el);
                    if (!removed && plans.size) for (const el of m.removedNodes) {
                        if (el.nodeType===Node.ELEMENT_NODE && (el.matches(candidate)||el.querySelector(candidate))) {
                            removed=true;
                            break;
                        }
                    }
                }
            }
            if (removed||dirty.size) schedule();
        });
        observer.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,
            attributeFilter:['data-sortable-row','data-sort-direction','data-cl-native-table','colspan','rowspan','draggable','hidden']});
        if (!resize) window.addEventListener('resize',schedule,{passive:true});
        find(root);
        if (dirty.size) schedule();
        return () => {
            observer.disconnect();
            for (const table of plans.keys()) clearOrder(table);
            resize?.disconnect();
            if (!resize) window.removeEventListener('resize',schedule);
            if (frame) cancelAnimationFrame(frame);
        };
    }

    function init() {
        const route=document.body.dataset.route||document.body.dataset.page||'';
        const skip=!document.body.matches('.cl-app') || excluded.test(route) ||
            /^admin-network-firewall(?:-zones)?$/.test(route);
        // The zones view has its own form design. Other firewall plugins
        // only receive the empty-state repair, never a different row layout.
        const emptyOnly=/^admin-network-firewall-/.test(route);
        for (const [node,stop] of states) {
            if (!node.isConnected || skip) { stop(); states.delete(node); }
        }
        if (skip) return;
        for (const node of document.querySelectorAll('#view,#modal_overlay')) {
            if (!states.has(node)) states.set(node,monitor(node,emptyOnly));
        }
    }
    document.addEventListener('clair-preview-ready',init);
    document.addEventListener('luci-loaded',init);
    if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
    else init();
})();
