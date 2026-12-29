/* SPDX-License-Identifier: Apache-2.0
 * LuCI's overview includes own their data. Work with each
 * freshly rendered subtree, including the optional DHCPv6 counters.
 */
(() => {
    'use strict';
    const network = '[data-cl-section="network"]';
    const storage = '[data-cl-section="storage"]';
    const sections = [network,storage,'[data-cl-section="memory"]'].join(',');
    const observed = new WeakSet();
    const bound = new WeakSet();
    const expanded = new Set();
    let focus;
    const fieldTypes = {
        protocol: 'Protocol', prefix: 'Prefix Delegated', address: 'Address',
        gateway: 'Gateway', dns: 'DNS', expires: 'Expires', connected: 'Connected',
        device: 'Device', mac: 'MAC address'
    };

    function part(tag, className) {
        const el = document.createElement(tag);
        el.className = className;
        return el;
    }

    // A break opportunity is layout metadata, never a space or an invisible
    // character in the address copied from Safari. Keep :: and /prefix intact.
    function segments(value, path = false) {
        if (value.childElementCount) return;
        const source = value.textContent;
        let parts;
        if (path) {
            parts = (source.match(/[^/]*\/|[^/]+$/g) || []).flatMap(chunk => {
                if (chunk.length <= 21) return chunk;
                const length = Math.ceil(chunk.length / Math.ceil(chunk.length / 12));
                return chunk.match(new RegExp('.{1,' + length + '}', 'gu'));
            });
        } else {
            if (!source.includes(':')) return;
            parts = source.match(/[^:]*:+|[^:]+$/g);
            if (parts?.length > 1 && /^[/%]/.test(parts[parts.length - 1])) {
                const suffix = parts.pop();
                parts[parts.length - 1] += suffix;
            }
        }
        if (!parts || parts.length < 2 || parts.join('') !== source) return;
        const nodes = document.createDocumentFragment();
        for (const [i, chunk] of parts.entries()) {
            if (i) nodes.append(document.createElement('wbr'));
            nodes.append(chunk);
        }
        value.replaceChildren(nodes);
    }

    function chartSymbol() {
        const ns = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(ns, 'svg');
        icon.setAttribute('viewBox', '0 0 32 32');
        icon.setAttribute('class', 'cl-up-chart');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', 'M6 25V15M16 25V6M26 25V11');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '4');
        path.setAttribute('stroke-linecap', 'round');
        icon.append(path);
        return icon;
    }

    function typeOf(row, label) {
        if (row.querySelector('.cbi-tooltip-container > .cbi-tooltip') &&
            (/dhcpv6/i.test(label) || label === _('DHCPv6 Statistics'))) return 'stats';
        const type = Object.keys(fieldTypes).find(k =>
            fieldTypes[k] === label || _(fieldTypes[k]) === label);
        return type || 'other';
    }

    function prepare(row) {
        const label = row.querySelector(':scope > strong');
        const text = label?.textContent.trim().replace(/[:：]$/, '').trim() || '';
        const field = typeOf(row, text);
        row.classList.add('cl-up-field');
        row.dataset.up = field;
        if (field === 'stats') return row;
        if (label && !label.childElementCount) {
            const remaining = _('Remaining time');
            label.textContent = field === 'expires' && (remaining !== 'Remaining time' || text === 'Expires')
                ? remaining : text;
        }
        const value = part('bdi', 'cl-up-value');
        for (const child of [...row.childNodes]) if (child !== label) value.append(child);
        row.append(value);
        if (['address','prefix','dns','gateway','mac'].includes(field)) {
            value.dir = 'ltr';
            value.classList.add('cl-up-address');
            segments(value);
        }
        return row;
    }

    function retainStats(details, key) {
        if (bound.has(details)) return;
        bound.add(details);
        details.open = details.open || expanded.has(key);
        details.addEventListener('toggle', () => {
            if (!details.isConnected) return;
            if (details.open) expanded.add(key);
            else expanded.delete(key);
        });
        retainFocus(details.querySelector('summary'),key);
    }

    // Restore only the control the user was operating when LuCI swapped
    // the table. A poll must never scroll the user back to it.
    function retainFocus(control, key) {
        control.addEventListener('focus', () => { focus = { key, control }; });
        control.addEventListener('blur', () => queueMicrotask(() => {
            if (focus?.control === control && control.isConnected) focus = undefined;
        }));
        if (focus?.key === key && !focus.control.isConnected) queueMicrotask(() => {
            if (control.isConnected && document.activeElement === document.body)
                control.focus({preventScroll: true});
        });
    }

    function statistics(row, key) {
        const tip = row.querySelector('.cbi-tooltip-container > .cbi-tooltip');
        const label = row.querySelector(':scope > strong');
        if (!tip || !label) return row;
        const details = part('details', 'cl-up-stat');
        const summary = document.createElement('summary');
        label.textContent = label.textContent.trim().replace(/[:：]$/, '');
        summary.append(chartSymbol(), label);
        // Reuse the actual packet list instead of copying its last values.
        tip.classList.remove('cbi-tooltip');
        tip.classList.add('cl-up-packets');
        for (const packet of tip.querySelectorAll(':scope > span > .nowrap')) prepare(packet);
        details.append(summary, tip);
        retainStats(details, key);
        return details;
    }

    function deviceName(row) {
        const value = row.querySelector('.cl-up-value');
        if (value.childElementCount) return;
        const match = /^(.+?)[:：]\s*(?:["“]([^"”]+)["”]|([^\s]+))$/.exec(value.textContent.trim());
        if (!match) return;
        const type = part('span', 'cl-up-kind');
        type.textContent = match[1];
        const name = part('span', 'cl-up-interface');
        name.dir = 'ltr';
        name.textContent = match[2] || match[3];
        value.replaceChildren(type, ' ', name);
    }

    function arrange(box, groups) {
        const heading = box.querySelector(':scope > .ifacebox-head');
        const body = box.querySelector(':scope > .ifacebox-body');
        if (!heading || !body) return;
        const main = body.querySelector(':scope > span');
        const badge = body.querySelector(':scope > div > .ifacebadge');
        if (!main || !badge || !main.querySelector(':scope > span.nowrap')) return;
        // Leave nonstandard plugin content intact.
        if (body.childElementCount !== 2 || badge.parentElement.childElementCount !== 1 ||
            [...main.children].some(child => !child.matches('span.nowrap,br')) ||
            [...badge.children].some(child => !child.matches('img,span'))) return;
        const picture = badge.querySelector(':scope > img');
        const fields = [
            ...main.querySelectorAll(':scope > span.nowrap'),
            ...badge.querySelectorAll(':scope > span > span.nowrap')
        ].map(prepare);
        const first = type => fields.find(row => row.dataset.up === type);
        const family = heading.querySelector('strong')?.textContent.trim();
        const address = first('address'), protocol = first('protocol'), device = first('device');
        const mac = first('mac'), gateway = first('gateway'), stats = first('stats');
        const connected = first('connected'), expires = first('expires');
        const dns = fields.filter(row => row.dataset.up === 'dns');
        const others = fields.filter(row =>
            ![address,device,protocol,mac,gateway,stats,connected,expires,...dns].includes(row));

        // Only pair the two families of the very same link. Keep a vendor
        // label we couldn't parse, a second WAN and conflicting MACs separate.
        if (device) deviceName(device);
        const id = device?.querySelector('.cl-up-interface')?.textContent;
        const key = id && id + '\n' + (mac?.textContent || '');
        let group = key && groups.get(key);
        if (!group || group.family === family) {
            const panel = part('div','cl-up-group');
            box.before(panel);
            group = { panel, family };
            if (key) groups.set(key,group);
            if (device || mac) {
                const common = part('div','cl-up-link');
                if (picture) {
                    picture.alt = '';
                    if (/^pppoe[-._0-9]/i.test(id) || /pppoe/i.test(protocol?.textContent))
                        picture.dataset.clDevice = 'pppoe';
                    common.append(picture);
                }
                if (device) common.append(device);
                if (mac) {
                    mac.querySelector('strong').textContent = _('MAC');
                    common.append(mac);
                }
                panel.append(common);
            }
        } else {
            group.panel.classList.add('cl-up-pair');
            groups.delete(key);
        }

        if (protocol) heading.append(protocol);
        if (address) {
            address.classList.add('cl-up-primary');
            heading.after(address);
        }
        body.replaceChildren();
        if (gateway) body.append(gateway);
        body.append(...others);
        for (const [i, row] of dns.entries()) {
            const label = row.querySelector(':scope > strong');
            if (dns.length > 1 && label) label.textContent += ' ' + (i + 1);
            body.append(row);
        }
        if (expires) body.append(expires);
        if (connected) {
            const times = part('div', 'cl-up-times');
            times.append(connected);
            box.append(times);
        }
        box.classList.add('cl-uplink');
        group.panel.append(box);
        if (stats) group.panel.append(statistics(stats, 'dhcp/' + (id || family)));
    }

    function mountPath(cell) {
        if (cell.childElementCount) return;
        const parts = /^(.+?) \((\/.*)\)$/.exec(cell.textContent.trim());
        if (!parts) return;
        const device = part('bdi','cl-up-storage-device');
        const path = part('bdi','cl-up-path');
        device.dir = path.dir = 'ltr';
        device.textContent = parts[1];
        path.textContent = parts[2];
        segments(device, true);
        segments(path, true);
        cell.replaceChildren(device, ' ', path);
        cell.parentElement.classList.add('cl-up-mount');
    }

    // A native meter title holds the formatted amount, total and percentage
    // from the same LuCI snapshot. Keep those values, including its rounding.
    // Do not issue another system.info or parse translated unit names.
    function gauge(row) {
        const [label, cell] = row.cells;
        const bar = cell?.querySelector(':scope > .cbi-progressbar');
        const values = bar && /^(.+?)\s+\/\s+(.+?)\s+\((\d+(?:\.\d+)?)%\)$/.exec(bar.title);
        if (!values || +values[3] > 100 || row.cells.length !== 2) return null;
        return { row, label, bar, name:label.textContent.trim(), amount:values[1],
            size:values[2], percent:+values[3] };
    }

    function reading(item, compact = false) {
        const { bar, amount, size, percent } = item;
        const value = part('bdi', 'cl-cap-value');
        value.textContent = amount.replace(/\.00(?=\s)/, '');
        if (!compact) {
            const total = part('span', 'cl-cap-of');
            total.textContent = ' / ' + size;
            value.append(total);
        }
        bar.replaceChildren(value);
        if (!compact) {
            const share = part('bdi','cl-cap-pct');
            share.textContent = percent + '%';
            bar.append(share);
        }
        bar.setAttribute('role', 'meter');
        bar.setAttribute('aria-label', item.name);
        bar.setAttribute('aria-valuenow', percent);
        bar.setAttribute('aria-valuetext', bar.title);
    }

    function memoryScale(table, items) {
        const fields = new Map([
            [_('Used'), 'used'],
            [_('Cached'), 'cached'], [_('Buffered'), 'buffered'], [_('Swap free'), 'swap']
        ]);
        const parts = new Map(items.map(item => [fields.get(item.name),item]));
        const used = parts.get('used');
        if (!used || parts.has(undefined) || parts.size !== items.length ||
            items.some(item => item !== parts.get('swap') && item.size !== used.size)) return;

        // In LuCI, used = total - free. Both cache and buffers are included
        // in used. Swap has a different denominator.
        const cached = parts.get('cached')?.percent || 0;
        const buffered = parts.get('buffered')?.percent || 0;
        const split = cached + buffered <= used.percent;
        table.classList.add('cl-capacity','cl-ram');
        const scale = table.createCaption();
        scale.className = 'cl-cap-axis';
        scale.setAttribute('aria-hidden','true');
        const segments = split ? [used.percent - cached - buffered, cached, buffered] : [used.percent];
        for (const width of segments) {
            const segment = document.createElement('span');
            segment.style.width = width + '%';
            scale.append(segment);
        }
        const labels = [
            [parts.get('cached'), _('Cache'), 'Cache', 'Cached'],
            [parts.get('buffered'), _('Buffers', 'Clair'), 'Buffers', 'Buffered']
        ];
        for (const [item, text, english, original] of labels) {
            if (item && (text !== english || item.name === original))
                item.label.textContent = text;
        }
        for (const [name, item] of parts) {
            item.row.dataset.cap = name;
            reading(item, name !== 'used' && name !== 'swap');
        }
    }

    function storageScale(table, items) {
        table.classList.add('cl-capacity','cl-volumes');
        const mounts = [];
        for (const item of items) {
            const device = item.label.querySelector('.cl-up-storage-device');
            const path = item.label.querySelector('.cl-up-path');
            if (!device || !path) continue;
            item.device = device.textContent;
            item.mount = path.textContent;
            item.paths = [path];
            mounts.push(item);
        }

        // A nested container overlay reports the backing volume's usage.
        // Only associate matching readings under the nearest mount. Two
        // independent disks with identical sizes must remain separate.
        const blocks = new Map(), paths = new Map(mounts.map(item => [item.mount, item]));
        for (const item of mounts) {
            let owner = item;
            if (item.device === 'overlay') {
                let parent, index = item.mount.lastIndexOf('/');
                while (!parent && index > 0) {
                    parent = paths.get(item.mount.slice(0,index));
                    index = item.mount.lastIndexOf('/',index-1);
                }
                if (parent?.device.startsWith('/dev/') && parent.bar.title === item.bar.title)
                    owner = parent;
            }
            if (!owner.device.startsWith('/dev/')) continue;
            const key = owner.device + '\n' + owner.bar.title;
            if (!blocks.has(key)) blocks.set(key, owner);
            const target = blocks.get(key);
            if (item === target) continue;
            const path = item.paths[0];
            if (item.device === 'overlay') path.dataset.layer = item.device;
            target.paths.push(path);
            item.row.remove();
        }

        for (const item of items) {
            if (!table.contains(item.row)) continue;
            reading(item);
            const axis = part('div','cl-cap-axis');
            const fill = part('span','cl-cap-fill');
            axis.setAttribute('aria-hidden','true');
            fill.style.width = item.percent + '%';
            axis.append(fill);
            item.bar.after(axis);
            if (!item.paths) continue;

            const list = part('div','cl-mount-paths');
            list.append(...item.paths);
            item.label.append(list);
            if (item.paths.length === 1 && item.mount.length < 48) continue;
            const key = 'mount/' + item.device + '/' + item.mount;
            const button = part('button','cl-mount-toggle');
            button.type = 'button';
            button.append(item.label.querySelector('.cl-up-storage-device'));
            item.label.prepend(button);
            const show = open => {
                list.hidden = !open;
                button.setAttribute('aria-expanded',String(open));
            };
            show(expanded.has(key));
            button.addEventListener('click', () => {
                if (!expanded.delete(key)) expanded.add(key);
                show(expanded.has(key));
            });
            retainFocus(button,key);
        }
    }

    function capacity(section) {
        const table = section.querySelector(':scope > div > table.table');
        if (!table) return;
        if (section.matches(storage)) table.querySelectorAll('.tr > .td:first-child').forEach(mountPath);
        if (table.classList.contains('cl-capacity') || table.caption || !table.rows.length) return;
        const volumes = section.matches(storage);
        if (!volumes) {
            for (const row of [...table.rows]) {
                if (row.cells[0]?.textContent.trim() === _('Total Available')) row.remove();
            }
        }
        const items = Array.from(table.rows, gauge);
        if (!items.length || items.includes(null)) return;
        if (volumes) storageScale(table, items);
        else memoryScale(table, items);
    }

    function update(section) {
        if (!section.matches(network)) return capacity(section);
        for (const table of section.querySelectorAll('.network-status-table')) {
            const groups = new Map();
            for (const box of table.querySelectorAll(':scope > .ifacebox')) arrange(box,groups);
        }
    }

    function attach() {
        const view = document.querySelector('.cl-overview #view');
        if (!view) return;
        const refresh = () => view.querySelectorAll(sections).forEach(update);
        refresh();
        if (observed.has(view)) return;
        observed.add(view);
        new MutationObserver(records => {
            for (const record of records) {
                if (record.target === view || record.type === 'attributes') {
                    refresh();
                    return;
                }
                const section = record.target.closest(sections);
                if (section && (record.target === section || record.target.parentElement === section ||
                    record.target.matches('.network-status-table'))) update(section);
            }
        }).observe(view, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-cl-section']});
    }
    document.addEventListener('clair-preview-ready', attach);
    document.addEventListener('luci-loaded', attach);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, {once:true});
    else attach();
})();
