/* SPDX-License-Identifier: Apache-2.0
 * Presentation for both LuCI DHCP lease lists. The LuCI table,
 * sort headers, addresses, actions and refresh lifecycle remain in place.
 */
(() => {
    'use strict';
    const tables = 'table#status_leases.leases, table#status_leases6.leases6, #cbi-dhcp table#lease_status_table, #cbi-dhcp table#lease6_status_table';
    const mounted = new WeakSet();
    const keys = new WeakMap();
    const label = (en, cn) => /^zh/i.test(document.documentElement.lang) ? cn :
        typeof window._ === 'function' ? window._(en) : en;
    const missing = value => !value || /^[-–—]$/.test(value.trim());
    const field = (row, name) => row.querySelector('[data-cl-lease-field="' + name + '"]');
    const cellText = cell => Array.from(cell.childNodes, n =>
        n.nodeName === 'BR' ? '\n' : n.textContent).join('').trim();

    // 40_dhcp renders an optional interface prefix and omits the entire
    // action column when the current view is read-only. Unknown tables keep
    // their original layout instead of assigning a value to the wrong field.
    function schema(table) {
        const head = table.querySelector('tr.table-titles');
        if (!head) return null;
        const cols = Array.from(head.cells);
        const six = table.matches('.leases6,#lease6_status_table');
        const action = cols[cols.length-1]?.classList.contains('cbi-section-actions');
        const fields = six ? ['host','address','duid','iaid','time'] :
            ['host','address','mac','duid','iaid','time'];
        if (action) fields.push('action');
        if (cols.length === fields.length + 1) fields.unshift('interface');
        if (cols.length !== fields.length) return null;
        const address = cols[fields.indexOf('address')].textContent.trim();
        if (!(six ? /ipv6/i : /ipv4/i).test(address) &&
            address !== (six ? label('IPv6 addresses','IPv6 地址') : label('IPv4 address','IPv4 地址'))) return null;
        const rows = Array.from(table.rows).filter(row => row !== head && !row.classList.contains('placeholder'));
        if (!rows.every(row => row.cells.length === cols.length)) return null;
        return {cols,rows,fields};
    }

    function makeHeading(table, cols, populated) {
        let head = table.previousElementSibling;
        if (head?.matches('h3,h4')) {
            const heading = head;
            head = document.createElement('div');
            head.className = 'cl-lease-head';
            heading.before(head);
            head.append(heading);
        }
        if (!head?.matches('.cl-lease-head')) return;
        const name = head.firstElementChild.textContent.trim();
        table.setAttribute('aria-label', name);
        const sortable = cols.filter(col => col.matches('th[data-sortable-row]'));
        let select = head.querySelector('.cl-lease-sort');
        if (!populated || !sortable.length) {
            select?.remove();
            return;
        }
        if (!select) {
            select = document.createElement('select');
            select.className = 'cl-lease-sort';
            const prompt = new Option(label('Sort','排序'), '', true, true);
            prompt.disabled = true;
            select.append(prompt);
            for (const col of sortable) select.append(new Option(col.textContent.trim(), String(col.cellIndex)));
            head.append(select);
        }
        const active = sortable.find(th => th.dataset.sortDirection || th.hasAttribute('aria-sort'));
        const sortTitle = name + ' · ' + label('Sort by','排序依据') + (active ? ' · ' + active.textContent.trim() : '');
        select.title = sortTitle;
        select.setAttribute('aria-label', sortTitle);
        for (const col of sortable) {
            const dir = col.dataset.sortDirection;
            if (dir) col.setAttribute('aria-sort', dir === 'desc' ? 'descending' : 'ascending');
            const option = Array.from(select.options).find(o => o.value === String(col.cellIndex));
            if (option) option.textContent = col.textContent.trim() +
                (active === col ? (col.getAttribute('aria-sort') === 'descending' ? ' ↓' : ' ↑') : '');
        }
    }

    // Hide a redundant local alias only in the compact presentation.
    // Text nodes are split, never interpreted as markup. Copy, disclosure
    // and native sorting still have the complete original text.
    function shortenHost(cell) {
        if (cell.childNodes.length !== 1 || cell.firstChild.nodeType !== Node.TEXT_NODE) return;
        const original = cell.firstChild.data;
        const parts = /^([^()]+?)(\s+\(([^()]+)\))$/.exec(original);
        if (!parts) return;
        const normalize = s => s.trim().toLowerCase().replace(/\.$/, '');
        const a = normalize(parts[1]), b = normalize(parts[3]);
        if (!a || (b !== a && b !== a + '.lan')) return;
        const tail = document.createElement('span');
        tail.className = 'cl-lease-alias';
        tail.append(cell.firstChild.splitText(parts[1].length));
        cell.append(tail);
    }

    // A long v6 address may wrap. Keep the last hextets and its prefix
    // together instead of leaving a solitary digit on the following line.
    function wrapAddress(cell) {
        for (const text of Array.from(cell.childNodes)) {
            if (text.nodeType !== Node.TEXT_NODE || text.length < 26) continue;
            const tail = /[\da-f]{1,4}:[\da-f]{1,4}(?:\/\d{1,3})?$/i.exec(text.data);
            if (!tail || text.data[tail.index-1] !== ':') continue;
            const part = document.createElement('span');
            part.className = 'cl-ip-tail';
            part.append(text.splitText(tail.index));
            text.after(part);
        }
    }

    function show(row, open) {
        row.toggleAttribute('data-cl-lease-open', open);
        row.querySelector('.cl-lease-toggle')?.setAttribute('aria-expanded', String(open));
    }

    function prepareRow(row, table, spec, state) {
        const {fields,cols} = spec;
        const cells = {};
        const values = {};
        fields.forEach((name,i) => {
            const cell = row.cells[i];
            const raw = cellText(cell);
            cells[name] = cell;
            values[name] = missing(raw) ? '' : raw;
            cell.dataset.clLeaseField = name;
            cell.setAttribute('role','cell');
            if (!cell.dataset.title) cell.dataset.title = cols[i].textContent.trim();
            if (name !== 'action' && cell.dataset.title && raw)
                cell.setAttribute('aria-label', cell.dataset.title + ' · ' + raw);
            cell.toggleAttribute('data-cl-lease-empty', !values[name] && !cell.querySelector('button,a,input'));
        });
        const key = JSON.stringify([table.id, values.interface, values.address, values.mac,
            values.duid, values.iaid, !values.address && !values.mac && !values.duid ? values.host : null]);
        keys.set(row, key);
        row.setAttribute('data-cl-lease','');
        row.setAttribute('role','row');
        if (/\d/.test(values.time)) {
            cells.time.dataset.clRemaining=/^zh/i.test(document.documentElement.lang)?'剩余':
                /^en/i.test(document.documentElement.lang)?'Left':cells.time.dataset.title;
        } else delete cells.time.dataset.clRemaining;
        row.toggleAttribute('data-cl-anonymous', !values.host && !!values.address);
        if (!row.querySelector('.cl-lease-toggle')) {
            shortenHost(cells.host);
            if (table.matches('.leases6,#lease6_status_table')) wrapAddress(cells.address);
            for (const name of ['host','address','mac','time']) {
                const cell = cells[name];
                if (!cell || cell.title) continue;
                if (values[name]) cell.title = values[name];
            }
            const hasDetails = values.interface || values.duid || values.iaid ||
                oneAction(row) || cells.host.querySelector('.cl-lease-alias');
            row.toggleAttribute('data-cl-lease-plain', !hasDetails);
            if (!hasDetails) return key;
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'cl-lease-toggle';
            const who = values.host || values.address.split('\n')[0] || values.mac || values.duid || '';
            toggle.setAttribute('aria-label', [label('Lease details','租约详情'), who].filter(Boolean).join(' · '));
            cells.time.append(toggle);
        }
        const actionable = oneAction(row);
        if (actionable && !actionable.hasAttribute('aria-label'))
            actionable.setAttribute('aria-label', [actionable.textContent.trim(), values.address.split('\n')[0] || values.host].filter(Boolean).join(' · '));
        show(row, state.open.has(key));
        return key;
    }
    function oneAction(row) {
        return field(row,'action')?.querySelector('button,a,input');
    }

    function repaint(view,state) {
        const present = new Set();
        const old = state.focus;
        let restore = null;
        for (const table of view.querySelectorAll(tables)) {
            const spec = schema(table);
            if (!spec) continue;
            makeHeading(table,spec.cols,spec.rows.length);
            table.setAttribute('data-cl-lease-table',table.matches('.leases6,#lease6_status_table')?'v6':'v4');
            table.setAttribute('role','table');
            for (const row of spec.rows) {
                const key = prepareRow(row,table,spec,state);
                present.add(key);
                if (old && old.key === key)
                    restore = old.kind === 'action' ? oneAction(row) : row.querySelector('.cl-lease-toggle');
            }
            if (old?.kind === 'sort' && old.key === table.id)
                restore = table.previousElementSibling?.querySelector('.cl-lease-sort');
        }
        for (const key of state.open) if (!present.has(key)) state.open.delete(key);
        // A poll replaces the complete include. Restore keyboard focus only
        // when the browser lost that exact element and no other UI took it.
        if (old && !old.node.isConnected) {
            state.focus = null;
            if (restore && !restore.disabled && document.activeElement === document.body && !restore.closest('[inert]'))
                restore.focus({preventScroll:true});
        }
    }

    function attach() {
        const view = document.querySelector('body:is(.cl-overview,[data-route^="admin-network-dhcp"],[data-page^="admin-network-dhcp"]) #view');
        if (!view || mounted.has(view)) return;
        mounted.add(view);
        const state = {open:new Set(),focus:null};
        const toggle = (row,open) => {
            const key = keys.get(row);
            if (!key) return;
            if (open) state.open.add(key);
            else state.open.delete(key);
            show(row,open);
        };
        view.addEventListener('click', e => {
            const row = e.target.closest('tr[data-cl-lease]');
            if (!row || row.hasAttribute('data-cl-lease-plain') || e.defaultPrevented) return;
            const trigger = e.target.closest('.cl-lease-toggle');
            if (!trigger) {
                if (e.target.closest('button,a,input,select,textarea,label,[role="button"],[data-cl-lease-field="action"]')) return;
                if (row.hasAttribute('data-cl-lease-open') &&
                    e.target.closest('[data-cl-lease-field="duid"],[data-cl-lease-field="iaid"],[data-cl-lease-field="interface"]')) return;
                const selected = window.getSelection();
                if (selected && !selected.isCollapsed && row.contains(selected.anchorNode)) return;
            }
            toggle(row,!row.hasAttribute('data-cl-lease-open'));
        });
        view.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
            const row = e.target.closest('tr[data-cl-lease-open]');
            if (!row) return;
            toggle(row,false);
            row.querySelector('.cl-lease-toggle')?.focus({preventScroll:true});
        });
        view.addEventListener('change', e => {
            const select = e.target;
            if (!select.matches('select.cl-lease-sort') || !select.value) return;
            const table = select.closest('.cl-lease-head')?.nextElementSibling;
            if (!table?.matches(tables)) return;
            const column = table.querySelector('.table-titles')?.cells[Number(select.value)];
            select.selectedIndex = 0;
            if (column?.matches('th[data-sortable-row]')) column.click();
        });
        view.addEventListener('focusin', e => {
            const row = e.target.closest('tr[data-cl-lease]');
            if (row) {
                state.focus = {node:e.target,key:keys.get(row),kind:e.target.matches('.cl-lease-toggle')?'toggle':'action'};
            } else if (e.target.matches('.cl-lease-sort')) {
                state.focus = {node:e.target,key:e.target.parentElement.nextElementSibling?.id,kind:'sort'};
            } else state.focus = null;
        });
        view.addEventListener('focusout', e => {
            // Chromium fires focusout while the old table is still connected.
            // Wait until the current synchronous LuCI refresh has finished
            // before distinguishing that removal from an intentional blur.
            const current = state.focus;
            if (current?.node === e.target) queueMicrotask(() => {
                if (state.focus === current && current.node.isConnected) state.focus = null;
            });
        });
        repaint(view,state);
        new MutationObserver(records => {
            for (const rec of records) {
                if (rec.target.matches?.(tables) || rec.target.matches?.('tbody') && rec.target.parentElement?.matches(tables)) {
                    repaint(view,state);
                    return;
                }
                for (const nodes of [rec.addedNodes,rec.removedNodes]) {
                    for (const n of nodes) {
                        if (n.nodeType === Node.ELEMENT_NODE && (n.matches(tables) || n.querySelector(tables))) {
                            repaint(view,state);
                            return;
                        }
                    }
                }
            }
        }).observe(view,{childList:true,subtree:true});
    }
    document.addEventListener('clair-preview-ready',attach);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',attach,{once:true});
    else attach();
})();
