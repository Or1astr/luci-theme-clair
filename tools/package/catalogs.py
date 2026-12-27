#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Verify Clair's singular PO entries and portable precompiled LuCI catalogs."""
import argparse
import hashlib
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIR = 'usr/lib/lua/luci/i18n'
OUTPUT = ROOT / 'root' / DIR
ALIASES = {'zh_Hans':'zh-cn', 'zh_Hant':'zh-tw', 'pt_BR':'pt-br', 'nb_NO':'no', 'bn_BD':'bn'}


def messages(path):
    result = {}
    for block in re.split(r'\n\s*\n', path.read_text(encoding='utf-8').strip()):
        fields = {}
        for line in block.splitlines():
            if line.startswith('#'):
                continue
            if not line.startswith('"'):
                name, line = line.split(' ', 1)
                fields[name] = ''
            fields[name] += json.loads(line)
        key = fields['msgid']
        if not key:
            continue
        if fields.get('msgctxt') != 'Clair' or key in result:
            raise ValueError(f'{path}: incorrect context or duplicate {key!r}')
        value = fields['msgstr']
        def slots(text):
            return sorted(re.findall(r'%[ds]|\{\d+\}', text))
        if path.suffix == '.po' and (not value.strip() or slots(key) != slots(value)):
            raise ValueError(f'{path}: missing translation or invalid placeholders for {key!r}')
        result[key] = value
    return result


def entries(data):
    end = struct.unpack_from('>I', data, len(data)-4)[0]
    out = {}
    for key, count, start, length in struct.iter_unpack('>IIII', data[end:-4]):
        if count != 1 or start+length > end or key in out:
            raise ValueError('Invalid Clair LMO')
        out[key] = data[start:start+length].decode()
    return out


def sources():
    files = {}
    for po in sorted((ROOT/'po').glob('*/clair.po')):
        locale = po.parent.name
        tag = ALIASES.get(locale, locale)
        if not re.fullmatch('[a-z]{2,3}(-[a-z]{2,4})?',tag) or tag in files:
            raise ValueError(f'Invalid or duplicate language {tag}')
        files[tag] = po
    return files


def check(compiler=None, update=False):
    template = messages(ROOT/'po/templates/clair.pot')
    used = set()
    for js in (ROOT/'htdocs/luci-static/clair').glob('*.js'):
        for match in re.finditer(r"""\b_\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*['"]Clair['"]\s*\)""", js.read_text()):
            used.add(match[2].replace("\\'", "'"))
    if used != set(template):
        raise ValueError('Update po/templates/clair.pot: '+repr(used ^ set(template)))
    paths = {}
    sums = {}
    with tempfile.TemporaryDirectory() as tmp:
        for tag, po in sources().items():
            catalog = messages(po)
            if set(template) != set(catalog):
                raise ValueError(f'{tag}: {set(template)^set(catalog)}')
            name = 'clair.'+tag+'.lmo'
            path = OUTPUT/name
            if compiler:
                built = Path(tmp)/name
                subprocess.run([compiler, str(po), str(built)], check=True)
                if update:
                    OUTPUT.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(built.read_bytes())
                elif built.read_bytes()!=path.read_bytes():
                    raise ValueError(f'Rebuild {name}')
            data = path.read_bytes()
            if sorted(entries(data).values()) != sorted(catalog.values()):
                raise ValueError(f'Invalid {name}')
            sums[tag] = hashlib.sha256(po.read_bytes()+data).hexdigest()
            paths[DIR+'/'+name] = path
    if not paths or set(OUTPUT.glob('clair.*.lmo')) != set(paths.values()):
        raise ValueError('Missing or obsolete LMO files')
    manifest = ROOT/'po/catalogs.json'
    if update:
        manifest.write_text(json.dumps(sums, indent=2, sort_keys=True)+'\n')
    if sums != json.loads(manifest.read_text()):
        raise ValueError('Run python3 tools/package/catalogs.py --update with po2lmo installed')
    return paths


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--compiler', help='compare with an official po2lmo executable')
    cli.add_argument('--update',action='store_true',help='regenerate LMO files with po2lmo')
    opts = cli.parse_args()
    print('Verified catalogs:',len(check(opts.compiler or ('po2lmo' if opts.update else None), opts.update)))
