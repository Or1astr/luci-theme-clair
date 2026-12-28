"""Synthetic state only. No credentials, command execution or upstream requests."""
from datetime import datetime, timezone
import json
from pathlib import Path

HOST = 'OpenWrt'
NOW = int(datetime(2026, 6, 17, 7, 18, 42, tzinfo=timezone.utc).timestamp())
MIB = 1024 ** 2
BOARD = {
    'hostname': HOST, 'system': 'Intel(R) N100', 'model': 'Generic x86/64',
    'kernel': '6.12.94', 'board_name': 'generic', 'rootfs_type': 'ext4',
    'release': {'target': 'x86/64', 'version': '25.12.5',
                'description': 'OpenWrt 25.12.5 r33051-f5dae5ece4'},
}
INFO = {
    'uptime': 356554, 'load': [7864, 5898, 5243],
    'memory': {k: v * MIB for k, v in dict(total=7808, available=5328, free=3724,
                                             buffered=313, cached=1572).items()},
    'swap': {'total': 0, 'free': 0},
    'root': {'total': 16000 * 1024, 'used': 1752 * 1024},
    'tmp': {'total': 3904 * 1024, 'used': 286 * 1024},
}
# Use the system view shipped with the provided LuCI build. Skip upgrade checks.
_INCLUDE_DIR = Path(__file__).resolve().parents[2]/'.work/lab/www/luci-static/resources/view/status/include'
INCLUDES = sorted(p.stem for p in _INCLUDE_DIR.glob('*.js') if p.stem.startswith(
    ('10_system', '20_memory', '25_storage', '29_ports', '30_network', '40_dhcp')))
DEVICES = {}
for i, name in enumerate(['eth0', 'eth1', 'eth2', 'eth3', 'br-lan'], 1):
    up = i != 4
    DEVICES[name] = {
        'ifindex': i, 'type': 1, 'devtype': 'bridge' if name == 'br-lan' else 'ethernet',
        'mac': f'02:00:00:00:00:{i:02x}', 'mtu': 1500, 'qlen': 1000,
        'link': {'carrier': up, 'speed': 2500 if up else 0, 'duplex': 'full' if up else ''},
        'flags': {'up': up, 'running': up, 'broadcast': True, 'multicast': True},
        'stats': {'rx_packets': 124398 * i, 'tx_packets': 85702 * i,
                  'rx_bytes': 3892 * MIB * i, 'tx_bytes': 572 * MIB * i,
                  'multicast': 112, 'rx_errors': 0, 'tx_errors': 0,
                  'rx_dropped': 0, 'tx_dropped': 0, 'collisions': 0},
    }
DEVICES['br-lan'].update(bridge=True, ports=['eth1', 'eth2', 'eth3'])
INTERFACES = []
for name, dev, proto, address in [('lan', 'br-lan', 'static', '192.168.1.1'),
                                  ('wan', 'eth0', 'dhcp', '192.0.2.8'),
                                  ('wan6', 'eth0', 'dhcpv6', '2001:db8::8')]:
    v6 = ':' in address
    INTERFACES.append({
        'interface': name, 'l3_device': dev, 'device': dev, 'proto': proto,
        'up': True, 'available': True, 'autostart': True, 'pending': False,
        'uptime': 256403, 'metric': 0, 'data': {'leasetime': 86400},
        'ipv4-address': [] if v6 else [{'address': address, 'mask': 24}],
        'ipv6-address': [{'address': address, 'mask': 64}] if v6 else [],
        'ipv6-prefix': [], 'ipv6-prefix-assignment': [],
        'route': [] if name == 'lan' else [{'target': '::' if v6 else '0.0.0.0',
                                             'mask': 0, 'nexthop': 'fe80::1' if v6 else '192.0.2.1'}],
        'dns-server': ['2001:db8::53'] if v6 else ['192.0.2.53', '192.0.2.54'],
    })
    DEVICES[dev]['ip6addrs' if v6 else 'ipaddrs'] = [{'address': address, 'netmask': 64 if v6 else 24}]


def sections(*rows):
    return {name: {'.type': kind, '.name': name, '.anonymous': name.startswith('cfg'),
                   '.index': i, **options} for i, (name, kind, options) in enumerate(rows)}


