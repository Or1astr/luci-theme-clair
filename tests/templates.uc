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
check('header', { blank_page: true }, ['cbi.js'], ['id="cl-side"','shell.js','id="indicators"']);
check('footer', {}, ['</main>', '</html>', 'OpenWrt'], ['Argon']);
check('sysauth', { duser: 'root' }, ['class="cl-login"', 'name="luci_username"', 'name="luci_password"', 'method="post"', '</html>'], ['id="cl-side"', 'shell.js', 'cl-login-error', '<abc>']);
check('sysauth', { duser: 'root', fuser: 'wrong' }, ['id="cl-login-error"', 'Invalid username', 'autocomplete="current-password"'], ['wrong']);
check('header', {}, ['motion.css','tables.css','panels.js','uplinks.js','leases.css','leases.js','inspect.js'], ['plugins.js','network.js']);
for (let route in [['status','overview'],['status','realtime','load'],['network','firewall','zones'],['network','firewall','forwards'],['network','dhcp'],['network','network'],['services','tailscale'],['services','openclash','client'],['system','package-manager'],['statistics','collectd']]) {
    env.ctx.path = ['admin',route[0],route[1]];
    if (route[2]) push(env.ctx.path,route[2]);
    env.ctx.request_path = env.ctx.path;
    const shared = ['motion.js','motion.css','tables.js','panels.js'];
    const absent = [];
    push(route[0]=='status' ? shared : absent,'inspect.js');
    push(route[1]=='overview' ? shared : absent,'uplinks.js','rates.js');
    push(route[1]=='firewall' ? shared : absent,'firewall-lists.js','firewall-lists.css');
    push((route[0]=='status'||route[0]=='network') ? shared : absent,'readings.css');
    push((route[0]=='status'||route[0]=='services') ? shared : absent,'live-values.css');
    push((route[1]=='dhcp'||route[1]=='overview') ? shared : absent,'leases.js');
    push(route[0]=='network' ? shared : absent,'network.js');
    push((route[0]=='services'||route[0]=='system') ? shared : absent,'plugins.js');
    push(route[1]=='openclash' ? shared : absent,'openclash.css','openclash.js');
    check('header', {}, shared, absent);
}
env.dispatcher.lang = 'ar';
check('header', {}, ['dir="rtl"'], []);
