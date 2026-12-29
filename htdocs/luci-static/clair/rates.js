/* SPDX-License-Identifier: Apache-2.0
 * Sample each WAN port once. Store 30 s of rate history in this page.
 */
(() => {
    'use strict';
    const view = document.querySelector('#maincontent > #view');
    if (!view || window.L?.env?.dispatchpath?.join('/') !== 'admin/status/overview' ||
        !L.Poll || !L.require || document.querySelector('.cl-rates')) return;

    function element(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text) n.textContent = text;
        return n;
    }

    const panel = element('section', 'cl-rates');
    const title = element('h3', 'cl-rate-title');
    const toggle = element('button', 'cl-rate-toggle');
    const source = element('bdi', 'cl-rate-source');
    toggle.append(element('span', null, _('WAN bandwidth', 'Clair')), source);
    const body = element('div', 'cl-rate-body');
    title.id = 'cl-wan-title';
    body.id = 'cl-wan-data';
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', body.id);
    try { body.hidden = localStorage.getItem('clair.wan') === 'hide'; } catch {}
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    panel.setAttribute('aria-labelledby', title.id);
    title.append(toggle);
    panel.append(title, body);
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    const locale = document.documentElement.lang || undefined;
    const number = new Intl.NumberFormat(locale,
        { maximumSignificantDigits: 3, useGrouping: false });
    function size(bytes) {
        let i = 0;
        while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
        return [number.format(bytes), units[i]];
    }

    // Keep the same units, boundary behavior and precision as 29_ports.js.
    function portTotal(bytes) {
        if (typeof String.format === 'function') return String.format('%1024.1mB', bytes);
        let i = 0;
        while (bytes > 1024 && i < units.length - 1) { bytes /= 1024; i++; }
        return (i ? bytes.toFixed(1) : bytes) + ' ' + units[i];
    }
    // LuCI's poll interval is in seconds. Use monotonic milliseconds for
    // the counters, independent of the router's wall clock or NTP changes.
    const interval = 2, windowSize = 30000, maxAge = 8000;

    function svg(tag, attrs) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        return node;
    }

    function card(direction, text) {
        const container = element('div', 'cl-rate');
        container.dataset.direction = direction;
        const arrow = element('span', 'cl-rate-icon');
        arrow.setAttribute('aria-hidden', 'true');
        const label = element('span', 'cl-rate-label', text);
        const value = element('span', 'cl-rate-value');
        value.dir = 'ltr';
        const digits = element('b', null, '—'), unit = element('small');
        value.append(digits, ' ', unit);
        const line = svg('path', { class: 'cl-rate-line', 'data-direction': direction, stroke: 'currentColor',
            'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
            'vector-effect': 'non-scaling-stroke', fill: 'none' });
        plot.append(line);
        const caption = element('div', 'cl-rate-heading');
        caption.append(arrow, label);
        const total = element('div', 'cl-rate-total');
        const counter = element('bdi', null, '—');
        total.append(element('span', null, _('Total', 'Clair')), ' ', counter);
        container.append(caption, value, total);
        body.append(container);
        return { direction, digits, unit, counter, line };
    }

    const history = element('div', 'cl-rate-history');
    history.dir = 'ltr';
    history.setAttribute('aria-hidden', 'true');
    const plot = svg('svg', { class: 'cl-rate-plot', viewBox: '0 0 120 32',
        preserveAspectRatio: 'none' });
    const cards = [card('tx', _('Upload')), card('rx', _('Download'))];
    const ticks = element('div', 'cl-rate-ticks');
    const relative = Intl.RelativeTimeFormat && new Intl.RelativeTimeFormat(
        locale, { numeric: 'auto', style: 'short' });
    for (const seconds of [-windowSize / 1000, -windowSize / 2000, 0]) {
        ticks.append(element('bdi', null, relative ? relative.format(seconds, 'second') : seconds + ' s'));
    }
    history.append(plot, ticks);
    body.append(history);

    // All counters in a batch must cover the same set of devices. Reject
    // a reset per device, even if another WAN's growth would hide it.
    let previous, expiry;
    const series = [];
    function reset() {
        previous = null;
        series.length = 0;
    }
    function clear() {
        clearTimeout(expiry);
        reset();
        display();
    }
    function sample(devices, results, sent) {
        const now = performance.now();
        const time = Math.round((sent + now) / 2);
        const bytes = results.map(r => r && r.present !== false && r.statistics);
        const valid = n => Number.isSafeInteger(n) && n >= 0;
        if (now - sent > maxAge || !bytes.every(s => s && valid(s.tx_bytes) && valid(s.rx_bytes)))
            return clear();

        // The first snapshot already provides lifetime device counters.
        // Rates need a pair. Never sum the physical LAN and WAN ports.
        const tx = bytes.reduce((sum, s) => sum + s.tx_bytes, 0);
        const rx = bytes.reduce((sum, s) => sum + s.rx_bytes, 0);
        const key = devices.join('\n');
        const dt = previous && time - previous.time;
        if (!previous || previous.key !== key || dt > maxAge || bytes.some((s, i) =>
            s.tx_bytes < previous.bytes[i].tx_bytes || s.rx_bytes < previous.bytes[i].rx_bytes)) {
            reset();
        } else {
            // A visibility callback and an already scheduled poll may coincide.
            if (dt < 500) return;
            const rate = field => bytes.reduce((n, s, i) =>
                n + (s[field] - previous.bytes[i][field]), 0) * 1000 / dt;
            series.push({ time, dt, tx: rate('tx_bytes'), rx: rate('rx_bytes') });
            while (time - series[0].time > windowSize) series.shift();
        }
        previous = { time, key, bytes };
        display({tx,rx});
        clearTimeout(expiry);
        expiry = setTimeout(clear, maxAge);
    }

    // Use monotone Hermite segments: pass through the samples without adding
    // peaks, dipping below zero or drawing across gaps in the counter history.
    function linePath(points, field, end, peak) {
        const x = p => 120 - (end - p.time) * 120 / windowSize;
        const y = p => 30 - 28 * (p[field] / peak);
        const slope = (a, b) => (y(b) - y(a)) / (x(b) - x(a));
        const joins = (a, b) => a && b && a.time === b.time - b.dt;
        const tangent = i => {
            const a = points[i - 1], b = points[i], c = points[i + 1];
            if (!joins(a, b) || !joins(b, c)) return 0;
            const u = slope(a, b), v = slope(b, c);
            return u * v > 0 ? 2 * u * v / (u + v) : 0;
        };
        let line = '';
        points.forEach((p, i) => {
            const prev = points[i - 1], to = x(p) + ' ' + y(p).toFixed(2);
            if (!joins(prev, p)) {
                // The first rate is the mean over the interval ending at p.
                // Include its start without inventing earlier history.
                const start = Math.max(0, x(p) - p.dt * 120 / windowSize);
                line += start === x(p) ? 'M' + to : 'M' + start + ' ' + y(p).toFixed(2) + 'L' + to;
            } else if (prev[field] === p[field]) {
                line += 'L' + to;
            } else {
                const h = (x(p) - x(prev)) / 3;
                line += 'C' + (x(prev) + h).toFixed(2) + ' ' + (y(prev) + tangent(i - 1) * h).toFixed(2)
                    + ' ' + (x(p) - h).toFixed(2) + ' ' + (y(p) - tangent(i) * h).toFixed(2) + ' ' + to;
            }
        });
        return line;
    }

    // Commit both traces and readouts in the same paint. A sample update
    // never animates the data between the two snapshots.
    function display(totals) {
        const last = series[series.length - 1];
        const peak = Math.max(1, ...series.map(p => Math.max(p.tx, p.rx)));
        for (const { direction, digits, unit, counter, line } of cards) {
            if (last) {
                const d = linePath(series, direction, last.time, peak);
                if (line.getAttribute('d') !== d) line.setAttribute('d', d);
            } else {
                line.removeAttribute('d');
            }
            const [label, scale] = last ? size(last[direction]) : ['—', ''];
            const suffix = scale && scale + '/s';
            const sum = totals ? portTotal(totals[direction]) : '—';
            if (digits.textContent !== label) digits.textContent = label;
            if (unit.textContent !== suffix) unit.textContent = suffix;
            if (counter.textContent !== sum) counter.textContent = sum;
        }
    }

    // LuCI lists every interface with a default route, including standbys.
    // Rank each family separately. A route may override the interface metric.
    function metric(iface, target) {
        const fallback = iface.getMetric?.() ?? 0;
        const routes = iface._ubus?.('route')?.filter(r =>
            !r.table && r.target === target && r.mask === 0);
        return routes?.length ? Math.min(...routes.map(r => r.metric ?? fallback)) : fallback;
    }

    // Follow only unambiguous lower links. DSA ports may have a parent
    // whose counters cover the entire switch.
    function portDevice(dev) {
        const seen = new Set();
        while (dev && !seen.has(dev.getName())) {
            seen.add(dev.getName());
            const type = dev.getType?.();
            if (type === 'vlan') {
                const parent = dev.getParent?.();
                if (!parent) break;
                dev = parent;
            } else if (type === 'bridge') {
                const ports = dev.getPorts?.();
                if (ports?.length !== 1) break;
                dev = ports[0];
            } else break;
        }
        return dev;
    }

    async function wanPorts(network) {
        const [v4, v6] = await Promise.all([network.getWANNetworks(), network.getWAN6Networks()]);
        // A DHCPv6 child can report the PPP device as both L2 and L3.
        // Prefer the parent's lower link regardless of address-family order.
        const links = new Map();
        function candidate(iface) {
            const lower = iface.getL2Device?.();
            const upper = iface.getL3Device() || lower;
            const name = upper?.getName();
            if (!links.has(name) || lower && lower.getName() !== name)
                links.set(name, lower || upper);
            return { iface, name };
        }
        const groups = [v4, v6].map(group => group.filter(iface => iface.isUp()).map(candidate));
        // With only an IPv6 default route, the PPP owner may only be in
        // LuCI's full cached interface list, not in the default-route list.
        if ([...links.values()].some(d => d?.getType?.() === 'tunnel') && network.getNetworks) {
            for (const iface of await network.getNetworks()) {
                if (!iface.isUp()) continue;
                const name = iface.getL3Device()?.getName();
                const lower = iface.getL2Device?.();
                if (name && links.has(name) && lower && lower.getName() !== name)
                    links.set(name, lower);
            }
        }

        // A VPN default without a physical link must not mask its WAN.
        function preferred(group, target) {
            const ports = [];
            for (const { iface, name } of group) {
                const dev = portDevice(links.get(name));
                if (['tunnel', 'wireguard', 'alias'].includes(dev?.getType?.())) continue;
                const rank = group.length === 1 ? 0 : metric(iface, target);
                ports.push({ name: dev?.getName(), rank });
            }
            const best = Math.min(...ports.map(p => p.rank));
            return ports.filter(p => p.rank === best).map(p => p.name);
        }
        const names = [...preferred(groups[0], '0.0.0.0'), ...preferred(groups[1], '::')];
        return names.every(Boolean) ? [...new Set(names)].sort() : [];
    }

    // The native port list and WAN panel have independent clocks. Mirror
    // the freshly painted amount for one matching device only, never an
    // aggregate. Leave LuCI's data, labels and tooltips intact.
    function syncPort(fromList) {
        const name = source.textContent;
        const grid = view.querySelector('.cl-port-list');
        if (!name || !grid || grid.closest('.cl-folded')) return;
        const port = [...grid.children].find(row =>
            row.querySelector(':scope > .ifacebox-head')?.textContent.trim() === name);
        if (!port) return;
        for (const {direction,counter} of cards) {
            const value = port.querySelector('.cl-total[data-direction="' + direction + '"]')?.lastChild;
            if (value?.nodeType !== Node.TEXT_NODE || value.data === counter.textContent) continue;
            if (fromList) counter.textContent = value.data;
            else value.data = counter.textContent;
        }
    }

    async function start() {
        const [network, rpc] = await Promise.all([L.require('network'), L.require('rpc')]);
        const read = rpc.declare({
            object: 'network.device', method: 'status', params: ['name']
        });
        let busy = false, visible = true, generation = 0, visibility;
        const active = () => visible && !document.hidden && !body.hidden && panel.isConnected &&
            L.Poll.active() && body.getClientRects().length;
        const suspend = () => { generation++; previous = null; };
        const tabChanged = () => document.hidden ? suspend() : pollWAN();
        const portsChanged = () => {
            if (previous && active()) syncPort(true);
        };
        function disable() {
            clearTimeout(expiry);
            visibility?.disconnect();
            view.removeEventListener('clair-ports', portsChanged);
            document.removeEventListener('poll-stop', suspend);
            document.removeEventListener('visibilitychange', tabChanged);
            L.Poll.remove(pollWAN);
            panel.remove();
        }
        async function pollWAN() {
            if (busy || !active()) return;
            busy = true;
            const current = generation;
            try {
                const devices = await wanPorts(network);
                if (current !== generation || !active()) return;
                const label = devices.join(' · ');
                if (label !== source.textContent) {
                    source.textContent = label;
                    clear();
                }
                if (!devices.length) {
                    panel.title = 'WAN';
                    return clear();
                }
                const sent = performance.now();
                const results = await Promise.all(devices.map(name => read(name).catch(() => null)));
                if (current !== generation || !active()) return;
                // LuCI returns a numeric ubus status for unsupported or denied methods.
                if (results.some(result => [3, 6, 8].includes(result))) return disable();
                panel.title = ['WAN', ...devices].join(' · ');
                sample(devices, results, sent);
                if (previous && devices.length === 1) syncPort(false);
            } catch (_) {
                if (current === generation) clear();
            } finally {
                busy = false;
            }
        }
        view.addEventListener('clair-ports', portsChanged);
        document.addEventListener('poll-stop', suspend);
        document.addEventListener('visibilitychange', tabChanged);
        toggle.addEventListener('click', () => {
            body.hidden = !body.hidden;
            toggle.setAttribute('aria-expanded', String(!body.hidden));
            try {
                if (body.hidden) localStorage.setItem('clair.wan', 'hide');
                else localStorage.removeItem('clair.wan');
            } catch {}
            // A quick close and reopen may fit in a single frame. Reset
            // the observer so the next visible frame takes a fresh sample.
            if (body.hidden) {
                suspend();
                visibility?.unobserve(body);
                if (visibility) visible = false;
            } else if (visibility) visibility.observe(body);
            else pollWAN();
        });
        if (window.IntersectionObserver) {
            visible = false;
            visibility = new IntersectionObserver(entries => {
                visible = entries[entries.length - 1].isIntersecting;
                if (visible) pollWAN();
                else suspend();
            });
            if (!body.hidden) visibility.observe(body);
        }
        L.Poll.add(pollWAN, interval);
        if (visible) pollWAN();
    }

    // The native view primes and refreshes network's shared cache itself.
    // Wait for its first render so our first read does not start a second dump.
    const ready = () => {
        if (!view.querySelector('.cbi-section')) return;
        observer.disconnect();
        view.prepend(panel);
        start().catch(() => panel.remove());
    };
    const observer = new MutationObserver(ready);
    observer.observe(view, { childList: true });
    ready();
})();