UCI = {
    'system': sections(('cfg001', 'system', {'hostname': HOST, 'zonename': 'Asia/Shanghai',
                                             'timezone': 'CST-8', 'clock_hourcycle': 'h23', 'log_size': '128'}),
                       ('ntp', 'timeserver', {'enabled': '1', 'server': ['0.openwrt.pool.ntp.org',
                                                                         '1.openwrt.pool.ntp.org']})),
    'luci': sections(('main', 'core', {'lang': 'zh_cn', 'mediaurlbase': '/luci-static/clair'}),
                     ('languages', 'internal', {'zh_cn': '简体中文', 'en': 'English'}),
                     ('themes', 'internal', {'Clair': '/luci-static/clair', 'Argon': '/luci-static/argon',
                                             'Bootstrap': '/luci-static/bootstrap'})),
    'dropbear': sections(('cfg001', 'dropbear', {'enable': '1', 'Port': '22', 'Interface': 'lan'})),
    'uhttpd': sections(('main', 'uhttpd', {'redirect_https': '1'})),
    'network': sections(('cfg001', 'device', {'name': 'br-lan', 'type': 'bridge', 'ports': DEVICES['br-lan']['ports']}),
                        ('lan', 'interface', {'device': 'br-lan', 'proto': 'static',
                                              'ipaddr': '192.168.1.1', 'netmask': '255.255.255.0'}),
                        ('wan', 'interface', {'device': 'eth0', 'proto': 'dhcp'}),
                        ('wan6', 'interface', {'device': 'eth0', 'proto': 'dhcpv6'}),
                        ('globals', 'globals', {'ula_prefix': 'fd00:1234:5678::/48'})),
    'dhcp': sections(('cfg001', 'dnsmasq', {'domain': 'lan', 'local': '/lan/'}),
                     ('lan', 'dhcp', {'interface': 'lan', 'start': '100', 'limit': '150', 'leasetime': '12h'}),
                     ('wan', 'dhcp', {'interface': 'wan', 'ignore': '1'})),
    'firewall': sections(('cfg000', 'defaults', {'input': 'REJECT', 'output': 'ACCEPT', 'forward': 'REJECT'}),
                         ('cfg001', 'zone', {'name': 'lan', 'network': ['lan'], 'input': 'ACCEPT', 'output': 'ACCEPT',
                                             'forward': 'ACCEPT'}),
                         ('cfg002', 'zone', {'name': 'wan', 'network': ['wan', 'wan6'], 'input': 'REJECT',
                                             'output': 'ACCEPT', 'forward': 'REJECT', 'masq': '1'}),
                         ('cfg003', 'forwarding', {'src': 'lan', 'dest': 'wan'})),
}
LEASES = [{'hostname': host, 'ipaddr': f'192.168.1.{101+i}', 'macaddr': f'02:1A:2B:3C:4D:{80+i:02X}',
           'expires': 31237 - 3104*i, 'interface': 'lan'}
          for i, host in enumerate(['MacBook-Pro', 'iPhone', 'Living-Room-TV', 'Studio', 'Office-Printer'])]
LOGS = ['netifd: Interface \'wan\' is now up', 'dnsmasq[101]: using nameserver 192.0.2.53#53',
        'netifd: Network device \'br-lan\' link is up', 'odhcpd[210]: Using DHCPv6 on lan',
        'dnsmasq-dhcp[101]: DHCPREQUEST(br-lan) 192.168.1.101 02:1a:2b:3c:4d:50',
        'dnsmasq-dhcp[101]: DHCPACK(br-lan) 192.168.1.101 02:1a:2b:3c:4d:50 MacBook-Pro']
