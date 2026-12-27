/* SPDX-License-Identifier: Apache-2.0
 * Presentation only. The native LuCI view still owns all status text,
 * form state, edit actions, permission checks and polling. */
(() => {
    'use strict';
    const listSelector = '#cbi-network-interface';
    const deviceSelector = '#cbi-network-device';
    const dhcpSelector = '#cbi-dhcp-dnsmasq';
    const mapSelector = '.cbi-map[id="cbi-network"]';
    const mounts = [listSelector, deviceSelector, dhcpSelector, mapSelector].join(',');
    const statusSelector = '[data-name="_ifacestat_modal"]';
    const rowSelector = '.cbi-section-table-row[data-sid]';
    const labels = new Map();
    for (const name of ['Protocol','Carrier','Device','Uptime','MAC','RX','TX','IPv4','IPv6','IPv6-PD']) {
        const field = name.startsWith('IP') ? 'address' : name.toLowerCase();
        for (const text of [_(name), name]) if (!labels.has(text)) labels.set(text, field);
    }
    const fieldOf = label => labels.get(label.textContent.trim().replace(/[：:]$/, '').trim());
    const watched = new WeakSet();
    let sequence = 0;

    function id(node) {
        if (!node.id) {
            let fresh;
            do { fresh = 'cl-if-info-' + (++sequence); } while (document.getElementById(fresh));
            node.id = fresh;
        }
        return node.id;
    }

    function disclosure(host, label, controls) {
        let button = host.querySelector(':scope > .cl-net-toggle');
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.className = 'cl-net-toggle';
            button.setAttribute('aria-expanded', 'false');
            host.appendChild(button);
        }
        button.setAttribute('aria-label', label);
        button.title = label;
        button.setAttribute('aria-controls', controls.map(id).join(' '));
        return button;
    }

    // LuCI uses the tunnel resource for both PPPoE and other tunnels.
    // Use the actual L3 device, even for a DHCPv6 client sharing that link.
    function identifyDevice(host, name) {
        const pppoe = /^pppoe-.+$/i.test(name);
        for (const icon of host.querySelectorAll('img')) {
            const src = icon.dataset.pvSrc || icon.getAttribute('src') || '';
            if (pppoe && /\/icons\/(?:tunnel|ethernet)(?:_disabled)?\.svg(?:[?#].*)?$/.test(src))
                icon.dataset.clDevice = 'pppoe';
            else delete icon.dataset.clDevice;
        }
    }

    function deviceName(badge) {
        for (const label of badge.querySelectorAll('.nowrap > strong')) {
            if (fieldOf(label) === 'device' && label.nextSibling?.nodeType === 3)
                return label.nextSibling.data.trim();
        }
        return '';
    }

    function prepareIdentity(box) {
        const body = box.querySelector('.ifacebox-body');
        if (!body) return;
        const update = () => {
            const name = body.querySelector(':scope > small');
            const primary = body.querySelector(':scope > .cbi-tooltip-container');
            if (!name || !primary) return;
            const device = name.textContent.trim();
            name.toggleAttribute('data-cl-repeat', !name.childElementCount && !!device &&
                device === box.querySelector('.ifacebox-head > strong')?.textContent.trim());
            identifyDevice(primary,device);
            // Only the native member tooltip contains the port's name. Keep
            // its live counters and expose the name next to its own symbol.
            for (const port of body.querySelectorAll(':scope > span > .cbi-tooltip-container')) {
                const member = deviceName(port);
                if (member) port.dataset.clMember = member;
                identifyDevice(port,member);
            }
        };
        update();
        observe(body, update);
    }

    // Soft breaks between IPv6 groups preserve the text copied from LuCI.
    function wrapAddress(label) {
        const node = label.nextSibling;
        if (node?.nodeType !== 3 || node.nextSibling || !node.data.includes(':')) return;
        for (const part of [...node.data.matchAll(/:+(?=[a-f\d])/gi)].reverse())
            node.splitText(part.index + part[0].length).before(document.createElement('wbr'));
    }

    // LuCI replaces the children of the status container on every poll.
    // Tag only recognized fields. Errors, pending changes, plugin fields and
    // unfamiliar translations stay in the visible part of the row.
    function classify(source, inDialog) {
        let firstAddress = true;
        let extra = false;
        for (const entry of source.querySelectorAll(':scope > span.nowrap')) {
            const label = entry.querySelector(':scope > strong');
            if (!label) continue;
            let field = entry.dataset.clNetField || fieldOf(label);
            if (!field) continue;
            if (field === 'address') {
                wrapAddress(label);
                if (!firstAddress) field = 'additional';
                firstAddress = false;
            }
            entry.dataset.clNetField = field;
            const quiet = ['rx','tx','mac'].includes(field) || (inDialog && field === 'uptime');
            entry.toggleAttribute('data-cl-net-extra', quiet);
            extra ||= quiet;
        }
        source.classList.add('cl-net-values');
        return extra;
    }

    function observe(node, fn, options = {childList:true}) {
        if (watched.has(node)) return;
        new MutationObserver(fn).observe(node, options);
        watched.add(node);
    }

    function decorateRow(row) {
        const info = row.querySelector(':scope > [data-name="_ifacestat"] > div');
        const actions = row.querySelector(':scope > .cbi-section-actions > div');
        const edit = actions?.querySelector(':scope > button.cbi-button-edit');
        const port = row.querySelector(':scope > [data-name="_ifacebox"] .ifacebox');
        if (!info || !edit || !port) return;

        let controls = actions.querySelector(':scope > .cl-net-controls');
        if (!controls) {
            // Don't change the structure of unrelated or vendor-specific views.
            const rest = [...actions.children].filter(node => node !== edit);
            if (!rest.length || !rest.every(node =>
                node.matches('button.reconnect,button.down,button.cbi-button-remove'))) return;
            controls = document.createElement('div');
            controls.className = 'cl-net-controls';
            // Move the actual buttons. LuCI addresses reconnect/down by class,
            // in this order, and updates their disabled state on each poll.
            controls.append(...rest);
        }
        const label = _('Details and actions','Clair');
        const button = disclosure(actions, row.dataset.sid + ' · ' + label, [info, controls]);
        if (button.nextElementSibling !== controls) actions.append(controls);
        row.classList.add('cl-net-row');
        prepareIdentity(port);
        classify(info, false);
        observe(info, () => classify(info, false));
    }

    function prepareList(list) {
        const update = () => {
            for (const row of list.querySelectorAll(rowSelector)) decorateRow(row);
            list.classList.toggle('cl-net-list', !!list.querySelector('.cl-net-row'));
        };
        update();
        // A full form redraw is distinct from a per-interface counter update.
        observe(list, changes => {
            if (changes.some(m => !m.target.closest(rowSelector) ||
                m.target.matches(rowSelector + ',[data-name="_ifacestat"],.cbi-section-actions'))) update();
            // LuCI redraws interface badges on its five-second poll, but
            // leaves the device table in place. Use the same cached snapshot.
            if (changes.some(m => m.target.matches('.ifacebox-body'))) {
                for (const row of document.querySelectorAll('#view ' + deviceSelector + ' table[data-cl-devices] tbody > tr'))
                    updateCarrier(row);
            }
        }, {childList: true, subtree: true});
    }

    function statusSummary(row) {
        const badge = row.querySelector('.ifacebadge.large');
        if (!badge) return;
        const update = () => {
            const values = badge.querySelector(':scope > span');
            identifyDevice(badge,deviceName(badge));
            const extra = values && classify(values, true);
            const name = row.querySelector('.cbi-value-title')?.textContent.trim() || _('Status');
            const details = _('Details','Clair');
            const toggle = disclosure(row, name + ' · ' + details, [badge]);
            toggle.hidden = !extra;
            row.classList.add('cl-net-status');
        };
        update();
        observe(badge, update);
    }

    // Decorate contiguous native rows instead of moving them into wrappers.
    // form.js can still show, hide and replace individual options in place.
    function family(field) {
        if (field === '_ifacestat_modal') return 'status';
        if (/^(_net_device|device|proto|_switch_proto|ifname|type|disabled|auto)$/.test(field)) return 'connection';
        if (/^(ip4table|ip6table)$/.test(field)) return 'route';
        if (/^(ip6|ipv6|delegate|prefix)/.test(field)) return 'ipv6';
        if (/^(ipaddr|ip4|netmask|broadcast|gateway|pointopoint)/.test(field)) return 'ipv4';
        if (/^(dns|peerdns)/.test(field)) return 'dns';
        if (/^(force_link|defaultroute|metric|mtu|ttl|table)/.test(field)) return 'route';
        if (/^(ignore|dynamicdhcp|dhcpv4|dhcpv6|master|ra|ndp)$/.test(field)) return 'server';
        if (/^(start|limit|leasetime|force)$/.test(field)) return 'lease';
        if (/^dhcp_option/.test(field)) return 'options';
        return 'other';
    }

    function groupFields(map) {
        for (const pane of map.querySelectorAll('.cbi-section-node > [data-tab-title]')) {
            let previous, kind;
            for (const item of pane.children) {
                if (!item.matches('.cbi-value') || item.matches('[data-name="_dhcp"]')) continue;
                if (item.hidden || item.classList.contains('hidden') || item.style.display === 'none') continue;
                const type = pane.id.startsWith('container.dhcp.') && item.dataset.name === 'netmask' ?
                    'lease' : family(item.dataset.name || '');
                const first = !previous || type !== kind;
                item.toggleAttribute('data-cl-net-start', first);
                if (previous) previous.toggleAttribute('data-cl-net-end', first);
                previous = item;
                kind = type;
            }
            if (previous) previous.setAttribute('data-cl-net-end', '');
        }
    }

    function prepareSheet(map) {
        const status = map.querySelector(statusSelector);
        if (!status) return;
        map.classList.add('cl-net-map');
        statusSummary(status);
        groupFields(map);
        observe(map, changes => {
            if (!changes.some(m => m.target.matches('.cbi-value, [data-tab-title], .cbi-section-node, .cbi-section'))) return;
            const fresh = map.querySelector(statusSelector);
            if (fresh && !fresh.classList.contains('cl-net-status')) statusSummary(fresh);
            groupFields(map);
        }, {childList: true, subtree: true, attributes: true, attributeFilter: ['style','class','hidden','data-tab-active']});
    }

    // isUp() describes administrative state. getCarrier() also returns false
    // for missing data, so require an explicit carrier bit on a physical port.
    // instantiateDevice() only reads the LuCI model already loaded by the view.
    const deviceBadge = '[data-name="name"] > .ifacebadge';
    const rowName = row => row.querySelector(deviceBadge + ' > span:last-child')?.textContent.trim();
    function updateCarrier(row, name = rowName(row)) {
        const cell = row.querySelector(':scope > [data-name="type"]');
        if (!cell || !name) return;
        let carrier;
        try {
            const device = window.L?.network?.instantiateDevice?.(name);
            const raw = device?.dev;
            if (raw?.type === 1 && !raw.wireless && (!device.config?.type || device.config.type === 'ethernet') &&
                (raw.devtype === 'ethernet' && device.getType() === 'ethernet' ||
                 raw.devtype === 'dsa' && device.getType() === 'switch'))
                carrier = raw.link?.carrier;
        } catch { /* Unknown model or incomplete cache. Keep the native row. */ }
        const status = cell.querySelector(':scope > .cl-device-down');
        if (carrier === false && !status) {
            const text = document.createElement('span');
            text.className = 'cl-device-down';
            text.textContent = ' · ' + _('Not connected');
            cell.append(text);
        } else if (carrier !== false) status?.remove();
    }

    // Only the standard read-only device summary is rearranged. Keep table
    // filters, custom columns and inline editing in their native layout.
    function prepareDevices(section) {
        const update = () => {
            const table = section.querySelector(':scope > table.cbi-section-table');
            if (!table) return;
            const rows = [...table.querySelectorAll('tbody > tr:not(.placeholder)')];
            const supported = rows.length && !table.querySelector(
                'thead :is([data-sortable-row],input,button,select,a),thead tr + tr,.drag-handle,td :is(input,textarea,select)'
            ) && rows.every(row =>
                ['name','type','macaddr','mtu'].every(k => row.querySelector(':scope > td[data-name="' + k + '"]')) &&
                row.querySelector(':scope > td[data-name="name"] > .ifacebadge') &&
                row.cells.length === 4 + Number(!!row.querySelector(':scope > .cbi-section-actions'))
            );
            table.toggleAttribute('data-cl-devices', Boolean(supported));
            section.classList.toggle('cl-device-list', Boolean(supported));
            if (!supported) return;
            for (const row of rows) {
                const name = rowName(row);
                if (!name) continue;
                identifyDevice(row.querySelector(deviceBadge),name);
                updateCarrier(row,name);
                for (const control of row.querySelectorAll('.cbi-section-actions button:not([aria-label],[aria-labelledby])'))
                    control.setAttribute('aria-label', control.textContent.trim() + ' · ' + name);
            }
        };
        update();
        observe(section, update, {childList:true, subtree:true, attributes:true, attributeFilter:['data-tab-active']});
    }

    // The untranslated template strings in 25.12 interpolate <code> nodes.
    // Translate only the two known paragraphs. Unknown plugin help, links,
    // widget event bindings and other languages remain untouched.
    function prepareTags(map) {
        for (const kind of ['tag', 'match']) {
            const section = map.querySelector('#cbi-dhcp-' + kind);
            const body = section?.querySelector(':scope > .cbi-section-descr');
            if (!body || body.querySelector(':not(code,br,em)')) continue;
            const matches = kind === 'tag';
            const source = body.textContent;
            if (matches ? !source.includes('alphanumeric label') || !source.includes('crash silently') :
                !source.includes('Matching option syntax') || !source.includes('option:client-arch,6')) continue;
            const syntax = [...body.querySelectorAll('code')].find(node =>
                node.textContent.includes(matches ? '<opt-name>' : '<option number>'));
            if (!syntax) continue;
            const help = document.createElement('details');
            help.className = 'cl-field-help';
            const summary = document.createElement('summary');
            summary.textContent = matches ? _('How tags match','Clair') : _('Matching syntax and examples','Clair');
            const copy = document.createElement('div');
            copy.className = 'cbi-section-descr';
            const code = text => {
                const node = document.createElement('code');
                node.textContent = text;
                return node;
            };
            // Keep code samples as nodes even when the translator changes
            // their order. Do not parse translation strings as HTML.
            function example(text,...values) {
                for (const part of text.split(/(\{\d+\})/)) {
                    const match=/^\{(\d+)\}$/.exec(part);
                    const value=match && values[+match[1]];
                    copy.append(value ? code(value) : part);
                }
            }
            if (matches) {
                example(_('Tags identify clients or requests using letters and numbers. A rule must reference a tag for it to take effect. Prefix a tag with {0} to match clients without it.','Clair'),'!');
                copy.append(document.createElement('br'));
                example(_('Option syntax: {0}.','Clair'),syntax.textContent);
                body.replaceChildren(_('Send DHCP options to clients with the specified tag. An invalid combination of options may cause dnsmasq to exit silently.','Clair'));
            } else {
                example(_('Use a {0} rule to match an option. Syntax: {1}. Named options use the {2} or {3} prefix. Use {4} as a wildcard.','Clair'),
                    'match',syntax.textContent,'option:','option6:','*');
                copy.append(document.createElement('br'));
                example(_('For example, {0} matches requests whose option 93 architecture list includes 6. You can assign them the {1} tag.','Clair'),
                    'option:client-arch,6','efi-ia32');
                body.replaceChildren(_('Set an alphanumeric tag based on the DHCP option and optional value sent by the client.','Clair'));
            }
            const add=section.querySelector('.cbi-button-add')?.textContent.trim();
            if (add) copy.append(' ',(matches ? _('Select “%s” to create a tag.','Clair') :
                _('Select “%s” to create a rule.','Clair')).replace('%s',()=>add));
            help.append(summary, copy);
            body.classList.add('cl-tag-description');
            body.append(help);
        }
    }

    function init() {
        const view = document.getElementById('view');
        const list = view?.querySelector(listSelector);
        if (list) prepareList(list);
        const devices = view?.querySelector(deviceSelector);
        if (devices) prepareDevices(devices);
        const dhcp = view?.querySelector(dhcpSelector);
        if (dhcp) prepareTags(dhcp);
        const sheet = document.querySelector('#modal_overlay ' + mapSelector);
        if (sheet) prepareSheet(sheet);
    }

    function toggle(trigger, open) {
        const container = trigger.closest('.cl-net-row, .cl-net-status');
        if (!container) return;
        trigger.setAttribute('aria-expanded', String(open));
        container.toggleAttribute('data-cl-net-open', open);
    }

    document.addEventListener('click', event => {
        const trigger = event.target.closest('.cl-net-toggle');
        if (trigger) toggle(trigger, trigger.getAttribute('aria-expanded') !== 'true');
        const link = event.target.closest('.cl-net-map .cbi-tabmenu > li > a');
        if (link) {
            const tabs = link.parentElement.parentElement;
            const map = tabs.closest('.cl-net-map');
            if (!tabs.closest('[data-tab-title]')) map.scrollTop = 0;
            const edge = tabs.getBoundingClientRect(), item = link.getBoundingClientRect();
            if (item.left < edge.left || item.right > edge.right)
                tabs.scrollLeft += (item.left + item.right - edge.left - edge.right) / 2;
        }
    });
    document.addEventListener('keydown', event => {
        if (event.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Escape') {
            const row = event.target.closest('.cl-net-row[data-cl-net-open]');
            if (!row) return;
            const trigger = row.querySelector('.cl-net-toggle');
            toggle(trigger, false);
            trigger.focus();
            event.preventDefault();
            return;
        }
        const tab = event.target.closest('.cl-net-map .cbi-tabmenu > li > a');
        if (!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        const tabs = tab.parentElement.parentElement;
        const links = [...tabs.querySelectorAll(':scope > li > a')].filter(a => a.getClientRects().length);
        if (links.length < 2) return;
        const sign = getComputedStyle(tabs).direction === 'rtl' ? -1 : 1;
        const delta = event.key === 'ArrowRight' ? sign : -sign;
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? links.length - 1 :
            (links.indexOf(tab) + delta + links.length) % links.length;
        event.preventDefault();
        links[index].focus({preventScroll:true});
        links[index].click();
    });
    document.addEventListener('clair-preview-ready', init);
    // The native page and a standalone preview both replace view children.
    // Narrow observation to the two mount points, never the whole document.
    function mount() {
        for (const node of document.querySelectorAll('#view, #modal_overlay')) {
            observe(node, changes => {
                if (changes.some(m => m.target === node || m.target.matches('.modal') ||
                    [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches(mounts) || n.querySelector(mounts)))))
                    init();
            }, {childList: true, subtree: true});
        }
        init();
    }
    document.addEventListener('luci-loaded', mount);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
    else mount();
})();
