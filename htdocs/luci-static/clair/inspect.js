/* SPDX-License-Identifier: Apache-2.0
 * Presentation for the LuCI status viewers. Keep original filters, tables,
 * sorting, signal buttons and textareas attached to their owning views.
 */
(() => {
    'use strict';
    const selectors = {
        logs: /^admin-status-(?:logs(?:-syslog|-dmesg)?|syslog|dmesg)$/,
        processes: /^admin-status-processes$/,
        routes: /^admin-status-routesj?$/,
        firewall: /^admin-status-(?:nftables(?:-iptables)?|iptables|firewall)$/,
        realtime: /^admin-status-realtime(?:-(?:load|bandwidth|connections|wireless))?$/
    };
    const hydrated = new WeakSet();
    const watched = new WeakSet();
    const one = (node, q) => node.querySelector(q);
    const all = (node, q) => Array.from(node.querySelectorAll(q));
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text) n.textContent = text;
        return n;
    };
    function button(action, label, cls) {
        const b = el('button', cls);
        b.type = 'button';
        b.dataset.clInspectAction = action;
        b.setAttribute('aria-label', label);
        b.title = label;
        return b;
    }
    function tools(field, label) {
        const bar = el('div','ci-tools');
        const find = el('div','ci-find');
        field.type = 'search';
        field.autocomplete = 'off';
        field.spellcheck = false;
        field.setAttribute('aria-label',label);
        field.placeholder = label;
        find.append(field);
        bar.append(find);
        return bar;
    }

    // The kernel log in several LuCI builds uses the syslog filter label ids
    // for unrelated time range inputs. Reassociate only their adjacent labels.
    function logTools(box) {
        if (one(box, '.ci-tools')) return;
        const find = one(box, '#logTextFilter');
        const down = one(box, '#scrollDownButton'), up = one(box, '#scrollUpButton');
        const area = one(box, '#syslog');
        if (!area || !find || !down || !up) return;
        const old = all(box, ':scope > div').filter(d => one(d, 'input,select,#scrollUpButton,#scrollDownButton'));
        const panel = el('div','ci-filters');
        panel.id = 'cl-inspect-filters';
        panel.hidden = true;
        const field = (id, invert, name) => {
            const input = one(box, '#' + id);
            if (!input) return;
            const row = el('div','ci-field');
            const label = input.previousElementSibling;
            if (label?.tagName === 'LABEL') {
                label.htmlFor = id;
                row.append(label);
            } else {
                const caption = el('label', '', name);
                caption.htmlFor = id;
                row.append(caption);
            }
            row.append(input);
            if (id === 'logFromTime') {
                const end = one(box, '#logToTime');
                if (end) {
                    const to = end.previousElementSibling;
                    if (to?.tagName === 'LABEL') {
                        to.htmlFor = end.id;
                        row.append(to);
                    }
                    row.append(end);
                    row.classList.add('ci-time');
                }
            }
            if (invert === 'invertSeverity') {
                const above = one(box, 'label[for="logSeveritySelect"]');
                if (above) row.append(above);
            }
            if (invert) {
                const gate = one(box,'#'+invert);
                if (gate) {
                    const gateLabel = gate.previousElementSibling;
                    const group = el('div','ci-invert');
                    if (gateLabel?.tagName === 'LABEL') {
                        gateLabel.htmlFor = invert;
                        group.append(gateLabel);
                        gate.setAttribute('aria-label', gateLabel.textContent + ' ' + row.firstElementChild.textContent);
                    }
                    group.append(gate);
                    row.append(group);
                }
            }
            panel.append(row);
        };
        const textLabel = find.previousElementSibling;
        if (textLabel?.tagName === 'LABEL') textLabel.classList.add('ci-caption');
        const bar = tools(find,_('Search log', 'Clair'));
        field('logFacilitySelect', 'invertLogFacilitySearch');
        field('logFromTime', 'invertLogRangeTime');
        field('logSeveritySelect', one(box,'#invertSeverity') ? 'invertSeverity' : 'invertLogSeveritySearch',
            _('Severity', 'Clair'));
        field('logMaxRows');
        field('invertLogTextSearch');
        field('invertAscendingSort');

        const exclude = one(panel,'#invertLogTextSearch');
        if (exclude) {
            const label = exclude.previousElementSibling;
            if (label?.tagName === 'LABEL') label.textContent = _('Exclude matching text', 'Clair');
        }
        const filter = button('filter',_('Filters', 'Clair'),'ci-filter');
        filter.id = 'cl-inspect-filter';
        filter.setAttribute('aria-controls',panel.id);
        filter.setAttribute('aria-expanded','false');
        const jumps = el('div','ci-jumps');
        for (const control of [up,down]) {
            control.title = control.textContent.trim();
            control.setAttribute('aria-label', control.title);
            jumps.append(control);
        }
        area.setAttribute('aria-label', one(box.closest('#view'), 'h2')?.textContent || _('Log'));
        bar.append(filter,jumps);
        box.insertBefore(bar,old[0] || area);
        bar.after(panel);
        for (const row of old) {
            if (!one(row,'input,select,button') && !one(row, 'label:not(.ci-caption)')) row.hidden = true;
        }
    }

    // LuCI supplies a readonly textarea and updates its rows after a poll.
    // Present only recognizable syslog records as selectable text. Inline
    // spacing separates a localized timezone from the clock without adding
    // characters to a selected log line. Never rewrite the underlying log.
    function presentLog(box) {
        const source=one(box,'textarea#syslog[readonly]');
        if (!source || !one(box,'#logFacilitySelect')) return;
        const sheet=one(box,'.ci-records')||el('pre','ci-records');
        sheet.tabIndex=0;
        sheet.setAttribute('role','region');
        sheet.setAttribute('aria-label',source.getAttribute('aria-label')||_('System Log'));
        if(!sheet.isConnected)source.after(sheet);
        let seen;
        function refresh(){
            const raw=source.value;
            if(!source.isConnected || raw===seen)return;
            seen=raw;
            const lines=raw.split('\n');
            const stamp=/^(\[[^\]\r\n]{1,128}\] )(\w+\.\w+: )/;
            if(!raw || raw.length>524288 || lines.length>1800 || !stamp.test(lines[0])){
                sheet.replaceChildren();sheet.hidden=true;source.hidden=false;
                return;
            }
            const selected=window.getSelection();
            if(selected&&!selected.isCollapsed&&sheet.contains(selected.anchorNode)){
                seen=undefined;
                return;
            }
            const scroll=sheet.scrollTop, frag=document.createDocumentFragment();
            lines.forEach((line,index)=>{
                if(index)frag.append('\n');
                const fields=line.match(stamp);
                if (!fields) { frag.append(line);return; }
                const item=el('span','ci-record'),date=el('span','ci-date');
                const match=/\b(?:GMT|UTC)[+−-](?:[0-9]|1[0-4])(?=(?:[01]\d|2[0-3]):\d\d:\d\d\b)/.exec(fields[1]);
                if(match){
                    const cut=match.index+match[0].length;
                    date.append(fields[1].slice(0,cut),el('span','ci-offset',fields[1].slice(cut)));
                } else date.textContent=fields[1];
                const level=el('span','ci-facility',fields[2]);
                if (/\.(?:emerg|alert|crit|err|error):/.test(fields[2]))level.classList.add('ci-urgent');
                item.append(date,level,line.slice(fields[0].length));
                frag.append(item);
            });
            source.hidden=true;sheet.hidden=false;
            sheet.replaceChildren(frag);
            sheet.scrollTop=scroll;
        }
        sheet.addEventListener('keydown',e=>{
            if (e.key?.toLowerCase()!=='a'||!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey) return;
            e.preventDefault();window.getSelection()?.selectAllChildren(sheet);
        });
        new MutationObserver(refresh).observe(source,{attributes:true,attributeFilter:['rows'],childList:true});
        refresh();
    }
    function setFilters(view, open) {
        const filter = one(view,'#cl-inspect-filter');
        const panel = one(view,'#cl-inspect-filters');
        if (!filter || !panel) return;
        filter.setAttribute('aria-expanded', String(open));
        panel.hidden = !open;
    }
    function markFilters(view) {
        const filter = one(view, '#cl-inspect-filter');
        if (!filter) return;
        const changed = all(view,'.ci-filters input,.ci-filters select').some(n =>
            n.type === 'checkbox' ? n.checked : n.tagName === 'SELECT' ? n.selectedIndex > 0 : n.value !== '');
        filter.classList.toggle('ci-applied', changed);
        const label = changed ? _('Filters applied', 'Clair') : _('Filters', 'Clair');
        filter.title = label;
        filter.setAttribute('aria-label',label);
        const excluding = one(view, '#invertLogTextSearch')?.checked;
        const input = one(view,'#logTextFilter');
        input.placeholder = excluding ? _('Exclude matching text', 'Clair') : _('Search log', 'Clair');
        input.setAttribute('aria-label',input.placeholder);
        const area = one(view,'#syslog');
        if (area && (!area.hasAttribute('placeholder') || area.dataset.ciHint != null)) {
            area.dataset.ciHint = '';
            area.placeholder = changed || input.value ? _('No matching entries', 'Clair') : '';
        }
    }

    function sortControl(table) {
        const columns = all(table, '.table-titles th');
        if (!columns.some(th => th.hasAttribute('data-sortable-row'))) return null;
        const sort = el('select','ci-sort');
        sort.setAttribute('aria-label',_('Sort', 'Clair'));
        const first = el('option','',_('Sort', 'Clair'));
        first.disabled = true;
        first.selected = true;
        sort.append(first);
        columns.forEach((th,i) => {
            if (!th.hasAttribute('data-sortable-row') || !th.textContent.trim()) return;
            const choice = el('option','',th.textContent.trim());
            choice.value = i;
            sort.append(choice);
        });
        return sort;
    }
    function heading(table) {
        const h = table.previousElementSibling;
        if (!h?.matches('h3')) return;
        const name = h.textContent.trim();
        const section = el('div','ci-heading');
        const toggle = button('group',name,'ci-group');
        toggle.removeAttribute('title');
        toggle.append(...h.childNodes);
        toggle.setAttribute('aria-expanded','true');
        h.append(toggle);
        h.before(section);
        section.append(h);
        const sort = sortControl(table);
        if (sort) {
            sort.setAttribute('aria-label',name + ' · ' + _('Sort', 'Clair'));
            section.append(sort);
        }
    }
    function prepareTable(table, kind) {
        let list = table.parentElement;
        if (list.classList.contains('ci-list')) return;
        const headers = all(table, '.table-titles th');
        const columns = headers.length;
        if (kind === 'routes') heading(table);
        list = el('div','ci-list');
        table.before(list);
        list.append(table);
        const empty = el('p','ci-empty',_('No matching entries', 'Clair'));
        empty.hidden = true;
        empty.setAttribute('role','status');
        list.append(empty);
        const type = kind === 'processes' ? (columns === 6 ? 'process' : '') :
            ({4:'neighbor',7:'route',11:'rule'})[columns];
        if (type) table.dataset.ciType = type;
        if (type === 'process') headers[4].dataset.ciMemory = _('RAM', 'Clair');
        table.setAttribute('role','table');
        const group = list.previousElementSibling?.querySelector('.ci-group');
        if (group) {
            const tab = table.closest('[data-tab]');
            const position = all(tab,'.ci-list').indexOf(list);
            list.id = 'ci-' + tab.dataset.tab + '-' + position;
            group.setAttribute('aria-controls',list.id);
            table.setAttribute('aria-label',group.textContent.trim());
        }
        for (const th of all(table,'th')) th.setAttribute('role','columnheader');
    }
    function paintRows(table) {
        const type = table.dataset.ciType;
        if (!type) return;
        for (const row of table.rows) {
            if (row.classList.contains('table-titles') || row.classList.contains('placeholder') ||
                one(row,'.ci-more')) continue;
            const cells = Array.from(row.cells);
            const command = type === 'process';
            const columns = {process:6, neighbor:4, route:7, rule:11};
            if (cells.length !== columns[type]) continue;
            const target = command ? cells[5] : cells[1];
            const key = command ? 'PID ' + cells[0].textContent.trim() : cells[1].textContent.trim();
            const label = command ? _('Process actions', 'Clair') : _('Details', 'Clair');
            const more = button('row',label + ' · ' + key,'ci-more');
            more.setAttribute('aria-expanded','false');
            if (command) {
                // Leave LuCI's button group untouched. Only its disclosure
                // button is new, so signal callbacks keep their real PID.
                if (!target.classList.contains('cbi-section-actions')) continue;
                for (const node of all(target,'button')) node.setAttribute('aria-label',node.textContent + ' · ' + key);
                cells[2].title = cells[2].textContent.trim();
                for (const td of [cells[3],cells[4]]) {
                    if (/^\d+(?:[.,]\d+)?$/.test(td.textContent.trim())) td.setAttribute('data-ci-percent','');
                }
            } else {
                const hint = one(row,'[data-tooltip]');
                if (hint) hint.tabIndex = 0;
            }
            row.setAttribute('role','row');
            for (const td of cells) td.setAttribute('role','cell');
            target.prepend(more);
        }
    }
    function findRows(view) {
        const input = one(view,'.ci-find input');
        const query = input?.value.trim().toLowerCase() || '';
        const words = query.split(/\s+/);
        for (const list of all(view,'.ci-list')) {
            const table = one(list,'table');
            let matches = 0, count = 0;
            for (const row of table.rows) {
                if (row.classList.contains('table-titles') || row.classList.contains('placeholder')) continue;
                count++;
                const text = query ? Array.from(row.cells).filter(td => !td.classList.contains('cbi-section-actions'))
                    .map(td => td.textContent).join(' ').toLowerCase() : '';
                const visible = !query || words.every(token => text.includes(token));
                row.toggleAttribute('data-ci-miss', !visible);
                if (visible) matches++;
            }
            one(list,'.ci-empty').hidden = !query || !count || matches > 0;
        }
    }
    function setupTables(view, kind) {
        const tables = all(view, kind === 'processes' ? ':scope > table.table, :scope > .ci-list > table.table' :
            '.cbi-section[data-tab$="routing"] > table.table, .cbi-section[data-tab$="routing"] > .ci-list > table.table');
        if (!tables.length) return false;
        if (!one(view, '.ci-tools')) {
            const field = el('input');
            const bar = tools(field, kind === 'processes' ?
                _('Process, PID or user', 'Clair') : _('Address or interface', 'Clair'));
            if (kind === 'processes') {
                const sort = sortControl(tables[0]);
                if (sort) bar.append(sort);
                tables[0].before(bar);
            } else {
                const tabs = one(view,':scope > .cbi-tabmenu');
                // LuCI resolves tab panels through menu.nextElementSibling.
                // Keep its two nodes adjacent even when the viewport shrinks.
                if (tabs) tabs.before(bar);
                else tables[0].parentElement.before(bar);
            }
        }
        for (const table of tables) {
            prepareTable(table, kind);
            paintRows(table);
            // LuCI repaints native rows when sorting or refreshing. Ignore
            // attributes and our own changes inside cells.
            new MutationObserver(changes => {
                if (changes.some(c => c.target === table || c.target.tagName === 'TBODY')) {
                    paintRows(table);
                    findRows(view);
                }
            }).observe(table,{childList:true,subtree:true});
        }
        return true;
    }

    function revealRow(toggle, open) {
        const tr = toggle.closest('tr');
        tr.toggleAttribute('data-ci-open',open);
        toggle.setAttribute('aria-expanded',String(open));
    }
    function handleClick(view, event) {
        const target = event.target;
        const jump = target.closest('#scrollDownButton,#scrollUpButton');
        if (jump) {
            // The original controls scroll the other button into view. The
            // viewport within the log must also move to the requested end.
            const area = one(view,'.ci-records:not([hidden])') || one(view,'#syslog');
            if (area) area.scrollTop = jump.id === 'scrollUpButton' ? 0 : area.scrollHeight;
            return;
        }
        const control = target.closest('[data-cl-inspect-action]');
        if (!control) return;
        const open = control.getAttribute('aria-expanded') !== 'true';
        switch (control.dataset.clInspectAction) {
        case 'filter':
            setFilters(view,open);
            break;
        case 'group':
            control.setAttribute('aria-expanded',String(open));
            control.closest('.ci-heading').nextElementSibling.hidden = !open;
            break;
        case 'row':
            if (view.dataset.clInspect === 'processes')
                for (const old of all(view, 'tr[data-ci-open] .ci-more')) revealRow(old,false);
            revealRow(control,open);
            break;
        }
    }
    function bind(view, kind) {
        view.addEventListener('click',e => handleClick(view,e));
        view.addEventListener('input',e => {
            if (kind === 'logs') markFilters(view);
            else if (e.target.matches('.ci-find input')) findRows(view);
        });
        view.addEventListener('change',e => {
            if (kind === 'logs') markFilters(view);
            const sort = e.target;
            if (!sort.matches('.ci-sort')) return;
            const list = sort.parentElement.nextElementSibling;
            const th = all(list,'.table-titles th')[Number(sort.value)];
            if (th?.hasAttribute('data-sortable-row')) th.click();
            sort.selectedIndex = 0;
        });
    }
    // WebKit can leave focus on the nearest focusable ancestor (#maincontent)
    // or on the document body after clicking a button or checkbox.
    // Limit the fallback to the active viewer and yield to any open overlay.
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
        if (document.body.matches('.modal-overlay-active, .cl-drawer') ||
            document.querySelector('#pv-menu:not([hidden])')) return;
        const view = document.querySelector('#view[data-cl-inspect]');
        if (!view || (e.target !== document.body && e.target !== view.closest('#maincontent') &&
            !view.contains(e.target))) return;
        if (e.target.matches('input[type=search]') && e.target.value) return;
        if (one(view,'.ci-filters:not([hidden])')) {
            setFilters(view,false);
            one(view,'.ci-filter').focus({preventScroll:true});
        } else {
            const open = e.target.closest('tr[data-ci-open]') ||
                one(view,'table[data-ci-type="process"] tr[data-ci-open], [data-tab-active="true"] tr[data-ci-open]');
            if (!open) return;
            const toggle = one(open,'.ci-more');
            revealRow(toggle,false);
            toggle.focus({preventScroll:true});
        }
    });
    // The stock graph formats floor(plotWidth / 5) / 60 with %d. Check its
    // actual polyline (one opening and two closing points) before clarifying
    // a fractional window. Do not use the current viewport after a resize.
    function showShortWindow(plot) {
        const node = plot.nextElementSibling?.querySelector('small:is([id="scale"],[id="scale2"])')?.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE) return;
        const source = '(%d minute window, %d second interval)';
        const translated = _('(%d minute window, %d second interval)');
        const brief = '(less than 1 minute, %d second interval)';
        const localized = _('(less than 1 minute, %d second interval)', 'Clair');
        function update() {
            const stock = /^\(0 minute window, [1-9]\d* second interval\)$/.test(node.data) ? source : translated;
            const pieces = stock.split('%d');
            if (pieces.length !== 3) return;
            const [before, middle, after] = pieces;
            const start = before + '0' + middle;
            if (!node.data.startsWith(start) || !node.data.endsWith(after)) return;
            const interval = node.data.slice(start.length, node.data.length - after.length);
            if (!/^[1-9]\d*$/.test(interval)) return;
            const points = one(plot,'svg > polyline[id]')?.points;
            const samples = points?.numberOfItems - 3;
            if (!(samples > 0 && samples < 60)) return;
            const end = points.getItem(samples + 2);
            if (Math.floor(end.x/5) !== samples || points.getItem(samples+1).x !== end.x ||
                points.getItem(0).x !== 0 || points.getItem(0).y !== end.y) return;
            const caption = stock === source && translated !== source ? brief :
                localized === brief && stock !== source ? stock.replace('%d', '<1') : localized;
            node.data = caption.replace('%d', interval);
        }
        new MutationObserver(update).observe(node, {characterData:true});
        update();
    }

    // Each bandwidth tab has its own SVG and a set of repeated metric ids.
    // Keep the enclosing div, points, text nodes and six value/label cells
    // in place. The native 3-second poll addresses them directly.
    function prepareCharts(view) {
        const map = one(view, '#map.cbi-map');
        if (!map) return false;
        map.setAttribute('data-ci-realtime','');
        for (const section of all(map,'.cbi-section')) {
            for (const svg of all(section,':scope > div > svg')) {
                if (!one(svg, 'polyline[id]') || !one(svg,'text[id="label_50"]')) continue;
                svg.parentElement.classList.add('ci-chart');
                showShortWindow(svg.parentElement);
            }
            for (const table of all(section,':scope > table.table')) {
                const series = [];
                for (const row of table.rows) {
                    const cells = row.cells;
                    if (cells.length !== 6) break;
                    const key = /^(?:lb_)?(load01|load05|load15|rx|tx|tcp|udp|otr|rssi|noise|rate)(?:_bw)?_cur$/.exec(cells[1].id);
                    if (!key || !cells[3].id.endsWith('_avg') || !cells[5].id.endsWith('_peak')) break;
                    series.push(key[1] === 'otr' ? 'other' : key[1]);
                }
                if (!series.length || series.length !== table.rows.length) continue;
                table.setAttribute('data-cl-native-table','');
                table.classList.add('ci-metrics');
                for (let i=0; i<series.length; i++) table.rows[i].dataset.ciTrack = series[i];
            }
        }
        return true;
    }

    // Extract only substitutions whose surrounding text matches the very
    // translation used by the native renderer. Unknown templates stay intact.
    function substitution(text, template, token) {
        const parts = template.split(token);
        if (parts.length !== 2 || !text.startsWith(parts[0]) || !text.endsWith(parts[1])) return;
        return text.slice(parts[0].length,text.length - parts[1].length);
    }
    function ruleLabels(table) {
        const headings = table.rows[0]?.cells;
        if (headings?.length !== 2 || !headings[1].matches('th')) return;
        const rows = Array.from(table.rows).slice(1);
        if (rows.some(row => !row.matches('tr') ||
            !(row.cells.length === 2 || row.cells[0]?.hasAttribute('colspan')))) return;
        const format = _('Rule comment: %s', 'nft comment');
        table.dataset.ciRules = '';
        const counted = one(table,'td > .nft-counter');
        // nftables renders static, unsorted rows. Give the *original* counter
        // a real right-hand column. No parsing or recalculation of values.
        if (counted) table.rows[0].append(el('th','th ci-traffic',_('Traffic')));
        for (const row of rows) {
            if (row.cells.length !== 2) continue;
            const [match,action] = row.cells;
            action.dataset.ciLabel = headings[1].textContent.trim();
            if (counted) {
                const cell = el('td','td ci-traffic');
                cell.append(...all(match,':scope > .nft-counter'));
                row.append(cell);
            }
            const conditions = el('span','ci-matches');
            for (const field of Array.from(match.childNodes))
                if (!field.matches?.('.nft-comment')) conditions.append(field);
            match.append(conditions);
            const note = one(match,'.nft-comment > .cbi-tooltip');
            if (!note || note.childElementCount) continue;
            const name = substitution(note.textContent,format,'%s');
            if (name) {
                note.setAttribute('aria-label',note.textContent);
                note.textContent = name;
            }
        }
        for (const tip of all(table,'.nft-counter,.nft-set,.nft-list')) {
            if (!tip.hasAttribute('tabindex') && one(tip,':scope > .cbi-tooltip')) tip.tabIndex = 0;
        }
    }

    function nftHeading(entry) {
        const {head,table,control} = entry;
        const title = head.textContent.trim();
        for (const pattern of [_('Traffic filter chain "%h"'),_('Route action chain "%h"'),
            _('NAT action chain "%h"'),_('Rule container chain "%h"')]) {
            const name = substitution(title,pattern,'%h');
            if (!name) continue;
            entry.name = name;
            const kind = pattern.replace(/["“«「]?%h["”»」]?/,'').trim();
            control.append(el('b','',name),el('span','ci-kind',kind));
            break;
        }
        if (!control.children.length) control.append(title);
        const label = el('span','ci-chain-title');
        label.append(...control.childNodes);
        control.append(label);
        control.setAttribute('aria-label',title);
        if (entry.empty) {
            control.append(el('span','ci-empty-chain',table.rows[1].textContent.trim()));
        } else {
            control.append(el('span','ci-match-label',table.rows[0].cells[0].textContent.trim()));
            control.dataset.ciVerdict = table.rows[0].cells[1].textContent.trim();
            if (table.rows[0].cells[2]) control.dataset.ciTraffic = table.rows[0].cells[2].textContent.trim();
        }
        head.replaceChildren(control);
    }

    // The legacy renderer rewrites the chain's first child (heading), returns
    // its last child (table) and follows heading.nextElementSibling to jump to
    // rows. Keep both intact, with persistent controls outside the chain.
    function legacyChain(entry) {
        const {chain,table,control,owner} = entry;
        control.setAttribute('aria-label',_('Chain')+' '+entry.name);
        if (entry.empty || one(owner,':scope > .ci-sort')) return;
        const sort = sortControl(table);
        if (!sort) return;
        sort.setAttribute('aria-label',chain.dataset.chain + ' · ' + _('Sort', 'Clair'));
        sort.addEventListener('change', () => {
            const th = table.rows[0]?.cells[Number(sort.value)];
            if (th?.hasAttribute('data-sortable-row')) th.click();
            for (const opt of Array.from(sort.options).slice(1)) {
                const head = table.rows[0].cells[Number(opt.value)];
                const dir = head.dataset.sortDirection;
                opt.textContent = head.textContent.trim() + (dir === 'asc' ? ' ↑' : dir === 'desc' ? ' ↓' : '');
            }
            sort.selectedIndex = 0;
        });
        chain.after(sort);
    }

    function prepareFirewall(view) {
        const legacy = Boolean(one(view,'[data-tab="iptables"]') && one(view,'button[data-raw-counters]'));
        if (!legacy && !one(view,'.nft-table')) return false;
        view.dataset.ciFirewall = legacy ? 'legacy' : 'nft';
        const find = el('input');
        const bar = tools(find,_('Search rules and chains', 'Clair'));
        bar.classList.add('ci-rule-tools');
        const picker = el('select','ci-jump');
        const prompt = _('Jump to chain', 'Clair');
        picker.setAttribute('aria-label',prompt);
        bar.append(picker);
        const none = el('p','ci-no-rule',_('No matching rules or chains', 'Clair'));
        none.setAttribute('role','status');
        none.hidden = bar.hidden = true;
        view.append(none);
        const desktop = matchMedia('(min-width:851px)');
        function place() {
            if (!view.isConnected) return;
            const title = document.querySelector('#cl-bar .cl-bar-inner > #cl-title');
            if (desktop.matches && title) title.after(bar);
            else view.prepend(bar);
        }
        place();
        desktop.addEventListener?.('change',place);

        const byChain = new WeakMap();
        const fold = new WeakSet();
        let searchFold = new WeakSet();
        let entries = [], query = '', waiting = location.hash;
        const closed = item => query ? searchFold.has(item) : fold.has(item);
        function disclose(item) {
            const state = closed(item);
            item.owner.toggleAttribute('data-ci-folded',state);
            item.control.setAttribute('aria-expanded',String(!state));
        }
        function toggle(item) {
            const state = query ? searchFold : fold;
            if (state.has(item)) state.delete(item);
            else state.add(item);
            disclose(item);
        }
        function identify(chain) {
            const empty = legacy ? chain.dataset.empty === 'true' : Boolean(one(chain,'td:only-child[colspan]'));
            let item = byChain.get(chain);
            if (item) {
                if (item.empty !== empty) {
                    item.empty = empty;
                    item.head.removeAttribute('data-ci-empty');
                    if (!empty) {
                        fold.delete(item);
                        searchFold.delete(item);
                        legacyChain(item);
                    } else {
                        item.head.dataset.ciEmpty = item.table.rows[1]?.textContent.trim() || '';
                    }
                }
                return item;
            }
            const head = one(chain,':scope > h4[id]');
            const table = one(chain,':scope > table.table');
            if (!head || !table) return;
            if (legacy) {
                if (table.rows[0]?.cells.length !== 10) return;
            } else {
                ruleLabels(table);
                if (!table.hasAttribute('data-ci-rules')) return;
            }
            const control = el('button','ci-chain-toggle');
            control.type = 'button';
            const owner = legacy ? el('div','ci-chain-wrap') : chain;
            const group = chain.closest(legacy ? '[data-table]' : '.nft-table');
            if (!group) return;
            item = {chain,control,head,table,group,empty,owner,name:chain.dataset.chain || head.textContent.trim()};
            byChain.set(chain,item);
            if (legacy) {
                chain.before(owner);
                owner.append(chain,control);
                legacyChain(item);
                if (empty) {
                    head.dataset.ciEmpty = table.rows[1]?.textContent.trim() || '';
                    fold.add(item);
                }
                head.addEventListener('click',ev => {
                    if (!ev.target.closest('.references,a,button,.jump') && !window.getSelection()?.toString()) toggle(item);
                });
            } else {
                nftHeading(item);
                if (empty && !one(chain,'.nft-chain-hook')) fold.add(item);
            }
            control.addEventListener('click',()=>toggle(item));
            return item;
        }

        // Match query terms within one rule, its chain and its parent table.
        // Presentation flags leave the native row order and visibility alone.
        function filter() {
            const words = query.toLowerCase().split(/\s+/).filter(Boolean);
            const visible = new Set();
            let found = false;
            for (const item of entries) {
                const {chain,owner,head,group,table} = item;
                const title = query ? [one(group,'h3')?.textContent,head.textContent,item.name,
                    one(chain,'.nft-chain-hook')?.textContent].join(' ').toLowerCase() : '';
                const terms = words.filter(word=>!title.includes(word));
                let show = !terms.length;
                if (query || owner.hasAttribute('data-ci-searched')) {
                    for (const row of table.rows) {
                        if (row.cells[0]?.matches('th')) continue;
                        const text = terms.length ? row.textContent.toLowerCase() : '';
                        const miss = terms.some(word=>!text.includes(word));
                        row.toggleAttribute('data-ci-miss',miss);
                        if (!miss) show = true;
                    }
                    owner.toggleAttribute('data-ci-searched',Boolean(query));
                }
                owner.toggleAttribute('data-ci-miss',!show);
                owner.toggleAttribute('data-ci-native-hide',chain.style.display === 'none');
                disclose(item);
                if (show && active(item) && chain.style.display !== 'none') {
                    found = true;
                    visible.add(group);
                }
            }
            for (const group of all(view,legacy?'[data-table]':'.nft-table'))
                group.toggleAttribute('data-ci-miss',Boolean(query) && !visible.has(group));
            none.hidden = !query || found;
        }

        function active(item) {
            return !legacy || item.chain.closest('[data-tab]')?.dataset.tabActive === 'true';
        }
        function index() {
            const grouped = new Map();
            for (const [i,item] of entries.entries()) {
                if (!active(item) || item.chain.style.display === 'none') continue;
                if (!grouped.has(item.group)) {
                    const opt = el('optgroup');
                    opt.label = one(item.group,'h3')?.textContent.trim() || item.group.dataset.table;
                    grouped.set(item.group,opt);
                }
                grouped.get(item.group).append(new Option(item.name,String(i)));
            }
            const stub = new Option(prompt,'',true,true);
            stub.disabled = true;
            picker.replaceChildren(stub,...grouped.values());
            picker.hidden = grouped.size === 0;
            bar.hidden = !entries.length;
        }
        function clear() {
            searchFold = new WeakSet();
            query = find.value = '';
            filter();
        }
        function reveal(item,focus) {
            if (query) clear();
            if (!active(item)) {
                const tab = item.chain.closest('[data-tab]')?.dataset.tab;
                all(view,'li[data-tab]').find(n=>n.dataset.tab === tab)?.querySelector('a')?.click();
            }
            if (item.chain.style.display === 'none' && item.empty) {
                one(view,'button[data-hide-empty="true"]')?.click();
                if (item.chain.style.display !== 'none') item.owner.removeAttribute('data-ci-native-hide');
            }
            fold.delete(item);
            disclose(item);
            if (focus) item.control.focus({preventScroll:true});
            item.head.scrollIntoView({block:'start'});
        }
        function navigate() {
            if (!waiting || !view.isConnected) return;
            let id;
            try { id = decodeURIComponent(waiting.slice(1)); }
            catch (_) { waiting = ''; return; }
            const item = entries.find(n=>n.head.id === id);
            if (!item) return;
            waiting = '';
            reveal(item,false);
        }
        function scan() {
            entries = all(view,legacy?'[data-chain][data-empty]':'.nft-chain').map(identify).filter(Boolean);
            index();
            filter();
            navigate();
        }
        find.addEventListener('input',()=>{
            query = find.value.trim();
            searchFold = new WeakSet();
            filter();
            if (desktop.matches && view.getBoundingClientRect().top < 0)
                view.scrollIntoView({block:'start'});
        });
        find.addEventListener('keydown',ev=>{
            if (ev.key !== 'Escape' || !find.value || ev.isComposing) return;
            ev.preventDefault();
            clear();
        });
        picker.addEventListener('change',()=>{
            const item = picker.value && entries[Number(picker.value)];
            picker.selectedIndex = 0;
            if (item) reveal(item,true);
        });
        window.addEventListener('hashchange',()=>{ waiting = location.hash; navigate(); });
        view.addEventListener('click',ev=>{
            if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.button !== 0) return;
            const link = ev.target.closest('a[href^="#"],.jump');
            if (!link) return;
            if (!legacy) {
                waiting = link.hash;
                navigate();
            } else {
                const group = link.closest('[data-table]');
                const item = entries.find(n => n.group === group && n.name === link.textContent);
                if (item) reveal(item,false);
            }
        },true);
        scan();
        if (legacy) {
            // Native refresh sets data-empty after replacing the row nodes.
            // Sorting instead replaces rows without changing data-empty.
            new MutationObserver(changes=>{
                let rescan = false, refresh = false;
                for (const {type,target,oldValue,attributeName,removedNodes} of changes) {
                    if (type === 'attributes') {
                        if (attributeName === 'data-empty' && oldValue === target.dataset.empty) refresh = true;
                        else rescan = true;
                    } else if (target.classList.contains('ci-chain-wrap') && !one(target,'[data-chain]')) {
                        target.remove();
                        rescan = true;
                    } else if (target.matches('table.table,tbody')) refresh = true;
                    else if (Array.from(removedNodes).some(n=>n.matches?.('[data-chain], [data-table]'))) rescan = true;
                }
                if (rescan) scan();
                else if (refresh && query) filter();
            }).observe(view,{subtree:true,attributes:true,childList:true,attributeOldValue:true,
                attributeFilter:['data-empty','data-tab-active','data-hide-empty','data-raw-counters']});
        }
        return true;
    }

    function start() {
        const body = document.body;
        const route = body.dataset.route || body.dataset.page;
        const key = Object.keys(selectors).find(k => selectors[k].test(route));
        const view = document.getElementById('view');
        if (!key || !view || hydrated.has(view)) return;
        const init = () => {
            if (hydrated.has(view)) return true;
            if (key === 'realtime' || key === 'firewall') {
                if (!(key === 'realtime' ? prepareCharts(view) : prepareFirewall(view))) return false;
                hydrated.add(view);
                return true;
            }
            if (key === 'logs') {
                const box = one(view,'#content_syslog');
                if (!box || !one(box,'#syslog')) return false;
                logTools(box);
                presentLog(box);
                markFilters(view);
            } else if (!setupTables(view,key)) return false;
            view.dataset.clInspect = key;
            hydrated.add(view);
            bind(view,key);
            return true;
        };
        if (!init() && !watched.has(view)) {
            watched.add(view);
            const observer = new MutationObserver(() => { if (init()) observer.disconnect(); });
            observer.observe(view,{childList:true});
        }
    }
    document.addEventListener('clair-preview-ready',start);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
    else start();
})();