RPC = {
    'luci.getFeatures': {'dnsmasq': True, 'sysntpd': True, 'firewall': True, 'firewall4': True,
                         'ipv6': True, 'nftables': True},
    'luci.getVersion': {'branch': 'LuCI openwrt-25.12', 'revision': '26.180.75667~128a781'},
    'luci.getUnixtime': {'result': NOW},
    'luci.getConntrackHelpers': {'result': [{'name':'ftp','description':'FTP'}]},
    'luci.getTimezones': {name: {'tzstring': zone} for name, zone in
                          [('Asia/Shanghai', 'CST-8'), ('Asia/Tokyo', 'JST-9'), ('Europe/London', 'GMT0BST'),
                           ('Europe/Paris', 'CET-1CEST'), ('America/New_York', 'EST5EDT')]},
    'luci.getBuiltinEthernetPorts': {'result': [{'device': f'eth{i}', 'role': 'lan' if i else 'wan'} for i in range(4)]},
    'luci.getMountPoints': {'result': []},
    'luci.getProcessList': {'result': [
        {'PID': n, 'USER': user, 'COMMAND': cmd, '%CPU': cpu, '%MEM': mem}
        for n, user, cmd, cpu, mem in [
            (1, 'root', '/sbin/procd', 0.0, 0.2),
            (422, 'ubus', '/sbin/ubusd', 0.1, 0.1),
            (550, 'root', '/sbin/netifd', 0.3, 0.7),
            (682, 'root', '/sbin/rpcd -s /var/run/ubus/ubus.sock -t 30', 0.1, 0.2),
            (731, 'root', '/usr/sbin/uhttpd -f -h /www -r OpenWrt -x /cgi-bin -u /ubus -t 60 -T 30 -k 20', 0.4, 0.3),
            (884, 'dnsmasq', '/usr/sbin/dnsmasq -C /var/etc/dnsmasq.conf -k', 0.0, 0.2),
            (982, 'root', '/usr/sbin/odhcpd', 0.1, 0.1),
        ]
    ]},
    'luci-rpc.getNetworkDevices': DEVICES, 'luci-rpc.getBoardJSON': {},
    'luci-rpc.getDHCPLeases': {'dhcp_leases': LEASES, 'dhcp6_leases': []},
    'luci-rpc.getHostHints': {}, 'luci-rpc.getWirelessDevices': {},
    'network.interface.dump': {'interface': INTERFACES},
    'network.get_proto_handlers': {proto: {'no_device': False} for proto in ['none', 'static', 'dhcp', 'dhcpv6']},
    'system.board': BOARD, 'system.info': INFO, 'session.access': {'access': True},
    'rc.list': {name: {'enabled': enabled, 'start': order} for name, enabled, order in
                [('log', True, 12), ('network', True, 20), ('dnsmasq', True, 60), ('uhttpd', True, 50),
                 ('collectd', False, 80), ('demo-long-background-service-name', False, 86), ('sysntpd', True, 98)]},
    'uci.changes': {'changes': {}},
    'log.read': {'log': [{'time': (NOW-700+i*13)*1000, 'priority': 30 if i%5 else 29, 'msg': m}
                         for i, m in enumerate(LOGS * 6)]},
}


def field_sample(key,args,orig):
    """Screen-shaped test data. No hardware address or identifier copied from a router."""
    if key == 'network.get_proto_handlers':
        return {**orig, 'pppoe': {'no_device': False}}
    if key == 'network.interface.dump':
        v4={**INTERFACES[1], 'proto':'pppoe','l3_device':'pppoe-wan','data':{},'uptime':79373,
            'ipv4-address':[{'address':'198.51.100.82','mask':32}],
            'route':[{'target':'0.0.0.0','mask':0,'nexthop':'198.51.100.1'}],
            'dns-server':['192.0.2.53','192.0.2.54']}
        v6={**INTERFACES[2], 'l3_device':'pppoe-wan','device':'pppoe-wan','uptime':79370,'data':{},
            'ipv6-address':[{'address':'2001:db8:9020:1fee:5cb1:5996:5ebd:76dc','mask':64,'valid':177222}],
            'ipv6-prefix':[{'address':'2001:db8:9021:7210::','mask':60,'valid':177222}],
            'route':[{'target':'::','mask':0,'nexthop':'fe80::4ce8:1aff:fe2c:fb28'}],'dns-server':[]}
        return {'interface':[INTERFACES[0],v4,v6]}
    if key in ('luci-rpc.getNetworkDevices','network.device.status'):
        tunnel={**DEVICES['eth0'],'ifindex':7,'name':'pppoe-wan','type':512,'devtype':'tunnel','mtu':1492,'macaddr':None}
        devices={**DEVICES,'pppoe-wan':tunnel}
        return devices.get(args.get('name'),devices) if key=='network.device.status' else devices
    if key=='uci.get' and args.get('config')=='network':
        return {'values':{k:({**s,'proto':'pppoe'} if k=='wan' else s) for k,s in UCI['network'].items()}}
    if key=='luci.getOdhcp6cStats':
        return {'result':{'pppoe-wan':{'dhcp_solicit':2,'dhcp_advertise':2,'dhcp_request':2,'dhcp_reply':83,'dhcp_renew':81}}}
    if key=='luci.getMountPoints':
        return {'result':[{'mount':'/mnt/storage/usb-sample-volume','device':'/dev/nvme0n1p3','size':108609464320,'free':104131310592}]}
    if key in ('luci-rpc.getDHCPLeases','luci-rpc.getHostHints'):
        names=['Studio-iPad',None,'HF-LPT130-Sensor','garden_camera_south_05a10c','Studio-Mac','living-room-speaker','kitchen-switch','studio-tablet']
        rows=[{'hostname':name,'ipaddr':f'192.168.1.{101+i}','macaddr':f'02:1A:2B:3C:4D:{80+i:02X}',
               'expires':33617-3372*i,'interface':'lan'} for i,name in enumerate(names)]
        rows[1].update(duid='000100012397A6BE021A2B3C4D51', iaid='00000002')
        rows[-1]['expires']=False
        if key=='luci-rpc.getHostHints':
            return {r['macaddr']:{'name':r['hostname']+'.lan','ipaddrs':[r['ipaddr']]} for r in rows if r['hostname']}
        six=[{'hostname':r['hostname'],'macaddr':r['macaddr'],'duid':'000100012397A6BE'+r['macaddr'].replace(':',''),
              'iaid':f'{i+1:08x}','ip6addrs':[f'2001:db8:1:2:2ad1:99ff:fe63:90{i+1:02d}/128',f'2001:db8:1:2::{i+16}/128'],
              'expires':r['expires'],'interface':'lan'} for i,r in enumerate(rows[:4])]
        return {'dhcp_leases':rows,'dhcp6_leases':six}
    return orig


