/* SPDX-License-Identifier: Apache-2.0
 * Only the zones and diagnostics views. Keep all LuCI fields bound to their
 * original widgets. In particular, diagnostics reads the previous sibling
 * of .diag-action and disables ALL commands while the current one runs.
 */
(() => {
    'use strict';
    const one = (scope, selector) => scope.querySelector(selector);
    const many = (scope, selector) => Array.from(scope.querySelectorAll(selector));
    const node = (tag, cls, text) => {
        const el = document.createElement(tag);
        el.className = cls;
        if (text) el.textContent = text;
        return el;
    };
    const seen = new WeakSet();
    const watch = (target, refresh, subtree = false) => {
        if (!target || seen.has(target)) return;
        seen.add(target);
        new MutationObserver(() => {
            if (target.isConnected) refresh(target);
        }).observe(target, { childList: true, subtree });
    };

    function diagnostics(map) {
        const table = one(map, ':scope > table:has(.diag-action)');
        const output = one(map, '#command-output textarea');
        if (!table || !output) return;
        const cells = many(table, 'td:has(> .diag-action)');
        if (!cells.length) return;
        const actions = cells.map(c => one(c, ':scope > .diag-action > .cbi-button'));
        if (actions.some(a => !a)) return;
        if (!one(map, ':scope > .cl-tools-tabs')) {
            const group = node('div', 'cl-tools-tabs');
            group.setAttribute('role', 'tablist');
            group.setAttribute('aria-label', _('Diagnostics'));
            cells.forEach((cell, i) => {
                const action = actions[i];
                const first = one(action, 'ul > li');
                const label = (first || action).textContent.trim();
                const name = label.replace(/\bIPv[46]\b/ig, '').trim() || label;
                const button = node('button', '', name);
                button.type = 'button';
                button.dataset.clToolTab = String(i);
                button.id = 'cl-command-' + i;
                button.setAttribute('role', 'tab');
                button.setAttribute('aria-selected', String(i === 0));
                button.tabIndex = i === 0 ? 0 : -1;
                if (!cell.id) cell.id = 'cl-command-panel-' + i;
                button.setAttribute('aria-controls', cell.id);
                cell.setAttribute('role','tabpanel');
                cell.setAttribute('aria-labelledby', button.id);
                cell.hidden = i !== 0;
                // LuCI uses the original button for execution (including its
                // protocol menu). The tab changes visibility only.
                const field = one(cell, ':scope > input, :scope > select');
                if (field && !field.hasAttribute('aria-label')) {
                    field.setAttribute('aria-label', name + ' · ' +
                        (field.tagName === 'SELECT' ? _('Device') : _('Host')));
                }
                if (action.tagName === 'BUTTON') {
                    const run = _('Run','Clair');
                    action.dataset.clRun = run;
                    action.setAttribute('aria-label', run + ' ' + name);
                }
                group.append(button);
            });
            table.before(group);
            table.setAttribute('role','presentation');
            const caption = _('Command output','Clair');
            output.setAttribute('aria-label', caption);
            if (!output.placeholder) output.placeholder = caption;
        }
        map.classList.add('cl-tools-map');
    }

    function choose(button, focus) {
        const tabs = button.closest('.cl-tools-tabs');
        if (!tabs) return;
        for (const tab of many(tabs, '[data-cl-tool-tab]')) {
            const selected = tab === button;
            const panel = document.getElementById(tab.getAttribute('aria-controls'));
            if (panel) panel.hidden = !selected;
            tab.tabIndex = selected ? 0 : -1;
            tab.setAttribute('aria-selected', String(selected));
        }
        if (focus) button.focus({preventScroll:true});
        const edge = button.getBoundingClientRect(), bar = tabs.getBoundingClientRect();
        if (edge.left < bar.left || edge.right > bar.right)
            button.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    document.addEventListener('click', e => {
        const tab = e.target.closest('.cl-tools-map [data-cl-tool-tab]');
        if (tab) choose(tab, false);
    });
    document.addEventListener('keydown', e => {
        const tab = e.target.closest('.cl-tools-map [data-cl-tool-tab]');
        if (!tab || e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
        const group = tab.parentElement;
        const tabs = many(group, '[data-cl-tool-tab]');
        let index = tabs.indexOf(tab);
        const sign = getComputedStyle(group).direction === 'rtl' ? -1 : 1;
        if (e.key === 'ArrowLeft') index -= sign;
        else if (e.key === 'ArrowRight') index += sign;
        else if (e.key === 'Home') index = 0;
        else if (e.key === 'End') index = tabs.length - 1;
        else return;
        e.preventDefault();
        choose(tabs[(index + tabs.length) % tabs.length], true);
    });

    function fold(row, title) {
        const text = one(row, ':scope > output');
        if (!text || text.querySelector('button,input,select,textarea')) return;
        const info = node('details', 'cl-zone-explain');
        text.before(info);
        info.append(node('summary', '', title), text);
    }

    function zoneEditor(root) {
        const map = one(root, '.modal.cbi-modal > #cbi-firewall');
        if (!map || !one(map, '[data-name="_generalinfo"]')) return;
        map.classList.add('cl-zone-editor');
        const title=map.previousElementSibling;
        const name=one(map,'[data-name=name] input')?.value.trim();
        if(title?.matches('h4') && name && !title.hasAttribute('data-cl-zone-caption')){
            title.dataset.clZoneCaption='';
            title.textContent=_('Zone settings','Clair')+' · '+name;
        }
        policyLabels(map);
        for (const row of many(map, '[data-name="_generalinfo"]'))
            fold(row, _('Zone policies','Clair'));
        for (const row of many(map, '[data-name="_forwardinfo"]'))
            fold(row, _('Inter-zone forwarding','Clair'));
        for (const row of many(map, '[data-name="_advancedinfo"]'))
            fold(row, _('Forwarding policies','Clair'));
    }

    // Keep LuCI's original fields, sorting keys, and policy option values.
    function originalCaption(source,translated) {
        if (!source || source===translated) return true;
        return /^zh/i.test(document.documentElement.lang) && !/^[\x00-\x7f]+$/.test(translated);
    }
    function policyColumns(defaults = false) {
        // The Simplified Chinese firewall catalog uses different terminology
        // for Input and Output. LuCI's routing view has a matching pair.
        const simplified = /^zh(?:$|[-_](?:cn|sg|hans)(?:[-_]|$))/i.test(document.documentElement.lang);
        return {
            input: simplified ? _('Ingress') : _('Input'),
            output: simplified ? _('Egress') : _('Output'),
            forward: defaults ? _('Forward') : _('Intra-zone forwarding','Clair'),
            masq: _('IPv4 masquerading','Clair')
        };
    }
    function policyLabels(scope) {
        const names={
            ...policyColumns(scope.classList.contains('cl-zone-defaults')),
            out:_('Forward to','Clair'), in:_('Allow forwarding from','Clair')
        };
        for(const label of many(scope,'.cbi-value[data-name] > label.cbi-value-title')){
            const caption=names[label.parentElement.dataset.name];
            if(typeof caption==='string' && caption!==label.textContent.trim() &&
                originalCaption(label.textContent.trim(),caption) && !one(label,'input,select,a,button'))
                label.textContent=caption;
        }
    }

    function zoneRows(section) {
        const columns={...policyColumns(),_info:_('Source and forwarding','Clair')};
        const headings = one(section,'.cbi-section-table-titles');
        for (const row of many(section, '.cbi-section-table-row[data-sid]')) {
            const name = one(row, '.zone-src strong')?.textContent.trim();
            const dest = one(row,'.zone-dest:has(> .zonebadge-empty:only-child)');
            if (dest) dest.dataset.clDirection = _('Cross-zone','Clair');
            for(const cell of many(row,':scope > td[data-name]')){
                const key=columns[cell.dataset.name];
                if(typeof key!=='string')continue;
                const th=headings?.cells[cell.cellIndex];
                if (!originalCaption(th?.textContent.trim() || cell.dataset.title,key)) continue;
                if (th && !th.children.length && th.textContent!==key)th.textContent=key;
                cell.dataset.title=key;
            }
            if (name) {
                for (const control of many(row, 'select:not([aria-label]), .cbi-section-actions button:not([aria-label])')) {
                    const action = control.closest('td')?.dataset.title || control.title || control.textContent.trim();
                    if (action) control.setAttribute('aria-label', action + ' · ' + name);
                }
            }
            // LuCI emits the fallback policy in uppercase, even on translated
            // pages. Localize its presentation without changing the table data.
            for (const label of many(row, '.zone-dest .zonebadge-empty > strong')) {
                const m = /^(ACCEPT|REJECT|DROP)( all others)?$/.exec(label.textContent.trim());
                if (!m) continue;
                label.dataset.clPolicy = (m[2] ? {
                    ACCEPT:_('Accept all others','Clair'), REJECT:_('Reject all others','Clair'), DROP:_('Drop all others','Clair')
                } : { ACCEPT:_('Accept','Clair'), REJECT:_('Reject','Clair'), DROP:_('Drop','Clair') })[m[1]];
                label.title = label.textContent.trim();
            }
        }
    }

    function firewall(map) {
        const zones = one(map, ':scope > #cbi-firewall-zone');
        if (!zones) return;
        map.classList.add('cl-zones-map');
        const defaults = one(map, ':scope > .cbi-section:has([data-name="synflood_protect"])');
        if (defaults) {
            defaults.classList.add('cl-zone-defaults');
            policyLabels(defaults);
            const desc = one(map, ':scope > .cbi-map-descr');
            const h3 = one(defaults, ':scope > h3');
            const heading = one(map, ':scope > h2');
            const tab = document.querySelector('#tabmenu .tabmenu-item-zones a');
            if (h3 && tab && h3.textContent.trim() === tab.textContent.trim()) {
                h3.textContent = _('Default policies','Clair');
            }
            if (desc && h3 && !one(defaults, '.cl-zone-help')) {
                const help = node('details','cl-disclosure cl-help cl-zone-help');
                const button = node('summary','','i');
                help.dataset.clPopup = '';
                button.setAttribute('aria-label', heading?.textContent.trim() || _('Help','Clair'));
                help.append(button,desc);
                h3.after(help);
            }
            if (heading) heading.classList.add('cl-zone-redundant');
        }
        const head = one(zones, ':scope > h3');
        if (head && !one(zones, ':scope > .cl-zone-title')) {
            const bar = node('div','cl-zone-title');
            head.before(bar);
            bar.append(head);
            const table = one(zones, ':scope > table');
            if (table && one(table, 'thead [data-sortable-row]')) {
                // Keep LuCI's own sort targets and any filter row in the table.
                const sort = node('details','cl-zone-sort');
                sort.append(node('summary','',_('Sort','Clair')));
                bar.append(sort);
            }
            const add = one(zones, ':scope > .cbi-section-create');
            if (add && !one(add, 'input,select')) bar.append(add);
        }
        zoneRows(zones);
        watch(zones, zoneRows, true);
    }

    function prepare() {
        const b = document.body;
        const route = b?.dataset.route || b?.dataset.page;
        const view = document.getElementById('view');
        if (!view) return;
        const isZone = route === 'admin-network-firewall-zones' || route === 'admin-network-firewall';
        if (!isZone && route !== 'admin-network-diagnostics') return;
        watch(view, prepare);
        const map = one(view, ':scope > .cbi-map');
        if (!map) return;
        if (isZone) {
            const overlay = document.getElementById('modal_overlay');
            if (overlay) {
                zoneEditor(overlay);
                watch(overlay, zoneEditor, true);
            }
            firewall(map);
        } else {
            diagnostics(map);
        }
        watch(map, prepare);
    }
    document.addEventListener('clair-preview-ready', prepare);
    document.addEventListener('luci-loaded', prepare);
    prepare();
})();
