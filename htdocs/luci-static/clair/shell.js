/* SPDX-License-Identifier: Apache-2.0
 * Clair — a LuCI presentation layer. Navigation is built from the permission-
 * filtered LuCI tree. No new RPCs, view overrides or write handlers.
 */
(() => {
    'use strict';

    const root = document.documentElement;
    const body = document.body;
    const one = (q, scope = document) => scope.querySelector(q);
    const all = (q, scope = document) => Array.from(scope.querySelectorAll(q));
    const byId = id => document.getElementById(id);
    const el = (tag, name = '', text = '') => {
        const n = document.createElement(tag);
        if (name) n.className = name;
        if (text) n.textContent = text;
        return n;
    };
    const plain = s => String(s ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
    const nameOf = node => plain(_(node.title));
    const compact = matchMedia('(max-width: 850px)');
    const side = byId('cl-side');
    const workspace = byId('cl-workspace');
    const toggle = byId('cl-toggle');
    const close = byId('cl-close');
    const dim = byId('cl-dim');
    const search = byId('cl-search');
    const nav = byId('cl-nav');
    const title = byId('cl-title');
    const content = byId('maincontent');
    const inputMode = 'input,textarea,select,[contenteditable]:not([contenteditable="false"])';

    if (!side || !workspace) return;

    const toolbar = byId('cl-bar');
    function edge() { toolbar.classList.toggle('cl-scrolled', window.scrollY > 2); }
    window.addEventListener('scroll', edge, { passive: true });
    edge();

    // A drawer becomes modal only in compact layouts. Keep the desktop choice
    // for this tab alone; never change an OpenWrt setting for a UI preference.
    let drawerOpen = false;
    function sidebar(open, moveFocus = false) {
        const mobile = compact.matches;
        drawerOpen = open && mobile;
        if (!mobile) {
            root.dataset.compact = String(!open);
            try { sessionStorage.setItem('clair.compact', open ? '0' : '1'); } catch (_) {}
        }
        const modal = body.classList.contains('modal-overlay-active');
        side.toggleAttribute('inert', !open || modal);
        workspace.toggleAttribute('inert', drawerOpen || modal);
        // A single native sidebar control. Keep it inside the desktop rail
        // and next to the title when the rail is collapsed or overlaid.
        const place = !mobile && open ? one('.cl-side-head') : one('.cl-bar-inner');
        if (toggle.parentElement !== place) {
            if (!mobile && open) place.append(toggle);
            else place.prepend(toggle);
        }
        body.classList.toggle('cl-drawer', drawerOpen);
        dim.hidden = !drawerOpen;
        if (drawerOpen) {
            side.setAttribute('role', 'dialog');
            side.setAttribute('aria-modal', 'true');
        } else {
            side.removeAttribute('role');
            side.removeAttribute('aria-modal');
        }
        toggle.setAttribute('aria-expanded', String(open));
        toggle.title = open ? _('Hide sidebar', 'Clair') : _('Show sidebar', 'Clair');
        toggle.setAttribute('aria-label', toggle.title);
        if (moveFocus) (drawerOpen ? close : toggle).focus({ preventScroll: true });
    }
    function fit() {
        const lostFocus = side.contains(document.activeElement);
        sidebar(!compact.matches && root.dataset.compact !== 'true', lostFocus);
    }
    fit();
    if (compact.addEventListener) compact.addEventListener('change', fit);
    else compact.addListener(fit);
    toggle.addEventListener('click', () => sidebar(toggle.getAttribute('aria-expanded') !== 'true', true));
    close.addEventListener('click', () => sidebar(false, true));
    dim.addEventListener('click', () => sidebar(false, true));
    byId('cl-skip').textContent = _('Skip to content');
    close.setAttribute('aria-label', _('Close'));
    side.setAttribute('aria-label', _('Menu'));
    nav.setAttribute('aria-label', _('Menu'));
    search.placeholder = _('Search');
    search.setAttribute('aria-label', _('Search menu', 'Clair'));
    window.addEventListener('pageshow', e => { if (e.persisted && drawerOpen) sidebar(false); });

    // Do not repeat the router's identity twice on the status view.
    // The brand remains a link to LuCI and the page title retains the host.
    const brand = one('.brand', side);
    const hostname = one('span', brand).textContent;
    brand.title = hostname;
    brand.setAttribute('aria-label', 'LuCI · ' + hostname);
    // Distinct host names should stay visible while switching between routers.
    if (hostname.toLowerCase() === 'openwrt') one('span', brand).textContent = 'LuCI';

    // Navigation symbols share a 24-unit grid. A second tone separates
    // overlapping parts without giving every row its own app icon.
    const glyphs = {
        status: [
            ['arc','M4.45 18.6a9.5 9.5 0 1 1 15.1 0',1.85],
            ['ticks','M5.9 12H5m7-6.15v-.9M7.6 7.6l-.65-.65M19 12h-.9',1.55,.78],
            ['needle','M10.6 14.05 16.5 8c.35-.35.87.03.66.48l-3.62 7.68a1.95 1.95 0 1 1-2.94-2.11Z']
        ],
        system: [
            ['body','M10.93 2.04h2.14q.73 0 .94.8l.38 1.73 1.73.72 1.57-.97q.62-.4 1.17.14l1.54 1.53q.51.52.1 1.2l-.94 1.5.74 1.77 1.72.38q.78.18.78.96v2.12q0 .8-.78.95l-1.72.36-.74 1.78.94 1.53q.41.66-.1 1.18l-1.54 1.54q-.55.54-1.17.13l-1.57-.96-1.73.73-.38 1.74q-.21.8-.94.8h-2.14q-.73 0-.94-.8l-.38-1.74-1.73-.73-1.57.96q-.62.41-1.17-.13L3.6 19.42q-.51-.52-.1-1.18l.94-1.53-.74-1.78-1.72-.36q-.78-.15-.78-.95V11.5q0-.78.78-.96l1.72-.38.74-1.77-.94-1.5q-.41-.68.1-1.2l1.54-1.53q.55-.54 1.17-.14l1.57.97 1.73-.72.38-1.73q.21-.8.94-.8Z',1.85,1,'translate(1.44 .95) scale(.88)'],
            ['hub','M15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z',1.7]
        ],
        services: [
            ['top','M2.5 7.7 11 3.4q1-.5 2 0l8.5 4.3q1 .55 0 1.1L13 13.1q-1 .5-2 0L2.5 8.8q-1-.55 0-1.1Z',1.65],
            ['fold','M2.3 12.6 11 17q1 .5 2 0l8.7-4.4',1.75,.85],
            ['base','M2.3 16.7 11 21q1 .5 2 0l8.7-4.3',1.75,.62]
        ],
        network: [
            ['grid','M2.75 12h18.5M12 2.6C6.65 7 6.65 17 12 21.4 17.35 17 17.35 7 12 2.6Z',1.55,.92],
            ['edge','M21.45 12a9.45 9.45 0 1 1-18.9 0 9.45 9.45 0 1 1 18.9 0Z',1.72]
        ],
        statistics: [
            ['short','M5.25 19.6v-5.1',3.75,.62],
            ['medium','M12 19.6V9.9',3.75,.8],
            ['tall','M18.75 19.6V4.4',3.75]
        ],
        vpn: [
            ['hoop','M7 10V7.35a5 5 0 1 1 10 0V10',1.75],
            ['lock','M7 10h10q2.5 0 2.5 2.5V19q0 2.5-2.5 2.5H7q-2.5 0-2.5-2.5v-6.5Q4.5 10 7 10Z',1.75],
            ['key','M12 14.4V17',2.2]
        ],
        storage: [
            ['tray','M2.55 15.5 5.1 6.3Q5.5 5 7.2 5h9.6q1.7 0 2.1 1.3l2.55 9.2',1.7],
            ['front','M5.65 13h12.7a3.2 3.2 0 1 1 0 6.4H5.65a3.2 3.2 0 1 1 0-6.4Z',1.7],
            ['slot','M15 16.2h2.7',1.65]
        ],
        docker: [
            ['frame','M12 2.2 21 7v10l-9 4.8L3 17V7Z',1.7],
            ['fold','M3.4 7.3 12 12l8.6-4.7M12 12v9.3',1.65,.78]
        ],
        other: [
            ['outline','M2.45 7q0-2.5 2.5-2.5h4.3L12 7h7q2.5 0 2.5 2.5v8q0 2.5-2.5 2.5H4.95q-2.5 0-2.5-2.5Z',1.65],
            ['fold','M2.8 10.7h18.4',1.6,.76]
        ],
        logout: [
            ['door','M11 3.2H6.25q-3 0-3 3v11.6q0 3 3 3H11',1.75],
            ['arrow','M9.7 12h11.5m-4.45-4.5 4.5 4.5-4.5 4.5',1.8]
        ]
    };
    function icon(key) {
        const type = Object.hasOwnProperty.call(glyphs, key) ? key : 'other';
        const box = el('span', 'cl-glyph cl-' + type);
        const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        for (const [name,d,weight=0,opacity=1,transform] of glyphs[type]) {
            const path = document.createElementNS(svg.namespaceURI, 'path');
            path.setAttribute('class','cl-symbol-' + name);
            path.setAttribute('d',d);
            path.setAttribute('fill',weight ? 'none' : 'currentColor');
            path.setAttribute('fill-rule','evenodd');
            path.setAttribute('stroke',weight ? 'currentColor' : 'none');
            if (weight) path.setAttribute('stroke-width',weight);
            if (opacity<1) path.setAttribute('opacity',opacity);
            if (transform) path.setAttribute('transform',transform);
            svg.append(path);
        }
        box.append(svg);
        return box;
    }

    function anchor(path, label, current = false) {
        const a = el('a', '', label);
        a.href = L.url(...path);
        if (current) a.setAttribute('aria-current', 'page');
        return a;
    }
    const li = item => {
        const row = el('li');
        row.append(item);
        return row;
    };

    // LuCI filters and sorts the menu, but resolves aliases to the target's
    // children. A link under the alias must use its own registered subtree.
    // E.g. firewall points to zones yet has other pages alongside zones.
    function registeredChildren(menu,node) {
        return menu.getChildren(node).map(child => {
            const declared=node.children?.[child.name];
            return declared && declared.children!==child.children ?
                {...child,children:declared.children} : child;
        });
    }
    const hasView = node => ['view','template','cbi','form'].includes(node?.action?.type);

    // Menu search never turns an arbitrary action such as logout into the
    // default Enter target. Result links are the same URLs as the normal menu.
    const index = [];
    function indexPage(node, path, trail, menu) {
        if (!node || path.length > 8 || node.name === 'logout' || node.action?.type === 'function' ||
            node.action?.post || node.post) return;
        const label = nameOf(node);
        const next = trail.concat(label);
        index.push({ path, label, trail, text: [...next, node.title, ...path.slice(1)].join(' ').toLowerCase() });
        for (const child of registeredChildren(menu,node)) {
            if (child !== node) indexPage(child, path.concat(child.name), next, menu);
        }
    }

    function renderTabs(tree, route, menu) {
        const container = byId('tabmenu');
        let node = tree;
        for (let i = 0; i < route.length; i++) {
            node = node?.children?.[route[i]];
            if (!node) break;
            if (i < 2) continue;
            const children = menu.getChildren(node);
            if (!children.length) continue;
            const list = el('ul', 'tabs');
            const path = route.slice(0, i + 1);
            const selected = route[i + 1];
            const own = hasView(node);
            if (own && node.title) {
                if (children.length === 1) list.classList.add('cl-pair');
                const self = li(anchor(path, nameOf(node), !selected));
                if (!selected) self.classList.add('active');
                list.append(self);
            }
            for (const child of children) {
                const active = selected === child.name;
                const row = li(anchor(path.concat(child.name), nameOf(child), active));
                row.className = 'tabmenu-item-' + child.name + (active ? ' active' : '');
                list.append(row);
            }
            container.append(list);
            container.style.display = '';
            // If a long single strip overflows, let touch and keyboard users
            // jump straight to a registered tab, including offscreen siblings.
            let chooser;
            const links=all(':scope > li > a',list);
            const fitTabs=()=>{
                if (links.length<3 || !container.clientWidth) return;
                const needed=list.scrollWidth>container.clientWidth+1 &&
                    container.querySelectorAll(':scope > ul').length===1;
                if (needed && !chooser) {
                    chooser=el('select','cl-tab-picker');
                    chooser.setAttribute('aria-label',_('Menu'));
                    for (const [i,link] of links.entries())
                        chooser.add(new Option(link.textContent,String(i),false,link.hasAttribute('aria-current')));
                    chooser.addEventListener('change',()=>links[chooser.selectedIndex]?.click());
                    list.after(chooser);
                } else if (!needed && chooser) {
                    chooser.remove();
                    chooser=null;
                }
            };
            // The selected page can be outside the strip after rotation,
            // or when an extension adds another tab. Scroll only the strip.
            const revealCurrent = () => {
                fitTabs();
                const active = list.querySelector('li.active');
                if (!active || !list.clientWidth || list.scrollWidth<=list.clientWidth) return;
                const box=list.getBoundingClientRect(), item=active.getBoundingClientRect();
                if(item.left<box.left+2 || item.right>box.right-2)
                    list.scrollLeft+=item.left-box.left-(box.width-item.width)/2;
            };
            if (typeof ResizeObserver==='function') {
                const sizes=new ResizeObserver(revealCurrent);
                sizes.observe(list);
                sizes.observe(container);
            }
            else requestAnimationFrame(revealCurrent);
        }
    }

    const groups = [];
    function disclose(button, expanded) {
        button.setAttribute('aria-expanded', String(expanded));
        byId(button.getAttribute('aria-controls')).hidden = !expanded;
    }
    function buildMenu(tree, menu) {
        const modes = menu.getChildren(tree);
        const route = L.env.dispatchpath?.length ? L.env.dispatchpath : L.env.requestpath;
        const activeMode = modes.find(m => m.name === route[0]) || modes[0];
        if (!activeMode) return;
        const rootPath = [activeMode.name];
        const top = byId('topmenu');
        if (modes.length > 1) {
            const switcher = byId('modemenu');
            for (const mode of modes) switcher.append(li(anchor([mode.name], nameOf(mode), mode === activeMode)));
            switcher.hidden = false;
        }
        for (const group of registeredChildren(menu,activeMode)) {
            const path = rootPath.concat(group.name);
            const current = group.name === route[1];
            const label = nameOf(group);
            const items = registeredChildren(menu,group);
            if (!items.length) {
                const link = anchor(path, label, current);
                link.prepend(icon(group.name));
                if (group.name === 'logout') byId('cl-exit').append(link);
                else { top.append(li(link)); indexPage(group, path, [], menu); }
                continue;
            }
            const button = el('button', 'cl-group');
            button.type = 'button';
            button.append(icon(group.name), el('span', '', label));
            const container = li(button);
            const sub = el('ul', 'cl-sub');
            sub.id = 'cl-group-' + groups.length;
            button.setAttribute('aria-controls', sub.id);
            if (current) container.classList.add('cl-current');
            // A plugin can register its own landing view and later gain
            // child pages. Keep that original route reachable as well.
            const landing = activeMode.children[group.name];
            if (hasView(landing) && !landing.action.post && !landing.post) {
                sub.append(li(anchor(path, _('Overview'), current && !route[2])));
                indexPage({...group,children:{}}, path, [], menu);
            }
            for (const item of items) {
                const active = current && item.name === route[2];
                const itemPath = path.concat(item.name);
                if (active) title.textContent = nameOf(item);
                sub.append(li(anchor(itemPath, nameOf(item), active)));
                indexPage(item, itemPath, [label], menu);
            }
            groups.push(button);
            container.append(sub);
            top.append(container);
            disclose(button, current);
            button.addEventListener('click', () => {
                const open = sub.hidden;
                for (const b of groups) disclose(b, b === button && open);
                const r = button.getBoundingClientRect(), frame = nav.getBoundingClientRect();
                if (r.top < frame.top || r.bottom > frame.bottom - 40) nav.scrollTop += r.top - frame.top;
            });
        }
        renderTabs(tree, route, menu);
        if (index.length > 5) search.parentElement.hidden = false;
        const selected = one('[aria-current="page"]', top);
        if (selected) {
            const r = selected.getBoundingClientRect(), frame = nav.getBoundingClientRect();
            if (r.bottom > frame.bottom || r.top < frame.top) nav.scrollTop += r.top - frame.top - frame.height / 3;
        }
        body.classList.add('cl-menu-ready');
        prepareContent();
    }

    const results = byId('cl-results');
    const top = byId('topmenu');
    const empty = byId('cl-empty');
    // Only soften an edge where more content actually exists. Never move
    // the page or menu to accommodate a change in the list's height.
    function menuEdges() {
        const offset=nav.scrollTop, height=nav.clientHeight;
        nav.toggleAttribute('data-cl-above',height>88 && offset>1);
        nav.toggleAttribute('data-cl-below',height>88 && nav.scrollHeight-height-offset>1);
    }
    if (typeof ResizeObserver==='function') {
        const edges=new ResizeObserver(menuEdges);
        for (const target of [nav,top,results]) edges.observe(target);
        nav.addEventListener('scroll',menuEdges,{passive:true});
    }
    let oldScroll = 0;
    function filterMenu() {
        const query = search.value.trim().toLowerCase();
        const tokens = query.split(/\s+/);
        if (!top.hidden && query) oldScroll = nav.scrollTop;
        results.replaceChildren();
        results.hidden = !query;
        top.hidden = !!query;
        empty.hidden = true;
        if (!query) {
            nav.scrollTop = oldScroll;
            return;
        }
        const matches = index.filter(item => tokens.every(t => item.text.includes(t)));
        matches.sort((a,b) => Number(b.label.toLowerCase().startsWith(query)) - Number(a.label.toLowerCase().startsWith(query)));
        for (const { path, label, trail } of matches) {
            const link = anchor(path, label);
            if (trail.length) link.append(el('small', '', trail.join(' › ')));
            results.append(li(link));
        }
        if (!matches.length) {
            empty.textContent = _('No matching menus', 'Clair');
            empty.hidden = false;
        }
        nav.scrollTop = 0;
    }
    search.addEventListener('input', filterMenu);
    search.addEventListener('keydown', e => {
        if (e.isComposing) return;
        const first = one('a', results);
        if (e.key === 'Enter' && first) { e.preventDefault(); first.click(); }
        if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
    });
    results.addEventListener('keydown', e => {
        if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
        e.preventDefault();
        const items = all('a', results);
        const pos = items.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
        (pos < 0 ? search : items[Math.min(pos, items.length - 1)]).focus();
    });
    document.addEventListener('keydown', e => {
        if (e.isComposing || body.classList.contains('modal-overlay-active')) return;
        const shortcut = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
        if (shortcut && !search.parentElement.hidden && (!e.target.closest(inputMode) || e.target === search)) {
            e.preventDefault();
            sidebar(true);
            search.focus();
            search.select();
        } else if (e.key === 'Escape' && side.contains(e.target) && search.value) {
            e.preventDefault();
            search.value = '';
            filterMenu();
            search.focus();
        } else if (e.key === 'Escape' && drawerOpen) {
            e.preventDefault();
            sidebar(false, true);
        } else if (e.key === 'Tab' && drawerOpen) {
            const nodes = all('a[href],button,input', side).filter(n => n.getClientRects().length && !n.disabled);
            const [first, last] = [nodes[0], nodes[nodes.length - 1]];
            if (e.target === (e.shiftKey ? first : last)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        }
    });

    const clickable = '[data-clickable="true"]';
    const pollButton = '#indicators [data-indicator="poll-status"]';
    const disclosure = '.cbi-title h3 > span[data-clickable][data-style]';
    const indicators = byId('indicators');
    const view = byId('view');
    const overview = (L.env.dispatchpath || []).slice(0, 3).join('/') === 'admin/status/overview';
    if (overview) body.classList.add('cl-overview');

    // The browser can restore the scroll offset while LuCI still shows its
    // spinner. Wait until the asynchronous view can hold the saved position.
    function restorePosition() {
        const key = 'clair.reload';
        const page = body.dataset.page || body.dataset.route;
        if (!page || !content || !body.classList.contains('cl-app')) return;
        // LuCI rebuilds each map before it confirms the apply. A transiently
        // shorter map can already have clamped scrollY by the time it succeeds.
        let origin, release, redirectUntil = 0;
        function forget() {
            clearTimeout(release);
            if (origin?.height && view?.style.minHeight === origin.height)
                view.style.removeProperty('min-height');
            origin = null;
        }
        document.addEventListener('click', e => {
            const action = e.target.closest('.cbi-page-actions > :is(.cbi-button-apply,.cbi-dropdown.cbi-button-negative), .uci-dialog .button-row > :is(.cbi-dropdown,.cbi-button-reset)');
            if (!action || action.matches('[disabled],[open]') || e.target.closest('.cbi-dropdown > .open')) {
                if (origin && !body.classList.contains('modal-overlay-active')) forget();
                return;
            }
            forget();
            if (!window.scrollY || history.scrollRestoration === 'manual') return;
            origin = { y:Math.round(window.scrollY) };
            if (view && !view.style.minHeight) {
                origin.height = Math.ceil(view.getBoundingClientRect().height) + 'px';
                view.style.minHeight = origin.height;
            }
            // Validation and third-party save actions need not open a modal.
            release = setTimeout(forget, 15000);
        }, true);
        document.addEventListener('poll-stop', () => {
            if (origin && body.classList.contains('modal-overlay-active')) {
                clearTimeout(release);
                if (Math.abs(scrollY - origin.y) > 1) window.scrollTo(0, origin.y);
            }
        });
        document.addEventListener('poll-start', forget);
        function committed() {
            if (!origin && !body.classList.contains('modal-overlay-active')) return;
            redirectUntil = Date.now() + (Number(L.env.apply_display) || 0) * 1000 + 5000;
        }
        document.addEventListener('uci-applied', committed);
        document.addEventListener('uci-reverted', committed);
        const navigation = performance.getEntriesByType?.('navigation')[0];
        const reload = navigation ? navigation.type === 'reload' : performance.navigation?.type === 1;
        // The browser's entry key distinguishes repeated visits to one URL
        // without modifying a plugin's history.state or storing its URL.
        const entryKey = () => window.navigation?.currentEntry?.key;
        const entry = entryKey();
        const traverse = navigation?.type === 'back_forward' && !!entry;
        const positionsKey = 'clair.positions';
        function positions() {
            const list = JSON.parse(sessionStorage.getItem(positionsKey) || '[]');
            return Array.isArray(list) ? list.filter(item => item?.entry) : [];
        }
        let saved;
        try {
            const raw = sessionStorage.getItem(key);
            sessionStorage.removeItem(key);
            if (traverse) saved = positions().find(item => item.entry === entry);
            else if (raw) {
                const last = JSON.parse(raw);
                // LuCI assigns the current URL after confirm. Browsers report
                // a navigation, not a reload. Only consume a confirmed return
                // once, for this exact view, never a normal link or Back.
                if (reload || (last?.applied && last.route === body.dataset.route &&
                    Date.now() - last.at < 15000 && navigation?.type !== 'back_forward'))
                    saved = last;
            }
        } catch (_) { /* Storage can be unavailable in private browsing. */ }

        window.addEventListener('pagehide', event => {
            try {
                const applied = Date.now() < redirectUntil;
                const y = applied && origin ? origin.y : Math.round(window.scrollY);
                const record = { page, y, at:Date.now() };
                if (applied) Object.assign(record, { applied, route:body.dataset.route });
                const keep = y > 0 && (!location.hash || applied) && history.scrollRestoration !== 'manual';
                if ((event.persisted && !applied) || !keep) sessionStorage.removeItem(key);
                else sessionStorage.setItem(key, JSON.stringify(record));
                if (!entry || entry !== entryKey()) return;
                const recent = positions().filter(item => item.entry !== entry);
                if (keep) recent.unshift({ ...record, entry });
                sessionStorage.setItem(positionsKey, JSON.stringify(recent.slice(0, 32)));
            } catch (_) {}
        });
        window.addEventListener('pageshow', e => {
            if (e.persisted) { redirectUntil = 0; forget(); }
        });
        if (location.hash || saved?.page !== page || !Number.isFinite(saved.y) ||
            saved.y <= 0 || !Number.isFinite(saved.at) || Date.now() - saved.at > (traverse ? 3600000 : 60000) ||
            typeof ResizeObserver !== 'function') return;

        const events = ['pointerdown','touchstart','wheel','keydown','hashchange','pagehide'];
        const observer = new ResizeObserver(() => restore());
        const timeout = setTimeout(stop, 10000);
        let settle;
        function stop() {
            observer.disconnect();
            clearTimeout(timeout);
            clearTimeout(settle);
            for (const name of events) window.removeEventListener(name,stop,true);
        }
        function restore(final = false) {
            const max = root.scrollHeight - root.clientHeight;
            if (body.classList.contains('modal-overlay-active') || location.hash ||
                history.scrollRestoration === 'manual' || entry !== entryKey()) return stop();
            clearTimeout(settle);
            if (max <= 0 || view?.querySelector(':scope > .spinning:only-child')) return;
            if (!final && max + 1 < saved.y) {
                // A successful apply can remove an entire row of indicators.
                // Stay near the controls while slower sections finish loading.
                if (saved.applied && Math.abs(window.scrollY - max) > 1) window.scrollTo(0, max);
                settle = setTimeout(() => restore(true), 500);
                return;
            }
            const target = Math.min(saved.y, max);
            if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
            stop();
        }
        for (const name of events) window.addEventListener(name,stop,{capture:true,passive:true});
        // The overview updates its parent's reserved height in a resize
        // callback. Observing that parent here would trigger a second
        // layout on an ancestor in the same frame when the rate strip goes.
        if (overview && view) observer.observe(view);
        else {
            observer.observe(workspace);
            observer.observe(content);
        }
    }
    restorePosition();

    // WebKit clamps the scroll offset if a poll temporarily removes the
    // long lease table. Keep the last rendered space on the parent, so
    // the view itself can still shrink on collapse, rotation or new data.
    if (overview && view && content && typeof ResizeObserver === 'function') {
        // Reserve space for the complete panel, including the rate strip.
        // A heading can disappear or an unsupported rate widget can be
        // removed without changing the dimensions of #view itself.
        const reserve = new ResizeObserver(() => {
            const bottom = view.getBoundingClientRect().bottom - content.getBoundingClientRect().top;
            const padding = parseFloat(getComputedStyle(content).paddingBottom) || 0;
            const height = (bottom + padding) + 'px';
            if (content.style.minHeight !== height) content.style.minHeight = height;
        });
        const watchBlocks=()=>{
            reserve.disconnect();
            for (const child of content.children) {
                if (!child.matches('script,style,link')) reserve.observe(child);
                if (child===view) break;
            }
        };
        watchBlocks();
        new MutationObserver(watchBlocks).observe(content,{childList:true});
    }

    function buttonRole(button, label) {
        button.setAttribute('role', 'button');
        button.tabIndex = 0;
        if (label) {
            button.title = label;
            button.setAttribute('aria-label', label);
        }
    }

    function prepareIndicators() {
        for (const item of all(clickable, indicators)) {
            let label;
            if (item.matches(pollButton)) {
                label = item.dataset.style === 'inactive' ? _('Resume auto refresh', 'Clair') :
                    _('Pause auto refresh', 'Clair');
            }
            buttonRole(item, label);
        }
    }
    new MutationObserver(prepareIndicators).observe(indicators, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['data-style']
    });
    prepareIndicators();

    function prepareSection(item) {
        const heading = item.parentElement.firstChild?.textContent?.trim();
        const expanded = item.dataset.style !== 'active';
        const section = item.closest('.cbi-section');
        buttonRole(item, item.textContent.trim() + ' ' + (heading || ''));
        item.setAttribute('aria-expanded', String(expanded));
        if (!section) return;
        section.classList.toggle('cl-folded', !expanded);
        if (overview) sectionType(section, heading);
    }
    const infoFields = [
        ['Hostname','host'], ['Model','model'], ['Architecture','architecture'],
        ['Target Platform','platform'], ['Firmware Version','firmware'],
        ['Kernel Version','kernel'], ['Local Time','time'], ['Uptime','uptime'], ['Load Average','load']
    ];
    // Some Chinese WebKit formatters run the zone and hour together, e.g.
    // GMT+815:18:42. Only separate an unambiguous displayed UTC offset.
    function clockSpacing(s) {
        return s.replace(/\b((?:GMT|UTC)[+−-](?:[2-9]|1[0-4]))(?=(?:[01]\d|2[0-3]):\d\d:\d\d\b)/g, '$1 ');
    }
    // LuCI writes the formatted time to an unnamed, read-only display
    // field. Normalize *only* that instance in affected engines, including
    // later paints. Leave user-editable inputs and all prototypes untouched.
    function readableClock() {
        const clock = one('#cbi-system input#localtime[readonly]:not([name])');
        if (!clock || clock.type !== 'text' || Object.hasOwnProperty.call(clock, 'value')) return;
        const text = clock.value;
        const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (!native?.get || !native.set || !Object.isExtensible(clock)) return;
        Object.defineProperty(clock, 'value', {
            configurable: true, get: native.get,
            set(s) {
                native.set.call(this, typeof s === 'string' ? clockSpacing(s) : s);
                this.dispatchEvent(new Event('clair-clock'));
            }
        });
        clock.value = text;
    }
    // Keep each platform identifier on one line. A model string may
    // have a prefix such as "Generic"; only normalize the token itself.
    function compactArch(cell) {
        if (cell.firstElementChild) return;
        const value = cell.textContent;
        const token = /\bx86\s*([\/_-])\s*64\b/i.exec(value);
        if (!token) return;
        const name = token[0].replace(/\s+/g, '');
        cell.replaceChildren(value.slice(0, token.index), el('bdi', 'cl-arch', name),
            value.slice(token.index + token[0].length));
    }
    function markDeviceTable(container) {
        const table = one(':scope > table.table', container);
        if (!table || table.classList.contains('cl-device-table')) return;
        const parts = new Set();
        for (const row of Array.from(table.rows)) {
            if (row.cells.length !== 2) continue;
            const key = row.cells[0].textContent.trim();
            const field = infoFields.find(([label]) => _(label) === key);
            if (!field) continue;
            row.dataset.clField = field[1];
            parts.add(field[1]);
            // Insert a typographic break, preserving the original version
            // string for copying. Never replace a plugin's formatted markup.
            const value = row.cells[1];
            if (['model', 'platform', 'architecture'].includes(field[1])) compactArch(value);
            if (field[1] === 'time' && !value.firstElementChild)
                value.textContent = clockSpacing(value.textContent);
            const sensor = field[1] === 'architecture' && value.querySelector('span > br');
            if (sensor?.nextSibling?.nodeType === Node.TEXT_NODE) {
                const text = sensor.nextSibling;
                const reading = /^(?:(\d+(?:[.,]\d+)?\s*°C)\s*\/\s*)?(\d+(?:[.,]\d+)?\s*[MG]Hz)$/i.exec(text.data.trim());
                const detail = el(reading ? 'button' : 'span', 'cl-sensors');
                text.replaceWith(detail);
                if (reading) {
                    detail.type = 'button';
                    detail.setAttribute('aria-haspopup', 'dialog');
                    if (reading[1]) detail.append(el('bdi', '', reading[1]), ' · ');
                    detail.append(el('span', '', _('Instantaneous frequency', 'Clair') + ' ' + reading[2]));
                } else {
                    detail.append(text);
                }
            }
            if (field[1] === 'firmware' && !value.firstElementChild) {
                const i = value.textContent.indexOf(' / LuCI');
                if (i > 0) {
                    const tail = value.textContent.slice(i);
                    value.textContent = value.textContent.slice(0, i);
                    value.append(el('span','cl-join',tail.slice(0,3)), el('span','cl-revision',tail.slice(3)));
                }
            }
        }
        if (parts.has('host') && parts.has('model') && parts.size >= 6) {
            table.classList.add('cl-device-table');
        }
    }
    // The overview and the device picker use the same two Ethernet masks.
    function portSymbol() {
        const symbol = el('span', 'cl-jack');
        symbol.setAttribute('role', 'img');
        symbol.append(el('span', 'cl-pins'), el('span', 'cl-cable'));
        return symbol;
    }

    // Counters belong to the physical interface, even when the WAN is a
    // tunnel or several ports belong to the same bridge.
    function portCounters(port) {
        const counters = one(':scope > .ifacebox-body:last-of-type > .cbi-tooltip-container', port);
        if (!counters) return;
        for (const node of Array.from(counters.childNodes)) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            const match = /^([▲▼])\s*(.+)$/.exec(node.textContent.trim());
            if (!match) continue;
            const tx = match[1] === '▲';
            const item = el('span', 'cl-total');
            item.dataset.direction = tx ? 'tx' : 'rx';
            item.append(el('span', 'cl-direction', (tx ? _('Transmitted bytes') : _('Received bytes')) + ' '),
                document.createTextNode(match[2]));
            node.replaceWith(item);
        }
    }

    // LuCI replaces the port list on each poll. Keep one header per list
    // and animate changes by device name, never by the visual row index.
    function followPorts(container) {
        const head = el('div', 'cl-port-head');
        head.setAttribute('aria-hidden', 'true');
        head.append(el('span', '', _('Port')), el('span', '', _('Link speed', 'Clair')),
            el('span', '', _('Total sent', 'Clair')), el('span', '', _('Total received', 'Clair')));
        let previous = new Map();
        function paint() {
            const grid = one(':scope > div:has(> .ifacebox)', container);
            if (!grid) { previous.clear(); return; }
            const replaced = !grid.classList.contains('cl-port-list');
            grid.classList.add('cl-port-list');
            grid.setAttribute('role', 'group');
            grid.setAttribute('aria-label', _('Port traffic', 'Clair'));
            if (!one(':scope > .cl-port-head', grid)) grid.prepend(head);
            const current = new Map();
            for (const port of all(':scope > .ifacebox', grid)) {
                const name = one(':scope > .ifacebox-head', port)?.textContent.trim();
                const icon = one(':scope > .ifacebox-body > img', port);
                const link = icon && /\/port_(pse_)?(up|down)\.svg$/.exec(new URL(icon.src).pathname);
                let symbol = one(':scope > .cl-jack', port);
                portCounters(port);
                if (!name || !link) {
                    symbol?.remove();
                    delete port.dataset.clLink;
                    delete port.dataset.clChange;
                    continue;
                }
                const state = link[2];
                current.set(name, state);
                if (previous.has(name) && previous.get(name) !== state)
                    port.dataset.clChange = state;
                else delete port.dataset.clChange;

                if (!symbol) {
                    symbol = portSymbol();
                    port.append(symbol);
                }
                port.dataset.clLink = state;
                const connected = state === 'up' ? _('Connected') : _('Not connected');
                symbol.setAttribute('aria-label', name + ' ' + connected + (link[1] ? ' PoE' : ''));
                for (const n of Array.from(icon.parentElement.childNodes)) {
                    if (n.nodeType === Node.TEXT_NODE && n.textContent.trim())
                        n.replaceWith(el('span', 'cl-speed', n.textContent));
                }
            }
            previous = current;
            if (replaced) grid.dispatchEvent(new Event('clair-ports', { bubbles:true }));
        }
        paint();
        const observer = new MutationObserver(records => {
            if (records.some(record => record.target === container || record.type === 'attributes'))
                paint();
        });
        observer.observe(container, {childList: true, subtree: true, attributes: true, attributeFilter: ['src']});
    }

    function sectionType(section, label) {
        if (section.dataset.clSection) return;
        const kind = ['System', 'Memory', 'Storage', 'Port status', 'Network'].find(s => _(s) === label);
        if (!kind) return;
        section.dataset.clSection = kind.toLowerCase().replace(' ', '-');
        if (kind === 'Port status' && section.lastElementChild)
            followPorts(section.lastElementChild);
        if (kind === 'System') {
            const container = section.lastElementChild;
            if (!container) return;
            markDeviceTable(container);
            // The standard include swaps only its own table on each poll.
            new MutationObserver(() => markDeviceTable(container)).observe(container, {childList:true});
        }
    }

    function labelControls(scope) {
        // Named toggle rows in LuCI may have a generated widget id different
        // from the id of the checkbox. Give assistive technology the row title.
        for (const control of all('.cbi-value > .cbi-value-field > .cbi-checkbox > input[data-widget-id]:not([aria-label],[aria-labelledby])', scope)) {
            const name = one('.cbi-value-title', control.closest('.cbi-value'))?.textContent.trim();
            if (name) control.setAttribute('aria-label', name);
        }
        // Empty labels in column flags refer to both a heading and a row.
        for (const check of all('.td[data-title] .cbi-checkbox > input[type="checkbox"]:not([aria-label],[aria-labelledby])', scope)) {
            if (Array.from(check.labels || []).some(l => l.textContent.trim())) continue;
            const column = check.closest('.td[data-title]').dataset.title;
            const row = check.closest('.tr');
            const subject = row && one('.zone-src strong, th[scope="row"], .cbi-section-table-rowname',row)?.textContent.trim();
            if (column) check.setAttribute('aria-label',[subject,column].filter(Boolean).join(' · '));
        }
        for (const check of all('[data-widget="CBI.FlagValue"] input[type="checkbox"]:not([role])', scope)) {
            if (!check.indeterminate && !check.closest('.cbi-dropdown')) check.setAttribute('role','switch');
        }
        for (const th of all('th[data-sortable-row]', scope)) {
            if (!th.textContent.trim() || th.querySelector('input,button,a')) continue;
            th.tabIndex = 0;
            setSortDirection(th);
        }
    }
    function setSortDirection(th) {
        const dir = th.getAttribute('data-sort-direction');
        if (dir) th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
    }
    content.addEventListener('click', e => {
        const th = e.target.closest('th[data-sortable-row]');
        if (th) for (const col of all('th', th.parentNode)) setSortDirection(col);
    });
    // Older AP Monitor builds may pass a nested array to LuCI's DOM
    // builder. In that case there are no usable link readings in the view.
    // Keep real rows untouched and do not infer a link speed from a name.
    function formatAPLinks(scope) {
        for (const clients of all('.apm-card > .apm-clients-button',scope)) {
            const details=clients.nextElementSibling;
            if (!details?.matches('.apm-details-button')) continue;
            const pair=el('div','cl-ap-links');
            clients.before(pair);
            pair.append(clients,details);
        }
        for (const group of all('.apm-ethernet', scope)) {
            for (const node of Array.from(group.childNodes)) {
                if (node.nodeType === Node.TEXT_NODE &&
                    /^\[object HTMLDivElement\](,\[object HTMLDivElement\])*$/.test(node.textContent.trim())) {
                    const missing = el('div', 'apm-label', _('Not provided', 'Clair'));
                    group.replaceChild(missing, node);
                }
            }
        }
    }
    // The plugin draws a curve through the centres of its sample buttons.
    // Keep the full window in view while providing a larger, precise way to
    // step through tightly spaced points. All values come from native clicks.
    function trendSteps(content) {
        const plot=one('.ns-trend-plot',content);
        const chart=plot?.closest('.ns-trend-chart');
        const reading=chart?.nextElementSibling;
        if (!reading?.matches('.ns-trend-selection') || !one('svg.ns-trend-curves',plot)) return;
        const samples=all(':scope > button.ns-trend-group[title]',plot);
        let current=samples.findIndex(sample=>sample.title===reading.textContent);
        if (current<0 || samples.length<2) return;
        const line=el('div','cl-trend-readout');
        const arrows=[-1,1].map(step=>{
            const button=el('button','cl-trend-step');
            button.type='button';
            button.addEventListener('click',()=>{
                const target=samples[current+step];
                if (!target) return;
                target.click();
                const strip=plot.parentElement;
                const box=strip.getBoundingClientRect(), pos=target.getBoundingClientRect();
                if (pos.left<box.left || pos.right>box.right)
                    strip.scrollLeft+=pos.left-box.left-(box.width-pos.width)/2;
            });
            return button;
        });
        function mark(index) {
            samples[current].removeAttribute('aria-current');
            current=index;
            samples[index].setAttribute('aria-current','true');
            arrows.forEach((button,n)=>{
                const target=samples[index+(n?1:-1)];
                button.disabled=!target;
                button.setAttribute('aria-label',target?.title || (n ? _('Next') : _('Previous')));
            });
        }
        plot.addEventListener('click',e=>{
            const i=samples.indexOf(e.target.closest('button'));
            if (i>=0) mark(i);
        });
        mark(current);
        reading.before(line);
        line.append(arrows[0],reading,arrows[1]);
        plot.classList.add('cl-steppable');
    }
    function trafficControls(bar) {
        if (one('.cl-traffic-filter',bar)) return;
        const ids=['ns-device-search','ns-search','ns-sort','ns-order'];
        const fields=ids.map(id=>one('#'+id,bar));
        if (!fields.every(field=>field?.parentElement.matches('.ns-field') &&
            field.parentElement.parentElement===bar)) return;
        const toggle=el('button','cl-traffic-filter');
        toggle.type='button';
        toggle.setAttribute('aria-controls',ids.join(' '));
        const changed=()=>fields.some(control=>control.matches('select') ?
            control.selectedIndex>0 : control.value.trim().length>0);
        toggle.setAttribute('aria-expanded',String(changed()));
        const update=()=>{
            const label=changed() ? _('Filters applied','Clair') :
                [_('Filters','Clair'),_('Sort','Clair')].join(' · ');
            if (toggle.textContent!==label) toggle.textContent=label;
        };
        for (const input of fields) input.parentElement.setAttribute('data-cl-traffic-extra','');
        for (const input of all('.ns-field > select[id]',bar)) {
            const label=one('label',input.parentElement);
            if (label && !label.htmlFor) label.htmlFor=input.id;
        }
        toggle.addEventListener('click',()=>{
            toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
            update();
        });
        bar.addEventListener('input',update);
        bar.addEventListener('change',update);
        const notice=one('.ns-filter-notice',bar.parentElement);
        if (notice) new MutationObserver(update).observe(notice,{childList:true});
        const dashboard=one('#ns-content',bar.parentElement);
        if (dashboard) {
            trendSteps(dashboard);
            new MutationObserver(()=>trendSteps(dashboard)).observe(dashboard,{childList:true});
        }
        update();
        fields[0].parentElement.before(toggle);
    }
    function groupWeights(section) {
        const weights=one('.ap-settings > .ap-weights',section);
        const note=weights?.nextElementSibling;
        if (!weights || !note?.matches('p') ||
            all('input[type=number]',weights).length!==5) return;
        const group=el('details','cl-weight-group');
        group.open=weights.matches(':has(:invalid)') || !compact.matches;
        group.append(el('summary','',_('Weight')));
        weights.before(group);
        group.append(weights,note);
        group.addEventListener('invalid',()=>{ group.open=true; },true);
    }
    const watched = new WeakSet();
    function prepareContent() {
        // Only the first real render should fade in. Polls replace #view's
        // descendants, and must never restart the entrance or move the frame.
        if (view && !view.classList.contains('cl-entered') &&
            view.querySelector(':scope > :not(.spinning,style,script,[hidden])'))
            view.classList.add('cl-entered');
        // Keep page-specific titles, descriptions and actions. Suppress only
        // duplicate text-only headings already represented in the toolbar.
        const heads = all(':scope > h2, #view > h2:first-of-type, #view > :first-child > h2:first-of-type, #view .apm-title-line > h2', content);
        const currentTab = one('#tabmenu li.active a')?.textContent.trim();
        for (const h of heads) {
            if (h.children.length) continue;
            const name = h.textContent.trim();
            const same = name === title.textContent.trim() || name === currentTab ||
                (overview && name === _('Status')) ||
                (h.parentElement.classList.contains('ns-root') && currentTab && name.endsWith(currentTab));
            h.classList.toggle('cl-duplicate', same);
        }
        for (const h of all('.cbi-section[data-tab-title] > h3:first-child', content)) {
            if (!h.children.length)
                h.classList.toggle('cl-duplicate', plain(h.parentElement.dataset.tabTitle) === h.textContent.trim());
        }
        if (overview && view) {
            for (const item of all(disclosure, view)) prepareSection(item);
            // LuCI 24.10 has direct, noncollapsible headings.
            for (const h of all(':scope > .cbi-section > h3:first-child', view)) {
                sectionType(h.parentNode, h.textContent.trim());
                h.classList.add('cl-legacy-title');
            }
            const parts = ['system','memory','storage'].map(k => one(':scope > [data-cl-section="' + k + '"]', view));
            view.classList.toggle('cl-paired', parts.every(n => n && n.style.display !== 'none'));
        }
        const traffic=one('#view > .ns-root > .ns-toolbar',content);
        if (traffic) trafficControls(traffic);
        const scoring=one('#view > .ap-root .ap-card .ap-settings',content)?.parentElement;
        if (scoring && !watched.has(scoring)) {
            watched.add(scoring);
            groupWeights(scoring);
            new MutationObserver(()=>groupWeights(scoring)).observe(scoring,{childList:true});
        }
        const ap = one('#view > .apm-page', content);
        if (ap && !watched.has(ap)) {
            watched.add(ap);
            formatAPLinks(ap);
            new MutationObserver(records=>{
                for (const record of records) for (const added of record.addedNodes)
                    if (added.nodeType===Node.ELEMENT_NODE &&
                        (added.matches('.apm-card') || added.querySelector('.apm-card,.apm-ethernet')))
                        formatAPLinks(added);
            }).observe(ap, {childList:true, subtree:true});
        }
        labelControls(content);
        for (const map of all('#view > .cbi-map', content)) mapPaint.observe(map, {childList: true});
        if (byId('localtime')) readableClock();
        // A single settings link already supplied by a plugin doesn't
        // also need a whole two-choice navigation strip above that same view.
        const local = one('#tabmenu > ul.cl-pair:only-child');
        if (local && view && one('li:first-child.active', local)) {
            const target = one('li:last-child a', local).href;
            local.hidden = all('a[href]', view).some(a => a.href === target && a.getClientRects().length);
        }
        for (const link of all('.tabs .active a, .cbi-tabmenu .cbi-tab a', content)) {
            const list = link.closest('ul');
            if (list.scrollWidth > list.clientWidth) {
                const r = link.getBoundingClientRect(), box = list.getBoundingClientRect();
                if (r.left < box.left || r.right > box.right)
                    list.scrollLeft += r.left - box.left - (box.width - r.width) / 2;
            }
        }
    }
    // Observe only LuCI's view boundary. Polling a table shouldn't require
    // walking all cells or binding a handler to each new row.
    // Form reset rewrites the direct children of the map without
    // replacing the view. Ignore the frequently changing rows inside it.
    const mapPaint = new MutationObserver(prepareContent);
    if (view) new MutationObserver(prepareContent).observe(view, { childList: true });
    if (overview && view) {
        new MutationObserver(list => {
            for (const { target } of list) if (target.matches(disclosure)) prepareSection(target);
        }).observe(view, { attributes: true, attributeFilter: ['data-style'], subtree: true });
    }
    prepareContent();

    // Keep a validation error in its own line. LuCI continues to validate
    // the widget and supply the message in the current language.
    const inlineErrors = new WeakMap();
    let errorNumber = 0;
    function fieldError(input,message) {
        if (!message || !input?.matches?.('input.cbi-input-text, input.cbi-input-password, textarea.cbi-input-textarea')) return;
        const field=input.closest('.cbi-value > .cbi-value-field');
        if (!field || input.closest('.cbi-dropdown,.cbi-dynlist,td,.td,.cbi-filebrowser')) return;
        const anchor=input.parentElement===field?input:input.parentElement;
        if (anchor.parentElement!==field || anchor.closest('.cbi-value')!==field.parentElement) return;
        let info=inlineErrors.get(input);
        if (!info) {
            const note=document.createElement('span');
            note.id='cl-validation-'+(++errorNumber);
            note.className='cl-validation';
            note.setAttribute('role','alert');
            info={note,invalid:input.getAttribute('aria-invalid')};
            inlineErrors.set(input,info);
            const ids=(input.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
            input.setAttribute('aria-describedby',[...ids,note.id].join(' '));
            input.setAttribute('aria-invalid','true');
        }
        if (!info.note.isConnected)anchor.after(info.note);
        if (info.note.textContent!==message)info.note.textContent=message;
    }
    document.addEventListener('validation-failure',e=>fieldError(e.target,e.detail?.message),true);
    document.addEventListener('validation-success',e=>{
        const input=e.target,info=inlineErrors.get(input);
        if (!info)return;
        const ids=(input.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==info.note.id);
        if (ids.length)input.setAttribute('aria-describedby',ids.join(' '));
        else input.removeAttribute('aria-describedby');
        if (info.invalid!=null)input.setAttribute('aria-invalid',info.invalid);
        else input.removeAttribute('aria-invalid');
        info.note.remove();
        inlineErrors.delete(input);
    },true);
    document.addEventListener('tooltip-open', e => {
        const tip = e.target;
        if (!tip.matches('body > .cbi-tooltip')) return;
        const input=e.detail?.target;
        if (input?.dataset.tooltipStyle==='error')fieldError(input,input.dataset.tooltip);
        const inline=inlineErrors.get(input)?.note.isConnected===true;
        tip.toggleAttribute('data-cl-inline',inline);
        if (inline)return;
        const box = tip.getBoundingClientRect();
        const available = document.documentElement.clientWidth;
        if (box.right > available - 10 || box.left < 10)
            tip.style.left = Math.max(10, available - box.width - 10) + window.scrollX + 'px';
    }, true);
    document.addEventListener('keydown', e => {
        if (e.defaultPrevented || e.isComposing || !['Enter', ' '].includes(e.key)) return;
        const target = e.target;
        if (target.matches('#indicators [role="button"], .cbi-title [role="button"], th[data-sortable-row][tabindex="0"], #modal_overlay [data-cl-command-close]')) {
            e.preventDefault();
            if (!e.repeat) target.click();
        }
    });

    // LuCI reuses the same dialog and replaces its children on every tick.
    // Use the time LuCI provides, never a second clock or a completion estimate.
    function describeDialog(dlg) {
        const waiting = one(':scope > h4:first-child + em:last-child', dlg);
        if (waiting && waiting.textContent.trim() === _('Please wait.')) waiting.classList.add('spinning');
        // Some package manager versions append a clickable div after stdout.
        // Keep the original node and callback, including its Escape behavior.
        if (one(':scope > pre', dlg)) {
            const close = one(':scope > .button-row > div.btn:only-child:not([tabindex],[role],[disabled])', dlg);
            if (close) {
                buttonRole(close);
                close.dataset.clCommandClose = '';
            }
        }
        const p = one(':scope > p:only-child', dlg);
        if (p && dlg.matches('.alert-message.notice') && !p.childElementCount) {
            const text = p.textContent.trim();
            const [start, end] = _('Applying configuration changes… %ds').split('%d');
            const value = end != null && text.startsWith(start) && text.endsWith(end)
                ? text.slice(start.length, text.length - end.length) : '';
            const title = _('Applying changes', 'Clair');
            const localized = title !== 'Applying changes' || /^en\b/i.test(root.lang);
            if (dlg.classList.contains('spinning')) {
                if (localized && /^\d{1,5}$/.test(value)) {
                    const seconds = Number(value);
                    const clock = el('time', '', Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'));
                    clock.dateTime = 'PT' + seconds + 'S';
                    clock.dir = 'ltr';
                    const hint = el('span', 'cl-timeout', _('Time left to confirm', 'Clair'));
                    hint.setAttribute('role', 'timer');
                    hint.append(' ', clock);
                    p.replaceChildren(el('strong', '', title), hint);
                } else if (localized && text === _('Starting configuration apply…')) {
                    p.textContent = title;
                }
            } else if (text === _('Configuration changes applied.') || text === _('Changes have been reverted.')) {
                dlg.classList.add('cl-complete');
            }
        }
        if (p && dlg.matches('.alert-message.spinning')) dlg.classList.add('cl-wait');
        const h = one(':scope > h4:not(:empty), :scope > p:only-child > strong:only-of-type', dlg) ||
            (dlg.matches('.alert-message') && p);
        if (h?.textContent?.trim()) {
            if (!h.id) h.id = 'cl-dialog-title';
            dlg.setAttribute('aria-labelledby', h.id);
        } else if (dlg.getAttribute('aria-labelledby') === 'cl-dialog-title')
            dlg.removeAttribute('aria-labelledby');
    }
    const dialogContent = new MutationObserver(records => describeDialog(records[0].target));

    // LuCI handles dialog actions, Escape and validation. Maintain the
    // focus boundary between a modal and the application behind it.
    let previous = null;
    document.addEventListener('click', e => {
        const caller=e.target.closest('button,[role="button"],a[href]');
        if(caller && !body.classList.contains('modal-overlay-active') &&
           (workspace.contains(caller)||side.contains(caller))) previous=caller;
    },true);
    document.addEventListener('focusin', e => {
        if (workspace.contains(e.target) || side.contains(e.target)) previous = e.target;
    });
    const modalState = () => {
        const active = body.classList.contains('modal-overlay-active');
        dialogContent.disconnect();
        if (active && drawerOpen) sidebar(false);
        if (active) {
            const dlg = one('#modal_overlay > .modal');
            if (dlg) {
                labelControls(dlg);
                const filters = one('.apm-client-filters', dlg);
                if (filters?.firstChild?.nodeType === Node.TEXT_NODE && filters.firstChild.nodeValue === 'null')
                    filters.firstChild.nodeValue = '';
                const legend = one(':scope > .cbi-section > .uci-change-legend', dlg);
                const heading = legend?.previousElementSibling;
                const changes = one('.uci-change-list', dlg);
                if (legend && changes && heading?.tagName === 'STRONG') {
                    const info = el('details', 'cl-legend');
                    const summary = el('summary', '', heading.textContent.replace(/[：:]\s*$/, ''));
                    if (legend.nextElementSibling?.tagName === 'BR') legend.nextElementSibling.remove();
                    heading.remove();
                    info.append(summary, legend);
                    changes.after(info);
                }
                const actions = one(':scope > .button-row', dlg);
                if (dlg.classList.contains('cbi-modal') && actions?.children.length === 2 &&
                    actions.firstElementChild.matches('button.cbi-button:not(.cbi-button-negative)') &&
                    [_('Close'), _('Cancel'), _('Dismiss')].includes(actions.firstElementChild.textContent.trim()) &&
                    actions.lastElementChild.matches('button.cbi-button-positive') &&
                    one(':scope > .cbi-map', dlg)) {
                    dlg.classList.add('cl-sheet');
                    for (const b of actions.children) {
                        b.setAttribute('aria-label', b.textContent.trim());
                        b.title = b.textContent.trim();
                    }
                }
                describeDialog(dlg);
                dialogContent.observe(dlg, {childList:true});
            }
        }
        workspace.toggleAttribute('inert', active || drawerOpen);
        side.toggleAttribute('inert', active || toggle.getAttribute('aria-expanded') === 'false');
        if (active && document.activeElement === body) byId('modal_overlay')?.focus({preventScroll:true});
        if (!active && previous?.isConnected) previous.focus({ preventScroll: true });
    };
    new MutationObserver(records => {
        const wasOpen = records[0].oldValue?.split(/\s+/).includes('modal-overlay-active');
        if (wasOpen !== body.classList.contains('modal-overlay-active')) modalState();
    }).observe(body, { attributes: true, attributeOldValue: true, attributeFilter: ['class'] });

    L.require('ui').then(ui => ui.menu.load().then(tree => buildMenu(tree, ui.menu))).catch(error => {
        // A route or menu failure must leave the current page and its own
        // controls usable. The standard LuCI error remains visible.
        console.warn('Clair: menu', error);
        const retry = el('button', 'btn', _('Retry', 'Clair'));
        retry.type = 'button';
        retry.addEventListener('click', () => location.reload());
        top.replaceChildren(li(retry));
    });
})();
