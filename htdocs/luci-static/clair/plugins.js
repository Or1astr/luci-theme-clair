/* SPDX-License-Identifier: Apache-2.0
 * Two opt-in LuCI views. Decorate the plugin's existing cells so that a
 * poll, filter, sort or page change still owns the underlying data.
 */
(() => {
    'use strict';

    const watched = new WeakSet();
    const listen = (target, render, subtree = false) => {
        if (!target || watched.has(target)) return;
        watched.add(target);
        render(target);
        new MutationObserver(() => {
            if (target.isConnected) render(target);
        }).observe(target, {childList:true, subtree});
    };

    // An optional break after a complete IPv6 group keeps the copied address
    // intact, including ::. Some versions supply literal "<br>" text.
    function separateAddresses(cell) {
        for (const child of [...cell.childNodes]) {
            if (child.nodeType !== Node.TEXT_NODE || !child.data.trim()) continue;
            const lines = child.data.split(/<br\s*\/?>/i);
            const text = document.createDocumentFragment();
            lines.forEach((line,i) => {
                if (i) text.append(document.createElement('br'));
                const span = document.createElement('span');
                span.className = 'cl-tail-address';
                span.dir = 'ltr';
                // Keep the bracket, colon and port together with the last
                // hextet, including when the compact address ends in "::".
                const ipv6 = line.match(/^(.*?\[)([a-f\d:]+)(\]:\d{1,5})$/i);
                const parts = (ipv6 ? ipv6[2] : line).match(/[^:]*:+|[^:]+$/g);
                const endpoint = line.match(/^(.*?)((?:\d{1,3}\.){2})(\d{1,3}\.\d{1,3}:\d{1,5})$/);
                if (endpoint) {
                    const addr=document.createElement('span');
                    addr.className='cl-tail-endpoint';
                    addr.append(endpoint[2],document.createElement('wbr'),endpoint[3]);
                    span.append(endpoint[1],addr);
                } else if (parts && (ipv6 || parts.length>1 && parts.join('')===line)) {
                    if (ipv6) span.append(ipv6[1]);
                    parts.forEach((part,j) => {
                        if (j) span.append(document.createElement('wbr'));
                        span.append(part);
                    });
                    if (ipv6) span.append(ipv6[3]);
                } else span.textContent = line;
                text.append(span);
            });
            child.replaceWith(text);
        }
    }

    let relativeTime;
    function lastSeen(cell) {
        if (cell.childElementCount) return;
        const value = cell.textContent.trim();
        let display;
        if (value==='Now' || value===_('Now') || value==='立刻') display=_('Now');
        else if (value==='Just now') display=_('Just now');
        else {
            // Some plugin versions join translated words in English order.
            // Only normalize recognizable durations. Keep dates and custom
            // text intact and use the locale selected in LuCI.
            const match=/^(\d+)\s*(日|天|小时|小時|分鐘|分钟|分|days?|hours?|minutes?)\s*(?:前|ago)$/i.exec(value);
            if (!match) return;
            const unit=/^(?:日|天|day)/i.test(match[2]) ? 'day' : /^(?:小|hour)/i.test(match[2]) ? 'hour' : 'minute';
            try {
                relativeTime ||= new Intl.RelativeTimeFormat(document.documentElement.lang.replace(/_/g,'-'),{numeric:'always'});
                display=relativeTime.format(-Number(match[1]),unit).replace(/(\d)(?=[\u3400-\u9fff])/u,'$1 ');
            } catch (_) { return; }
        }
        if (cell.textContent !== display) cell.textContent = display;
    }

    // ExNode identifies a *candidate*. The plugin separately marks the
    // current exit node in the status cell. Preserve that distinction.
    function peerRole(row) {
        const name = row.cells[1].querySelector('strong');
        if (!name || name.childElementCount || !name.textContent.endsWith(' (ExNode)')) return;
        const role = document.createElement('span');
        role.className = 'cl-tail-exit';
        role.title = _('Available as exit node','Clair');
        role.textContent = role.title;
        name.textContent = name.textContent.slice(0,-9);
        row.cells[0].append(role);
    }

    // Only patch exact stock text that escaped the localized catalog.
    // The upstream server URL message is interpolated before translation.
    // Keep the literal calls visible to LuCI's catalog scanner. Build the
    // source-to-translation map only when the account form is present.
    const accountHints = _ => [
        _('Optional: Specify a custom control server URL (e.g., a Headscale instance, https://example.com).','Clair'),
        _('Leave blank for default Tailscale control plane.','Clair'),
        _('Optional: Specify an authentication key for the custom control server. Leave blank if not required.','Clair'),
        _('If you are using custom login server but not providing an Auth Key, will redirect to the login page without pre-filling the key.','Clair'),
        _('Click to get a login URL for this device.','Clair'),
        _('If the timeout is displayed, you can refresh the page and click Login again.','Clair'),
        _('Click to Log out account on this device.','Clair'),
        _('Disconnect from Tailscale and expire current node key.','Clair')
    ];
    function localizeAccount(settings) {
        const translations = new Map(accountHints((source,context) => [source,_(source,context)]));
        for (const hint of settings.querySelectorAll('[data-tab="account"] .cbi-value-description')) {
            for (const node of hint.childNodes) {
                if (node.nodeType !== Node.TEXT_NODE) continue;
                const text = node.data.trim(), copy = translations.get(text);
                if (copy && copy!==text) node.data = copy;
            }
        }
    }

    const navigations = new WeakMap();
    function settingsNavigation(map, section) {
        const settings = map.querySelector('#cbi-tailscale-settings');
        const tabs = settings?.previousElementSibling;
        if (!tabs?.matches('.cbi-tabmenu')) return;
        const tab = key => tabs.querySelector('li[data-tab="' + key + '"] > a');
        if (!tab('general') || !tab('account')) return;
        let nav = navigations.get(tabs);
        if (!nav) {
            nav = {selected:false, focused:null};
            navigations.set(tabs,nav);
            localizeAccount(settings);
            tabs.addEventListener('click', () => { nav.selected = true; });
            // Polling replaces the entire device list. Route new and
            // serialized jump buttons through the same actual LuCI tabs.
            const shortcuts = section.querySelector('.cl-tail-shortcuts') || document.createElement('nav');
            nav.links = shortcuts;
            shortcuts.className = 'cl-tail-shortcuts';
            shortcuts.setAttribute('aria-label',tabs.previousElementSibling?.textContent.trim() || _('Settings'));
            if (!shortcuts.childElementCount) {
                for (const key of ['general','account']) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.dataset.clTailTab = key;
                    button.textContent = tab(key).textContent.trim();
                    const pane = settings.querySelector('[data-tab="' + key + '"]');
                    if (pane?.id) button.setAttribute('aria-controls',pane.id);
                    shortcuts.append(button);
                }
            }
            shortcuts.addEventListener('click',event => {
                const key = event.target.closest('[data-cl-tail-tab]')?.dataset.clTailTab;
                if (key !== 'account' && key !== 'general') return;
                const target = tab(key);
                if (!target) return;
                event.stopPropagation();
                target.click();
                target.focus({preventScroll:true});
                // These are jump links above the device list. If the selected
                // setting is already readable, leave the viewport alone.
                const first = settings.querySelector('[data-tab-active="true"] .cbi-value:not(.hidden,[hidden])');
                const top = document.getElementById('cl-bar')?.getBoundingClientRect().bottom || 0;
                const bottom = document.querySelector('#view > .cbi-page-actions')?.getBoundingClientRect().top || innerHeight;
                const bounds = tabs.getBoundingClientRect();
                const end = Math.max(bounds.bottom, first?.getBoundingClientRect().bottom || 0);
                if (bounds.top < top || end > Math.min(innerHeight,bottom)) {
                    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
                    tabs.scrollIntoView({block:'start',inline:'nearest',behavior});
                }
            });
            shortcuts.addEventListener('focusin',e => { nav.focused = e.target; });
            shortcuts.addEventListener('focusout',e => queueMicrotask(() => {
                if (e.target.isConnected && document.activeElement !== e.target && nav.focused === e.target)
                    nav.focused = null;
            }));
        }
        const status = section.querySelector(':scope > dl > dd > span > strong');
        const running = section.querySelector(':scope > table');
        if (!nav.selected && (running || status)) {
            nav.selected = true;
            if (status && status.textContent.trim() === _('LOGGED OUT') &&
                settings.querySelector('[data-name="_login"] button') && !settings.contains(document.activeElement) &&
                !tabs.contains(document.activeElement) && !tab('account').parentElement.classList.contains('cbi-tab'))
                tab('account').click();
        }
        const list = section.querySelector(':scope > div > table.cbi-table');
        if (!list || list.previousElementSibling === nav.links) return;
        const previous = nav.focused;
        list.parentElement.querySelector(':scope > .cl-tail-shortcuts')?.remove();
        list.before(nav.links);
        if (previous && document.activeElement === document.body) previous.focus({preventScroll:true});
    }

    function tailStatus(section) {
        const map = section.closest('#cbi-tailscale');
        if (map) settingsNavigation(map,section);
        const state = section.querySelector(':scope > table');
        if (state && state.rows.length === 2 && state.rows[0].cells.length === 6 &&
                state.rows[1].cells.length === 6) {
            state.classList.add('cl-tail-summary');
            const [names, values] = state.rows;
            for (const cell of names.cells) {
                cell.setAttribute('role','columnheader');
                const label = cell.textContent.trim();
                if (label) values.cells[cell.cellIndex].dataset.clColumn = label;
            }
            separateAddresses(values.cells[3]);
            separateAddresses(values.cells[4]);
        }
        const devices = section.querySelector(':scope > div > table.cbi-table');
        const labels = devices?.querySelector('tr.cbi-table-header');
        if (!labels || labels.cells.length !== 8) return;
        devices.classList.add('cl-tail-devices');
        for (const row of devices.rows) {
            if (row === labels || row.cells.length !== 8) continue;
            row.classList.add('cl-tail-peer');
            const state = row.cells[0].querySelector('span[title]');
            if (state?.title && /^[●○]$/.test(state.textContent.trim())) {
                state.classList.add('cl-tail-state');
                state.setAttribute('aria-label', state.title);
            }
            peerRole(row);
            lastSeen(row.cells[7]);
            row.classList.toggle('cl-tail-v6',/\[[\da-f:]+\]:\d+$/i.test(row.cells[4].textContent.trim()));
            separateAddresses(row.cells[2]);
            if (row.cells[4].textContent.includes(':')) separateAddresses(row.cells[4]);
        }
    }

    function introduction(map) {
        const intro = map.querySelector(':scope > .cbi-map-descr');
        const title = document.getElementById('cl-title');
        if (!intro || !title || !intro.textContent.trim() || intro.children.length) return;
        let help = document.querySelector('#cl-bar .cl-tail-help');
        if (!help) {
            const group = document.createElement('div');
            group.className = 'cl-tail-heading';
            const label = _('About Tailscale','Clair');
            const button = document.createElement('summary');
            button.title = label;
            button.textContent = 'i';
            button.setAttribute('aria-label',label);
            help = document.createElement('details');
            help.dataset.clPopup = '';
            help.className = 'cl-disclosure cl-tail-help';
            const content = document.createElement('div');
            content.className = 'cbi-map-descr';
            help.append(button,content);
            title.before(group);
            group.append(title,help);
        }
        // The offline preview serializes #maincontent separately from the
        // toolbar. Keep the original source here for both live and offline use.
        help.querySelector('.cbi-map-descr').textContent = intro.textContent;
        intro.hidden = true;
    }

    function tailMap(map) {
        introduction(map);
        const setup = map.querySelector('[data-name="_setup_firewall"]');
        if (setup) {
            const name = setup.querySelector('.cbi-value-title')?.textContent.trim();
            const action = setup.querySelector('output button')?.textContent.trim();
            setup.classList.toggle('cl-tail-same', !!name && name === action);
        }
        const status = map.querySelector('#service_status_display');
        listen(status,tailStatus,true);
        // Tabs can be inserted after the first status response.
        listen(map.querySelector('#cbi-tailscale-settings')?.parentElement,() => {
            const current = map.querySelector('#service_status_display');
            if (current) settingsNavigation(map,current);
        });
    }

    function packages(table) {
        const header = table.querySelector('tr.cbi-section-table-titles');
        if (!header || header.cells.length !== 5) return;
        table.classList.add('cl-package-list');
        const headings=Array.from(header.cells).filter(c=>c.matches('th[data-sortable-row]'));
        if(headings.length&&!table.parentElement.querySelector(':scope > .cl-pkg-order')){
            const control=document.createElement('select');
            const text=_('Sort','Clair');
            control.className='cl-pkg-order';
            control.setAttribute('aria-label',text);
            const first=new Option(text,'',true,true);first.disabled=true;control.append(first);
            for (const h of headings)control.append(new Option(h.textContent.trim(),String(h.cellIndex)));
            table.before(control);
        }
        for (const row of table.rows) {
            if (row === header || row.cells.length !== 5) continue;
            row.classList.add('cl-package');
        }
    }
    function softView(view) {
        const table = view.querySelector('#packages');
        if (!table) return;
        view.classList.add('cl-package-manager');
        for (const label of view.querySelectorAll('#filter-label, #download-label')) {
            const field = label.parentElement.querySelector('input[type=text]');
            if (field && !field.hasAttribute('aria-labelledby')) field.setAttribute('aria-labelledby',label.id);
        }
        listen(table,packages,true);
    }
    function prepare() {
        const route = document.body?.dataset.route || document.body?.dataset.page;
        const view = document.getElementById('view');
        if (route === 'admin-services-tailscale') {
            listen(view, v => listen(v.querySelector('#cbi-tailscale'),tailMap));
        } else if (route === 'admin-system-package-manager') {
            listen(view,softView);
        }
    }
    document.addEventListener('clair-preview-ready',prepare);
    document.addEventListener('change',e=>{
        const target=e.target;
        if(!target.matches('select.cl-pkg-order')||target.value==='')return;
        const table=target.parentElement.querySelector('#packages');
        const headings=()=>table?.querySelector('tr.cbi-section-table-titles')?.cells;
        const th=headings()?.[target.value];
        if(!th?.matches('th[data-sortable-row]'))return;
        target.selectedIndex=0;
        th.click();
        requestAnimationFrame(()=>{
            const cells=headings();
            for(const opt of target.options){
                const h=cells?.[opt.value];
                if(!h?.matches('th[data-sortable-row]'))continue;
                const order=h.getAttribute('data-sort-direction');
                opt.textContent=h.textContent.trim()+(order==='desc'?' ↓':order==='asc'?' ↑':'');
            }
        });
    });
    document.addEventListener('luci-loaded',prepare);
    prepare();
})();
