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

def layout(login=False, rejected=False):
    src = (T / 'header.ut').read_text()
    src = src[src.index('<!doctype'):]
    src = src[:src.index('{% if (!clair_login)')] + ('' if login else
          '<link rel="stylesheet" href="/luci-static/clair/widgets.css">\n'
          '<link rel="stylesheet" href="/luci-static/clair/facets.css">\n'
          '<link rel="stylesheet" href="/luci-static/clair/jacks.css">\n'
          '<link rel="stylesheet" href="/luci-static/clair/switches.css">\n'
          '<script defer src="/luci-static/clair/switches.js"></script>\n'
          '<script src="/cgi-bin/luci/admin/translations/@@LANG@@"></script>\n'
          '<script src="/luci-static/resources/cbi.js"></script>\n'
          '<script defer src="/luci-static/clair/shell.js?v={{ ver }}"></script>\n' +
          '<script defer src="/luci-static/clair/rates.js?v={{ ver }}"></script>\n' +
          ''.join(f'<link rel="stylesheet" href="/luci-static/clair/{page}.css">\n'
                  f'<script defer src="/luci-static/clair/{page}.js"></script>\n'
                  for page in ['details','panels','tables','network','tools','inspect','plugins','uplinks','leases','firewall-lists'])) + '<link rel="stylesheet" href="/luci-static/clair/live-values.css">\n<link rel="stylesheet" href="/luci-static/clair/readings.css">\n</head>\n' + src[src.index('<body '):]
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
           .replace("{{ ver }}","0.1.15").replace("{{ host }}","OpenWrt")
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