def response(request, options):
    """Ubus-shaped replies. Unimplemented actions never reach an outside service."""
    envelope = {'id': request.get('id'), 'jsonrpc': '2.0'}
    if request.get('method') == 'list':
        return {**envelope, 'result': {}}
    _, obj, method, args = request.get('params', ['', '', '', {}])
    key = f'{obj}.{method}'
    value = RPC.get(key)
    if key == 'netify-stats.summary':
        value = traffic(args)
    elif key == 'file.exec' and args.get('command') == '/sbin/ip':
        preview = ROUTE_FIXTURES.get(tuple(args.get('params') or []))
        if preview is not None:
            value = {'code': 0, 'stdout': json.dumps(preview)}
    elif key == 'file.list':
        path = args.get('path', '')
        if path.endswith('/status/include'):
            entries = [{'name': name+'.js', 'type': 'file'} for name in INCLUDES]
        elif 'coretemp' in path:
            entries = [{'name': 'hwmon0', 'type': 'directory'}]
        else:
            entries = []
        value = {'entries': entries}
    elif key == 'file.read':
        path = args.get('path', '')
        value = {'data': {'board.json': '{}', 'hostname': HOST, 'nf_conntrack_count': '1782',
                          'nf_conntrack_max': '65536', 'scaling_cur_freq': '1600000'}.get(
                              Path(path).name, '43500' if 'coretemp' in path else '')}
    elif key == 'uci.get':
        value = {'values': UCI.get(args.get('config'), {})}
    elif key in ('network.device.status', 'luci-rpc.getNetworkDevices'):
        devices = DEVICES
        if options.get('cable') in (['off'], ['on']):
            # Only alter the synthetic eth1 link. Preserve all byte counters.
            connected = options['cable'] == ['on']
            original = DEVICES['eth1']
            devices = {**DEVICES, 'eth1': {
                **original, 'up': connected,
                'link': {'carrier': connected, 'speed': 2500 if connected else 0,
                         'duplex': 'full' if connected else ''},
                'flags': {**original['flags'], 'running': connected}
            }}
        value = devices.get(args.get('name'), devices) if key == 'network.device.status' else devices
    elif key == 'session.access' and options.get('readonly') == ['1'] and args.get('function') == 'write':
        value = {'access': False}
    elif key == 'uci.changes' and options.get('pending') == ['1']:
        value = {'changes': {'system': [['set', 'cfg001', 'hostname', 'Lab']]} }
    if options.get('field') == ['1']:
        value=field_sample(key,args,value)
    if key=='network.device.status' and args.get('name') and isinstance(value,dict) and 'stats' in value:
        value={**value,'present':True,'statistics':value['stats']}
    return {**envelope, 'result': [0, value] if value is not None else [3]}

