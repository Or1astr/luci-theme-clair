# Local LuCI compatibility bench with synthetic data only.
import sys,json,re
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
root=Path(__file__).resolve().parents[2]
here=root/'.work/plugin-check'
sys.path.insert(0,str(root/'tests/lab'))
import serve as lab
import fixtures as f
lab.STATIC=here/'static'
for name in ('ttyd','upnp'):
    for route,spec in json.loads((here/(name+'.json')).read_text()).items():
        lab.MENU[route]=spec
        parent=lab.TREE
        for part in route.split('/'):
            parent=parent['children'].setdefault(part,{'children':{}})
        parent.update(spec,satisfied=True)
f.UCI.update({
 'ttyd':f.sections(('cfg001','ttyd',{'enable':'0','port':'7681','unix_sock':'0'})),
 'upnpd':f.sections(('config','upnpd',{'enabled':'0','enable_upnp':'0','secure_mode':'1'})),
 'adguardhome':f.sections(('cfg001','adguardhome',{'advanced_settings':'0','config_file':'/etc/adguardhome/adguardhome.yaml'})),
 'tailscale':f.sections(('settings','settings',{'fw_mode':'nftables','accept_routes':'0','adv_routes':'0'})),
 'dockerd':f.sections(('globals','section',{'data_root':'/opt/docker','api_version':'v1.45'})),
 'attendedsysupgrade':f.sections(('cfg001','server',{'url':'https://example.invalid'}),('cfg002','client',{'auto_search':'0'})),
 'luci_statistics':f.sections(('collectd','statistics',{'Interval':'30','ReadThreads':'2'}),('collectd_cpu','statistics',{'enable':'1'}),('collectd_memory','statistics',{'enable':'1'}))
})
f.RPC.update({
 'tailscale.get_status':{'status':'running','peers':[{'ip':'192.0.2.13','hostname':'lab-sample','linkadress':'-','rx':1100,'tx':1200,'online':True,'ostype':'linux'}],'version':'sample','domain_name':'example.invalid','ipv4':'192.0.2.4','health':''},
 'tailscale.get_settings':{'accept_routes':False},'tailscale.get_subroutes':{'routes':[]},
 'luci.upnp.get_status':{'rules':[]},'service.list':{'adguardhome':{'instances':{'adguardhome':{'running':False}}}},
 'luci.getMountPoints':{'result':[{'mount':'/overlay','size':500000000,'free':250000000}]}
})
f.RPC['luci.getFeatures']['apk']=True
f.RPC['tailscale.get_status'].update({
 'peers':{str(i):{'ip':f'100.75.10.{13+i}<br>fd7a:115c:a1e0:abcd:ef01:2060:72d3:{1001+i}', 'hostname':name,
     'linkadress':link,'rx':rx,'tx':tx,'online':up,'ostype':os,'lastseen':last}
     for i,(name,os,up,link,rx,tx,last) in enumerate([
        ('iPhone-16','iOS',True,'direct 192.0.2.17:52843',85403321,11442209,'0001-01-01T00:00:00Z'),
        ('studio-macbook-pro','macOS',True,'hkg',1153005082,183104411,'0001-01-01T00:00:00Z'),
        ('living-room-apple-tv','tvOS',False,'-',55381387,1074342,'2026-12-25T10:33:00Z'),
        ('home-nas-backup-office-2026','linux',True,'direct 198.51.100.133:41641',8757724027,5200435630,'0001-01-01T00:00:00Z')])},
 'TUNMode':True,'domain_name':'studio.example','ipv4':'100.75.10.2','ipv6':'fd7a:115c:a1e0:abcd:ef01:2060:72d3:1000','version':'1.92.3'})
def respond(req,opt):
    _,obj,method,args=req.get('params',['','','',{}])
    val=None
    if obj=='file' and method=='list' and args.get('path') in ('/usr/lib/collectd','/usr/share/luci/statistics/plugins'):
        suffix='.so' if args.get('path')=='/usr/lib/collectd' else '.json'
        val={'entries':[{'name':n+suffix,'type':'file'} for n in ['cpu','memory']]}
    if obj=='file' and method=='exec' and args.get('command')=='/usr/bin/AdGuardHome':
        val={'code':0,'stdout':'AdGuard Home, version sample'}
    if val is not None:return {'id':req.get('id'),'jsonrpc':'2.0','result':[0,val]}
    if method in ('set','add','save','delete','apply','commit','set_settings','do_login','do_logout','setInitAction','setup_firewall'):
        raise ValueError('not part of UI tests')
    return f.response(req,opt)
lab.response=respond
orig=lab.render
def render(route,options):
    body=orig(route,options)
    # The real Clair header only includes these modules on the matching route.
    for base in ('tools','network','inspect'):
        if (base=='inspect' and '/status/' in route) or (base!='inspect' and '/network/' in route):continue
        body=re.sub(r'<(?:link rel="stylesheet" href|script defer src)="/luci-static/clair/'+base+r'\.(?:css|js)">(</script>)?','',body)
    return body
lab.render=render
class Local(lab.Handler):
    def do_POST(self):
        endpoint=urlsplit(self.path).path.rstrip('/')
        if endpoint in ('/cgi-bin/cgi-exec','/cgi-bin/cgi-download'):
            fields=parse_qs(self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode())
            if endpoint.endswith('download'):
                filename=fields.get('path',[''])[0]
                if filename in ('/usr/share/luci/statistics/plugins/cpu.json','/usr/share/luci/statistics/plugins/memory.json'):
                    return self.send({'title':filename.split('/')[-1][:-5].upper(),'category':'general'})
            else:
                cmd=fields.get('command',[''])[0]
                if cmd in ('/usr/libexec/package-manager-call list-available','/usr/libexec/package-manager-call list-installed'):
                    installed=cmd.endswith('-installed')
                    return self.send([{'name':name,'version':'1.0.0-r1','file-size':13200,'description':'Local UI sample','status':['installed'] if installed else []} for name in (['luci-base'] if installed else ['luci-base','luci-app-example','luci-theme-example'])])
            return self.send('No action available',status=404)
        return super().do_POST()
if __name__ == '__main__':
    server=lab.Server(('127.0.0.1',8738),Local);server.verbose=False
    print('Local UI compatibility samples on 127.0.0.1:8738',flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:server.server_close()
