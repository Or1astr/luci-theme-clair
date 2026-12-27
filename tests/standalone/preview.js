// Only registered sample nodes are used. Nothing from the LuCI runtime is executed.
const doc = document, root = doc.documentElement, body = doc.body;
const $ = (selector, parent = doc) => parent.querySelector(selector);
const $$ = (selector, parent = doc) => Array.from(parent.querySelectorAll(selector));
const small = matchMedia('(max-width: 850px)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const svgNS = 'http://www.w3.org/2000/svg';
let appearance = 'auto', compact = false, drawer = false, scene = '', view = '';
let popup, trigger, notice, lastFocus, noticeTimer, paused = false;
let combo = null;

function make(tag, attrs = {}, text = '') {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
}
function restore(node, svg = false) {
    if (typeof node === 'string') return doc.createTextNode(node);
    const [tag, attrs, children] = node;
    svg = svg || tag === 'svg';
    const element = svg ? doc.createElementNS(svgNS, tag) : doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (attrs['data-pv-src']) element.src = demo.images[attrs['data-pv-src']];
    for (const child of children) element.appendChild(restore(child, svg));
    return element;
}
function fill(container, nodes) {
    container.replaceChildren(...nodes.map(n => restore(n)));
}
function ready() {
    doc.dispatchEvent(new CustomEvent('clair-preview-ready', { detail: { scene, view } }));
}
function applyLook() {
    root.dataset.darkmode = String(appearance === 'auto' ? dark.matches : appearance === 'dark');
    root.dataset.appearance = appearance;
    $$('#pv-menu [data-color]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.color === appearance)));
}
function toast(message = '本地预览，不会更改设备设置') {
    clearTimeout(noticeTimer);
    notice.hidden = false;
    notice.textContent = message;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2400);
}
function showTools(value, focus = false) {
    trigger.setAttribute('aria-expanded', String(value));
    popup.hidden = !value;
    if (value) {
        closeCombo();
        alignTools();
        if (focus) $('[aria-pressed="true"]', popup)?.focus({ preventScroll: true });
    } else if (focus) trigger.focus({ preventScroll: true });
}
function alignTools() {
    if (!popup || popup.hidden) return;
    const box = trigger.getBoundingClientRect();
    const y = Math.max(8, box.bottom + 6);
    popup.style.top = y + 'px';
    popup.style.right = Math.max(10, innerWidth - box.right) + 'px';
    popup.style.maxHeight = Math.max(96, innerHeight - y - 12) + 'px';
}
function mountTools() {
    trigger = make('button', { type: 'button', id: 'pv-trigger', title: '本地预览', 'aria-label':'本地预览', 'aria-haspopup': 'dialog',
        'aria-controls': 'pv-menu', 'aria-expanded': 'false' }, '本地预览');
    popup = make('div', {role: 'dialog', id: 'pv-menu', 'aria-label': '本地预览', hidden: ''});
    const colors = make('div', {id: 'pv-colors', role: 'group', 'aria-label': '外观'});
    for (const [key, label] of [['auto','跟随系统'],['light','浅色'],['dark','深色']])
        colors.append(make('button', { type: 'button', 'data-color': key }, label));
    popup.append(colors);
    const pages = make('div', {id:'pv-pages', role:'group', 'aria-label':'示例页面'});
    const options = { login: '登录', overview: '概览', tailscale:'Tailscale', network:'上游网络', leases:'DHCP 租约', packages:'软件包', interfaces:'接口',
        editor:'接口编辑', settings:'系统设置', switches:'时间同步', options:'保存选项', changes:'更改确认',
        traffic:'BetterDPI', ap:'AP 监控', logs:'系统日志', dhcp:'DHCP', startup:'启动项',
        collectd:'Collectd', ttyd:'终端设置', upnp:'UPnP' };
    for (const [id, label] of Object.entries(options)) {
        const button = make('button', {type:'button','data-go':id}, label);
        if (id === scene) button.setAttribute('aria-current', 'page');
        pages.append(button);
    }
    popup.append(pages);
    if (view === 'overview' && demo.cable.up && demo.cable.down)
        popup.append(make('button', {type:'button', id:'pv-cable'}, '模拟拔出 eth1'));
    notice = make('div', {id:'pv-notice', role:'status', hidden:''});
    ($('#indicators') || body).append(trigger);
    body.append(popup, notice);
    applyLook();
}
function simulateCable() {
    showTools(false, true);
    const section = $('[data-cl-section="port-status"]');
    if (section.classList.contains('cl-folded')) $('.cbi-title [data-clickable]', section).click();
    const current = $$('[data-cl-link]', section).find(box => $('.ifacebox-head', box)?.textContent.trim() === 'eth1');
    if (!current) return;
    const next = current.dataset.clLink === 'up' ? 'down' : 'up';
    const replacement = restore(demo.cable[next]);
    if (current.getBoundingClientRect().bottom > innerHeight ||
        current.getBoundingClientRect().top < $('#cl-bar').getBoundingClientRect().bottom)
        current.scrollIntoView({block: 'center'});
    replacement.dataset.clChange = next;
    current.replaceWith(replacement);
    $('#pv-cable').textContent = next === 'up' ? '模拟拔出 eth1' : '模拟插回 eth1';
    setTimeout(() => replacement.removeAttribute('data-cl-change'), 500);
    ready();
}

function setSide(open, focus = false) {
    const side = $('#cl-side');
    if (!side) return;
    const toggle = $('#cl-toggle');
    drawer = open && small.matches;
    if (!small.matches) compact = !open;
    root.dataset.compact = String(compact);
    if (!small.matches && open) $('.cl-side-head').append(toggle);
    else $('.cl-bar-inner').prepend(toggle);
    const modal = body.classList.contains('modal-overlay-active');
    side.toggleAttribute('inert', !open || modal);
    $('#cl-workspace').toggleAttribute('inert', drawer || modal);
    body.classList.toggle('cl-drawer', drawer);
    $('#cl-dim').hidden = !drawer;
    if (drawer) {
        side.setAttribute('role', 'dialog');
        side.setAttribute('aria-modal', 'true');
    } else {
        side.removeAttribute('role');
        side.removeAttribute('aria-modal');
    }
    toggle.setAttribute('aria-expanded', String(open));
    toggle.title = open ? '隐藏侧栏' : '显示侧栏';
    toggle.setAttribute('aria-label', toggle.title);
    if (focus) (drawer ? $('#cl-close') : toggle).focus({preventScroll:true});
}
function expandGroup(selected) {
    for (const button of $$('#topmenu .cl-group')) {
        button.setAttribute('aria-expanded', String(button === selected));
        button.nextElementSibling.hidden = button !== selected;
    }
}
function prepareNavigation() {
    const key = {anti:'traffic', apconfig:'ap', kernel:'logs'}[view] || view;
    const current = $('#topmenu [data-go="' + key + '"]');
    const group = current?.closest('.cl-sub')?.previousElementSibling;
    $$('#topmenu .cl-current').forEach(n => n.classList.remove('cl-current'));
    $$('#topmenu [aria-current]').forEach(n => n.removeAttribute('aria-current'));
    current?.setAttribute('aria-current','page');
    group?.parentElement.classList.add('cl-current');
    expandGroup(group);
    setSide(!small.matches && !compact);
    for (const a of $$('#topmenu a:not([data-go])')) a.title = '此页暂无示例';
    $('#cl-exit a')?.setAttribute('aria-label','返回登录预览');
}
function filterNavigation() {
    const query = $('#cl-search').value.toLowerCase().trim();
    const results = $('#cl-results');
    const empty = $('#cl-empty');
    $('#topmenu').hidden = !!query;
    results.replaceChildren();
    results.hidden = !query;
    empty.hidden = true;
    $('#cl-nav').scrollTop = 0;
    if (!query) return;
    const words = query.split(/\s+/);
    for (const [id, page] of Object.entries(demo.pages)) {
        if (id === 'login') continue;
        const parent = {anti:'traffic', apconfig:'ap', kernel:'logs'}[id] || id;
        const menuLink = $('#topmenu [data-go="' + parent + '"]');
        const group = menuLink?.closest('.cl-sub')?.previousElementSibling?.textContent.trim() || '';
        const label = [page.name, page.title, group, id, page.path].join(' ').toLowerCase();
        if (!words.every(q => label.includes(q))) continue;
        const row = make('li'), link = make('a', {href:'#'+id, 'data-go':id}, page.name);
        if (group) link.append(make('small', {}, group));
        row.append(link);
        results.append(row);
    }
    empty.hidden = results.childElementCount > 0;
    empty.textContent = '没有匹配的菜单';
}

function updatePoll() {
    const control = $('#indicators [data-indicator="poll-status"]');
    if (!control) return;
    control.dataset.style = paused ? 'inactive' : 'active';
    control.textContent = paused ? '已暂停' : '自动刷新';
    control.title = paused ? '继续自动刷新' : '暂停自动刷新';
    control.setAttribute('aria-label', control.title);
}
function toggleSection(control) {
    const group = control.closest('.cbi-section');
    const open = control.getAttribute('aria-expanded') !== 'true';
    const label = control.parentElement.firstChild.textContent.trim();
    const child = control.closest('.cbi-title').nextElementSibling;
    group.classList.toggle('cl-folded', !open);
    child.hidden = !open;
    child.style.display = open ? '' : 'none';
    control.dataset.style = open ? 'inactive' : 'active';
    control.setAttribute('aria-expanded', String(open));
    control.textContent = open ? '隐藏' : '显示';
    control.title = control.textContent + ' ' + label;
    control.setAttribute('aria-label', control.title);
    ready();
}
function selectTab(tab) {
    const list = tab.parentElement;
    for (const sibling of list.children) {
        sibling.classList.toggle('cbi-tab', sibling === tab);
        sibling.classList.toggle('cbi-tab-disabled', sibling !== tab);
        $('a',sibling)?.setAttribute('aria-current', String(sibling === tab));
    }
    const panes = list.nextElementSibling;
    for (const pane of panes?.children || []) {
        if (pane.hasAttribute('data-tab'))
            pane.setAttribute('data-tab-active', String(pane.dataset.tab === tab.dataset.tab));
    }
    const item = tab.getBoundingClientRect(), bounds = list.getBoundingClientRect();
    if (item.right > bounds.right || item.left < bounds.left)
        list.scrollLeft += item.left - bounds.left + (item.width - bounds.width) / 2;
    ready();
}
function closeCombo(focus = false) {
    if (!combo) return;
    const container = combo;
    combo = null;
    container.removeAttribute('open');
    container.setAttribute('aria-expanded','false');
    $('ul.preview',container)?.remove();
    const list = $('ul.dropdown',container);
    if (list) {
        list.classList.remove('dropdown');
        list.removeAttribute('style');
        for (const item of list.children) item.removeAttribute('tabindex');
    }
    if (focus) container.focus({preventScroll:true});
}
function toggleCombo(container) {
    if (container === combo) return closeCombo(true);
    closeCombo();
    const list = $(':scope > ul', container);
    if (!list || container.hasAttribute('disabled')) return;
    const copy = list.cloneNode(true);
    copy.classList.add('preview');
    copy.setAttribute('inert','');
    copy.setAttribute('aria-hidden','true');
    $$('[id]',copy).forEach(n => n.removeAttribute('id'));
    list.after(copy);
    list.classList.add('dropdown');
    container.setAttribute('open','');
    container.setAttribute('aria-expanded','true');
    const rect = container.getBoundingClientRect();
    const above = rect.top > innerHeight - rect.bottom;
    const space = above ? rect.top : innerHeight - rect.bottom;
    list.style[above ? 'bottom' : 'top'] = 'calc(100% + 6px)';
    list.style.maxHeight = Math.max(96, Math.min(260, space - 22)) + 'px';
    for (const item of list.children) item.tabIndex = 0;
    combo = container;
}
function pickOption(item) {
    if (item.hasAttribute('unselectable') || !combo) return;
    if (combo.classList.contains('cbi-button')) {
        closeCombo(true);
        return toast('选项仅作展示，未应用任何更改');
    }
    const multiple = combo.hasAttribute('multiple');
    for (const row of item.parentElement.children) {
        if (multiple && row !== item) continue;
        const chosen = row === item && (!multiple || !item.hasAttribute('selected'));
        row.toggleAttribute('selected', chosen);
        const check = $('form input[type="checkbox"]',row);
        if (check) check.checked = chosen;
        if (chosen) row.setAttribute('display','0');
        else row.removeAttribute('display');
    }
    closeCombo(true);
}

function showDialog(id, source = trigger) {
    closeCombo();
    showTools(false);
    if (!demo.dialogs[id]) return toast('此项暂无示例');
    if (drawer) setSide(false);
    lastFocus = source;
    const target = $('#modal_overlay');
    fill(target, demo.dialogs[id]);
    target.scrollTop = 0;
    body.classList.add('modal-overlay-active');
    $('#cl-workspace').setAttribute('inert','');
    $('#cl-side').setAttribute('inert','');
    target.focus({preventScroll:true});
    ready();
}
function hideDialog() {
    if (!body.classList.contains('modal-overlay-active')) return;
    closeCombo();
    body.classList.remove('modal-overlay-active');
    $('#modal_overlay').replaceChildren();
    setSide(!small.matches && !compact);
    lastFocus?.focus({preventScroll:true});
    if (demo.parents[scene]) {
        scene = view;
        body.dataset.scene = scene;
        if ($('#pv-menu [aria-current]')) $('#pv-menu [aria-current]').removeAttribute('aria-current');
        $('#pv-menu [data-go="'+view+'"]')?.setAttribute('aria-current','page');
    }
    ready();
}

function show(id) {
    const dest = demo.parents[id] || {network:'overview',leases:'overview', switches:'settings', options:'settings', menu:'overview'}[id] || id;
    if (!Object.hasOwn(demo.pages, dest)) return toast('此页暂无示例');
    scene = id;
    view = dest;
    drawer = false;
    combo = null;
    lastFocus = null;
    const page = demo.pages[view];
    const login = view === 'login';
    body.className = page.body;
    body.dataset.scene = scene;
    body.dataset.page = page.page;
    body.dataset.route = page.route;
    doc.title = page.name + ' · Clair 本地预览';
    fill(body, login ? page.nodes : demo.chrome);
    if (!login) {
        fill($('#maincontent'), page.nodes);
        $('#cl-title').textContent = page.title;
        $('#cl-bar').classList.remove('cl-scrolled');
        prepareNavigation();
        updatePoll();
    }
    mountTools();
    window.scrollTo(0,0);
    if (demo.parents[id]) showDialog(id);
    if (id === 'menu') {
        setSide(true);
        expandGroup($('.cl-services')?.parentElement);
    }
    requestAnimationFrame(() => {
        if (scene !== id) return;
        if (id === 'network' || id==='leases') {
            const section = id==='leases'?$('#status_leases')?.closest('.cbi-section'):$('[data-cl-section="network"]');
            if (section) window.scrollTo({top:section.getBoundingClientRect().top+scrollY-$('#cl-bar').offsetHeight-8,behavior:'instant'});
        } else if (id === 'switches') {
            selectTab($('.cbi-tabmenu [data-tab="timesync"]'));
        } else if (id === 'options') {
            const toggle = $('.cbi-page-actions .cbi-dropdown');
            if (toggle) {
                toggle.scrollIntoView({block:'center'});
                toggleCombo(toggle);
            }
        }
        ready();
    });
}

// Recreate only local presentation behavior. All write actions stop here.
function localAction(event) {
    const target = event.target;
    const closest = q => target.closest(q);
    if (closest('[data-cl-inspect-action], [data-cl-form-action], .cl-net-toggle, [data-cl-tool-tab], .cl-lease-toggle')) return;
    if (closest('a')) event.preventDefault();
    if (!popup.hidden && !closest('#pv-menu,#pv-trigger')) showTools(false);
    if (combo && !combo.contains(target)) closeCombo();
    if (closest('#pv-trigger')) return showTools(popup.hidden, event.detail === 0);
    const color = closest('[data-color]');
    if (color) {
        appearance = color.dataset.color;
        applyLook();
        showTools(false, true);
        ready();
        return;
    }
    if (closest('#pv-cable')) return simulateCable();
    const sampleCredential=closest('.cl-login .cl-credentials label');
    if (sampleCredential) return $('output',sampleCredential)?.focus({preventScroll:true});
    if (closest('.cl-login .cl-submit')) return show('overview');
    // The exported DOM has no LuCI form.js listeners. Forward the generated
    // widget label only here, leaving the router's own form events alone.
    const heading = closest('label.cbi-value-title[for]');
    if (heading && !heading.control && !closest('a,button,input,select,textarea')) {
        const row = heading.closest('.cbi-value');
        const control = row && $('.cbi-checkbox > input[type="checkbox"][data-widget-id]',row);
        if (control && control.dataset.widgetId === heading.htmlFor) return control.click();
    }
    const destination = closest('[data-go]');
    if (destination) return show(destination.dataset.go);
    if (closest('#cl-skip')) {
        $('#maincontent').focus();
        return;
    }
    if (closest('#cl-toggle')) return setSide($('#cl-toggle').getAttribute('aria-expanded') !== 'true', true);
    if (closest('#cl-close,#cl-dim')) return setSide(false,true);
    const group = closest('.cl-group');
    if (group) {
        expandGroup(group.getAttribute('aria-expanded') === 'true' ? null : group);
        group.scrollIntoView({block:'nearest'});
        return;
    }
    if (closest('a[aria-disabled="true"]')) return toast('此项不含交互预览');
    const section = closest('.cl-overview .cbi-title [data-clickable]');
    if (section) return toggleSection(section);
    if (closest('#indicators [data-indicator="poll-status"]')) {
        paused = !paused;
        return updatePoll();
    }
    const tab = closest('.cbi-tabmenu > li[data-tab]');
    if (tab) return selectTab(tab);
    if (closest('#modal_overlay')) {
        if (target.id === 'modal_overlay' || closest('.modal > .button-row > button:first-child, .uci-dialog .button-row > button:first-child, .apm-dialog-footer button'))
            return hideDialog();
    }
    const dropdown = closest('.cbi-dropdown');
    if (dropdown) {
        const item = closest('ul.dropdown > li');
        if (item) return pickOption(item);
        if (dropdown.classList.contains('cbi-button') && !closest('.open')) {
            closeCombo();
            return toast();
        }
        return toggleCombo(dropdown);
    }
    const edit = closest('#cbi-network-interface button.cbi-button-edit');
    if (edit) {
        const name = edit.closest('[data-sid]')?.dataset.sid;
        return showDialog(name === 'lan' ? 'editor' : 'editor-' + name, edit);
    }
    const zone=closest('#cbi-firewall .cbi-button-edit');
    if(zone) return showDialog(zone.closest('[data-sid]')?.dataset.sid==='cfg002'?'zone-wan':'zone-lan',zone);
    const header=closest('#lease_status_table th[data-sortable-row], #lease6_status_table th[data-sortable-row], #status_leases th[data-sortable-row], #status_leases6 th[data-sortable-row], #packages th[data-sortable-row], table[data-cl-table] th[data-sortable-row]');
    if(header) {
        const table=header.closest('table');
        const rows=Array.from(table.rows).filter(tr=>tr.querySelector('td'));
        const column=header.cellIndex;
        const descending=header.getAttribute('aria-sort')==='ascending';
        for(const cell of $$('th',table)){cell.removeAttribute('aria-sort');cell.removeAttribute('data-sort-direction');}
        header.setAttribute('aria-sort',descending?'descending':'ascending');
        header.dataset.sortDirection=descending?'desc':'asc';
        const order=new Intl.Collator(doc.documentElement.lang,{numeric:true});
        rows.sort((a,b)=>order.compare(a.cells[column].textContent,b.cells[column].textContent)*(descending?-1:1));
        for(const tr of rows)tr.parentElement.append(tr);
        return;
    }
    if (closest('.cbi-page-actions .cbi-button-reset')) return show(view);
    if (closest('.apm-grid .apm-card:first-child .apm-clients-button'))
        return showDialog('clients', closest('button'));
    const sample = closest('button.ns-trend-group');
    if (sample) {
        const summary = $('.ns-trend-selection');
        if (summary) summary.textContent = sample.title;
        return;
    }
    if (closest('#scrollDownButton,#scrollUpButton')) {
        $(closest('#scrollDownButton') ? '#scrollUpButton' : '#scrollDownButton').scrollIntoView({block:'center'});
        return;
    }
    if (closest('button, input[type="button"], .btn, [data-clickable]')) toast();
}
function filterSample(input) {
    if (input.id === 'cl-search') return filterNavigation();
    const term = input.value.trim().toLowerCase();
    const selector = input.matches('.apm-client-search') ? '.apm-client-list .tr:not(.table-titles)' :
        input.matches('#ns-device-search') ? '.ns-device-row' : input.matches('#ns-search') ? '.ns-app-item' : null;
    if (selector) for (const row of $$(selector)) row.hidden = !row.textContent.toLowerCase().includes(term);
}
function handleKey(event) {
    if (event.isComposing) return;
    const target = event.target, key = event.key;
    const dialog = body.classList.contains('modal-overlay-active');
    if (key === 'Escape') {
        if (combo) closeCombo(true);
        else if (!popup.hidden) showTools(false,true);
        else if (dialog) hideDialog();
        else if ($('#cl-search')?.value && target.closest('#cl-side')) {
            $('#cl-search').value = '';
            filterNavigation();
            $('#cl-search').focus();
        } else if (drawer) setSide(false,true);
        else return;
        event.preventDefault();
        return;
    }
    if (!dialog && view !== 'login' && (event.ctrlKey || event.metaKey) && key.toLowerCase() === 'k' &&
        (!target.matches('input,textarea,select') || target.id === 'cl-search')) {
        event.preventDefault();
        showTools(false);
        setSide(true);
        $('#cl-search').focus();
        $('#cl-search').select();
        return;
    }
    if (target.closest('#cl-results, #cl-search') && ['ArrowDown','ArrowUp','Enter'].includes(key)) {
        const links = $$('#cl-results a');
        if (links.length) {
            event.preventDefault();
            const index = links.indexOf(target);
            if (key === 'Enter') return (links[index] || links[0]).click();
            const next = index + (key === 'ArrowDown' ? 1 : -1);
            return (next < 0 ? $('#cl-search') : links[Math.min(next, links.length-1)]).focus();
        }
    }
    if (['Enter',' '].includes(key) && target.matches('.cbi-dropdown, .dropdown > li, span[role="button"]')) {
        event.preventDefault();
        target.click();
        return;
    }
    if (key === 'Tab' && (dialog || drawer || !popup.hidden)) {
        const scope = dialog ? $('#modal_overlay') : drawer ? $('#cl-side') : popup;
        const focusable = $$('a[href],input,select,button,textarea,summary,[tabindex]', scope)
            .filter(n => n.tabIndex >= 0 && n.getClientRects().length && !n.disabled && !n.closest('[inert]'));
        if (!focusable.length) return;
        const first = focusable[0], last = focusable.at(-1);
        if (!scope.contains(target) || target === scope || target === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        }
    }
}
doc.addEventListener('submit', e => e.preventDefault(), true);
doc.addEventListener('click', localAction);
doc.addEventListener('input', e => filterSample(e.target));
doc.addEventListener('keydown', handleKey);
doc.addEventListener('dragover', e => e.preventDefault());
doc.addEventListener('drop', e => e.preventDefault());
window.addEventListener('resize', alignTools, {passive:true});
window.addEventListener('scroll', () => {
    $('#cl-bar')?.classList.toggle('cl-scrolled', scrollY > 2);
    alignTools();
}, {passive:true});
small.addEventListener('change', () => {
    setSide(!small.matches && !compact);
    closeCombo();
    ready();
});
dark.addEventListener('change', () => { applyLook(); ready(); });
const initial = location.hash.slice(1);
show(Object.hasOwn(demo.pages, initial) || Object.hasOwn(demo.dialogs, initial) ||
    ['network','leases','menu','options','switches'].includes(initial) ? initial : 'login');
