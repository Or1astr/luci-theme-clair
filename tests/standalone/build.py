#!/usr/bin/env python3
"""Bundle synthetic LuCI view captures into a self-contained, networkless HTML file."""
import argparse
import base64
import hashlib
import json
import mimetypes
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = ROOT / '.work'
THEME = ROOT / 'htdocs/luci-static/clair'
ICONS = WORK / 'lab/www/luci-static/resources/icons'

# Only review captures made from tests/lab/serve.py are eligible.
VIEWS = {
    'login': ('登录', ''),
    'overview': ('概览', 'status/overview'),
    'tailscale': ('Tailscale', 'services/tailscale'),
    'packages': ('软件包', 'system/package-manager'),
    'startup': ('启动项', 'system/startup'),
    'ttyd': ('终端设置', 'services/ttyd/config'),
    'collectd': ('Collectd', 'statistics/collectd'),
    'upnp': ('UPnP', 'services/upnp'),
    'settings': ('系统设置', 'system/system'),
    'interfaces': ('接口', 'network/network'),
    'dns': ('DNS', 'network/dns'),
    'dhcp': ('DHCP', 'network/dhcp'),
    'traffic': ('BetterDPI', 'status/betterdpi/traffic'),
    'anti': ('Anti-PCDN', 'status/betterdpi/anti-pcdn'),
    'ap': ('AP 监控', 'status/ap-monitor'),
    'apconfig': ('监控设置', 'status/ap-monitor/config'),
    'routes': ('路由', 'status/routesj'),
    'processes': ('进程', 'status/processes'),
    'logs': ('系统日志', 'status/logs/syslog'),
    'kernel': ('内核日志', 'status/logs/dmesg'),
    'firewall': ('防火墙', 'network/firewall/zones'),
    'diagnostics': ('网络诊断', 'network/diagnostics'),
}
DIALOGS = {'editor': 'interfaces', 'editor-wan': 'interfaces', 'editor-wan6': 'interfaces',
           'zone-lan': 'firewall', 'zone-wan': 'firewall',
           'changes': 'settings', 'clients': 'ap'}
ROUTES = {path: scene for scene, (_, path) in VIEWS.items()}
ROUTES.update({'': 'overview', 'logout': 'login', 'status/betterdpi': 'traffic', 'status/logs': 'logs',
               'network/firewall': 'firewall'})
ALTERNATES = {
    'editor': 'checks/chromium-dialog-editor.html', 'clients': 'checks/chromium-plugins-clients.html',
    'changes': 'checks/chromium-pending-pending.html', 'ap': 'shots/monitor-1400-light-zh.html',
    'routes': 'shots/routing-390-light-zh.html', 'anti': 'shots/pcdn-390-light-zh.html',
}
VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
# No embedded frames, event scripts, document metadata, or external document elements.
TAGS = set("""a abbr article aside b bdi br button code dd del details div dl dt em fieldset footer form
              h1 h2 h3 h4 h5 h6 header hr i img input ins kbd label legend li main nav ol option optgroup
              output p pre section select small span strong style sub summary sup table tbody td textarea tfoot
              th thead tr ul var svg path g circle ellipse line polyline polygon rect defs stop lineargradient
              radialgradient clippath mask title desc canvas wbr time""".split())
SAFE_ATTRS = set("""alt checked class colspan cx cy d dir disabled display empty enterkeyhint fill fill-rule
                     fill-opacity focusable font-size for height hidden id inert inputmode lang max maxlength
                     min minlength multiple offset opacity open optional placeholder points preserveaspectratio
                     r readonly required role rows rowspan rx ry selected size spellcheck step stop-color
                     stop-opacity stroke stroke-dasharray stroke-linecap stroke-linejoin stroke-width
                     stroke-opacity style tabindex title transform type unselectable value vector-effect
                     viewbox width wrap x x1 x2 y y1 y2""".split())
