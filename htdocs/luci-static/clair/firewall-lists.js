/* SPDX-License-Identifier: Apache-2.0
 * Adapt only the stock firewall rule grids and their own definition sheets.
 * LuCI keeps its native headers, cell indices, controls and drag targets.
 */
(() => {
    'use strict';
    const paths = { forwards:'redirect', rules:'rule', snats:'nat', ipsets:'ipset', custom:'custom' };
    const one = (scope, selector) => scope?.querySelector(selector);
    const all = (scope, selector) => Array.from(scope.querySelectorAll(selector));
    const label = el => el?.textContent.trim() || '';
    const local = (en, zh) => /^zh/i.test(document.documentElement.lang) ? zh :
        (typeof window._ === 'function' ? window._(en) : en);
    const normalized = s => s.replace(/[\s·\-–—:：]/g,'').toLowerCase();
    const seen = new WeakSet();
    function observe(root, update, attributes) {
        if (!root || seen.has(root)) return;
        seen.add(root);
        new MutationObserver(() => {
            if (root.isConnected) update();
        }).observe(root, {childList:true, subtree:true, attributeFilter:attributes});
    }

    function titles(h2, h3, type) {
        const page = normalized(label(document.getElementById('cl-title')));
        const tab = normalized(label(one(document,'#tabmenu li.active > a')));
        if (!page || !tab) return;
        const current = normalized(label(h2));
        // LuCI's zh_Hans translations use both IP 集合 and IP 集.
        const matches = name => name === tab || (type === 'ipset' && /^ip集[合]?$/.test(name) && /^ip集[合]?$/.test(tab));
        if (h2 && (matches(current) || (current.startsWith(page) && matches(current.slice(page.length)))))
            h2.classList.add('cl-fw-echo');
        if (h3 && matches(normalized(label(h3)))) h3.classList.add('cl-fw-echo');
    }

    function code(view) {
        const field = one(view, ':scope > p > textarea');
        const title = one(view, ':scope > h2');
        if (!field || !title) return;
        titles(title,null,'custom');
        field.parentElement.classList.add('cl-fw-code');
        if (!field.hasAttribute('aria-label')) field.setAttribute('aria-label',label(title));
    }

    function softBreaks(node,pattern) {
        if (node.childNodes.length !== 1 || node.firstChild.nodeType !== 3) return;
        const text = node.firstChild;
        for (const part of [...text.data.matchAll(pattern)].reverse()) {
            const tail = text.splitText(part.index + part[0].length);
            tail.before(document.createElement('wbr'));
        }
    }
    function decorateRow(row) {
        const name = label(row.cells[0]);
        if (name.length > 16) softBreaks(row.cells[0], /[_./-]+(?=\S)/g);
        // Some LuCI catalogues leave this conjunction in English. Restrict
        // the correction to the two fixed protocol labels, never a rule name.
        if (/^zh/i.test(document.documentElement.lang)) {
            const family = one(row,'td[data-name="_match"] > small > span:first-child > var:first-child');
            const join = family?.nextSibling;
            if (label(family) === 'IPv4' && join?.data === ' and ' && label(family.nextElementSibling) === 'IPv6')
                join.data = ' 和 ';
        }
        const warning = one(row,'td[data-name="enabled"] .cbi-checkbox > label.cbi-tooltip-container');
        // Keep short port numbers together with their labels on narrow cards.
        for (const value of all(row,'td small > span > var')) {
            const prefix=value.previousSibling;
            if (!/^\d{1,5}(?:[-:]\d{1,5})?$/.test(value.textContent) || prefix?.nodeType!==3) continue;
            const match=/(?:端口|連接埠|\bports?)\s*$/i.exec(prefix.data);
            if (!match) continue;
            const phrase=document.createElement('span');
            phrase.className='cl-fw-port';
            const text=prefix.splitText(match.index);
            value.before(phrase);
            phrase.append(text,value);
        }
        const message = one(warning,':scope > .cbi-tooltip');
        if (warning && label(message) && warning.firstChild?.data?.startsWith('⚠')) {
            warning.classList.add('cl-fw-warning');
            warning.tabIndex = 0;
            warning.setAttribute('role','img');
            warning.setAttribute('aria-label',label(message));
        }
        for (const control of all(row, '.cbi-section-actions button, [data-name="enabled"] input[type="checkbox"]')) {
            const title = control.title || control.closest('td').dataset.title || label(control);
            const current = control.getAttribute('aria-label');
            if (name && title && (!current || current === title) && !control.hasAttribute('aria-labelledby'))
                control.setAttribute('aria-label',title + ' · ' + name);
        }
        // Preserve copy text and LuCI's native sort/filter values. A soft
        // break at a hextet boundary is preferable to an orphan digit.
        for (const value of all(row, 'td var,td[data-name="entry"]')) {
            if (value.childNodes.length !== 1 || value.firstChild.nodeType !== 3) continue;
            const text = value.firstChild.data;
            if (!text.includes(':') || !/^[!\s\dA-Fa-f:./-]+$/.test(text)) continue;
            softBreaks(value,/:+(?=[\da-f])/gi);
            value.classList.add('cl-fw-address');
        }
    }

    function list(view,type) {
        const map = one(view,':scope > #cbi-firewall');
        const section = one(map,':scope > #cbi-firewall-' + type);
        const table = one(section,':scope > table.cbi-section-table');
        const h2 = one(map,':scope > h2');
        if (!table) return;
        titles(h2,one(section,':scope > h3'),type);
        map.classList.add('cl-fw-map');
        const rows = all(table,':scope > tbody > tr[data-sid]');
        const ready = rows.length && rows.every(row => one(row,'td[data-name="enabled"]') &&
            one(row,type === 'ipset' ? 'td[data-name="name"]' : 'td[data-name="_match"]'));
        // A re-render may reuse the old section. Restore native empty
        // handling, including the placeholder and its original add button.
        if (!ready) {
            if (table.dataset.clNativeTable === 'firewall') delete table.dataset.clNativeTable;
            section.classList.remove('cl-fw-list');
            const help = one(section,':scope > .cl-fw-info');
            const description = one(help,'.cbi-map-descr');
            if (description) map.insertBefore(description,one(map,':scope > .cbi-section'));
            help?.remove();
            one(section,':scope > .cl-fw-sort')?.remove();
            return;
        }
        table.dataset.clNativeTable = 'firewall';
        section.classList.add('cl-fw-list');
        if (!table.hasAttribute('aria-label') && h2) table.setAttribute('aria-label',label(h2));
        if (!table.hasAttribute('role')) table.setAttribute('role','table');
        // Restore table roles for accessibility engines which infer semantics
        // from CSS display. Sorting still dispatches on the native th elements.
        for (const el of all(table,'thead:not([role]),tbody:not([role]),tr:not([role]),th:not([role]),td:not([role])')) {
            el.setAttribute('role',({THEAD:'rowgroup',TBODY:'rowgroup',TR:'row',TH:'columnheader',TD:'cell'})[el.tagName]);
        }
        const headings = one(table,'thead tr.cbi-section-table-titles:not(.cbi-section-table-filter)');
        for (const input of all(table,'thead input.cbi-section-filter:not([aria-label])')) {
            const i = input.closest('th').cellIndex;
            const title = label(headings?.cells[i]);
            if (!title) continue;
            if (input.placeholder === '0/1') input.placeholder = title + ' 0/1';
            else if (!i && !input.placeholder.includes(title)) input.placeholder += ' ' + title;
            input.setAttribute('aria-label',input.placeholder || title);
        }
        const description = one(map,':scope > .cbi-map-descr');
        if (description && label(description) && !one(section,':scope > .cl-fw-info')) {
            const help = document.createElement('details');
            help.className = 'cl-disclosure cl-help cl-fw-info';
            help.dataset.clPopup = '';
            const button = document.createElement('summary');
            button.textContent = 'i';
            button.setAttribute('aria-label',label(h2) + ' · ' + local('Help','帮助'));
            help.append(button,description);
            table.before(help);
        }
        if (one(table,'thead th[data-sortable-row]') && !one(section,':scope > .cl-fw-sort')) {
            // Reveal the real headings rather than reimplementing sort.
            const sort = document.createElement('details');
            sort.className = 'cl-fw-sort';
            const button = document.createElement('summary');
            button.textContent = local('Sort','排序');
            if (headings) {
                if (!headings.id) headings.id = section.id + '-sort';
                button.setAttribute('aria-controls',headings.id);
            }
            sort.append(button);
            table.before(sort);
        }
        for (const row of rows) decorateRow(row);
    }

    const boundaries = {
        general:['src','dest','target'],
        advanced:['src_mac','reflection','helper','limit','log'],
        timed:['start_time','utc_time'],
        ipset:['match','maxelem']
    };
    function groups(pane,type) {
        const tab = pane.dataset.tab || 'ipset';
        const starts = boundaries[tab];
        if (!starts) return;
        const rows = all(pane,':scope > .cbi-value:not(.hidden,[hidden])');
        const split = row => starts.includes(row.dataset.name) ||
            (type === 'nat' && tab === 'general' && row.dataset.name === 'dest_ip');
        rows.forEach((row,i) => {
            row.toggleAttribute('data-cl-fw-start',!i || split(row));
            row.toggleAttribute('data-cl-fw-end',!rows[i+1] || split(rows[i+1]));
            if (tab !== 'timed') return;
            const title = one(row,':scope > label.cbi-value-title');
            if (!title || title.children.length) return;
            const format = /[(（](?:hh:mm:ss|yyyy-mm-dd)[)）]$/i.exec(title.textContent);
            if (format && title.firstChild?.nodeType === 3) {
                const hint = document.createElement('span');
                hint.className = 'cl-fw-format';
                hint.append(title.firstChild.splitText(format.index));
                title.append(hint);
            }
        });
    }
    function sheet(overlay,view,type) {
        const map = one(overlay,'.modal.cbi-modal > #cbi-firewall:not(.hidden)');
        const fields = one(map,':scope > .cbi-section > .cbi-section-node[data-section-id]');
        if (!fields || !one(fields,'[data-name="name"]')) return;
        if (!map.classList.contains('cl-fw-editor')) map.classList.add('cl-fw-editor');
        const title = one(map.parentElement,':scope > h4');
        const base = label(one(view,'#cbi-firewall > h2'));
        const prefix = label(document.getElementById('cl-title')) + ' - ';
        const full = label(title);
        if (title && !title.children.length && base.startsWith(prefix) && (full === base || full.startsWith(base + ' - '))) {
            title.textContent = base.slice(prefix.length) + (full === base ? '' : ' · ' + full.slice(base.length + 3));
        }
        for (const pane of all(fields,':scope > [data-tab-title]')) groups(pane,type);
        if (type === 'ipset') {
            groups(fields,type);
            const match = one(fields,'[data-name="match"] .cbi-value-field > .cbi-value-description');
            if (match && one(match,'code') && !one(match,'input,button,select,textarea')) {
                const syntax = document.createElement('details');
                syntax.className = 'cl-fw-syntax';
                const heading = document.createElement('summary');
                heading.textContent = local('Syntax','匹配语法');
                match.before(syntax);
                syntax.append(heading,match);
            }
        }
    }
    function prepare() {
        const route = document.body?.dataset.route || document.body?.dataset.page || '';
        const key = /^admin-network-firewall-(forwards|rules|snats|ipsets|custom)$/.exec(route)?.[1];
        const view = document.getElementById('view');
        if (!view || !key) return;
        const type = paths[key];
        const refresh = () => type === 'custom' ? code(view) : list(view,type);
        refresh();
        observe(view,refresh);
        const overlay = document.getElementById('modal_overlay');
        if (overlay && type !== 'custom') {
            const refreshSheet = () => sheet(overlay,view,type);
            refreshSheet();
            observe(overlay,refreshSheet,['class','hidden','data-tab-active']);
        }
    }
    document.addEventListener('luci-loaded',prepare);
    document.addEventListener('clair-preview-ready',prepare);
    prepare();
})();