# Plugin data intentionally use documentation ranges and synthetic hardware.
APS = []
ROAM = {'mode': 'observe', 'status': 'ok', 'stamp': NOW, 'clients': [], 'events': []}
for idx, (name, channel24, channel5) in enumerate([('Living Room', 1, 36), ('Studio', 6, 149), ('Office', 11, 44)]):
    clients = []
    for n, client in enumerate(LEASES[idx::3]):
        clients.append({'name': client['hostname'], 'mac': client['macaddr'], 'ip': client['ipaddr'],
                        'band': '5g' if n == 0 else '2g', 'ssid': 'Home', 'interface': f'wlan{1 - n}',
                        'signal_dbm': -45 - idx * 8 - n * 10, 'uplink_mbps': 433 - n * 361,
                        'downlink_mbps': 866 - n * 722, 'roam_reason': 'hold'})
    APS.append({
        'ip': f'192.0.2.{idx+11}', 'name': name, 'driver': 'openwrt_ssh',
        'device': {'model': 'Wi-Fi 6', 'firmware': '1.0.0'}, 'query_status': 'ok', 'checked_at': NOW,
        'checks': {phase: {'status': 'ok'} for phase in ('management', 'authentication', 'radios', 'system', 'clients')},
        'client_count': len(clients), 'clients': clients, 'radio_counts': {'2g': len(clients)-1, '5g': 1},
        'system': {'uptime_seconds': 88243 + idx*27541, 'memory_percent': 44 + idx*7, 'cpu_count': 4,
                   'load_averages': [0.11 + idx*0.02, 0.09 + idx*0.02, 0.06 + idx*0.02]},
        'temperatures': [{'label': 'SoC', 'sensor': 'thermal0', 'celsius': 47 + idx*1.5}],
        'ethernet': [{'interface': 'eth0', 'link': True, 'speed_mbps': 1000, 'duplex': 'full'}],
        'radios': [{'band': '2g', 'ssid': 'Home', 'channel': channel24, 'channel_width': '20'},
                   {'band': '5g', 'ssid': 'Home', 'channel': channel5, 'channel_width': '80'}],
    })

# Static fixture lookup only. The CGI handler never runs an executable.
CGI_FIXTURES = {
    '/bin/dmesg -r': '<6>[    0.000000] Linux 6.12.94\n<6>[    1.000001] clocksource initialized\n'
                     '<6>[    2.102986] eth0: Link is Up - 2.5Gbps/Full\n',
    '/usr/libexec/ap-monitor': {'aps': APS, 'roaming': ROAM},
    '/usr/libexec/ap-monitor roaming': ROAM,
}
ROUTE_FIXTURES = {
    ('-4', '-j', 'neigh', 'show'): [
        {'dev': 'br-lan', 'state': ['REACHABLE'], 'dst': lease['ipaddr'], 'lladdr': lease['macaddr']}
        for lease in LEASES
    ],
    ('-6', '-j', 'neigh', 'show'): [
        {'dev': 'eth0', 'state': ['REACHABLE'], 'dst': '2001:db8::1', 'lladdr': '02:00:00:01:11:11'}
    ],
    ('-4', '-j', 'route', 'show', 'table', 'all'): [
        {'dev': 'eth0', 'dst': 'default', 'gateway': '192.0.2.1', 'metric': 10, 'protocol': 'static'},
        {'dev': 'eth0', 'dst': '192.0.2.0/24', 'prefsrc': '192.0.2.8', 'protocol': 'kernel'},
        {'dev': 'br-lan', 'dst': '192.168.1.0/24', 'prefsrc': '192.168.1.1', 'protocol': 'kernel'},
    ],
    ('-6', '-j', 'route', 'show', 'table', 'all'): [
        {'dev': 'eth0', 'dst': 'default', 'gateway': 'fe80::1', 'metric': 512, 'protocol': 'ra'},
        {'dev': 'eth0', 'dst': '2001:db8::/64', 'prefsrc': '2001:db8::8', 'protocol': 'kernel'},
    ],
}
for family in ('-4', '-6'):
    ROUTE_FIXTURES[(family, '-j', 'rule', 'show')] = [
        {'src': 'all', 'priority': priority, 'table': table, 'action': 'lookup'}
        for priority, table in ((0, 'local'), (32766, 'main'), (32767, 'default'))
    ]
