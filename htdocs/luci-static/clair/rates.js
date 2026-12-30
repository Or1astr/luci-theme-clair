/* SPDX-License-Identifier: Apache-2.0
 * One WAN sampler per visible LuCI tab. Only the overview resolves links
 * and renders the chart. Other pages can continue a recent measurement.
 */
(() => {
    'use strict';
    const route = window.L?.env?.dispatchpath;
    if (route?.[0] !== 'admin' || !L.Poll || !L.require) return;
    const overview = route.join('/') === 'admin/status/overview';
    const view = document.querySelector('#maincontent > #view');
    if (overview && (!view || document.querySelector('.cl-rates'))) return;

    // Monotonic timestamps relative to the same epoch survive navigation.
    const now = () => performance.timeOrigin ? performance.timeOrigin + performance.now() : Date.now();
    const interval = overview ? 1 : 2, windowSize = 60000, maxAge = 8000;
    const series = [];
    const chart = overview ? createChart() : null;
    let previous, expiry;

    function createChart() {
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
        toggle.append(element('span', null, _('WAN traffic', 'Clair')), source);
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

        // Keep the segment crossing the viewport edge intact. Its start can
        // be outside the SVG; the preceding sample sets its incoming slope.
        function firstSegment(points) {
            const edge = points[points.length - 1]?.time - windowSize;
            let i = 0;
            while (points[i + 1]?.time <= edge) i++;
            return i;
        }

        // Use monotone Hermite segments: pass through the samples without adding
        // peaks, dipping below zero or drawing across gaps in the counter history.
        function linePath(points, field, first, peak, progress) {
            const end = points[points.length - 1].time;
            const x = p => 120 - (end - p.time) * 120 / windowSize;
            const y = p => 30 - 28 * (p[field] / peak);
            const slope = (a, b) => (y(b) - y(a)) / (x(b) - x(a));
            const joins = (a, b) => a && b && a.time === b.time - b.dt;
            const tangent = i => {
                const a = points[i - 1], b = points[i], c = points[i + 1];
                if (!joins(a, b) || !joins(b, c)) return 0;
                const u = slope(a, b), v = slope(b, c);
                // The old endpoint starts flat as the new segment grows.
                const weight = i === points.length - 2 ? progress : 1;
                return u * v > 0 ? weight * 2 * u * v / (u + v) : 0;
            };
            let line = '';
            points.forEach((p, i) => {
                if (i < first) return;
                const prev = i > first && points[i - 1], to = x(p) + ' ' + y(p).toFixed(2);
                if (!joins(prev, p)) {
                    // The first rate is the mean over the interval ending at p.
                    // Include its start without inventing earlier history.
                    const start = Math.max(0, x(p) - p.dt * 120 / windowSize);
                    line += start >= x(p) ? 'M' + to : 'M' + start + ' ' + y(p).toFixed(2) + 'L' + to;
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

        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        const slideMs = 240, rescaleMs = 120;
        const ease = t => t * t * (3 - 2 * t);
        let frame = null, snapshot;

        function draw(points, peak, progress = 1) {
            const first = firstSegment(points);
            for (const { direction, line } of cards) {
                if (!points.length) { line.removeAttribute('d'); continue; }
                const d = linePath(points, direction, first, peak, progress);
                if (line.getAttribute('d') !== d) line.setAttribute('d', d);
            }
        }

        function settle() {
            if (frame === null) return;
            cancelAnimationFrame(frame);
            frame = null;
            draw(snapshot.points, snapshot.peak);
        }

        function onScreen() {
            const bounds = plot.getBoundingClientRect();
            return bounds.bottom > 0 && bounds.top < innerHeight;
        }

        function updatePlot(last) {
            const before = snapshot;
            const prev = before?.last;
            const peak = Math.max(1, ...series.slice(firstSegment(series)).map(p => Math.max(p.tx, p.rx)));
            snapshot = { points: series.slice(), peak, last };
            if (frame !== null) return settle();
            // First paint, restored history and gaps have no visible step to slide.
            if (!prev || !last || prev.time !== last.time - last.dt || last.dt > 3000 ||
                reduced.matches || document.hidden || body.hidden) return draw(series, peak);
            const oldest = before.points[0];
            if (prev.time - (oldest.time - oldest.dt) >= windowSize &&
                before.points.every(p => p.tx === last.tx && p.rx === last.rx)) return draw(series, peak);
            if (!onScreen()) return draw(series, peak);

            // Only the newest tip grows. Translate the original measured
            // points together, with one vertical scale for both directions.
            const tip = {};
            const track = before.points.concat(tip);
            const ceiling = Math.max(before.peak, peak);
            let start;
            function slide(stamp) {
                start ??= stamp;
                const elapsed = stamp - start;
                if (reduced.matches || document.hidden || !panel.isConnected) return settle();
                if (elapsed >= slideMs) {
                    // A departing maximum must clear the clip before we can
                    // expand the remaining traces without cutting off its top.
                    const u = (elapsed - slideMs) / rescaleMs;
                    if (peak === ceiling || u >= 1) return settle();
                    const t = ease(u);
                    draw(snapshot.points, 1 / ((1 - t) / ceiling + t / peak));
                } else if (elapsed > 0) {
                    const t = ease(elapsed / slideMs);
                    tip.time = prev.time + t * last.dt;
                    tip.dt = tip.time - prev.time;
                    // Interpolate screen heights, not the sampled counters.
                    const a = (1 - t) / before.peak, b = t / ceiling;
                    tip.tx = (a * prev.tx + b * last.tx) / (a + b);
                    tip.rx = (a * prev.rx + b * last.rx) / (a + b);
                    if (tip.dt > 0) draw(track, 1 / (a + b), t);
                }
                frame = requestAnimationFrame(slide);
            }
            frame = requestAnimationFrame(slide);
        }

        // Always commit both readouts immediately, independent of the chart.
        function display() {
            const totals = previous && {
                tx: previous.bytes.reduce((sum, s) => sum + s.tx_bytes, 0),
                rx: previous.bytes.reduce((sum, s) => sum + s.rx_bytes, 0)
            };
            const last = series[series.length - 1];
            updatePlot(last);
            for (const { direction, digits, unit, counter } of cards) {
                const [label, scale] = last ? size(last[direction]) : ['—', ''];
                const suffix = scale && scale + '/s';
                const sum = totals ? portTotal(totals[direction]) : '—';
                if (digits.textContent !== label) digits.textContent = label;
                if (unit.textContent !== suffix) unit.textContent = suffix;
                if (counter.textContent !== sum) counter.textContent = sum;
            }
        }

        // The native port list and WAN panel have independent clocks. Mirror
        // the freshly painted amount for one matching device only, never an
        // aggregate. Leave LuCI's data, labels and tooltips intact.
        function syncPort(fromList) {
            const name = source.textContent;
            const grid = view.querySelector('.cl-port-list');
            // A folded list can miss its own poll. Keep its matching total
            // current, but never take a stale reading from a folded row.
            if (!name || !grid || (fromList && grid.closest('.cl-folded'))) return;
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

        return { panel, toggle, body, source, display, syncPort, settle, onScreen };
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

    // Reject a reset per device, even when another uplink is still growing.
    const valid = n => Number.isSafeInteger(n) && n >= 0;
    const validBytePair = s => s && valid(s.tx_bytes) && valid(s.rx_bytes);

    function reset() {
        previous = null;
        series.length = 0;
    }
    function clear() {
        clearTimeout(expiry);
        reset();
        chart?.display();
    }
    function sample(devices, results, sent) {
        const received = now();
        const time = Math.round((sent + received) / 2);
        const bytes = results.map(r => r && r.present !== false && r.statistics);
        if (received - sent > maxAge || !bytes.every(validBytePair))
            return clear();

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
            // Retain only the crossing segment and its slope neighbour
            // beyond the visible minute, including on warm navigation.
            while (series[2]?.time <= time - windowSize) series.shift();
        }
        previous = { time, key, bytes:bytes.map(({tx_bytes,rx_bytes}) => ({tx_bytes,rx_bytes})) };
        chart?.display();
        clearTimeout(expiry);
        expiry = setTimeout(clear, maxAge);
    }

    // Use LuCI's own tab- and login-scoped store. Save on navigation only,
    // never on every tick. A stale or malformed record cannot start polling.
    const cacheKey = 'clair.wan';
    function recent(session) {
        const data = session?.getLocalData?.(cacheKey);
        const last = data?.previous;
        if (!valid(last?.time) || now() - last.time > maxAge || last.time > now() + 1 ||
            typeof last.key !== 'string' || !Array.isArray(last.bytes) || !last.bytes.every(validBytePair))
            return null;
        const ports = last.key.split('\n');
        if (ports.length !== last.bytes.length || ports.length > 64 ||
            !ports.every(name => /^[^\s/\0]{1,64}$/.test(name)) ||
            !Array.isArray(data.series) || data.series.length > 2 + windowSize / 500 ||
            (data.series.length && data.series[data.series.length - 1]?.time !== last.time) ||
            !data.series.every((p, i, a) => valid(p?.time) && valid(p.dt) && p.dt >= 500 &&
                p.dt <= maxAge && (i < 2 || p.time >= last.time - windowSize) &&
                (!i || p.time - p.dt === a[i-1].time) && Number.isFinite(p.tx) && Number.isFinite(p.rx) &&
                p.tx >= 0 && p.rx >= 0)) return null;
        return { ports, last, series:data.series };
    }

    async function start() {
        const session = await L.require('session').catch(() => null);
        let pending = recent(session);
        if (!overview && !pending) {
            // A page first opened before the overview can be restored from
            // the browser's back/forward cache without running its scripts.
            window.addEventListener('pageshow', function retry(event) {
                if (!event.persisted) return;
                window.removeEventListener('pageshow', retry);
                start().catch(() => {});
            });
            return;
        }
        const rpc = await L.require('rpc');
        const network = overview && await L.require('network');
        const read = rpc.declare({
            object: 'network.device', method: 'status', params: ['name']
        });
        let ports = pending?.ports, busy = false, away = false, generation = 0;
        const active = () => !away && !document.hidden && L.Poll.active() &&
            (!chart || (chart.panel.isConnected && !chart.body.hidden));
        const suspend = () => { generation++; chart?.settle(); };
        const pause = () => {
            suspend();
            // A manual pause ends the interval. LuCI also stops its poller
            // briefly while confirming an apply and reloading the same page.
            if (!document.body.classList.contains('modal-overlay-active')) previous = null;
        };
        const tabChanged = () => document.hidden ? suspend() : pollWAN();
        const portsChanged = () => {
            if (previous && active()) chart.syncPort(true);
        };
        function applied() {
            // A port can change roles on apply. Only a live overview can
            // resolve a fresh assignment without an extra network dump.
            const changes = L.ui?.changes?.changes;
            if (changes?.network?.length || changes?.wireless?.length ||
                (route[1] === 'network' && ['network','interfaces','wireless'].includes(route[2]))) {
                pending = null;
                reset();
                leave();
            }
        }
        function leave() {
            away = true;
            suspend();
            clearTimeout(expiry);
            if (pending) return;
            session?.setLocalData?.(cacheKey, previous ? {previous, series} : null);
        }
        function returnToPage(event) {
            if (!event.persisted) return;
            away = false;
            clear();
            pending = recent(session);
            ports = pending?.ports;
            if (!chart && !pending) return disable();
            pollWAN();
        }
        function disable() {
            away = true;
            chart?.settle();
            clearTimeout(expiry);
            session?.setLocalData?.(cacheKey, null);
            window.removeEventListener('pagehide', leave);
            window.removeEventListener('pageshow', returnToPage);
            view?.removeEventListener('clair-ports', portsChanged);
            document.removeEventListener('uci-applied', applied);
            document.removeEventListener('poll-stop', pause);
            document.removeEventListener('visibilitychange', tabChanged);
            L.Poll.remove(pollWAN);
            chart?.panel.remove();
        }
        async function pollWAN() {
            if (busy || !active()) return;
            // Leave headroom for timer jitter and the previous RPC midpoint.
            // Skip alternate overview ticks off screen, before resolving links.
            const minGap = chart?.onScreen() ? 700 : 1600;
            if (previous && now() - previous.time < minGap) return;
            busy = true;
            const current = generation;
            try {
                const devices = overview ? await wanPorts(network) : ports;
                if (current !== generation || !active()) return;
                if (chart) {
                    const label = devices.join(' · ');
                    if (label !== chart.source.textContent) {
                        chart.source.textContent = label;
                        clear();
                    }
                }
                const cached = pending;
                pending = null;
                if (!devices.length) {
                    if (chart) chart.panel.title = 'WAN';
                    return clear();
                }
                // Confirm the current physical link before painting cached data.
                if (cached && cached.last.key === devices.join('\n') && now() - cached.last.time <= maxAge) {
                    previous = cached.last;
                    series.push(...cached.series);
                    if (chart) {
                        chart.panel.title = ['WAN', ...devices].join(' · ');
                        chart.display();
                        if (devices.length === 1) chart.syncPort(true);
                    }
                    expiry = setTimeout(clear, maxAge - (now() - previous.time));
                }
                const sent = now();
                // Navigating several times in one interval needs no extra reads.
                if (cached && previous && sent - previous.time < minGap) return;
                const results = await Promise.all(devices.map(name => read(name)));
                if (current !== generation || !active()) return;
                if (results.some(result => [3, 6, 8].includes(result))) return disable();
                if (chart) chart.panel.title = ['WAN', ...devices].join(' · ');
                sample(devices, results, sent);
                if (!chart && !previous) return disable();
                if (chart && previous && devices.length === 1) chart.syncPort(false);
            } catch (_) {
                // WebKit can abort the last XHR before pagehide. A transport
                // failure isn't a new counter reading. Keep the last complete
                // batch until its original expiry, without extending it.
                if (current === generation && !previous && !chart) disable();
            } finally {
                busy = false;
            }
        }
        window.addEventListener('pagehide', leave);
        window.addEventListener('pageshow', returnToPage);
        document.addEventListener('uci-applied', applied);
        document.addEventListener('poll-stop', pause);
        document.addEventListener('visibilitychange', tabChanged);
        if (chart) {
            view.addEventListener('clair-ports', portsChanged);
            const { body, toggle } = chart;
            toggle.addEventListener('click', () => {
                body.hidden = !body.hidden;
                toggle.setAttribute('aria-expanded', String(!body.hidden));
                try {
                    if (body.hidden) localStorage.setItem('clair.wan', 'hide');
                    else localStorage.removeItem('clair.wan');
                } catch {}
                if (body.hidden) {
                    suspend();
                    pending = null;
                    clear();
                    session?.setLocalData?.(cacheKey, null);
                } else pollWAN();
            });
        }
        L.Poll.add(pollWAN, interval);
        pollWAN();
    }

    if (!overview) {
        if (L.loaded) start().catch(() => {});
        else document.addEventListener('luci-loaded', () => start().catch(() => {}), {once:true});
        return;
    }
    // The native view primes and refreshes network's shared cache itself.
    // Wait for its first render so our first read does not start a second dump.
    const ready = () => {
        if (!view.querySelector('.cbi-section')) return;
        observer.disconnect();
        view.prepend(chart.panel);
        start().catch(() => chart.panel.remove());
    };
    const observer = new MutationObserver(ready);
    observer.observe(view, { childList: true });
    ready();
})();
