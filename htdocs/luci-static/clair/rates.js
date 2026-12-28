/* SPDX-License-Identifier: Apache-2.0
 * WAN byte counters from the same LuCI RPC as Status > Realtime Graphs.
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
    // Join LuCI's refresh cadence. Its history provider already records
    // the intervening seconds; a second, faster task only wakes the router.
    const interval = Math.max(2, Number(L.env.pollinterval) || 5);
    const windowSize = 30, maxAge = 8, displayAge = Math.max(maxAge, interval + 3);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');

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
        const gradient = svg('linearGradient', { id: 'cl-rate-' + direction, 'data-direction': direction, gradientUnits: 'userSpaceOnUse',
            x1: 0, x2: 0, y1: 2, y2: 31 });
        gradient.append(svg('stop', { offset: 0, 'stop-color': 'currentColor', 'stop-opacity': .24 }),
            svg('stop', { offset: 1, 'stop-color': 'currentColor', 'stop-opacity': 0 }));
        const trace = svg('g', { 'data-direction': direction });
        const area = svg('path', { fill: 'url(#' + gradient.id + ')' });
        const line = svg('path', { class: 'cl-rate-line', stroke: 'currentColor',
            'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
            'vector-effect': 'non-scaling-stroke', fill: 'none' });
        trace.append(area, line);
        plot.append(gradient, trace);
        container.append(arrow, label, value);
        panel.append(container);
        return { direction, digits, unit, area, line };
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
    for (const seconds of [-windowSize, -windowSize / 2, 0]) {
        ticks.append(element('bdi', null, relative ? relative.format(seconds, 'second') : seconds + ' s'));
    }
    history.append(plot, ticks);
    panel.append(history);

    // Rows contain [Unix seconds, RX bytes, RX packets, TX bytes, TX packets].
    // Never count a reset, empty history slot or missing WAN as zero traffic.
    function samples(rows) {
        if (!Array.isArray(rows)) return null;
        const points = new Map();
        for (let i = Math.max(1, rows.length - windowSize - 1); i < rows.length; i++) {
            const a = rows[i - 1], b = rows[i];
            const valid = [a, b].every(row => Array.isArray(row) && row[0] > 0 &&
                [0, 1, 3].every(k => Number.isSafeInteger(row[k]) && row[k] >= 0));
            if (!valid || b[0] <= a[0] || b[0] - a[0] > maxAge || b[1] < a[1] || b[3] < a[3]) {
                points.clear();
                continue;
            }
            const dt = b[0] - a[0];
            points.set(b[0], { dt, rx: (b[1] - a[1]) / dt, tx: (b[3] - a[3]) / dt });
        }
        return points.size ? points : null;
    }

    // Only add samples covering the same interval on every WAN device.
    function combine(results) {
        const sets = results.map(result => samples(result?.result));
        if (!sets.length || sets.some(set => !set)) return [];
        const series = [];
        for (const [time, point] of sets[0]) {
            const parts = sets.map(set => set.get(time));
            if (!parts.every(row => row?.dt === point.dt)) continue;
            const sum = field => parts.reduce((n, row) => n + row[field], 0);
            series.push({ time, dt: point.dt, tx: sum('tx'), rx: sum('rx') });
        }
        const last = series[series.length - 1];
        return last ? series.filter(row => last.time - row.time <= windowSize) : [];
    }

    // An unsynchronised router clock can still supply live samples. In that
    // case wait for its timestamp to advance between two responses. Replaying
    // the same timestamp must never extend a sample's lifetime.
    let clock, expiry;
    function lifetime(time, devices) {
        const now = performance.now() / 1000;
        const same = clock && clock.devices === devices;
        if (same && time === clock.time) return clock.expires - now;
        const advancing = same && time > clock.time &&
            Math.abs((time - clock.time) - (now - clock.seen)) < maxAge;
        const fresh = advancing || Math.abs(time - Date.now() / 1000) < maxAge;
        clock = { devices, time, seen: now, expires: now + (fresh ? displayAge : 0) };
        return clock.expires - now;
    }

    // Use monotone Hermite segments: pass through the samples without adding
    // peaks, dipping below zero or drawing across gaps in the counter history.
    function paths(points, field, end) {
        const x = p => 120 - (end - p.time) * 120 / windowSize;
        const y = p => 30 - 28 * p[field];
        const slope = (a, b) => (y(b) - y(a)) / (x(b) - x(a));
        const joins = (a, b) => a && b && a.time === b.time - b.dt;
        const tangent = i => {
            const a = points[i - 1], b = points[i], c = points[i + 1];
            if (!joins(a, b) || !joins(b, c)) return 0;
            const u = slope(a, b), v = slope(b, c);
            return u * v > 0 ? 2 * u * v / (u + v) : 0;
        };
        let line = '', area = '', run = '', start;
        points.forEach((p, i) => {
            const prev = points[i - 1], to = x(p) + ' ' + y(p).toFixed(2);
            if (!joins(prev, p)) {
                // The first rate is the mean over the interval ending at p.
                // Include its start without inventing earlier history.
                start = Math.max(0, x(p) - p.dt * 120 / windowSize);
                run = start === x(p) ? 'M' + to : 'M' + start + ' ' + y(p).toFixed(2) + 'L' + to;
            } else if (prev[field] === p[field]) {
                run += 'L' + to;
            } else {
                const h = (x(p) - x(prev)) / 3;
                run += 'C' + (x(prev) + h).toFixed(2) + ' ' + (y(prev) + tangent(i - 1) * h).toFixed(2)
                    + ' ' + (x(p) - h).toFixed(2) + ' ' + (y(p) - tangent(i) * h).toFixed(2) + ' ' + to;
            }
            if (!joins(p, points[i + 1])) {
                line += run;
                if (start !== x(p)) area += run + 'V30H' + start + 'Z';
            }
        });
        return { line, area };
    }

    // The two directions share a scale and fixed time slots. During a
    // refresh only the height of matching slots changes; neither the plot
    // nor the numbers move sideways. Breaks and resets repaint immediately.
    function draw(points, time) {
        for (const { direction, line, area } of cards) {
            const d = paths(points, direction, time);
            if (line.getAttribute('d') !== d.line) line.setAttribute('d', d.line);
            if (area.getAttribute('d') !== d.area) area.setAttribute('d', d.area);
        }
    }
    let previous, frame;
    function paint(series, devices) {
        cancelAnimationFrame(frame);
        frame = 0;
        const last = series[series.length - 1];
        if (!last) {
            previous = null;
            for (const { line, area } of cards) {
                line.removeAttribute('d');
                area.removeAttribute('d');
            }
            return;
        }
        const peak = Math.max(1, ...series.map(row => Math.max(row.tx, row.rx)));
        const points = series.map(({ time, dt, tx, rx }) => ({ time, dt, tx: tx / peak, rx: rx / peak }));
        const before = previous;
        const delta = last.time - (before?.time || 0);
        const steady = before && before.devices === devices && delta > 0 && delta <= maxAge &&
            series.some(p => p.time === before.time && p.tx === before.tx && p.rx === before.rx) &&
            before.points.length === points.length && points.every((p, i) =>
                p.time - before.points[i].time === delta && p.dt === before.points[i].dt);
        previous = { ...last, devices, points };
        // An idle link advances its timestamps with no change in geometry.
        if (!steady || reduced.matches || document.hidden ||
            points.every((p, i) => p.tx === before.points[i].tx && p.rx === before.points[i].rx))
            return draw(points, last.time);
        const start = performance.now();
        function update(now) {
            frame = 0;
            const progress = Math.min(1, Math.max(0, (now - start) / 440));
            if (progress === 1 || reduced.matches || document.hidden || !panel.isConnected) return draw(points, last.time);
            const t = progress * progress * (3 - 2 * progress);
            draw(points.map((p, i) => ({
                time: p.time, dt: p.dt,
                tx: before.points[i].tx * (1 - t) + p.tx * t,
                rx: before.points[i].rx * (1 - t) + p.rx * t
            })), last.time);
            frame = requestAnimationFrame(update);
        }
        frame = requestAnimationFrame(update);
    }

    function display(series, devices) {
        clearTimeout(expiry);
        const last = series[series.length - 1];
        const remaining = last ? lifetime(last.time, devices) : 0;
        paint(remaining > 0 ? series : [], devices);
        for (const { direction, digits, unit } of cards) {
            let n = remaining > 0 ? last[direction] : 0, index = 0;
            while (n >= 1024 && index < units.length - 1) { n /= 1024; index++; }
            const label = remaining > 0 ? number.format(n) : '—';
            const suffix = remaining > 0 ? units[index] : '';
            if (digits.textContent !== label) digits.textContent = label;
            if (unit.textContent !== suffix) unit.textContent = suffix;
        }
        if (remaining > 0) expiry = setTimeout(() => display([]), remaining * 1000);
    }

    async function start() {
        const [network, rpc] = await Promise.all([L.require('network'), L.require('rpc')]);
        const read = rpc.declare({
            object: 'luci', method: 'getRealtimeStats', params: ['mode', 'device']
        });
        let busy = false, visible = true, generation = 0, visibility;
        const active = () => visible && !document.hidden && !panel.hidden && panel.isConnected &&
            L.Poll.active() && panel.getClientRects().length;
        const suspend = () => {
            generation++;
            if (frame && previous) {
                cancelAnimationFrame(frame);
                draw(previous.points, previous.time);
                frame = 0;
            }
        };
        const tabChanged = () => document.hidden ? suspend() : pollWAN();
        function disable() {
            clearTimeout(expiry);
            paint([]);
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
                        display([]);
                        return;
                    }
                    names.add(name);
                }
                const devices = [...names].sort();
                const results = await Promise.all(devices.map(name =>
                    read('interface', name).catch(() => null)));
                if (current !== generation || !active()) return;
                // LuCI returns a numeric ubus status for unsupported or denied methods.
                if (results.some(result => [3, 6, 8].includes(result))) return disable();
                panel.title = ['WAN', ...devices].join(' · ');
                display(combine(results), devices.join('\n'));
            } catch (_) {
                if (current === generation) display([]);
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
