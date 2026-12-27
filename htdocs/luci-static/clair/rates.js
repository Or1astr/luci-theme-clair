/* SPDX-License-Identifier: Apache-2.0
 * WAN byte counters from the same LuCI RPC as Status > Realtime Graphs.
 */
(() => {
    'use strict';
    const view = document.querySelector('#maincontent > #view');
    if (!view || window.L?.env?.dispatchpath?.join('/') !== 'admin/status/overview' ||
        !L.Poll || !L.require || document.querySelector('.cl-rates')) return;

    const panel = document.createElement('section');
    panel.className = 'cl-rates';
    panel.setAttribute('aria-label', 'WAN');
    const units = ['B/s', 'KiB/s', 'MiB/s', 'GiB/s'];
    const number = new Intl.NumberFormat(document.documentElement.lang || undefined,
        { maximumSignificantDigits: 3, useGrouping: false });
    const windowSize = 30, maxAge = 8;

    function card(direction, text) {
        const container = document.createElement('div');
        container.className = 'cl-rate';
        container.dataset.direction = direction;
        const label = document.createElement('span');
        label.className = 'cl-rate-label';
        label.textContent = text;
        const value = document.createElement('span');
        value.className = 'cl-rate-value';
        value.dir = 'ltr';
        const digits = document.createElement('b');
        const unit = document.createElement('small');
        digits.textContent = '—';
        value.append(digits, ' ', unit);
        const ns = 'http://www.w3.org/2000/svg';
        const plot = document.createElementNS(ns, 'svg');
        plot.setAttribute('class', 'cl-rate-plot');
        plot.setAttribute('viewBox', '0 0 120 32');
        plot.setAttribute('preserveAspectRatio', 'none');
        plot.setAttribute('aria-hidden', 'true');
        const line = document.createElementNS(ns, 'path');
        line.setAttribute('stroke', 'currentColor');
        line.setAttribute('stroke-width', '1.8');
        line.setAttribute('stroke-linejoin', 'round');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        line.setAttribute('fill', 'none');
        plot.append(line);
        container.append(label, value, plot);
        panel.append(container);
        return { direction, digits, unit, line };
    }

    const cards = [card('tx', _('Upload')), card('rx', _('Download'))];
    view.before(panel);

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
        clock = { devices, time, seen: now, expires: now + (fresh ? maxAge : 0) };
        return clock.expires - now;
    }

    function display(series, devices) {
        clearTimeout(expiry);
        const last = series[series.length - 1];
        const remaining = last ? lifetime(last.time, devices) : 0;
        for (const { direction, digits, unit, line } of cards) {
            if (remaining <= 0) {
                digits.textContent = '—';
                unit.textContent = '';
                line.removeAttribute('d');
                continue;
            }
            let n = last[direction], index = 0;
            while (n >= 1024 && index < units.length - 1) { n /= 1024; index++; }
            digits.textContent = number.format(n);
            unit.textContent = units[index];
            const peak = Math.max(1, ...series.map(row => row[direction]));
            const path = series.map((row, i) => {
                const draw = series[i - 1]?.time === row.time - row.dt;
                const x = 120 - 120 * (last.time - row.time) / windowSize;
                const y = 30 - 28 * row[direction] / peak;
                return (draw ? 'L' : 'M') + x + ' ' + y.toFixed(1);
            });
            line.setAttribute('d', path.join(''));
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
        const suspend = () => { generation++; };
        const tabChanged = () => document.hidden ? suspend() : poll();
        function disable() {
            clearTimeout(expiry);
            visibility?.disconnect();
            document.removeEventListener('poll-stop', suspend);
            document.removeEventListener('visibilitychange', tabChanged);
            L.Poll.remove(poll);
            panel.remove();
        }
        async function poll() {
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
                if (visible) poll();
                else suspend();
            });
            visibility.observe(panel);
        }
        L.Poll.add(poll, 2);
        if (visible) poll();
    }

    // The native view primes and refreshes network's shared cache itself.
    // Wait for its first render so our first read does not start a second dump.
    const ready = () => {
        if (!view.querySelector('.cbi-section')) return;
        observer.disconnect();
        start().catch(() => panel.remove());
    };
    const observer = new MutationObserver(ready);
    observer.observe(view, { childList: true });
    ready();
})();