UCI['ap_monitor'] = sections(
    ('roaming', 'roaming', {'mode': 'observe'}),
    *((f'cfg00{i}', 'ap', {k: ap[k] for k in ('name', 'ip', 'driver')}) for i, ap in enumerate(APS)),
)
RPC['ap-monitor.auth_status'] = {'configured': {ap['ip']: True for ap in APS}}
RPC['betterdpi-anti-pcdn.status'] = {
    'ok': True, 'collector_recent': True, 'collector_connected': True, 'stale': False,
    'settings': {'enabled': True, 'mode': 'observe', 'interface': 'br-lan', 'threshold': 80, 'ban_seconds': 120,
                 'allow_devices': [], 'allow_domains': [], 'pcdn_domains': [],
                 'weights': dict(fanout=25, serving_peers=20, sustained=20, upload_ratio=15, domain=20)},
    'runtime': {'enabled': True, 'mode': 'observe', 'leases': [], 'devices': []},
}


def traffic(args):
    hours = args.get('hours', 168)
    if type(hours) is not int or hours not in (1, 24, 168):
        hours = 168
    step = {1: 60, 24: 3600, 168: 21600}.get(hours, 3600)
    start = NOW - hours*3600
    series = [52, 27, 26, 40, 157, 120, 86, 103, 45, 32, 60, 69, 102, 84, 19, 45, 131, 146, 85, 69, 32, 15, 61, 83]
    device, app = args.get('device', ''), args.get('application', '')
    search = str(args.get('search', '')).lower()
    applications = [{'id': f'app:{i}', 'name': name, 'source_type': 'native'}
                    for i, name in enumerate(['Safari', 'Apple TV', 'Photos', 'Music', 'Maps'])]
    applications = [r for r in applications if (not app or app == r['id']) and search in r['name'].lower()]
    devices = [{'name': c['hostname'], 'ip': c['ipaddr'], 'mac': c['macaddr']}
               for c in LEASES if not device or c['macaddr'] == device]
    count = len(applications)*len(devices)
    timeline = [{'bucket': start+i*step, 'covered': True,
                 'download': series[i % len(series)]*count*step*1024//60,
                 'upload': series[(i+2) % len(series)]*count*step*128//60}
                for i in range(hours*3600//step)]
    total = {k: sum(sample[k] for sample in timeline) for k in ('download', 'upload')}
    for rows in (applications, devices):
        weights = [2**(len(rows)-i-1) for i in range(len(rows))]
        for i, row in enumerate(rows):
            row.update({k: v*weights[i]//sum(weights) for k, v in total.items()})
            row['flows'] = weights[i] * 9
        sort = args.get('sort') if args.get('sort') in ('download', 'upload', 'flows') else 'total'
        rows.sort(key=lambda r: r.get(sort, r['download'] + r['upload']), reverse=args.get('direction') != 'asc')
    for application in applications:
        application['devices'] = [{**d, **{k: d[k]*application[k]//(total[k] or 1) for k in total}} for d in devices]
        application['hosts'] = [{'name': application['name'].lower().replace(' ', '-')+'.example',
                                 **{k: application[k] for k in total}}]
    return {
        'version': '0.6.1', 'update': {'state': 'idle'}, 'enabled': True, 'generated_at': NOW,
        'control': {'actual_state': 'running', 'applied': True, 'enabled': True},
        'collector': {'timestamp': NOW, 'connected': True, 'last_event': NOW - 2,
                      'events': 25814, 'active_metadata': 87},
        'storage': {'used_bytes': MIB*17, 'max_storage_mib': 128},
        'interface_choices': ['br-lan', 'eth0'], 'selected_interface': 'br-lan',
        'interfaces': [{'name': 'br-lan', **total}],
        'wan_interfaces': [{'name': 'wan', 'interface_total': total, 'categories': {'forwarded': total}, **total}],
        'device': device, 'application': app, 'search': search,
        'hours': hours, 'range_start': start, 'range_end': NOW, 'total': total, 'timeline': timeline,
        'timeline_resolution_seconds': step, 'timeline_source': 'device_minutes' if hours == 1 else 'device_hours',
        'timeline_range_start': start, 'timeline_range_end': NOW,
        'applications': applications, 'app_count': len(applications), 'devices': devices, 'device_count': len(devices),
        'device_choices': [{'name': d['hostname'], 'ip': d['ipaddr'], 'mac': d['macaddr']} for d in LEASES],
    }
