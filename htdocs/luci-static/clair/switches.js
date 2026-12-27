/* SPDX-License-Identifier: Apache-2.0
 * Tap, label activation, keyboard, accessibility and form submission are
 * native. Only a deliberate horizontal gesture asks the input to click.
 */
(() => {
    'use strict';

    const selector = ':is(.cl-app, #maincontent, #modal_overlay) input[type="checkbox"]';
    const locked = ':disabled,[readonly],[aria-disabled="true"],[aria-readonly="true"]';
    const forced = matchMedia('(forced-colors: active)');
    const capture = { capture: true, passive: true };
    let gesture, consumed;

    function controlFor(target) {
        // A multiselect owns each option. Its checkbox is only an indicator.
        if (!(target instanceof Element) || target.closest('.cbi-dropdown li > form')) return null;
        if (target.matches(selector)) return target;
        if (target.matches('.cbi-checkbox label:empty') && target.control?.matches(selector))
            return target.control;
        return null;
    }

    function clear(cancelClick) {
        const g = gesture;
        gesture = null;
        if (!g) return;
        g.input.removeAttribute('data-cl-sliding');
        g.input.style.removeProperty('--cl-sw-drag');
        if (g.input.hasPointerCapture?.(g.id)) g.input.releasePointerCapture(g.id);
        if (cancelClick) {
            // Suppress the compatibility click following this pointerup only.
            // A subsequent press, keyboard click or script click remains native.
            consumed = { input: g.input, at: performance.now() };
        }
    }

    document.addEventListener('pointerdown', e => {
        consumed = null;
        if (gesture) {
            clear(true);
            return;
        }
        if (forced.matches || !e.isPrimary || e.button !== 0 || e.defaultPrevented) return;
        const input = controlFor(e.target);
        if (!input || input.matches(locked)) return;
        const width = input.getBoundingClientRect().width;
        if (!width) return;
        gesture = {
            input, id: e.pointerId, x: e.clientX, y: e.clientY,
            rtl: getComputedStyle(input).direction === 'rtl', width,
            start: input.indeterminate ? .5 : Number(input.checked),
            limit: e.pointerType === 'touch' ? 7 : 4
        };
    }, capture);

    function track(e) {
        const g = gesture;
        if (!g || g.id !== e.pointerId) return;
        if (!g.input.isConnected || g.input.matches(locked)) return clear(true);
        const dx = (e.clientX - g.x) * (g.rtl ? -1 : 1);
        const dy = Math.abs(e.clientY - g.y);
        if (!g.sliding) {
            if (Math.max(Math.abs(dx), dy) < g.limit) return;
            // Give a diagonal or vertical pan to the scroll container.
            if (Math.abs(dx) <= dy * 1.15) return clear(true);
            g.sliding = true;
            if (g.input.setPointerCapture) {
                try { g.input.setPointerCapture(g.id); } catch (_) { /* pointer already ended */ }
            }
            g.input.setAttribute('data-cl-sliding', '');
        }
        // The thumb has roughly 36% of the track width to travel in each size.
        g.value = Math.min(1, Math.max(0, g.start + dx / (g.width * .36)));
        g.input.style.setProperty('--cl-sw-drag', String(g.value));
    }
    document.addEventListener('pointermove', track, capture);
    document.addEventListener('pointerup', e => {
        track(e);
        const g = gesture;
        if (!g || g.id !== e.pointerId) return;
        clear(!!g.sliding);
        if (!g.sliding) return;
        const input = g.input;
        const desired = g.value >= .5;
        if (input.indeterminate) {
            // A mixed control may carry either checked value. Let the native
            // activation clear the mixed state and emit its normal events.
            const before = input.checked;
            input.checked = !desired;
            input.click();
            if (input.indeterminate) input.checked = before;
        } else if (desired !== input.checked) input.click();
    }, capture);
    for (const type of ['pointercancel', 'lostpointercapture']) {
        document.addEventListener(type, e => {
            if (gesture?.id === e.pointerId) clear(true);
        }, capture);
    }
    window.addEventListener('blur', () => clear(true));
    document.addEventListener('click', e => {
        const input = controlFor(e.target);
        if (!input) return;
        if (input.matches(locked) ||
            (e.detail > 0 && consumed?.input === input && performance.now() - consumed.at < 700)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            consumed = null;
        }
    }, true);
})();
