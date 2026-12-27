#!/usr/bin/env python3
"""Loopback-only LuCI preview using locally provided UI assets and mock RPC data."""
import argparse
import json
import mimetypes
import re
import sys
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

sys.dont_write_bytecode = True
from fixtures import CGI_FIXTURES, response

ROOT = Path(__file__).resolve().parents[2]
LAB = ROOT / '.work' / 'lab'
TEMPLATES = LAB / 'usr/share/ucode/luci/template'
STATIC = LAB / 'www/luci-static'
SHELL = ROOT / '.work/shell.html'
LOGIN = ROOT / '.work/login.html'
BASE = '/cgi-bin/luci'
DEFAULT = 'admin/status/overview'
MENU = {}
for menu_file in sorted((LAB / 'usr/share/luci/menu.d').glob('*.json')):
    MENU.update(json.loads(menu_file.read_text()))
MENU['admin/services/openclash'] = {'title': 'OpenClash', 'order': 10, 'action': {'type': 'template'}}
TREE = {'children': {}}
for path, item in MENU.items():
    if path in ('admin/status/routes', 'admin/status/iptables', 'admin/status/channel_analysis',
                'admin/network/switch', 'admin/network/wireless', 'admin/status/realtime/wireless') or '*' in path:
        continue
    node = TREE
    for segment in path.split('/'):
        node = node['children'].setdefault(segment, {'children': {}})
    node.update(item, satisfied=True)


def dispatch(route):
    spec = MENU.get(route, {})
    action = spec.get('action', {})
    if action.get('type') == 'alias':
        return dispatch(action['path'])
    if action.get('type') == 'firstchild':
        children = [s for s in MENU if s.rpartition('/')[0] == route and 'title' in MENU[s]]
        if children:
            return dispatch(min(children, key=lambda s: MENU[s].get('order', 1000)))
    return route, spec


def render(route, options):
    path, node = dispatch(route)
    lang = 'en' if options.get('lang', ['zh-cn'])[0].startswith('en') else 'zh-cn'
    strings = {} if lang == 'en' else json.loads(Path(__file__).with_name('zh.json').read_text())
    env = {
        'media': '/luci-static/clair', 'resource': '/luci-static/resources', 'scriptname': BASE,
        'pathinfo': '/' + route, 'documentroot': '/www', 'requestpath': route.split('/'),
        'dispatchpath': path.split('/'), 'pollinterval': 5,
        'ubuspath': '/ubus/', 'sessionid': 'offline', 'token': 'offline',
        'nodespec': dict(node, satisfied=True, readonly=options.get('readonly') == ['1']),
        'apply_rollback': 90, 'apply_holdoff': 4, 'apply_timeout': 5, 'apply_display': 1.5,
    }
    action = node.get('action', {})
    view = action.get('path', '')
    title = node.get('title', 'OpenWrt')
    if path == DEFAULT:
        body = (TEMPLATES / 'admin_status/index.ut').read_text()
    elif action.get('type') == 'view' and (STATIC / 'resources/view' / (view + '.js')).is_file():
        body = (TEMPLATES / 'view.ut').read_text().replace('{{ view }}', view)
    else:
        body = '<div id="view"><h2>'+escape(strings.get(title, title))+'</h2></div>'
    body = re.sub(r'{[%#].*?[%#]}', '', body, flags=re.S)
    body = re.sub(r"{{ _\('([^']+)'\) }}", lambda m: escape(strings.get(m[1], m[1])), body)
    shell = SHELL.read_text().replace('data-route="@@PAGE@@"', f'data-route="{escape(path.replace("/", "-"))}"')
    # Register translations after the standard cbi.js hash function has loaded.
    i18n = """<script>
    window.TR = window.TR || {};
    for (const [key, value] of Object.entries(%s)) TR[sfh(key)] = value;
    </script>""" % json.dumps(strings)
    shell = shell.replace('</head>', i18n + '</head>')
    values = {'BODY': body, 'ENV': json.dumps(env), 'LANG': lang, 'PAGE': route.replace('/', '-'),
              'TITLE': escape(strings.get(title, title))}
    for k, v in values.items():
        shell = shell.replace('@@' + k + '@@', v)
    return shell


