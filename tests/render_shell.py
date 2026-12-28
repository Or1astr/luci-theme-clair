"""Produce offline shells from the same templates used on the router.
This deliberately only substitutes the static parts. Run the ucode smoke test
on OpenWrt for actual expression evaluation and warning combinations.
"""
import re
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
T = BASE / "ucode/template/themes/clair"
OUT = BASE / ".work"
OUT.mkdir(exist_ok=True)

def between(text, start, end):
    return text[text.index(start):text.index(end, text.index(start))]

def _head(src, route, login):
    """Use the dispatch guards in header.ut, preserving the native tag order.

    Only the small set of asset guards is supported. Avoid running template
    code in Python, and fail if a new condition cannot be interpreted.
    """
    route = route.strip('/')
    route = (route if route.startswith('admin/') else 'admin/' + route).replace('/', '-')
    flags = {'!clair_login': not login, '!blank_page': not login, 'css': False, 'node?.css': False}

    def enabled(test):
        if test in flags:
            return flags[test]
        m = re.fullmatch(r"route (==|!=) '([^']+)'", test)
        if m:
            return (route == m[2]) == (m[1] == '==')
        m = re.fullmatch(r'(!?)match\(route, /([^/]+)/\)', test)
        if m:
            return bool(re.search(m[2], route)) != bool(m[1])
        raise ValueError('Unknown header asset guard: ' + test)

    out, stack = [], [True]
    for block in re.split(r'({%.*?%})', between(src, '<!doctype', '</head>'), flags=re.S):
        if not block.startswith('{%'):
            if stack[-1]:
                out.append(block)
            continue
        statement = block[2:-2].strip()
        if statement.startswith('if (') and statement.endswith('):'):
            stack.append(stack[-1] and enabled(statement[4:-2]))
        elif statement == 'endif':
            stack.pop()
        elif 'const route =' in statement:
            for name, test in re.findall(r'const (\w+) = ([^;]+);', statement):
                if name != 'route':
                    flags[name] = enabled(test)
        else:
            raise ValueError('Unknown header directive: ' + statement)
    assert stack == [True]
    version = re.search(r"const ver = '([^']+)';", src)[1]
    return (''.join(out).replace('{{ media }}', '/luci-static/clair')
            .replace('{{ resource }}', '/luci-static/resources')
            .replace('{{ ver }}', version).replace('{{ pkgs_update_time }}', 'local')
            .replace("{{ dispatcher.build_url('admin/translations', lang) }}",
                     '/cgi-bin/luci/admin/translations/@@LANG@@') + '</head>\n')


def theme_assets(route):
    """External head assets for 'status/overview', 'admin/…', or 'login'."""
    head = _head((T / 'header.ut').read_text(), route, route.strip('/') == 'login')
    urls = re.findall(r'<(?:link|script) [^>]*?(?:href|src)="([^"]+)"', head)
    return ['translations' if '/admin/translations/' in url else
            'cbi' if '/resources/cbi.js' in url else url.split('?')[0].rsplit('/',1)[-1]
            for url in urls]


def layout(login=False, rejected=False, route='admin/status/overview'):
    src = (T / 'header.ut').read_text()
    src = _head(src, route, login) + src[src.index('<body '):]
    src = src[:src.index('<body ')] + ('<body class="cl-auth">' if login else
          '<body class="lang_@@LANG@@ cl-app" data-page="@@PAGE@@" data-route="@@PAGE@@">\n'+
          between(src, '<a id="cl-skip"', '{% if (getuid()') +
          '    <div id="tabmenu" style="display:none"></div>\n'
          '    <script src="/luci-static/resources/luci.js?v=local"></script>\n'
          '    <script>L = new LuCI(@@ENV@@);</script>\n@@BODY@@\n')
    if login:
        src += between((T/'sysauth.ut').read_text(), '<main ', '{% include(')
        src = re.sub(r'{% if \(fuser\): %}(.*?){% endif %}', r'\1' if rejected else '', src, flags=re.S)
        if rejected:
            src = re.sub(r'{{ fuser \?.*? }}', 'aria-describedby="cl-login-error"', src)
        src = re.sub(r'{{ entityencode\(ubus.*? }}', 'OpenWrt', src).replace('{{ entityencode(duser, true) }}', 'root')
        src = re.sub(r"{{ duser \? 'autofocus'.*? }}", "autofocus", src)
        src = re.sub(r'{{ [!f].*? }}', '', src)
        src += '</body></html>\n'
    else:
        foot = (T/'footer.ut').read_text()
        src += between(foot, '</main>', '{% if (lua_active)') + '</footer></div></body></html>\n'
        for k,v in {'disturl':'https://openwrt.org', 'distname':'OpenWrt', 'distversion':'25.12.5',
                    'distrevision':'r33051', 'luciname':'LuCI', 'luciversion':'26.180'}.items():
            src = re.sub(r'{{ entityencode\(version\.'+k+r'.*? }}',v,src)
    src = (src.replace("{{ replace(lang, '_', '-') }}", "@@LANG@@")
           .replace("{{ rtl ? 'rtl' : 'ltr' }}","ltr").replace("{{ media }}","/luci-static/clair")
           .replace("{{ host }}","OpenWrt")
           .replace("{{ label ? label + ' · ' : '' }}","@@TITLE@@ · ")
           .replace("{{ label }}","@@TITLE@@").replace("{{ dispatcher.build_url() }}","/cgi-bin/luci/"))
    src = re.sub(r"{{ _\('([^']+)'\) }}",r'\1',src)
    assert '{{' not in src and '{%' not in src, src
    return src

if __name__ == '__main__':
    (OUT/'shell.html').write_text(layout())
    for name, rejected in [('login.html',False),('login-invalid.html',True)]:
        page=layout(True,rejected).replace('@@TITLE@@','LuCI').replace('@@LANG@@','zh-CN')
        page=page.replace('Invalid username and/or password! Please try again.', '用户名或密码有误，请重试。')
        (OUT/name).write_text(page.replace('Username','用户名').replace('Password','密码').replace('Log in','登录'))
