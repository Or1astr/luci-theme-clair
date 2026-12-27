/* SPDX-License-Identifier: Apache-2.0
 * Enhance standard LuCI fields after the form has been rendered. The
 * form, tab strip, input widgets and their event handlers stay intact.
 */
(() => {
    'use strict';

    const one = (el, selector) => el.querySelector(selector);
    const all = (el, selector) => Array.from(el.querySelectorAll(selector));
    const observed = new WeakSet();
    const existing = new Set(['cbi-system', 'cbi-network', 'cbi-dhcp', 'cbi-firewall',
        'cbi-ap_monitor', 'cbi-ap-monitor', 'cbi-netify-stats', 'cbi-betterdpi']);
    const words = (english,chinese) => /^zh/i.test(document.documentElement.lang) ?
        chinese : typeof window._ === 'function' ? window._(english) : english;

    // Only these well-known collections have semantic relationships beyond
    // the structure supplied by the plugin. Unknown options stay in order.
    const clusters = {
        'cbi-adguardhome': {
            general: [
                ['Files and directories', '文件与目录', 'config_file work_dir'],
                ['Service', '服务', 'user group verbose advanced_settings']
            ]
        },
        'cbi-dockerd': {
            globals: [
                ['Docker daemon', '守护进程', 'ps_flags api_version data_root log_level'],
                ['Network', '网络连接', 'bip registry_mirrors hosts _luci_lan']
            ]
        },
        'cbi-luci_statistics': {
            main: [
                ['Data collection', '数据采集', 'Hostname FQDNLookup BaseDir Interval ReadThreads'],
                ['Files and directories', '文件与目录', 'Include PluginDir PIDFile TypesDB']
            ]
        },
        'cbi-tailscale': {
            general: [
                ['Routes and exit node', '路由与出口节点', 'accept_routes advertise_exit_node exit_node exit_node_allow_lan_access advertise_routes'],
                ['Access and DNS', '访问控制与 DNS', 'fw_mode runwebclient nosnat shields_up ssh disable_magic_dns'],
                ['', '', '_setup_firewall', 'wide']
            ]
        },
        'cbi-ttyd': {
            main: [
                ['Listener', '监听', 'enable unix_sock port interface _unix_sock_path ipv6'],
                ['Access and sessions', '访问与会话', 'credential uid gid readonly max_clients once'],
                ['Terminal', '终端', 'command signal url_arg client_option terminal_type debug'],
                ['Web access', '网页访问', 'check_origin ssl ssl_cert ssl_key ssl_ca index url_override']
            ]
        },
        'cbi-upnpd': {
            advanced: [
                ['Connection', '连接', 'use_stun stun_host stun_port secure_mode notify_interval port'],
                ['Device and logs', '设备与日志', 'presentation_url uuid model_number serial_number system_uptime log_output upnp_lease_file']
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
        if (!layout || one(host, ':scope > .cl-panel-block')) return false;
        const groups = layout.map(([en,zh,names,size]) => {
            const nameset = names.split(' ');
            return {title:words(en,zh),size,items:nameset.flatMap(name => rows.filter(r=>r.dataset.name===name))};
        });
        // A LuCI tab is empty when every *direct* child is hidden. Do not
        // introduce a wrapper around a pane that can become entirely hidden.
        if (groups.some(g=>!g.items.some(row=>!row.classList.contains('hidden') &&
            (!row.dataset.depends || row.dataset.depends==='[]')))) return false;
        const included = new Set(groups.flatMap(g=>g.items));
        if (rows.some(row=>row.dataset.name && !included.has(row))) return false;
        if (groups.some(g=>g.items.some(row=>!row.classList.contains('cl-panel-option')))) return false;
        if (map.id === 'cbi-tailscale') {
            const note = rows.find(row=>!row.dataset.name && one(row,':scope > .cbi-value-field[style]'));
            if (note) {
                note.classList.add('cl-panel-guide');
                groups[groups.length-1].items.push(note);
            }
        }
        const first = rows.find(row=>included.has(row));
        if (!first) return false;
        const fragment = document.createDocumentFragment();
        for (const group of groups) {
            const box = document.createElement('section');
            box.className = 'cl-panel-block cl-rounded-surface';
            if (group.size) box.dataset.clSpan = group.size;
            if (group.title) {
                const caption = document.createElement('h4');
                caption.className = 'cl-panel-heading';
                caption.textContent = group.title;
                box.append(caption);
            }
            fragment.append(box);
        }
        const boxes = Array.from(fragment.children);
        first.before(fragment);
        groups.forEach((group,i)=>boxes[i].append(...group.items));
        host.classList.add('cl-panel-split');
        return true;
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

    function configure(map) {
        if (existing.has(map.id) || map.closest('.ap-root,.ns-root,.apm-page,.cl-overview')) return;
        observe(map,configure);
        if (map.id==='cbi-dockerd') registryEditor(map);
        const nodes = all(map, '.cbi-section:not(.cbi-tblsection) > .cbi-section-node')
            .filter(n => n.closest('.cbi-map')===map &&
                !n.closest('table,.table,.cbi-tblsection,.cbi-value,.cl-system-layout,.cl-topic-layout'));
        const enhanced = nodes.filter(n => fieldset(map,n));
        if (!enhanced.length) return;
        map.classList.add('cl-panel-map');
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

    // Older packages occasionally ship without a Chinese catalogue. Add
    // missing UI strings to LuCI's existing dictionary only on those two
    // views. Keep packaged translations, form values and user content intact.
    function pluginLanguage(route) {
        if (!/^zh(?:$|[-_](?:cn|sg|hans)\b)/i.test(document.documentElement.lang) ||
            typeof window.sfh!=='function') return;
        const adguard=route==='admin-services-adguardhome';
        if (!adguard && route!=='admin-system-argon-config') return;
        const labels=adguard ? {
            'Running':'正在运行', 'Not running':'未运行', 'Version':'版本', 'Service Status':'服务状态',
            'File System Access':'文件访问权限', 'Configuration file':'配置文件', 'Working directory':'工作目录',
            'Service user':'运行用户', 'Service group':'运行用户组', 'Verbose logging':'详细日志',
            'Path must be absolute.':'请填写绝对路径。',
            'Path must not end with a slash.':'路径末尾不能是斜杠。',
            "Configuration file must be stored in its own directory, and not in '/etc'.":'请将配置文件放在独立目录中，不能直接放在 /etc 下。',
            'Parent directory will be owned by the service user.':'上级目录将归运行用户所有。',
            'If empty, defaults to':'留空时使用',
            'Directory where filters, logs, and statistics are stored.':'过滤规则、日志和统计数据的存放位置。',
            'Will be owned by the service user.':'此目录将归运行用户所有。',
            'User the service runs under.':'运行此服务的用户。',
            'Group the service runs under.':'运行此服务的用户组。',
            'Read-only access':'只读访问', 'Read-write access':'读写访问',
            'Files and directories that AdGuard Home should have read-only or read-write access to.':'允许 AdGuard Home 读取或修改的文件与目录。',
            'Go environment variables that tune garbage collector and memory management.':'用于调整垃圾回收与内存管理的 Go 环境变量。',
            'Modify at your own risk.':'请谨慎修改。',
            "Tunes the garbage collector's aggressiveness by setting the percentage of heap growth allowed before the next collection cycle triggers.":'设置触发下一次垃圾回收前允许的堆内存增长百分比。',
            'The maximum number of operating system threads that can execute user-level Go code simultaneously.':'可同时执行用户级 Go 代码的操作系统线程数上限。',
            'A soft memory cap for the Go runtime, allowing the garbage collector to run more frequently as usage approaches the limit to prevent Out-of-Memory (OOM) kills.':'Go 运行时的内存软上限。接近上限时会加快垃圾回收，降低进程因内存不足被终止的风险。',
            'unset and 100':'默认值 100', 'unset and matching the number of CPUs':'与 CPU 数量相同的默认值',
            'unset':'默认设置', 'unknown version':'未知版本'
        } : {
            'Argon theme configuration':'Argon 设置', 'Theme configuration':'主题外观',
            'Here you can set the blur and transparency of the login page of argon theme, and manage the background pictures and videos. Chrome is recommended.':'调整 Argon 登录页的模糊程度和透明度，管理背景图片与视频。建议使用 Chrome。',
            'Wallpaper source':'壁纸来源', 'Built-in':'内置', 'Theme mode':'外观模式',
            'Follow system':'跟随系统', 'Light mode':'浅色', 'Dark mode':'深色',
            '[Light mode] Primary Color':'浅色主色', '[Dark mode] Primary Color':'深色主色',
            'A HEX color (default: #5e72e4).':'十六进制颜色值，默认为 #5e72e4。',
            'A HEX Color (default: #483d8b).':'十六进制颜色值，默认为 #483d8b。',
            'valid HEX color value':'有效的十六进制颜色值', 'Expecting: %s':'请输入%s',
            '[Light mode] Transparency':'浅色透明度', '[Dark mode] Transparency':'深色透明度',
            '0 transparent - 1 opaque (suggest: transparent: 0 or translucent preset: 0.5).':'0 表示完全透明，1 表示不透明。建议使用 0 或 0.5。',
            '0 transparent - 1 opaque (suggest: black translucent preset: 0.5).':'0 表示完全透明，1 表示不透明。建议使用 0.5 的半透明黑色。',
            '[Light mode] Frosted Glass Radius':'浅色模糊半径', '[Dark mode] Frosted Glass Radius':'深色模糊半径',
            'Larger value will more blurred (suggest: clear: 1 or blur preset: 10).':'数值越大越模糊。清晰效果建议设为 1，模糊效果建议设为 10。',
            'Save settings':'保存设置', 'Save current settings':'保存当前设置',
            'Upload background (available space: %1024.2mB)':'上传背景（可用空间 %1024.2mB）',
            'You can upload files such as gif/jpg/mp4/png/webm/webp files, to change the login page background.':'可上传 GIF、JPG、MP4、PNG、WebM 或 WebP 文件作为登录页背景。',
            'Upload background':'上传背景', 'Files will be uploaded to <code>%s</code>.':'文件将上传到 <code>%s</code>。',
            'Upload...':'上传…', 'Failed to upload file: %s.':'文件 %s 上传失败。',
            'Modified date':'修改日期', 'No files found.':'暂无文件。', 'Background file list':'背景文件'
        };
        const catalogue=window.TR || (window.TR={});
        for (const [original,translated] of Object.entries(labels)) {
            const key=window.sfh(original.trim().replace(/[ \t\n]+/g,' '));
            if (!catalogue[key] || catalogue[key]===original) catalogue[key]=translated;
        }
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
        const nameOfTag=words('Tags','标签');
        const selectImage=words('Select image','选择镜像');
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
                if (button.classList.contains('kill')) label=words('Kill','强制终止');
                if (button.matches('.important.remove')) label=words('Force remove','强制删除');
                if (button.matches('.remove:not(.important)')) label=words('Remove','删除');
                dockerButton(button,label);
            }
            for (const cell of Array.from(row.cells).slice(0,-1)) {
                const output=one(cell,'output');
                if (cell.dataset.name==='RepoTags') cell.dataset.title=nameOfTag;
                if (cell.dataset.name==='Labels') cell.dataset.title=cell.dataset.title?.replace(/\s*🏷️?$/u,'') || nameOfTag;
                if (cell.dataset.name==='Labels' && output)
                    output.classList.toggle('cl-no-labels',!output.children.length && output.textContent.trim()==='null');
                if (cell.dataset.name==='_selected') {
                    const input=one(cell,'input[type=checkbox]');
                    if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label',selectImage);
                }
            }
        }
        const add=one(section,':scope > .cbi-section-create > button');
        if (add) dockerButton(add,type==='image'?words('Upload','上传'):words('Create','创建'));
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
            for (const action of all(filters,'input[type=datetime-local] + button')) {
                if (/^zh[-_]?(cn|hans)?$/i.test(document.documentElement.lang) && /^(立刻|Now)$/.test(action.textContent.trim()))
                    action.textContent='当前时间';
            }
            for (const input of all(filters,'select[id], input[type=datetime-local]')) {
                const label=one(input.closest('.cbi-value'),'.cbi-value-title');
                if (label && !label.htmlFor) label.htmlFor=input.id;
            }
            const zero=start.parentElement.lastElementChild;
            if (zero.matches('button') && zero.textContent.trim()==='0') {
                zero.textContent=words('From 1970','从 1970 年起');
                zero.title=words('Reset start to 1970-01-01 00:00','将起始时间设为 1970-01-01 00:00');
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
            const title=one(section,':scope > h3');
            if (name==='import' && title?.textContent==='导入配置信息') title.textContent='导入镜像';
            const table=one(section,':scope > table');
            if (table) table.dataset.clNativeTable='docker';
            const actions={
                _pull:words('Pull','拉取'),_push:words('Push','推送'),_build:words('Build','构建'),
                _import:words('Import','导入'),_delete_cache:words('Clean build cache','清理构建缓存'),
                _prune:kind==='containers'?words('Prune stopped containers','清理已停止容器'):words('Prune','清理未使用项'),
                _export:words('Save locally','保存到本地')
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
        const chinese=/^zh/i.test(document.documentElement.lang);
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
            const units={minute:'分钟',hour:'小时',day:'天',week:'周',month:'个月',year:'年'};
            for (const option of select.options) {
                if (option.hasAttribute('label')) continue;
                const m=/^(\d+)(minute|hour|day|week|month|year)s?$/.exec(option.value);
                if (m && (chinese || /^en/i.test(document.documentElement.lang)))
                    option.label=m[1]+' '+(chinese ? units[m[2]] : m[2]+(m[1]==='1'?'':'s'));
            }
        }
    }
    function prepare() {
        const b = document.body;
        const path = b?.dataset.route || b?.dataset.page || '';
        if (!b?.classList.contains('cl-app') || /^admin-status(?:-|$)/.test(path) ||
            (/^admin-network(?:-|$)/.test(path) && path!=='admin-network-firewall-forwards') ||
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
    pluginLanguage(document.body?.dataset.route || document.body?.dataset.page);
    document.addEventListener('luci-loaded',prepare);
    document.addEventListener('clair-preview-ready',prepare);
    prepare();
})();
