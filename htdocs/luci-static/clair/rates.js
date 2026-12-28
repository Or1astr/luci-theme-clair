/* SPDX-License-Identifier: Apache-2.0
 * Sample only active layer-3 WAN devices. Store 30 s of history in this page.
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
    const title = element('h4', 'cl-rate-title', _('WAN speed', 'Clair'));
    title.id = 'cl-wan-speed';
    panel.setAttribute('aria-labelledby', title.id);
    panel.append(title);
    const units = ['B/s', 'KiB/s', 'MiB/s', 'GiB/s'];
    const locale = document.documentElement.lang || undefined;
    const number = new Intl.NumberFormat(locale,
        { maximumSignificantDigits: 3, useGrouping: false });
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
        container.append(arrow, label, value);
        panel.append(container);
        return { direction, digits, unit, line };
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
    panel.append(history);

    // All counters in a batch must cover the same set of devices. Reject
    // a reset per device, even if another WAN's growth would hide it.
    let previous, expiry;
    const series = [];
    function clear() {
        clearTimeout(expiry);
        previous = null;
        series.length = 0;
        display();
    }
    function sample(devices, results, sent) {
        const now = performance.now();
        const time = Math.round((sent + now) / 2);
        const bytes = results.map(r => r && r.present !== false && r.statistics);
        const valid = n => Number.isSafeInteger(n) && n >= 0;
        if (now - sent > maxAge || !bytes.every(s => s && valid(s.tx_bytes) && valid(s.rx_bytes)))
            return clear();

        const key = devices.join('\n');
        const dt = previous && time - previous.time;
        if (!previous || previous.key !== key || dt > maxAge || bytes.some((s, i) =>
            s.tx_bytes < previous.bytes[i].tx_bytes || s.rx_bytes < previous.bytes[i].rx_bytes)) {
            clear();
        } else {
            // A visibility callback and an already scheduled poll may coincide.
            if (dt < 500) return;
            const rate = field => bytes.reduce((n, s, i) =>
                n + (s[field] - previous.bytes[i][field]), 0) * 1000 / dt;
            series.push({ time, dt, tx: rate('tx_bytes'), rx: rate('rx_bytes') });
            while (time - series[0].time > windowSize) series.shift();
            display();
        }
        previous = { time, key, bytes };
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
    function display() {
        const last = series[series.length - 1];
        const peak = Math.max(1, ...series.map(p => Math.max(p.tx, p.rx)));
        for (const { direction, digits, unit, line } of cards) {
            if (last) {
                const d = linePath(series, direction, last.time, peak);
                if (line.getAttribute('d') !== d) line.setAttribute('d', d);
            } else {
                line.removeAttribute('d');
            }
            let n = last ? last[direction] : 0, index = 0;
            while (n >= 1024 && index < units.length - 1) { n /= 1024; index++; }
            const label = last ? number.format(n) : '—';
            const suffix = last ? units[index] : '';
            if (digits.textContent !== label) digits.textContent = label;
            if (unit.textContent !== suffix) unit.textContent = suffix;
        }
    }

    async function start() {
        const [network, rpc] = await Promise.all([L.require('network'), L.require('rpc')]);
        const read = rpc.declare({
            object: 'network.device', method: 'status', params: ['name']
        });
        let busy = false, visible = true, generation = 0, visibility;
        const active = () => visible && !document.hidden && !panel.hidden && panel.isConnected &&
            L.Poll.active() && panel.getClientRects().length;
        const suspend = () => { generation++; previous = null; };
        const tabChanged = () => document.hidden ? suspend() : pollWAN();
        function disable() {
            clearTimeout(expiry);
            visibility?.disconnect();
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
                const groups = await Promise.all([network.getWANNetworks(), network.getWAN6Networks()]);
                if (current !== generation || !active()) return;
                const names = new Set();
                for (const iface of groups.flat()) {
                    if (!iface.isUp()) continue;
                    const name = iface.getL3Device()?.getName();
                    if (!name) {
                        panel.title = 'WAN';
                        return clear();
                    }
                    names.add(name);
                }
                const devices = [...names].sort();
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
            } catch (_) {
                if (current === generation) clear();
            } finally {
                busy = false;
            }
        }
        document.addEventListener('poll-stop', suspend);
        document.addEventListener('visibilitychange', tabChanged);
        if (window.IntersectionObserver) {
            visible = false;
            visibility = new IntersectionObserver(entries => {
                visible = entries[entries.length - 1].isIntersecting;
                if (visible) pollWAN();
                else suspend();
            });
            visibility.observe(panel);
        }
        L.Poll.add(pollWAN, interval);
        if (visible) pollWAN();
    }

    // The native view primes and refreshes network's shared cache itself.
    // Wait for its first render so our first read does not start a second dump.
    const ready = () => {
        if (!view.querySelector('.cbi-section')) return;
        observer.disconnect();
        const ports = view.querySelector(':scope > [data-cl-section="port-status"]');
        if (ports && ports.style.display !== 'none') ports.append(panel);
        else view.prepend(panel);
        start().catch(() => panel.remove());
    };
    const observer = new MutationObserver(ready);
    observer.observe(view, { childList: true });
    ready();
})();