SVG_NAMES = {k.lower(): k for k in ('viewBox', 'preserveAspectRatio', 'linearGradient', 'radialGradient', 'clipPath')}
URL = re.compile(r'''url\(\s*(?:"([^"]*)"|'([^']*)'|([^()'"]+))\s*\)''', re.I)
BAD_SCRIPT = re.compile(r'\b(?:fetch|XMLHttpRequest|import|WebSocket|EventSource|sendBeacon|serviceWorker|Worker)\s*\(|</script\b', re.I)


class Node:
    def __init__(self, tag, attrs):
        self.tag = tag
        self.attrs = {k: (v or '') for k, v in attrs}
        self.children = []

    def elements(self, tag=None):
        if tag is None or self.tag == tag:
            yield self
        for node in self.children:
            if isinstance(node, Node):
                yield from node.elements(tag)

    def by_id(self, name):
        return next(n for n in self.elements() if n.attrs.get('id') == name)

    @property
    def text(self):
        return ''.join(n if isinstance(n, str) else n.text for n in self.children)


class Capture(HTMLParser):
    """Rebuild the browser's serialized tree without auto-inserting tbody elements."""
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.doc = Node('doc', [])
        self.stack = [self.doc]
        self.feed(html)
        self.close()
        self.body = next(self.doc.elements('body'))

    def handle_starttag(self, tag, attrs):
        child = Node(tag, attrs)
        self.stack[-1].children.append(child)
        if tag not in VOID:
            self.stack.append(child)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def packed(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')


def encoded(data):
    return base64.b64encode(data).decode('ascii')


def asset(path):
    url = urlsplit(path)
    if url.scheme or url.netloc:
        raise ValueError('Only local visual assets are permitted')
    name = unquote(url.path)
    if name.startswith('/luci-static/resources/icons/'):
        folder = ICONS
        name = name.removeprefix('/luci-static/resources/icons/')
    else:
        folder = THEME
        name = name.removeprefix('/luci-static/clair/')
    target = (folder / name).resolve()
    if not target.is_relative_to(folder.resolve()) or target.suffix.lower() not in {
        '.png', '.svg', '.webp', '.jpg', '.jpeg', '.avif', '.gif', '.woff2', '.woff', '.ico'
    }:
        raise ValueError(f'Unsupported asset: {name}')
    mime = mimetypes.guess_type(target.name)[0] or {'.webp': 'image/webp', '.avif': 'image/avif'}[target.suffix]
    suffix = '#' + url.fragment if url.fragment else ''
    return 'data:' + mime + ';base64,' + encoded(target.read_bytes()) + suffix


def embed_css(source):
    def replace_url(m):
        path = next(x for x in m.groups() if x is not None).strip()
        if path.startswith(('data:', '#')):
            return m[0]
        return 'url("' + asset(path) + '")'
    if re.search(r'@import\b|</style\b', source, re.I):
        raise ValueError('Unexpected CSS import or closing tag')
    css = URL.sub(replace_url, source)
    # Source-sensitive LuCI icon selectors must see their old names even when
    # the actual src now points only to an embedded asset.
    return re.sub(r'\[src(?=[*^$|~]?=)', '[data-pv-src', css)


class Export:
    def __init__(self, overrides):
        self.overrides = overrides
        self.assets = {}

    def capture(self, key):
        if key in self.overrides:
            path = (ROOT / self.overrides[key]).resolve()
        else:
            path = WORK / 'review' / (key + '.html')
            if not path.is_file():
                path = WORK / ALTERNATES.get(key, '')
            if not path.is_file():
                candidates = sorted((WORK/'shots').glob(f'{key}-*-zh.html'), key=lambda p: p.stat().st_mtime)
                if not candidates:
                    return None
                path = candidates[-1]
        if path.suffix != '.html' or not any(path.resolve().is_relative_to((WORK/d).resolve())
                                            for d in ('review', 'shots', 'checks')):
            raise ValueError('Only local HTML test captures can be bundled')
        raw = path.read_text()
        body = Capture(raw).body
        if key == 'login':
            if 'cl-auth' not in body.attrs.get('class', '') or next(body.elements('h1')).text.strip() != 'OpenWrt':
                raise ValueError('Use the synthetic OpenWrt login fixture')
        else:
            if not all(re.search(fr'"{prop}"\s*:\s*"offline"', raw) for prop in ('sessionid', 'token')):
                raise ValueError(f'Refusing non-lab document {path.name}')
        return body

    def children(self, node, login=False):
        result = []
        for child in node.children:
            if isinstance(child, str):
                if child:
                    result.append(child)
            else:
                entry = self.clean(child, login)
                if entry:
                    result.append(entry)
        return result

    def clean(self, node, login=False):
        t, attrs = node.tag, node.attrs
        if t not in TAGS or (t == 'canvas' and 'cl-optical-edge' in attrs.get('class', '').split()):
            return None
        if t == 'style':
            return ['style', {}, [embed_css(node.text)]]
        if t == 'input' and login:
            # These are text-only values. No password field or editable node
            # exists even before event handlers are attached.
            if attrs.get('type') == 'hidden':
                return None
            return ['output', {'class': 'pv-credential', 'tabindex':'0', 'aria-readonly':'true'},
                    ['••••••••' if attrs.get('type') == 'password' else 'root']]
        if t == 'input' and attrs.get('type') in ('password', 'file'):
            return None
        if login and t in ('textarea', 'select'):
            return None
        if t == 'input' and attrs.get('type') == 'hidden':
            return None
        kept = {SVG_NAMES.get(k, k): v for k, v in attrs.items() if k in SAFE_ATTRS or k.startswith(('data-', 'aria-'))}
        for k in ('data-depends', 'data-field', 'data-index', 'data-cl-change'):
            kept.pop(k, None)
        if 'style' in kept:
            kept['style'] = embed_css(kept['style'])
        if t == 'img':
            src = attrs.get('src', '')
            if src.startswith('data:image/'):
                kept['src'] = src
            elif src:
                name = urlsplit(src).path
                if name not in self.assets:
                    self.assets[name] = asset(src)
                kept['data-pv-src'] = name
        if t == 'a':
            href = attrs.get('href', '')
            if href in ('#', '#maincontent'):
                kept['href'] = href
            elif href.startswith('/cgi-bin/luci/'):
                route = urlsplit(href).path.removeprefix('/cgi-bin/luci/').removeprefix('admin/').rstrip('/')
                if route in ROUTES:
                    kept.update({'data-go': ROUTES[route], 'href': '#' + ROUTES[route]})
                else:
                    kept['aria-disabled'] = 'true'
            else:
                kept['aria-disabled'] = 'true'
        elif t == 'form':
            kept['autocomplete'] = 'off'
        elif t == 'button' or (t == 'input' and attrs.get('type') in ('submit', 'reset', 'image')):
            kept['type'] = 'button'
        elif t in ('input', 'textarea'):
            kept['autocomplete'] = 'off'
        return [SVG_NAMES.get(t, t), kept, self.children(node, login)]

    def build(self):
        pages, dialogs = {}, {}
        for key, (label, route) in VIEWS.items():
            body = self.capture(key)
            if body is None:
                continue
            main = body.by_id('maincontent')
            info = {'name': label, 'body': body.attrs.get('class', ''), 'page': body.attrs.get('data-page', ''),
                    'route': body.attrs.get('data-route', ''), 'path': route,
                    'title': next(body.elements('h1')).text.strip()}
            if key == 'login':
                info['nodes'] = self.children(body, login=True)
            else:
                info['nodes'] = self.children(main)
            pages[key] = info
            if key == 'overview':
                main.children.clear()
                chrome = self.children(body)
        if not {'login', 'overview', 'interfaces', 'settings'} <= set(pages):
            raise ValueError('Required synthetic view missing. Run tests/review.cjs first.')
        for key in DIALOGS:
            body = self.capture(key)
            if body is not None:
                dialogs[key] = self.children(body.by_id('modal_overlay'))
        ports = ROOT / 'review/ports.html'
        cable = {}
        if ports.is_file():
            for n in Capture(ports.read_text()).body.elements('div'):
                if 'data-cl-link' in n.attrs and any(s.attrs.get('aria-label', '').startswith('eth1 ')
                                                       for s in n.elements() if 'cl-jack' in s.attrs.get('class', '').split()):
                    cable[n.attrs['data-cl-link']] = self.clean(n)
        return {'pages': pages, 'dialogs': dialogs, 'parents': DIALOGS, 'chrome': chrome,
                'images': self.assets, 'cable': cable}


def document(data):
    styles = [THEME / name for name in ('cascade.css', 'optics.css', 'widgets.css',
                                       'facets.css', 'jacks.css', 'switches.css', 'panels.css', 'tables.css', 'details.css',
                                       'network.css', 'tools.css', 'inspect.css','plugins.css','uplinks.css','leases.css','motion.css','live-values.css','readings.css','firewall-lists.css')]
    css = '\n'.join(embed_css(path.read_text()) for path in [*styles, HERE / 'preview.css'])
    # The offline demo has no cbi.js. Keep the same context separator as LuCI.
    import sys
    sys.path.insert(0, str(ROOT/'tools/package'))
    from catalogs import messages
    translations = json.loads((ROOT/'tests/lab/zh.json').read_text())
    translations.update({'Clair\x01'+k:v for k,v in messages(ROOT/'po/zh_Hans/clair.po').items()})
    dictionary = 'const _=((t)=>(s,c)=>t[(c?c+"\\x01":"")+s]||s)('+packed(translations)+');'
    scripts = [dictionary, '(() => {\n"use strict";\nconst demo=' + packed(data) + ';\n' +
               (HERE / 'preview.js').read_text() + '\n})();']
    for source in ('light.js', 'switches.js', 'details.js', 'panels.js', 'tables.js', 'network.js', 'tools.js', 'inspect.js',
                   'plugins.js','uplinks.js','leases.js','motion.js','firewall-lists.js'):
        script = (THEME / source).read_text()
        if BAD_SCRIPT.search(script):
            raise ValueError(f'{source} must contain only standalone presentation logic')
        scripts.append(script)
    inspect = (HERE / 'inspect-demo.js').read_text()
    if BAD_SCRIPT.search(inspect):
        raise ValueError('The log demo must stay offline')
    scripts.append(inspect)
    policies = ' '.join("'sha256-" + encoded(hashlib.sha256(js.encode()).digest()) + "'" for js in scripts)
    csp = ("default-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; "
           "base-uri 'none'; form-action 'none'; img-src data:; font-src data:; "
           "style-src 'unsafe-inline'; script-src " + policies)
    script_tags = '\n'.join('<script>'+js+'</script>' for js in scripts)
    return f"""<!doctype html>
<html lang="zh-CN" dir="ltr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="{csp}">
<meta name="color-scheme" content="light dark">
<meta name="darkreader-lock"><meta name="referrer" content="no-referrer">
<link rel="icon" type="image/svg+xml" href="{asset('mark.svg')}">
<title>Clair · 本地预览</title>
<style>{css}</style>
</head><body>
<noscript>请在支持 JavaScript 的浏览器里打开这份离线预览。</noscript>
{script_tags}
</body></html>
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--output', type=Path, default=ROOT/'review/Clair.html')
    ap.add_argument('--manifest', type=Path, help='JSON object mapping scene IDs to local HTML captures')
    args = ap.parse_args()
    overrides = json.loads(args.manifest.read_text()) if args.manifest else {}
    data = Export(overrides).build()
    html = document(data)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    pending = args.output.with_suffix('.tmp')
    pending.write_text(html)
    pending.replace(args.output)
    print(f"{args.output.name}  {len(html.encode()):,} bytes  {len(data['pages'])} views  "
          f"{len(data['dialogs'])} dialogs  {len(data['cable'])} link states")


if __name__ == '__main__':
    main()
