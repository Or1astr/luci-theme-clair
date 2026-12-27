# SPDX-License-Identifier: Apache-2.0
# Isolated visual checks using copies of public LuCI assets and fake records.
import struct, tarfile, json, re
from plugins import Local, lab, f, root
here = audit = root / '.work/audit'
lab.STATIC = audit / 'static'
translations={}
with tarfile.open(audit/'lang.tar') as tf:
 for entry in tf:
  data=tf.extractfile(entry).read(); off=struct.unpack('>I',data[-4:])[0]
  for i in range(off,len(data)-4,16):
   k,_,idx,n=struct.unpack_from('>IIII',data,i)
   if idx+n<=off and n>0:translations[f'{k:08x}']=data[idx:idx+n].decode('utf8','replace')
print('words',len(translations))
render=lab.render
def localized(route,options):
 html=render(route,options)
 return html.replace('</head>', '<script>Object.assign(window.TR||={},'+json.dumps(translations).replace('</','<\\/')+');</script></head>')
lab.render=localized
f.RPC['luci.getRealtimeStats']={'result':[[1,2,3,4,5]]*120}
images=[dict(Id='sha256:'+'a'*64,RepoTags=['demo/home-library:stable'],Created=1765688412,Size=23456789,Containers=1)]
containers=[dict(Id='b'*64,Names=['/home-library'],State='running',ImageID=images[0]['Id'],NetworkSettings={'Networks':{}},Ports=[dict(PrivatePort=8080,PublicPort=8080,IP='0.0.0.0',Type='tcp')],Command='serve --port 8080',Created=1765688412)]
for name,body in {'docker.info':dict(NCPU=4,MemTotal=8192000000,DockerRootDir='/opt/docker',IndexServerAddress='https://registry.example.invalid',Containers=1,ContainersRunning=1,Images=1),'docker.version':dict(Version='27.0',ApiVersion='1.45'),'docker.events':[],'docker.volume.list':dict(Volumes=[dict(Name='library',Driver='local',Mountpoint='/opt/docker/volumes/library/_data',CreatedAt='2026-01-01T00:00:00Z')]),'docker.container.list':containers,'docker.image.list':images,'docker.network.list':[dict(Id='a'*64,Name='bridge',Driver='bridge',IPAM=dict(Config=[]),Containers={})]}.items():f.RPC[name]={'code':200,'headers':{},'body':body}
f.RPC['rpc-sys.packagelist']={'packages':{'luci-app-attendedsysupgrade':'sample','luci-base':'sample'}}
label=['Overviews','Plugin Settings','Overwrite Settings','Config Subscribe','Config Manage','Server Logs']
keys=['client','settings','config-overwrite','config-subscribe','config','log']
node=lab.TREE['children']['admin']['children']['services']['children']['openclash']
node['action']={'type':'alias','path':'admin/services/openclash/client'}
for num,(k,t) in enumerate(zip(keys,label)):
 spec={'title':t,'order':num+20,'action':{'type':'template'},'satisfied':True}
 lab.MENU['admin/services/openclash/'+k]=spec
 node['children'][k]=dict(spec,children={})
def page(route,opt):
 body=localized(route,opt)
 if '/openclash/' not in route:return body
 key=route.split('/')[-1]
 tpl={'client':'status','config':'upload','log':'log','settings':'update','config-overwrite':'config_edit','config-subscribe':'sub_info_show'}[key]
 raw=(here/'view'/(tpl+'.htm')).read_text()
 raw=re.sub(r'<script\b[^>]*>.*?</script>','',raw,flags=re.S|re.I)
 raw=raw.replace('<%=plugin_version%>','local')
 raw=re.sub(r'<(?:link|/?html|/?head|/?body)\b[^>]*>','',raw,flags=re.I)
 raw=re.sub(r'<%:([^%]*?)%>',lambda m:'{{'+m[1]+'}}',raw)
 raw=re.sub(r'<%= version_tab and \' select-popup-tab\' or \' hidden\' %>',' select-popup-tab',raw)
 raw=re.sub(r'<%.*?%>','',raw,flags=re.S)
 body=body.replace('</head>', '<link rel="stylesheet" href="/luci-static/clair/openclash.css"><script defer src="/luci-static/clair/openclash.js"></script></head>')
 snippet="""<script>window.countMotion=()=>Array.from(document.styleSheets).reduce((n,s)=>n+Array.from(s.cssRules).filter(r=>r.conditionText?.includes('prefers-reduced-motion')).length,0);window.oldRules=countMotion()</script><script src="/luci-static/resources/openclash/js/common.js"></script><link rel="stylesheet" href="/luci-static/resources/openclash/css/oc.css"><script src="/luci-static/resources/openclash/js/oc-icons.js"></script>"""
 body=body.replace(body[body.index('<div id="view">'):body.index('</div>',body.index('<div id="view">'))+6],snippet+'<div id="view"><div class="cbi-map" id="cbi-openclash">'+raw+'</div></div>')
 return body
lab.render=page
class Extra(Local):
 def do_GET(self):
  if self.path.startswith('/luci-static/clair/'):return lab.Handler.do_GET(self)
  return super().do_GET()
 def do_POST(self):
  if self.path.startswith('/cgi-bin/cgi-exec'):
   from urllib.parse import parse_qs
   cmd=parse_qs(self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode()).get('command',[''])[0]
   if cmd in f.CGI_FIXTURES:return self.send(f.CGI_FIXTURES[cmd])
   if cmd.startswith('/usr/libexec/package-manager-call'):return self.send([])
   if 'nft' in cmd:return self.send('{"nftables":[]}')
   return self.send('')
  return super().do_POST()
server=lab.Server(('127.0.0.1',8743),Extra);server.verbose=False
print('ok',flush=True)
try:server.serve_forever()
except KeyboardInterrupt:server.server_close()
