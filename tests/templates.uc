// Run with ucode from an extracted package root. The templates are exercised
// without requesting an authenticated page, writing UCI, or supplying credentials.
import { entityencode, striptags } from 'html';

const path = 'usr/share/ucode/luci/template/';
const env = proto({
    theme: 'clair', media: '/luci-static/clair', resource: '/luci-static/resources',
    ctx: { path: ['admin','status','overview'], request_path: ['admin','status','overview'] },
    dispatcher: { lang: 'zh_cn', build_url: (...a) => '/cgi-bin/luci/' + join('/', a), lookup: () => true },
    http: { prepare_content: () => true },
    ubus: { call: () => ({ hostname: 'Router <abc> & "Test"', rootfs_type: 'initramfs' }) },
    version: { disturl: 'https://openwrt.org', distname: 'OpenWrt', distversion: '25.12', distrevision: 'r0', luciname: 'LuCI', luciversion: '26' },
    _: s => s, entityencode, striptags, dispatched: { title: 'Overview' },
    pkgs_update_time: 123
}, global);
function runTemplate(name, args) {
    const fun = loadfile(path + name + '.ut', { raw_mode: false });
    call(fun, null, proto(args ?? {}, env));
}
env.include = runTemplate;
function check(name, params, required, forbidden) {
    const s = render(() => runTemplate('themes/clair/' + name, params));
    for (let term in required) if (index(s, term) < 0) die('Missing ' + term + ' on ' + name);
    for (let term in forbidden) if (index(s,term) >= 0) die('Unexpected ' + term + ' on ' + name);
    print(name + ' OK, ' + length(s) + ' bytes\n');
}
check('header', {}, ['id="cl-side"','id="indicators"','shell.js','id="tabmenu"','initramfs',entityencode('<abc>', true)], ['<abc>']);
check('header', { blank_page: true }, ['cbi.js'], ['id="cl-side"','shell.js','rates.js','id="indicators"']);
check('footer', {}, ['</main>', '</html>', 'OpenWrt'], ['Argon']);
check('sysauth', { duser: 'root' }, ['class="cl-login"', 'name="luci_username"', 'name="luci_password"', 'method="post"', '</html>'], ['id="cl-side"', 'shell.js', 'cl-login-error', '<abc>']);
check('sysauth', { duser: 'root', fuser: 'wrong' }, ['id="cl-login-error"', 'Invalid username', 'autocomplete="current-password"'], ['wrong']);
// The login and authenticated views use the same versioned assets. Keep
// LuCI bootstrap and plugin-only resources out of the sign-in response.
const common = [ 'mark.svg', 'icon-16.png', 'icon-32.png', 'pinned.svg', 'touch-icon.png',
    'rel="mask-icon"', 'rel="apple-touch-icon"', 'sizes="any"', 'sizes="180x180"',
    'cascade.css', 'optics.css', 'light.js', 'motion.css', 'motion.js' ];
check('sysauth', {}, common, [ 'widgets.css', 'panels.css', 'tables.css', 'live-values.css',
    'readings.css', 'shell.js', 'rates.js', 'cl-backdrop', 'cbi.js', '/admin/translations/' ]);
const modules = {
    details: ['details.js'],
    tables: ['tables.css','tables.js'],
    panels: ['panels.css','panels.js'],
    overview: ['jacks.css','readings.css','uplinks.css','cpu.js','uplinks.js'],
    leases: ['leases.css','leases.js'],
    network: ['network.css','network.js'],
    tools: ['tools.css'],
    zones: ['tools.js'],
    rules: ['firewall-lists.css','firewall-lists.js'],
    inspect: ['inspect.css','inspect.js'],
    plugins: ['plugins.css','plugins.js'],
    openclash: ['openclash.css','openclash.js'],
    live: ['live-values.css']
};
for (let sample in [
    ['status/overview', 'overview leases'],
    ['status/logs/syslog', 'details inspect'],
    ['status/routesj', 'details inspect'],
    ['status/realtime/load', 'details tables inspect live'],
    ['status/realtime/connections', 'details tables inspect live'],
    ['status/nftables/iptables', 'details inspect'],
    ['status/ap-monitor/config', 'details live'],
    ['status/betterdpi/traffic', 'details live'],
    ['network/network', 'details network'],
    ['network/dhcp', 'details network leases'],
    ['network/dns', 'details tables network'],
    ['network/diagnostics', 'details tools zones'],
    ['network/firewall/zones', 'details tools zones'],
    ['network/firewall/forwards', 'details tables panels tools rules'],
    ['network/firewall/rules', 'details tables tools rules'],
    ['network/firewall/custom', 'details tables tools rules'],
    ['network/firewall/third-party', 'details tables panels tools'],
    ['network/wireless', 'details tables panels'],
    ['system/system', 'details tables'],
    ['system/package-manager', 'details plugins'],
    ['system/startup', 'details tables panels'],
    ['services/tailscale', 'details panels plugins live'],
    ['services/openclash/client', 'details panels tables openclash live'],
    ['services/dockerman/containers', 'details panels tables'],
    ['statistics/collectd', 'details panels tables'],
    ['services/third-party', 'details panels tables'],
    ['status/third-party', 'details panels tables']
]) {
    env.ctx.path = split('admin/' + sample[0], '/');
    // Verify that an alias or the landing page uses the dispatched view.
    env.ctx.request_path = [ 'admin' ];
    const required = [ 'widgets.css','facets.css','switches.css','switches.js','shell.js','rates.js','cl-backdrop',
        'details.css','/admin/translations/','cbi.js','data-page="admin"' ];
    const forbidden = [];
    for (let asset in common) push(required, asset);
    for (let group, assets in modules) {
        const included = index(' ' + sample[1] + ' ', ' ' + group + ' ') >= 0;
        for (let asset in assets) push(included ? required : forbidden, asset);
    }
    check('header', {}, required, forbidden);
}
check('header', { node: { css: 'vendor.css' }, css: '.vendor{color:inherit}' },
    ['vendor.css', '.vendor{color:inherit}', 'panels.css', 'tables.css'], []);
env.dispatcher.lang = 'ar';
check('header', {}, ['dir="rtl"'], []);