class Server(ThreadingHTTPServer):
    request_queue_size = 128


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 15

    def log_message(self, fmt, *args):
        if self.server.verbose:
            super().log_message(fmt, *args)

    def send(self, data, kind='application/json', status=200):
        if isinstance(data, (dict, list)):
            data = json.dumps(data)
        if isinstance(data, str):
            data = data.encode()
            kind += '; charset=utf-8'
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
                         "img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; "
                         "form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (ConnectionResetError, BrokenPipeError):
            pass

    def do_GET(self):
        url = urlsplit(self.path)
        path = unquote(url.path).rstrip('/')
        if path == '/login' and LOGIN.is_file():
            login = LOGIN.read_text()
            if parse_qs(url.query).get('lang') == ['en']:
                login = (login.replace('lang="zh-CN"', 'lang="en"').replace('用户名', 'Username')
                         .replace('密码', 'Password').replace('登录', 'Log in'))
            return self.send(login, 'text/html')
        if path == BASE + '/admin/menu':
            return self.send(TREE)
        if path.startswith(BASE + '/admin/translations/'):
            return self.send('', 'application/javascript')
        if path.startswith('/luci-static/'):
            requested = path.removeprefix('/luci-static/')
            if not re.fullmatch(r'[a-zA-Z0-9_./-]+', requested) or '..' in requested:
                return self.send('', 'text/plain', 404)
            for folder in (ROOT / 'htdocs/luci-static', STATIC):
                target = (folder / requested).resolve()
                if target.is_relative_to(folder.resolve()) and target.is_file() and target.suffix in {
                    '.js', '.css', '.svg', '.png', '.gif', '.ico', '.webp', '.woff2', '.jpg'}:
                    return self.send(target.read_bytes(), mimetypes.guess_type(requested)[0] or 'application/octet-stream')
            return self.send('', 'text/plain', 404)
        if path == '/favicon.ico':
            return self.send('', 'text/plain', 204)
        route = path.removeprefix(BASE).strip('/') or DEFAULT
        if route in MENU:
            return self.send(render(route, parse_qs(url.query)), 'text/html')
        return self.send('Unknown lab page', 'text/plain', 404)

    def do_POST(self):
        path = urlsplit(self.path).path.rstrip('/')
        if path not in ('/ubus', BASE + '/admin/ubus', '/cgi-bin/cgi-exec'):
            self.close_connection = True
            return self.send('', 'text/plain', 405)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 1_000_000:
                self.close_connection = True
                raise ValueError('Invalid length')
            raw = self.rfile.read(size)
            if path == '/cgi-bin/cgi-exec':
                # Strictly a response table. No subprocess, filesystem lookup or proxy.
                command = parse_qs(raw.decode()).get('command', [''])[0]
                if command not in CGI_FIXTURES:
                    return self.send('', 'text/plain', 404)
                return self.send(CGI_FIXTURES[command])
            requests = json.loads(raw)
            options = parse_qs(urlsplit(self.headers.get('Referer', '')).query)
            if isinstance(requests, list):
                return self.send([response(q, options) for q in requests])
            return self.send(response(requests, options))
        except (TypeError, ValueError, KeyError, AttributeError):
            return self.send('Invalid sample request', 'text/plain', 400)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8731)
    parser.add_argument('--verbose', action='store_true')
    args = parser.parse_args()
    if not SHELL.is_file():
        sys.exit('Generate .work/shell.html and .work/login.html with python3 tests/render_shell.py.')
    if DEFAULT not in MENU or not (STATIC/'resources/luci.js').is_file():
        sys.exit('Missing assets in .work/lab. See tests/lab/README.md.')
    server = Server(('127.0.0.1', args.port), Handler)
    server.verbose = args.verbose
    print(f'Offline LuCI • http://127.0.0.1:{args.port}/', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
