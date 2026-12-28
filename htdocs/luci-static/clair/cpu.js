/* SPDX-License-Identifier: Apache-2.0
 * On-demand diagnostics for the CPU reading on the overview. Only the
 * user's existing LuCI read permissions apply. No recurring measurement.
 */
(() => {
    'use strict';
    const view = document.querySelector('#view');
    if (!view || !window.L?.require) return;

    const idleRoot = id => '/sys/devices/system/cpu/cpu' + id + '/cpuidle/';
    const rapl = '/sys/class/powercap/intel-rapl:0/';
    const number = text => /^\d+$/.test(text) && Number.isSafeInteger(+text) ? +text : null;
    const format = (n, precision) => n.toLocaleString(document.documentElement.lang || undefined,
        { minimumFractionDigits: precision, maximumFractionDigits: precision });

    function cpuStat(text) {
        const header = /^cpu\s+([0-9 ]+)/.exec(text);
        if (!header) return null;
        // The first eight fields already include guest time. Treat iowait
        // consistently with the /proc/stat baseline used in the review.
        const ticks = header[1].trim().split(/\s+/).slice(0, 8).map(Number);
        if (ticks.length < 4 || !ticks.every(Number.isSafeInteger)) return null;
        const cpus = Array.from(text.matchAll(/^cpu(\d+)\s/gm), m => m[1]);
        return { cpus, total: ticks.reduce((a,b) => a + b, 0), idle: ticks[3] + (ticks[4] || 0) };
    }

    // Discover optional idle states by name, not by a board-specific index.
    // Bound the batch on large systems. Omit this field for unknown drivers.
    async function deepStates(fs, cpus) {
        if (!cpus.length || cpus.length > 8) return [];
        const lists = await Promise.all(cpus.map(id => fs.list(idleRoot(id)).catch(() => [])));
        const files = lists.map((list,i) => list.filter(n => /^state\d+$/.test(n.name))
            .map(n => idleRoot(cpus[i]) + n.name + '/'));
        if (files.some(l => !l.length) || files.flat().length > 48) return [];
        const deep = await Promise.all(files.map(async paths => {
            const names = await Promise.all(paths.map(p => fs.trimmed(p + 'name')));
            if (names.some(n => !n)) return [];
            return paths.filter((p,i) => /^C(?:[6-9]|1[0-9])$/.test(names[i])).map(p => p + 'time');
        }));
        return deep.every(list => list.length) ? deep.flat() : [];
    }

    async function snapshot(fs, states, range) {
        const start = performance.now();
        const [stat, energy, ...idle] = await Promise.all([
            fs.trimmed('/proc/stat'), range ? fs.trimmed(rapl + 'energy_uj') : '',
            ...states.map(path => fs.trimmed(path))
        ]);
        return { time:(start + performance.now()) / 2, cpu:cpuStat(stat),
            energy:number(energy), idle:idle.map(number) };
    }

    function results(a, b, range) {
        const dt = b.time - a.time;
        if (!a.cpu || !b.cpu || dt < 1000 || dt > 10000 ||
            a.cpu.cpus.join() !== b.cpu.cpus.join()) return [];
        const total = b.cpu.total - a.cpu.total, idle = b.cpu.idle - a.cpu.idle;
        if (total <= 0 || idle < 0 || idle > total) return [];
        const rows = [[_('CPU usage', 'Clair'), format(100 * (total-idle) / total, 1) + '%']];
        if (range && a.energy !== null && b.energy !== null && a.energy <= range && b.energy <= range) {
            const delta = b.energy - a.energy;
            const watts = (delta < 0 ? delta + range : delta) / (1000 * dt);
            rows.push([_('Package power', 'Clair'), format(watts, 2) + ' W']);
        }
        if (a.idle.length && a.idle.every((t,i) => t !== null && b.idle[i] !== null && b.idle[i] >= t)) {
            const us = a.idle.reduce((sum,t,i) => sum + b.idle[i] - t, 0);
            const percent = us / (10 * dt * a.cpu.cpus.length);
            if (percent <= 100) rows.push([_('Deep idle (C6+)', 'Clair'), format(percent, 1) + '%']);
        }
        return rows;
    }

    async function open(trigger) {
        const [ui,fs] = await Promise.all([L.require('ui'), L.require('fs')]);
        if (document.body.classList.contains('modal-overlay-active')) return;
        const output = E('div', {class:'cl-cpu-result', role:'status'});
        const close = E('button', {class:'btn cbi-button', type:'button'}, _('Close'));
        const again = E('button', {class:'btn cbi-button cbi-button-positive important', type:'button'},
            _('Measure again', 'Clair'));
        const summary = E('p', {class:'cl-cpu-summary'});
        const dialog = ui.showModal(_('CPU details', 'Clair'), [
            summary, output, E('div', {class:'button-row'}, [close, again])
        ], 'cl-cpu-dialog');
        const active = () => output.isConnected && dialog.contains(output) && !document.hidden &&
            document.body.classList.contains('modal-overlay-active');

        async function measure() {
            if (again.disabled || !active()) return;
            // Chromium moves focus to the document when disabling the
            // focused retry button. Keep Escape within LuCI's modal.
            if (document.activeElement === again) close.focus({preventScroll:true});
            again.disabled = true;
            summary.textContent = (view.querySelector('button.cl-sensors') || trigger).textContent;
            output.textContent = _('Measuring for 3 seconds…', 'Clair');
            let rows = [];
            try {
                const cpu = cpuStat(await fs.trimmed('/proc/stat'));
                if (!cpu || !active()) return;
                const [states, name, limit] = await Promise.all([deepStates(fs, cpu.cpus),
                    fs.trimmed(rapl + 'name'), fs.trimmed(rapl + 'max_energy_range_uj')]);
                const range = name === 'package-0' ? number(limit) : null;
                if (!active()) return;
                const a = await snapshot(fs, states, range);
                await new Promise(resolve => setTimeout(resolve, 3000));
                if (!active()) return;
                const b = await snapshot(fs, states, range);
                rows = results(a,b,range);
            } catch {
                // Optional sensors may be unavailable on this router.
            } finally {
                again.disabled = false;
                if (output.isConnected) {
                    output.textContent = rows.length ? '' : _('No data available', 'Clair');
                    for (const [label,value] of rows)
                        output.append(E('div', {}, [E('span', {}, label), E('bdi', {}, value)]));
                }
            }
        }
        close.addEventListener('click', () => {
            ui.hideModal();
            // LuCI may have replaced the opening row during the sample.
            requestAnimationFrame(() => {
                if (document.activeElement === document.body)
                    view.querySelector('button.cl-sensors')?.focus({preventScroll:true});
            });
        });
        again.addEventListener('click', measure);
        await measure();
    }
    view.addEventListener('click', event => {
        const trigger = event.target.closest('button.cl-sensors');
        if (trigger) open(trigger).catch(() => {});
    });
})();
