#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Build portable Clair packages using only Python 3's standard library."""

import gzip
import hashlib
import io
import os
from pathlib import Path
import re
import tarfile

import apk_v3
import catalogs

ROOT = Path(__file__).resolve().parents[2]
MAKEFILE = (ROOT / "Makefile").read_text()
OUT = ROOT / "dist"
EPOCH = int(os.environ.get("SOURCE_DATE_EPOCH", "0"))
STATIC = "www/luci-static/clair"
TEMPLATES = "usr/share/ucode/luci/template/themes/clair"
HELPER = "usr/libexec/luci-theme-clair"
ASSETS = ("cascade.css", "widgets.css", "optics.css", "facets.css", "jacks.css",
          "switches.css", "switches.js", "light.js", "shell.js","rates.js",
          "details.css", "details.js", "network.css", "network.js",
          "tools.css", "tools.js", "inspect.css", "inspect.js",
          "motion.css", "motion.js", "plugins.css", "plugins.js", "openclash.css", "openclash.js",
          "panels.css", "panels.js", "tables.css", "tables.js",
          "leases.css", "leases.js", "uplinks.css", "uplinks.js",
          "live-values.css", "firewall-lists.css", "firewall-lists.js", "readings.css",
          "mark.svg", "port-down.svg", "bridge.svg", "ethernet.svg",
          "optics.webp", "optics-dark.webp", "optics-portrait.webp", "optics-dark-portrait.webp",
          "optics-hd.webp", "optics-dark-hd.webp", "optics-portrait-hd.webp", "optics-dark-portrait-hd.webp")
VIEWS = ("header.ut", "footer.ut", "sysauth.ut")


def variable(name):
    return re.search(rf"^{name}:=(.+)$", MAKEFILE, re.M).group(1).strip()


NAME = variable("PKG_NAME")
VERSION = variable("PKG_VERSION") + "-r" + variable("PKG_RELEASE")
LICENSE = variable("PKG_LICENSE")
DESCRIPTION = "Clair theme for LuCI"


def hook(name):
    text = re.search(rf"^define Package/{NAME}/{name}\n(.*?)^endef", MAKEFILE, re.M | re.S).group(1)
    return text.replace("$$", "$").encode()


def payload():
    paths = {f"{STATIC}/{file}": ROOT / "htdocs/luci-static/clair" / file for file in ASSETS}
    paths.update({f"{TEMPLATES}/{file}": ROOT / "ucode/template/themes/clair" / file for file in VIEWS})
    paths[HELPER] = ROOT / "root" / HELPER
    paths.update(catalogs.check())
    files = {}
    for path, source in paths.items():
        if source.is_symlink() or not source.is_file() or not source.stat().st_size:
            raise ValueError(f"Missing or invalid theme file: {source}")
        files[path] = (0o755 if path == HELPER else 0o644, source.read_bytes())
    return files


def tar(entries):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.GNU_FORMAT) as archive:
        for path, (mode, content) in entries.items():
            item = tarfile.TarInfo("./" + path)
            item.mode, item.mtime, item.size = mode, EPOCH, len(content)
            archive.addfile(item, io.BytesIO(content))
    # gzip.compress(mtime=0) writes a host-specific OS byte on Python 3.11–3.12.
    result = io.BytesIO()
    with gzip.GzipFile(fileobj=result, mode="wb", filename="", compresslevel=9, mtime=EPOCH) as gz:
        gz.write(buf.getvalue())
    return result.getvalue()


def ipk(files):
    data = tar(files)
    info = (f"Package: {NAME}\nVersion: {VERSION}\nDepends: luci-base\n"
            f"Section: luci\nArchitecture: all\nLicense: {LICENSE}\n"
            f"Installed-Size: {len(gzip.decompress(data))}\nDescription: {DESCRIPTION}\n")
    control = tar({"control": (0o644, info.encode()), "postinst": (0o755, hook("postinst")),
                   "prerm": (0o755, hook("prerm"))})
    return tar({"debian-binary": (0o644, b"2.0\n"), "data.tar.gz": (0o644, data),
                "control.tar.gz": (0o644, control)})


def checksums(files):
    return "".join(f"{hashlib.sha256(data).hexdigest()}  {name}\n"
                   for name, data in sorted(files.items())).encode()


def bundle(files):
    prefix = f"{NAME}-{VERSION}/"
    contents = {f"{prefix}files/{path}": entry for path, entry in files.items()}
    contents[prefix + "SHA256SUMS"] = (0o644, checksums({p: v for p, (_, v) in files.items()}))
    for script in ("install.sh", "uninstall.sh"):
        contents[prefix + script] = (0o755, Path(__file__).with_name(script).read_bytes())
    return tar(contents)


def main():
    files = payload()
    artifacts = {
        f"{NAME}-{VERSION}.apk": apk_v3.build(NAME, VERSION, DESCRIPTION, LICENSE, EPOCH,
                                              files, hook("postinst"), hook("prerm")),
        f"{NAME}_{VERSION}_all.ipk": ipk(files),
        f"{NAME}-{VERSION}.tar.gz": bundle(files),
    }
    OUT.mkdir(exist_ok=True)
    for filename, data in artifacts.items():
        (OUT / filename).write_bytes(data)
        print(filename, len(data))
    (OUT / "SHA256SUMS").write_bytes(checksums(artifacts))


if __name__ == "__main__":
    main()
