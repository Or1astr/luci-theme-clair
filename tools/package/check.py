#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Compare the built APK, IPK, and standalone bundle against the working tree."""

import hashlib
import io
from pathlib import Path
from struct import unpack_from
import subprocess
import tarfile
import zlib

import build


def unpack_tar(data):
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as source:
        files = {}
        for item in source:
            name = item.name.removeprefix("./")
            assert item.isfile() and item.uid == item.gid == 0
            assert name not in files and not name.startswith("/") and ".." not in name.split("/")
            files[name] = (item.mode, source.extractfile(item).read())
        return files


def check_apk(data, files):
    assert data[:4] == b"ADBd"
    wire = zlib.decompress(data[4:], -15)
    assert wire[:8] == b"ADB.pckg"
    blocks = []
    pos = 8
    while pos < len(wire):
        header, = unpack_from("<I", wire, pos)
        size = header & 0x3fffffff
        assert 4 <= size <= len(wire) - pos
        blocks.append((header >> 30, wire[pos + 4:pos + size]))
        pos += (size + 7) & ~7
    assert pos == len(wire) and blocks[0][0] == 0
    db = blocks[0][1]

    def read(pos):
        tag, = unpack_from("<I", db, pos)
        kind, offset = tag >> 28, tag & 0x0fffffff
        if kind == 0:
            assert offset == 0
            return None
        if kind == 1:
            return offset
        if kind == 2:
            return unpack_from("<I", db, offset)[0]
        if kind in (8, 9, 10):
            width = 1 << (kind - 8)
            length = int.from_bytes(db[offset:offset + width], "little")
            return db[offset + width:offset + width + length]
        assert kind in (13, 14)
        count, = unpack_from("<I", db, offset)
        return [None] + [read(offset + i * 4) for i in range(1, count)]

    _, info, dirs, scripts = read(4)
    assert info[1:3] == [build.NAME.encode(), build.VERSION.encode()]
    assert info[5:7] == [b"noarch", build.LICENSE.encode()]
    assert info[15] == [None, [None, b"luci-base"]]
    assert len(info[3]) == 20
    assert hashlib.sha256(db.replace(info[3], bytes(20), 1)).digest()[:20] == info[3]
    assert scripts == [None, None, None, build.hook("postinst"), build.hook("prerm"),
                       None, None, build.hook("postinst")]
    contents = {}
    expected = dict(files)
    expected[f"lib/apk/packages/{build.NAME}.list"] = (
        0o644, "".join(f"/{p}\n" for p in sorted(files)).encode()
    )
    for kind, block in blocks[1:]:
        assert kind == 2
        d, i = unpack_from("<II", block)
        folder = dirs[d]
        assert folder[2] == [None, 0o755, b"root", b"root"]
        _, name, acl, size, mtime, digest = folder[3][i]
        assert acl[2:] == [b"root", b"root"]
        content = block[8:]
        assert size == len(content) and mtime == build.EPOCH
        assert hashlib.sha256(content).digest() == digest
        path = (folder[1] + b"/" + name).decode()
        assert path not in contents
        contents[path] = (acl[1], content)
    assert contents == expected
    assert info[12] == sum(len(blob) for mode, blob in expected.values())


def check_ipk(data, files):
    package = unpack_tar(data)
    assert set(package) == {"control.tar.gz", "data.tar.gz", "debian-binary"}
    assert package["debian-binary"] == (0o644, b"2.0\n")
    control = unpack_tar(package["control.tar.gz"][1])
    assert set(control) == {"control", "postinst", "prerm"}
    for key in ("postinst", "prerm"):
        assert control[key] == (0o755, build.hook(key))
    fields = dict(line.split(": ", 1) for line in control["control"][1].decode().splitlines())
    assert fields["Package"] == build.NAME and fields["Version"] == build.VERSION
    assert fields["Architecture"] == "all" and fields["Depends"] == "luci-base"
    assert unpack_tar(package["data.tar.gz"][1]) == files


def check_bundle(data, files):
    package = unpack_tar(data)
    prefix = f"{build.NAME}-{build.VERSION}/"
    for script in ("install.sh", "uninstall.sh"):
        assert package.pop(prefix + script) == (0o755, Path(__file__).with_name(script).read_bytes())
    sums = build.checksums({p: v for p, (_, v) in files.items()})
    assert package.pop(prefix + "SHA256SUMS") == (0o644, sums)
    assert package == {prefix + "files/" + p: item for p, item in files.items()}


def main():
    if not __debug__:
        raise RuntimeError("Run without -O")
    files = build.payload()
    assert set(build.ASSETS) == {p.name for p in (build.ROOT / "htdocs/luci-static/clair").glob("[!.]*")}
    assert set(build.VIEWS) == {p.name for p in (build.ROOT / "ucode/template/themes/clair").glob("[!.]*")}
    for script in (build.hook("postinst"), build.hook("prerm"), files[build.HELPER][1],
                   Path(__file__).with_name("install.sh").read_bytes(),
                   Path(__file__).with_name("uninstall.sh").read_bytes()):
        subprocess.run(["sh", "-n"], input=script, check=True)
    sums = {}
    for name, check in ((f"{build.NAME}-{build.VERSION}.apk", check_apk),
                        (f"{build.NAME}_{build.VERSION}_all.ipk", check_ipk),
                        (f"{build.NAME}-{build.VERSION}.tar.gz", check_bundle)):
        sums[name] = (build.OUT / name).read_bytes()
        check(sums[name], files)
        print(f"PASS  {name}  ({len(files)} theme files, modes, hooks)")
    assert (build.OUT / "SHA256SUMS").read_bytes() == build.checksums(sums)


if __name__ == "__main__":
    main()
