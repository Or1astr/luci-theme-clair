/* SPDX-License-Identifier: Apache-2.0
 * Enhance standard LuCI fields after the form has been rendered. The
 * form, tab strip, input widgets and their event handlers stay intact.
 */
(() => {
    'use strict';

    const one = (el, selector) => el.querySelector(selector);
    const all = (el, selector) => Array.from(el.querySelectorAll(selector));
    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }
    const observed = new WeakSet();
    const existing = new Set(['cbi-system', 'cbi-network', 'cbi-dhcp', 'cbi-firewall',
        'cbi-ap_monitor', 'cbi-ap-monitor', 'cbi-netify-stats', 'cbi-betterdpi']);
    // Only these well-known collections have semantic relationships beyond
    // the structure supplied by the plugin. Unknown options stay in order.
    const clusters = {
        'cbi-argon': {
            main: [
                ['', 'online_wallpaper mode', 'wide'],
                [_('Light mode','Clair'), 'primary transparency blur'],
                [_('Dark mode','Clair'), 'dark_primary transparency_dark blur_dark'],
                ['', '_save', 'wide']
            ]
        },
        'cbi-adguardhome': {
            general: [
                [_('Files and directories','Clair'), 'config_file work_dir'],
                [_('Service','Clair'), 'user group verbose advanced_settings']
            ]
        },
        'cbi-dockerd': {
            globals: [
                [_('Docker daemon','Clair'), 'ps_flags api_version data_root log_level'],
                [_('Network'), 'bip registry_mirrors hosts _luci_lan']
            ]
        },
        'cbi-luci_statistics': {
            main: [
                [_('Data collection','Clair'), 'Hostname FQDNLookup BaseDir Interval ReadThreads'],
                [_('Files and directories','Clair'), 'Include PluginDir PIDFile TypesDB']
            ]
        },
        'cbi-tailscale': {
            general: [
                [_('Routes and exit node','Clair'), 'accept_routes advertise_exit_node exit_node exit_node_allow_lan_access advertise_routes'],
                [_('Access and DNS','Clair'), 'fw_mode runwebclient nosnat shields_up ssh disable_magic_dns'],
                ['', '_setup_firewall', 'wide']
            ]
        },
        'cbi-ttyd': {
            main: [
                [_('Listener','Clair'), 'enable unix_sock port interface _unix_sock_path ipv6'],
                [_('Access and sessions','Clair'), 'credential uid gid readonly max_clients once'],
                [_('Terminal','Clair'), 'command signal url_arg client_option terminal_type debug'],
                [_('Web access','Clair'), 'check_origin ssl ssl_cert ssl_key ssl_ca index url_override']
            ]
        },
        'cbi-upnpd': {
            advanced: [
                [_('Connection','Clair'), 'use_stun stun_host stun_port secure_mode notify_interval port'],
                [_('Device and logs','Clair'), 'presentation_url uuid model_number serial_number system_uptime log_output upnp_lease_file']
            ]
        }
    };
    const shortNames = new Set(['uid','gid','signal','port','max_clients','Interval','ReadThreads',
        'notify_interval','stun_port','download','upload','gc','maxprocs','memlimit']);

    function kindOf(row, field) {
        if (one(field, ':scope > .cbi-checkbox > input[type=checkbox]')) return 'switch';
        if (one(field, '.cbi-dynlist')) return 'list';
        if (one(field, '.cbi-filebrowser, .open-file-browser, input[type=file]')) return 'file';
        if (one(field, 'textarea')) return 'editor';
        if (one(field, '.cbi-dropdown')) return 'picker';
        if (one(field, 'select')) return 'choice';
        if (one(field, '.cbi-radio, input[type=radio], input[type=checkbox]')) return 'options';
        if (one(field, 'input:not([type=hidden],[type=button],[type=submit],[type=reset])')) {
            return shortNames.has(row.dataset.name) || one(field,'input[type=number]') ? 'number' : 'input';
        }
        if (one(field, 'button, input[type=button], input[type=submit], .btn')) return 'action';
        if (one(field, 'output')) return 'read';
        return '';
    }

    function decorate(row) {
        const title = one(row, ':scope > .cbi-value-title');
        const field = one(row, ':scope > .cbi-value-field');
        if (!title || !field || !row.dataset.widget || one(row,'table, .table, .cbi-section, .cbi-tblsection')) return;
        const kind = kindOf(row,field);
        if (!kind) return;
        row.classList.add('cl-panel-option');
        row.dataset.clKind = kind;
        const hint = one(field, ':scope > .cbi-value-description');
        const parts = Array.from(field.children).filter(el =>
            !el.matches('.cbi-value-description, input[type=hidden], script, style'));
        if (parts.length !== 1) return;
        const control = parts[0];
        control.classList.add('cl-panel-control');
        row.classList.add('cl-panel-direct');
        if (kind === 'action' && !title.querySelector('a,button,input')) {
            const plain=el=>el.textContent.trim().replace(/\s+/g,' ');
            if (plain(title) && plain(title) === plain(control)) row.classList.add('cl-panel-repeat');
        }
        if (!hint || !hint.textContent.trim()) return;
        row.classList.add('cl-panel-context');
        if (kind === 'number' && !hint.children.length &&
            /^(?:秒|分钟|小时|毫秒|s|ms|seconds?|minutes?|hours?|[kmg]i?b)$/i.test(hint.textContent.trim()))
            row.classList.add('cl-panel-unit');
        if (!row.id) return;
        // Describe the actual editable element. Never replace the native
        // validation attributes or the association between label and input.
        const target = control.matches('input, textarea, select, button, .cbi-dropdown') ? control :
            one(control, 'input:not([type=hidden]),textarea,select,button');
        if (!target || target.hasAttribute('aria-describedby')) return;
        if (!hint.id) hint.id = 'cl-note-' + row.id;
        target.setAttribute('aria-describedby',hint.id);
    }

    function split(map, host, rows) {
        const key = host.getAttribute('data-tab') || 'main';
        const layout = clusters[map.id]?.[key];
        if (!layout || one(host, ':scope > .cl-panel-block')) return;
        const fields = new Map();
        for (const row of rows) {
            const name = row.dataset.name;
            if (!name) continue;
            if (!row.classList.contains('cl-panel-option')) return;
            if (!fields.has(name)) fields.set(name, []);
            fields.get(name).push(row);
        }
        const first = rows.find(row => row.dataset.name);
        if (!first) return;
        const groups = layout.map(([title,names,size]) => ({
            title, size, items:names.split(' ').flatMap(name => fields.get(name) || [])
        }));
        // A LuCI tab is empty when every *direct* child is hidden. Do not
        // introduce a wrapper around a pane that can become entirely hidden.
        if (groups.some(g=>!g.items.some(row=>!row.classList.contains('hidden') &&
            (!row.dataset.depends || row.dataset.depends==='[]')))) return;
        const included = new Set(groups.flatMap(g=>g.items));
        if (rows.some(row=>row.dataset.name && !included.has(row))) return;
        if (map.id === 'cbi-tailscale') {
            const note = rows.find(row=>!row.dataset.name && one(row,':scope > .cbi-value-field[style]'));
            if (note) {
                note.classList.add('cl-panel-guide');
                groups[groups.length-1].items.push(note);
            }
        }
        const boxes = groups.map(({title,size}) => {
            const box = element('section','cl-panel-block cl-rounded-surface');
            if (size) box.dataset.clSpan = size;
            if (title) box.append(element('h4','cl-panel-heading',title));
            return box;
        });
        first.before(...boxes);
        groups.forEach((group,i)=>boxes[i].append(...group.items));
        host.classList.add('cl-panel-split');
    }

    function fieldset(map,node) {
        const panes = all(node, ':scope > [data-tab]');
        const hosts = panes.length ? panes : [node];
        let handled = false;
        for (const host of hosts) {
            if (host.classList.contains('cl-panel-flow')) { handled = true; continue; }
            // The mount page mixes its native option rows and a separate
            // file systems table. Decorate the direct fields only.
            if (one(host,':scope > .cbi-tblsection, :scope > table, :scope > .table') &&
                !(map.id==='cbi-fstab' && host.closest('#cbi-fstab-global'))) continue;
            const rows = all(host, ':scope > .cbi-value');
            if (!rows.length) continue;
            for (const row of rows) decorate(row);
            const options = rows.filter(row => row.classList.contains('cl-panel-option'));
            if (!options.length) continue;
            handled = true;
            host.classList.add('cl-panel-flow');
            if (options.length===rows.length && options.length>1 &&
                    options.every(row => row.dataset.clKind==='read')) {
                host.classList.add('cl-panel-readouts');
            } else {
                split(map,host,rows);
            }
        }
        if (!handled) return false;
        node.classList.add('cl-panel-node');
        node.parentElement.classList.add('cl-panel-section');
        return true;
    }

    function observe(el,fn) {
        if (observed.has(el)) return;
        observed.add(el);
        new MutationObserver(() => { if(el.isConnected) fn(el); }).observe(el,{childList:true});
    }

    // DockerMan matches registries by row order. Preserve every table child
    // and cell index, including LuCI's native password and drag controls.
    function registryEditor(map) {
        const section = one(map, '[data-tab="auth"] [data-name="__auth__"] > #cbi-dockerd-auth');
        const table = section && one(section, ':scope > table.cbi-section-table');
        if (!table || !table.tBodies.length) return;
        const header = table.tHead?.querySelector('tr.cbi-section-table-titles:not(.cbi-section-table-filter)');
        const rows = Array.from(table.tBodies[0].rows);
        const names = ['username','password','serveraddress','token'];
        const matches = header?.cells.length === 5 && rows.length > 0 && rows.every(row =>
            row.hasAttribute('data-sid') && row.cells.length === 5 &&
            names.every((name,i)=>row.cells[i].dataset.name === name) &&
            row.cells[4].classList.contains('cbi-section-actions'));
        section.classList.toggle('cl-registry-editor',!!matches);
        observe(table.tBodies[0],()=>registryEditor(map));
        if (!matches) return;
        for (const [i,name] of names.entries()) {
            const heading = header.cells[i];
            if (!heading.id) heading.id = 'cl-registry-heading-' + name;
            for (const row of rows) {
                const cell = row.cells[i];
                if (!cell.dataset.title) cell.dataset.title = heading.textContent.trim();
                // Label the original input or combobox without touching
                // the widget value, its visibility toggle or permissions.
                const widget = one(cell, '.cbi-dropdown, input.cbi-input-text, input.cbi-input-password');
                if (widget && !widget.hasAttribute('aria-label') && !widget.hasAttribute('aria-labelledby'))
                    widget.setAttribute('aria-labelledby',heading.id);
            }
        }
    }

    // Keep the original labels, inputs and validation hints in each mode.
    // A single disclosure reveals the plugin's full help and default values.
    function argonAppearance(map) {
        const form = one(map,':scope > #cbi-argon-global > .cl-panel-split');
        if (!form || form.classList.contains('cl-argon-form')) return;
        form.classList.add('cl-argon-form');
        const title = one(form.parentElement,':scope > h3');
        const intro = one(map,':scope > .cbi-map-descr');
        if (title && intro && !one(intro,'a,button,input')) {
            const help = element('details','cl-argon-help');
            const summary = element('summary',null,_('Help','Clair'));
            const ids = all(form,'.cbi-value-description[id]').map(el=>el.id);
            if (ids.length) summary.setAttribute('aria-controls',ids.join(' '));
            title.after(help);
            help.append(summary,intro);
        }
        for (const heading of all(form,'.cl-panel-heading')) {
            const mode = heading.textContent.trim();
            if (!mode) continue;
            for (const label of all(heading.parentElement,'.cbi-value-title')) {
                if (label.childElementCount) continue;
                const text = label.textContent.trim();
                const prefix = ['['+mode+'] ',mode].find(part=>text.startsWith(part));
                if (!prefix || text===prefix) continue;
                label.replaceChildren(element('span','cl-panel-echo',prefix),text.slice(prefix.length));
            }
        }
        for (const input of all(form,':is([data-name="primary"],[data-name="dark_primary"]) input[type=text]')) {
            const field = input.parentElement;
            const update = () => {
                const valid = /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(input.value);
                if (valid) field.style.setProperty('--cl-argon-color',input.value);
                else field.style.removeProperty('--cl-argon-color');
                field.toggleAttribute('data-cl-swatch',valid);
            };
            input.addEventListener('input',update);
            input.addEventListener('change',update);
            update();
        }
        const upload = one(map,':scope > .cbi-section:has([data-name="_upload_bg"])');
        if (upload) {
            const heading = one(upload,':scope > h3');
            const note = one(upload,':scope > .cbi-section-descr');
            const field = one(upload,'[data-name="_upload_bg"] > .cbi-value-field');
            const label = one(upload,'[data-name="_upload_bg"] > .cbi-value-title');
            const hint = field && one(field,':scope > .cbi-value-description');
            const path = hint && one(hint,':scope > code:only-child');
            const name = label?.textContent.trim();
            const title = heading?.textContent.trim();
            if (name && title?.startsWith(name) && !heading.childElementCount) {
                const space = title.slice(name.length).trim();
                if (/^[（(].+[）)]$/.test(space)) {
                    heading.replaceChildren(name,element('span',null,space.slice(1,-1)));
                    label.classList.add('cl-panel-echo');
                }
            }
            // The plugin interpolates the upload directory as a code node.
            // Keep that exact path, including any local path customization.
            if (path && hint.textContent.trim()==='Files will be uploaded to '+path.textContent+'.')
                hint.replaceChildren(path);
            if (note && hint) field.insertBefore(note,hint);
            upload.classList.add('cl-argon-upload');
        }
        for (const button of all(map,'#cbi-filelist .cbi-button-remove:not([aria-label],[aria-labelledby])')) {
            const name = button.closest('tr')?.cells[0]?.textContent.trim();
            if (name) button.setAttribute('aria-label',button.textContent.trim()+' · '+name);
        }
    }

    function configure(map) {
        if (existing.has(map.id) || map.closest('.ap-root,.ns-root,.apm-page,.cl-overview')) return;
        observe(map,configure);
        if (map.id==='cbi-adguardhome' || map.id==='cbi-argon') localizePluginLabels(map);
        if (map.id==='cbi-dockerd') registryEditor(map);
        const nodes = all(map, '.cbi-section:not(.cbi-tblsection) > .cbi-section-node')
            .filter(n => n.closest('.cbi-map')===map &&
                !n.closest('table,.table,.cbi-tblsection,.cbi-value,.cl-system-layout,.cl-topic-layout'));
        const enhanced = nodes.filter(n => fieldset(map,n));
        if (!enhanced.length) return;
        map.classList.add('cl-panel-map');
        if (map.id==='cbi-argon') argonAppearance(map);
        // The plugin can supply the same heading in the toolbar, the map
        // title and the tab strip. Keep one visible instance of each title.
        const heading=one(map,':scope > h2');
        const firstTab=one(map,':scope > .cbi-tabmenu > li:first-child a');
        if (heading && firstTab && firstTab.textContent.trim()===heading.textContent.trim())
            heading.classList.add('cl-panel-echo');
        if (map.id==='cbi-dockerd' && one(map,'.cl-panel-section > .cbi-tabmenu [data-tab="globals"]') &&
            one(document,'#tabmenu .active a')) {
            heading?.classList.add('cl-panel-echo');
            one(map,'.cl-panel-section > h3')?.classList.add('cl-panel-echo');
        }
        if (map.id === 'cbi-attendedsysupgrade' && enhanced.length===2 &&
            !one(map,'table,.table,.cbi-tblsection')) map.classList.add('cl-panel-twins');
        if (map.id==='cbi-ttyd') {
            for (const section of all(map,'.cl-panel-section')) {
                if (all(section,':scope > .cl-panel-node').length===1 &&
                    one(section,':scope > h3 + .cbi-section-remove')) section.classList.add('cl-panel-instance');
            }
        }
    }

    // Keep each stock label in a single, extractable gettext call. The
    // original is also the lookup key for untranslated plugin text nodes.
    function pluginLabels(adguard, translate) {
        const _ = (source, context) => [source, translate(source, context)];
        return new Map(adguard ? [
            _('File System Access','Clair'),
            _('Configuration file','Clair'),
            _('Working directory','Clair'),
            _('Service user','Clair'),
            _('Service group','Clair'),
            _('Verbose logging','Clair'),
            _('Configuration file must be stored in its own directory, and not in \'/etc\'.','Clair'),
            _('Parent directory will be owned by the service user.','Clair'),
            _('If empty, defaults to','Clair'),
            _('Directory where filters, logs, and statistics are stored.','Clair'),
            _('Will be owned by the service user.','Clair'),
            _('User the service runs under.','Clair'),
            _('Group the service runs under.','Clair'),
            _('Read-only access','Clair'),
            _('Read-write access','Clair'),
            _('Files and directories that AdGuard Home should have read-only or read-write access to.','Clair'),
            _('Go environment variables that tune garbage collector and memory management.','Clair'),
            _('Modify at your own risk.','Clair'),
            _('Tunes the garbage collector\'s aggressiveness by setting the percentage of heap growth allowed before the next collection cycle triggers.','Clair'),
            _('The maximum number of operating system threads that can execute user-level Go code simultaneously.','Clair'),
            _('A soft memory cap for the Go runtime, allowing the garbage collector to run more frequently as usage approaches the limit to prevent Out-of-Memory (OOM) kills.','Clair'),
            _('unset and 100','Clair'),
            _('unset and matching the number of CPUs','Clair'),
            _('unset','Clair'),
            _('unknown version')
        ] : [
            _('Argon theme configuration','Clair'),
            _('Theme configuration','Clair'),
            _('Here you can set the blur and transparency of the login page of argon theme, and manage the background pictures and videos. Chrome is recommended.','Clair'),
            _('Wallpaper source','Clair'),
            _('Built-in','Clair'),
            _('Theme mode','Clair'),
            _('Follow system','Clair'),
            _('Light mode','Clair'),
            _('Dark mode','Clair'),
            _('[Light mode] Primary Color','Clair'),
            _('[Dark mode] Primary Color','Clair'),
            _('A HEX color (default: #5e72e4).','Clair'),
            _('A HEX Color (default: #483d8b).','Clair'),
            _('[Light mode] Transparency','Clair'),
            _('[Dark mode] Transparency','Clair'),
            _('0 transparent - 1 opaque (suggest: transparent: 0 or translucent preset: 0.5).','Clair'),
            _('0 transparent - 1 opaque (suggest: black translucent preset: 0.5).','Clair'),
            _('[Light mode] Frosted Glass Radius','Clair'),
            _('[Dark mode] Frosted Glass Radius','Clair'),
            _('Larger value will more blurred (suggest: clear: 1 or blur preset: 10).','Clair'),
            _('Save settings','Clair'),
            _('Save current settings','Clair'),
            _('You can upload files such as gif/jpg/mp4/png/webm/webp files, to change the login page background.','Clair'),
            _('Upload background','Clair'),
            _('Upload...','Clair'),
            _('Modified date','Clair'),
            _('No files found.','Clair'),
            _('Background file list','Clair')
        ]);
    }

    function localizePluginLabels(map) {
        const adguard = map.id === 'cbi-adguardhome';
        const labels = pluginLabels(adguard, _);
        if (adguard) {
            const output=one(map,'[data-name="_status"] output');
            if (output) {
                const localize=() => {
                    const span=one(output,'span');
                    if (!span || span.children.length) return;
                    if (span.textContent==='Running') span.textContent=_('Running','Clair');
                    else if (span.textContent==='Not running') span.textContent=_('Not running','Clair');
                };
                localize();
                observe(output,localize);
            }
        }
        for (const label of all(map, 'h2,h3,th,.cbi-value-title,.cbi-tabmenu a,.cbi-map-descr,.cbi-section-descr,.cbi-value-description,.cbi-tab-descr,.cbi-button,#cbi-filelist tr.placeholder em,[data-name="_version"] output')) {
            for (const node of label.childNodes) {
                if (node.nodeType!==Node.TEXT_NODE) continue;
                const raw=node.data.trim();
                let text=labels.get(raw);
                if (!text && adguard && label.matches('.cbi-value-description,.cbi-tab-descr')) {
                    // These hints contain multiple sentences and literal default paths.
                    text=raw;
                    for (const [source,translation] of labels)
                        if (source.length>20 || source.startsWith('unset'))
                            text=text.replace(source,()=>translation);
                }
                if (!text && !adguard && label.matches('h3')) {
                    const match=/^Upload background \(available space: ([\d., ]+[a-z]+)\)$/i.exec(raw);
                    if (match) text=_('Upload background (available space: %s)','Clair').replace('%s',match[1]);
                }
                if (text && text!==raw) node.data=node.data.replace(raw,()=>text);
            }
        }
        if (!adguard) for (const option of all(map,'[data-name="online_wallpaper"] option,[data-name="mode"] option')) {
            const label=labels.get(option.label);
            if (label && option.label!==label) option.label=label;
        }
        if (!adguard) pageHeadings(map.parentElement);
    }

    function pageHeadings(view) {
        const key=el=>(el?.textContent || '').replace(/[\s\-–—·:：]/g,'').toLowerCase();
        const title=key(document.getElementById('cl-title'));
        const tab=key(one(document,'#tabmenu .active > a'));
        const map=one(view,':scope > .cbi-map');
        const heading=map && one(map,':scope > h2');
        if (!heading || !title) return;
        if ([title,tab,title+tab].includes(key(heading)))
            heading.classList.add('cl-panel-echo-title');
        const subsection=one(map,':scope > #cbi-firewall-redirect > h3');
        if (tab && key(subsection)===tab) subsection.classList.add('cl-panel-echo-title');
        for (const section of all(map,':scope > #cbi-firewall-redirect, :scope > #cbi-system-led'))
            section.classList.add('cl-panel-empty-row');
        observe(map,()=>pageHeadings(view));
    }

    // Keep native sort cells and button identities even when DockerMan
    // replaces all rows during a poll. Names come from LuCI's table schema.
    const dockerColumns = {
        container:'cid State Networks Ports Command Created',
        image:'_selected RepoTags Containers Size Created _id',
        network:'_shortId Name Labels _container Driver _interface _subnet _gateway',
        volume:'_name Labels Driver Containers Mountpoint CreatedAt'
    };
    function dockerButton(button,name) {
        if (!button || !name) return;
        button.dataset.clOp=name;
        if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label',name);
    }
    // Only the known DockerMan container toolbar gets a disclosure. Native
    // buttons retain their parent, listeners, enabled state and confirmations.
    const expandedContainers=new Set();
    function containerActions(cell) {
        const bar=one(cell,':scope > div');
        if (!bar || one(bar,'.cl-docker-more')) return;
        const buttons=all(bar,':scope > button[title]');
        if (buttons.length<5 || !buttons[0].matches('.view') || !buttons[1].matches('.edit')) return;
        const more=element('button','cl-docker-more');
        more.type='button';
        const id=one(cell.parentElement,'td[data-name=cid] a[href*="container/"]')?.getAttribute('href');
        const expand=open=>{
            more.setAttribute('aria-expanded',String(open));
            more.textContent=open ? _('Hide') : _('More…');
            if (id) open ? expandedContainers.add(id) : expandedContainers.delete(id);
        };
        expand(expandedContainers.has(id));
        more.addEventListener('click',()=>expand(more.getAttribute('aria-expanded')!=='true'));
        bar.addEventListener('keydown',event=>{
            if (event.key!=='Escape' || more.getAttribute('aria-expanded')!=='true') return;
            expand(false);
            more.focus({preventScroll:true});
        });
        buttons[2].before(more);
    }
    function dockerRows(section,type) {
        const table=one(section,':scope > table');
        const body=table?.tBodies[0];
        if (!body) return;
        observe(body,()=>dockerRows(section,type));
        const keys=dockerColumns[type].split(' ');
        const rows=Array.from(body.rows);
        const supported=rows.length>0 && rows.every(row =>
            row.cells.length===keys.length+1 && keys.every((key,i)=>row.cells[i].dataset.name===key) &&
            one(row.cells[keys.length],'button[title]'));
        if (!supported) {
            delete section.dataset.clDockerList;
            if (table.dataset.clNativeTable==='docker') delete table.dataset.clNativeTable;
            return;
        }
        section.dataset.clDockerList=type;
        table.dataset.clNativeTable='docker';
        // Make breaks in LuCI's summary text into separate flex items.
        // Leave all table rows, native cells and existing break nodes in place.
        for (const footer of all(table,'tfoot td:has(> br)')) {
            for (const part of Array.from(footer.childNodes)) {
                if (part.nodeType!==Node.TEXT_NODE || !part.data.trim()) continue;
                const value=document.createElement('span');
                part.before(value);
                value.append(part);
            }
        }
        const nameOfTag=_('Tags');
        const selectImage=_('Select image','Clair');
        if (type==='image') {
            const header=table.tHead?.rows[0];
            if (header) {
                for(const [i,text] of [[0,selectImage],[1,nameOfTag]]) {
                    if (header.cells[i] && !header.cells[i].children.length &&
                        header.cells[i].textContent.trim()!==text) header.cells[i].textContent=text;
                }
            }
        }
        for (const row of rows) {
            const actions=row.cells[keys.length];
            actions.classList.add('cl-docker-actions');
            for (const button of all(actions,'button[title]')) {
                let label=button.title.replace(/ this container$/i,'').replace(/(?:此|该|这个)容器$/,'');
                if (button.classList.contains('kill')) label=_('Kill');
                if (button.matches('.important.remove')) label=_('Force remove','Clair');
                if (button.matches('.remove:not(.important)')) label=_('Remove');
                dockerButton(button,label);
            }
            if (type==='container') containerActions(actions);
            for (const cell of row.cells) {
                if (cell.dataset.name==='RepoTags') cell.dataset.title=nameOfTag;
                if (cell.dataset.name==='Labels') {
                    cell.dataset.title=cell.dataset.title?.replace(/\s*🏷️?$/u,'') || nameOfTag;
                    const output=one(cell,'output');
                    output?.classList.toggle('cl-no-labels',!output.children.length && output.textContent.trim()==='null');
                }
                if (cell.dataset.name==='_selected') {
                    const input=one(cell,'input[type=checkbox]');
                    if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label',selectImage);
                }
            }
        }
        const add=one(section,':scope > .cbi-section-create > button');
        if (add) dockerButton(add,type==='image'?_('Upload'):_('Create'));
    }

    function dockerPage(view,kind) {
        const map=one(view,':scope > .cbi-map');
        if (!map) return;
        observe(map,()=>dockerPage(view,kind));
        map.dataset.clDocker=kind;
        const output=one(map,'#inspect-output-text');
        if (output && !output.hasAttribute('placeholder')) {
            output.placeholder=' ';
            const title=output.previousElementSibling?.textContent.trim();
            if (title && !output.hasAttribute('aria-label')) output.setAttribute('aria-label', title);
        }
        if (kind==='overview') {
            const icon=one(map,'a > div > div > img[src*="/dockerman/"],a > div > div > img[data-pv-src*="/dockerman/"]');
            const badges=icon?.closest('a')?.parentElement;
            if (badges && badges.parentElement===map) badges.classList.add('cl-docker-summary');
            return;
        }
        if (kind==='events') {
            const start=one(map,'#event-from-date');
            const filters=start?.closest('.cbi-section-node');
            if (!filters) return;
            filters.classList.add('cl-event-controls');
            for (const input of all(filters,'select[id], input[type=datetime-local]')) {
                const label=one(input.closest('.cbi-value'),'.cbi-value-title');
                if (label && !label.htmlFor) label.htmlFor=input.id;
            }
            const zero=start.parentElement.lastElementChild;
            if (zero.matches('button') && zero.textContent.trim()==='0') {
                zero.textContent=_('From 1970','Clair');
                zero.title=_('Reset start to 1970-01-01 00:00','Clair');
            }
            return;
        }
        const type=kind.slice(0,-1);
        const list=one(map,':scope > #cbi-json-'+type);
        if (list && dockerColumns[type]) dockerRows(list,type);
        for (const section of all(map,':scope > .cbi-tblsection')) {
            const name=section.id.replace('cbi-json-','');
            if (!['pull','push','build','import','prune'].includes(name)) continue;
            section.dataset.clDockerTool=name;
            const table=one(section,':scope > table');
            if (table) table.dataset.clNativeTable='docker';
            const actions={
                _pull:_('Pull','Clair'),_push:_('Push','Clair'),_build:_('Build','Clair'),
                _import:_('Import','Clair'),_delete_cache:_('Clean build cache','Clair'),
                _prune:kind==='containers'?_('Prune stopped containers','Clair'):_('Prune','Clair'),
                _export:_('Save locally','Clair')
            };
            for (const cell of all(section,'td[data-name]')) {
                const action=one(cell,'output > button');
                if (action) dockerButton(action,actions[cell.dataset.name]);
                const input=one(cell,'input.cbi-input-text,.cbi-dropdown');
                if (input && !input.hasAttribute('aria-label'))
                    input.setAttribute('aria-label',input.placeholder || one(section,'h3')?.textContent || name);
            }
        }
    }

    function graphControls(view) {
        for(const select of all(view,'p.controls > .nowrap > select:is([data-name=host],[data-name=timespan],[data-name=refresh])')) {
            const action=select.nextElementSibling;
            if (!action?.matches('button')) continue;
            if (action.childNodes.length===1 && action.firstChild.nodeType===Node.TEXT_NODE)
                action.firstChild.data=action.firstChild.data.replace(/\s*»\s*$/,'');
            if (!select.hasAttribute('aria-label') && !select.hasAttribute('aria-labelledby') && !select.labels?.length)
                select.setAttribute('aria-label',action.textContent.trim());
            if (select.dataset.name!=='timespan') continue;
            // LuCI reads option.value from its text node. Change only the
            // visible label of known RRD periods and keep custom spans intact.
            for (const option of select.options) {
                if (option.hasAttribute('label')) continue;
                const m=/^(\d+)(minute|hour|day|week|month|year)s?$/.exec(option.value);
                if (!m) continue;
                try {
                    const fmt=new Intl.NumberFormat(document.documentElement.lang.replace(/_/g,'-'),{
                        style:'unit', unit:m[2], unitDisplay:'long', useGrouping:false
                    });
                    option.label=fmt.format(Number(m[1])).replace(/(\d)(?=[\u3400-\u9fff])/u,'$1 ');
                } catch (_) { /* Keep the native value in browsers without unit formatting. */ }
            }
        }
    }
    function prepare() {
        const b = document.body;
        const path = b?.dataset.route || b?.dataset.page || '';
        // Exempt the pages with dedicated layouts, not whole categories.
        // A new plugin can register the same form under any LuCI menu.
        if (!b?.classList.contains('cl-app') ||
            /^admin-status-(?:overview|routesj?|processes|iptables|nftables|logs|realtime|ap-monitor|betterdpi)(?:-|$)/.test(path) ||
            /^admin-network-(?:network|interfaces|dhcp|dns|diagnostics|firewall(?:-(?:zones|rules|snats|ipsets|custom))?)$/.test(path) ||
            /^admin-system-(?:system|package-manager)$/.test(path)) return;
        const view = document.getElementById('view');
        if (!view) return;
        observe(view,prepare);
        if (path==='admin-statistics-graphs') return graphControls(view);
        const docker=/^admin-services-dockerman-(overview|containers|images|volumes|networks|events)$/.exec(path);
        if (docker) return dockerPage(view,docker[1]);
        if (path==='admin-system-leds' || path==='admin-network-firewall-forwards') {
            for (const el of all(document,'#tabmenu,#cl-title')) observe(el,()=>pageHeadings(view));
            return pageHeadings(view);
        }
        for (const map of all(view, ':scope > .cbi-map[id^="cbi-"]')) configure(map);
    }
    document.addEventListener('luci-loaded',prepare);
    document.addEventListener('clair-preview-ready',prepare);
    prepare();
})();
