/* SPDX-License-Identifier: Apache-2.0
 * LuCI's Network and Storage includes own their data. Work with each
 * freshly rendered subtree, including the optional DHCPv6 counters.
 */
(() => {
    'use strict';
    const network = '[data-cl-section="network"]';
    const storage = '[data-cl-section="storage"]';
    const observed = new WeakSet();
    const bound = new WeakSet();
    const expanded = new Set();
    let focus;
    const translate = text => typeof window._ === 'function' ? window._(text) : text;
    const fieldTypes = {
        protocol: ['Protocol', '协议'], prefix: ['Prefix Delegated', '分发前缀', '委派前缀'],
        address: ['Address', '地址'], gateway: ['Gateway', '网关'], dns: ['DNS'],
        expires: ['Expires', '到期时间', '剩余有效期'], connected: ['Connected', '已连接'],
        device: ['Device', '设备'], mac: ['MAC address', 'MAC 地址']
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

    function glyph(chart) {
        const ns = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(ns, 'svg');
        icon.setAttribute('viewBox', '0 0 32 32');
        icon.setAttribute('class', chart ? 'cl-up-chart' : 'cl-up-tunnel');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const draw = (d, width, opacity = 1) => {
            const path = document.createElementNS(ns, 'path');
            for (const [name, value] of Object.entries({
                d, stroke: width ? 'currentColor' : 'none', 'stroke-width': width,
                'stroke-linecap': 'round', 'stroke-linejoin': 'round',
                fill: width ? 'none' : 'currentColor', opacity
            })) path.setAttribute(name, value);
            icon.append(path);
        };
        if (chart) {
            draw('M6 25V15M16 25V6M26 25V11', 4);
        } else {
            // A tunnel in profile. The route travels through two aligned
            // openings, leaving the long edge legible at small sizes.
            draw('M8.5 5.3h13.3c-7.9 1.6-7.9 19.8 0 21.4H8.5c-7.9 0-7.9-21.4 0-21.4Z', 0, .16);
            draw('M3 11.9c.8-4.3 2.9-6.6 5.5-6.6h13M3 20.1c.8 4.3 2.9 6.6 5.5 6.6h13', 2);
            draw('M27.5 10.2C25 2 16.2 3.5 16.2 16s8.8 14 11.3 5.8', 2.15);
            draw('M2 16h27m-4.4-4.3 4.4 4.3-4.4 4.3', 2.45);
        }
        return icon;
    }

    function typeOf(row, label) {
        if (row.querySelector('.cbi-tooltip-container > .cbi-tooltip') &&
            (/dhcpv6/i.test(label) || label === translate('DHCPv6 Statistics'))) return 'stats';
        const type = Object.keys(fieldTypes).find(k => {
            const labels = fieldTypes[k];
            return labels.includes(label) || label === translate(labels[0]);
        });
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
            const lang=document.documentElement.lang;
            label.textContent=field==='expires'&&/^zh/i.test(lang)
                ? (/^zh[-_](tw|hk|hant)/i.test(lang)?'剩餘有效期':'剩余有效期')
                : field==='expires'&&/^en/i.test(lang)?'Time left':text;
        }
        const value = part('bdi', 'cl-up-value');
        for (const child of [...row.childNodes]) if (child !== label) value.append(child);
        row.append(value);
        if (['address','prefix','dns','gateway','mac'].includes(field)) {
            value.dir = 'ltr';
            value.classList.add('cl-up-address');
            if (value.textContent.length > 17) row.classList.add('cl-up-long');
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
        // LuCI swaps the complete table on a poll. Restore keyboard focus
        // only if that precise summary was removed while it was focused.
        const summary = details.querySelector('summary');
        summary.addEventListener('focus', () => { focus = { key, summary }; });
        summary.addEventListener('blur', () => queueMicrotask(() => {
            if (focus?.summary === summary && summary.isConnected) focus = undefined;
        }));
        if (focus?.key === key && !focus.summary.isConnected) queueMicrotask(() => {
            if (summary.isConnected && document.activeElement === document.body)
                summary.focus({preventScroll: true});
        });
    }

    function statistics(row, key) {
        const tip = row.querySelector('.cbi-tooltip-container > .cbi-tooltip');
        const label = row.querySelector(':scope > strong');
        if (!tip || !label) return row;
        const details = part('details', 'cl-up-stat');
        const summary = document.createElement('summary');
        label.textContent = label.textContent.trim().replace(/[:：]$/, '');
        summary.append(glyph(true), label);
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
        name.textContent = match[2] || match[3];
        value.replaceChildren(type, ' ', name);
    }

    function arrange(box, index) {
        const heading = box.querySelector(':scope > .ifacebox-head');
        const body = box.querySelector(':scope > .ifacebox-body');
        if (!heading || !body) return;
        const key = index + '/' + heading.querySelector('strong')?.textContent;
        if (box.classList.contains('cl-uplink')) {
            const details = box.querySelector('.cl-up-stat');
            if (details) retainStats(details, key);
            return;
        }
        const main = body.querySelector(':scope > span');
        const badge = body.querySelector(':scope > div > .ifacebadge');
        if (!main || !badge || !main.querySelector(':scope > span.nowrap')) return;
        // Stay out of the way of vendor-specific panels with extra content.
        if (body.childElementCount !== 2 || badge.parentElement.childElementCount !== 1 ||
            [...main.children].some(child => !child.matches('span.nowrap,br')) ||
            [...badge.children].some(child => !child.matches('img,span'))) return;
        const picture = badge.querySelector(':scope > img');
        const source = picture?.dataset.pvSrc || picture?.getAttribute('src') || '';
        if (picture && /\/tunnel(?:_disabled)?\.svg(?:[?#].*)?$/.test(source)) {
            heading.prepend(glyph(false));
        } else if (picture) {
            picture.alt = '';
            heading.prepend(picture);
        }
        const fields = [
            ...main.querySelectorAll(':scope > span.nowrap'),
            ...badge.querySelectorAll(':scope > span > span.nowrap')
        ].map(prepare);
        const first = type => fields.find(row => row.dataset.up === type);
        const address = first('address');
        const device = first('device');
        const protocol = first('protocol');
        const stats = first('stats');
        const dns = fields.filter(row => row.dataset.up === 'dns');
        const time = fields.filter(row => ['connected','expires'].includes(row.dataset.up));
        const secondary = fields.filter(row =>
            ![address,device,protocol,stats,...dns,...time].includes(row));
        if (protocol) heading.append(protocol);
        if (device) {
            deviceName(device);
            heading.append(device);
        }
        if (address) address.classList.add('cl-up-primary');
        const block = document.createDocumentFragment();
        if (address) block.append(address);
        const route = part('div', 'cl-up-route');
        if (secondary.length) {
            route.append(...secondary);
            block.append(route);
        }
        if (dns.length) {
            const servers = part('div', 'cl-up-servers');
            for (const [i, row] of dns.entries()) {
                // Preserve resolver order; never infer reachability or failover.
                const label = row.querySelector(':scope > strong');
                if (dns.length > 1 && label) {
                    label.textContent += ' ' + (i + 1);
                }
                servers.append(row);
            }
            block.append(servers);
        }
        if (time.length) {
            const times = part('div', 'cl-up-times');
            times.append(...time);
            block.append(times);
        }
        if (stats) block.append(statistics(stats, key));
        body.replaceChildren(block);
        box.classList.add('cl-uplink');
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

    function update(section) {
        if (section.matches(network))
            section.querySelectorAll('.network-status-table > .ifacebox').forEach(arrange);
        else if (section.matches(storage))
            section.querySelectorAll('.tr > .td:first-child').forEach(mountPath);
    }

    function attach() {
        const view = document.querySelector('.cl-overview #view');
        if (!view) return;
        const refresh = () => view.querySelectorAll(network + ',' + storage).forEach(update);
        refresh();
        if (observed.has(view)) return;
        observed.add(view);
        new MutationObserver(records => {
            for (const record of records) {
                if (record.target === view || record.type === 'attributes') {
                    refresh();
                    return;
                }
                const section = record.target.closest(network + ',' + storage);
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
