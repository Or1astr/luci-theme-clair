/* SPDX-License-Identifier: Apache-2.0
 * Presentation only. The native LuCI view still owns all status text,
 * form state, edit actions, permission checks and polling. */
(() => {
    'use strict';
    const listSelector = '#view #cbi-network-interface';
    const mapSelector = '#modal_overlay .cbi-map[id="cbi-network"]';
    const statusSelector = '[data-name="_ifacestat_modal"]';
    const rowSelector = '.cbi-section-table-row[data-sid]';
    const labels = {
        protocol: ['Protocol', '协议'], carrier: ['Carrier', '链路'],
        device: ['Device', '设备'], uptime: ['Uptime', '运行时间'],
        mac: ['MAC'], rx: ['RX', '接收'], tx: ['TX', '发送'],
        address: ['IPv4', 'IPv6', 'IPv6-PD']
    };
    const title = str => typeof window._ === 'function' ? window._(str) : str;
    const key = str => str.trim().replace(/[：:]$/, '').trim();
    const watch = new WeakMap();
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

    // LuCI replaces the children of the status container on every poll.
    // Tag only recognized fields. Errors, pending changes, plugin fields and
    // unfamiliar translations stay in the visible part of the row.
    function classify(source, inDialog) {
        let firstAddress = true;
        let extra = false;
        for (const entry of source.querySelectorAll(':scope > span.nowrap')) {
            const label = entry.querySelector(':scope > strong');
            if (!label) continue;
            const text = key(label.textContent);
            let field = entry.dataset.clNetField;
            if (!field) field = Object.keys(labels).find(name =>
                labels[name].includes(text) || title(labels[name][0]) === text);
            if (!field) continue;
            if (field === 'address') {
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

    function observe(node, fn, options) {
        if (watch.has(node)) return;
        const observer = new MutationObserver(fn);
        observer.observe(node, options);
        watch.set(node, observer);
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
        const label = /^zh/i.test(document.documentElement.lang) ? '详情与操作' : title('Details');
        const button = disclosure(actions, row.dataset.sid + ' · ' + label, [info, controls]);
        if (button.nextElementSibling !== controls) actions.append(controls);
        row.classList.add('cl-net-row');
        classify(info, false);
        observe(info, () => classify(info, false), {childList: true});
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
        }, {childList: true, subtree: true});
    }

    function statusSummary(row) {
        const badge = row.querySelector('.ifacebadge.large');
        if (!badge) return;
        const update = () => {
            const values = badge.querySelector(':scope > span');
            const extra = values && classify(values, true);
            const name = row.querySelector('.cbi-value-title')?.textContent.trim() || title('Status');
            const details = /^zh/i.test(document.documentElement.lang) ? '详情' : title('Details');
            const toggle = disclosure(row, name + ' · ' + details, [badge]);
            toggle.hidden = !extra;
            row.classList.add('cl-net-status');
        };
        update();
        observe(badge, update, {childList: true});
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
            if (!supported) return;
            for (const row of rows) {
                const name = row.querySelector('[data-name="name"] > .ifacebadge > span:last-child')?.textContent.trim();
                if (!name) continue;
                for (const control of row.querySelectorAll('.cbi-section-actions button:not([aria-label],[aria-labelledby])'))
                    control.setAttribute('aria-label', control.textContent.trim() + ' · ' + name);
            }
        };
        update();
        observe(section, update, {childList:true, subtree:true});
    }

    // The untranslated template strings in 25.12 interpolate <code> nodes.
    // Translate only the two known paragraphs. Unknown plugin help, links,
    // widget event bindings and other languages remain untouched.
    function prepareTags() {
        if (!/^zh(?:$|[-_](?:cn|hans)\b)/i.test(document.documentElement.lang)) return;
        for (const kind of ['tag', 'match']) {
            const section = document.querySelector('#view #cbi-dhcp-dnsmasq #cbi-dhcp-' + kind);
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
            summary.textContent = matches ? '如何匹配标签' : '匹配语法与示例';
            const copy = document.createElement('div');
            copy.className = 'cbi-section-descr';
            const code = text => {
                const node = document.createElement('code');
                node.textContent = text;
                return node;
            };
            const add = section.querySelector('.cbi-button-add')?.textContent.trim();
            if (matches) {
                copy.append('标签由字母和数字组成，用于标记客户端或本次请求。规则引用标签时才会生效。在标签前加 ',
                    code('!'), ' 可匹配没有该标签的客户端。', document.createElement('br'), '选项格式为 ', syntax, '。');
                body.replaceChildren('为带有指定标签的客户端下发 DHCP 选项。选项组合无效可能导致 dnsmasq 无提示退出。');
            } else {
                copy.append('使用 ', code('match'), ' 规则匹配选项，格式为 ', syntax, '。命名选项使用 ',
                    code('option:'), ' 或 ', code('option6:'), ' 前缀，可用 ', code('*'), ' 作为通配符。',
                    document.createElement('br'), '例如，', code('option:client-arch,6'),
                    ' 匹配客户端选项 93 的架构列表中含 6 的请求，可为其设置 ', code('efi-ia32'), ' 标签。');
                body.replaceChildren('根据客户端发送的 DHCP 选项及其可选值，设置由字母和数字组成的标签。');
            }
            if (add) copy.append('点按「' + add + '」新建' + (matches ? '标签' : '规则') + '。');
            help.append(summary, copy);
            body.classList.add('cl-tag-description');
            body.append(help);
        }
    }

    function init() {
        const list = document.querySelector(listSelector);
        if (list) prepareList(list);
        const devices = document.querySelector('#view #cbi-network-device');
        if (devices) prepareDevices(devices);
        if (document.querySelector('#view #cbi-dhcp-dnsmasq')) prepareTags();
        const sheet = document.querySelector(mapSelector);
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
                    [...m.addedNodes].some(n => n.nodeType === 1 &&
                        (n.matches('#cbi-network-interface, #cbi-network-device, #cbi-dhcp-dnsmasq, .cbi-map[id="cbi-network"]') ||
                         n.querySelector('#cbi-network-interface, #cbi-network-device, #cbi-dhcp-dnsmasq, .cbi-map[id="cbi-network"]')))))
                    init();
            }, {childList: true, subtree: true});
        }
        init();
    }
    document.addEventListener('luci-loaded', mount);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
    else mount();
})();
