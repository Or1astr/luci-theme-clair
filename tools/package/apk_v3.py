# SPDX-License-Identifier: Apache-2.0
"""Small, deterministic writer for unsigned, regular-file-only APK v3 themes.

Wire format and field numbers are defined by apk-tools 3.0.5 in doc/apk-v3.5.scd,
src/apk_adb.h, src/adb.h and src/app_mkpkg.c. The SDK Makefile is independent of
this helper and uses OpenWrt's native apk mkpkg instead.
"""

import hashlib
from pathlib import PurePosixPath
from struct import pack, pack_into
import zlib


class Metadata:
    def __init__(self):
        # compat version, version and reserved bytes, followed by the root tag.
        self.data = bytearray(8)

    def store(self, kind, value, alignment):
        self.data.extend(bytes(-len(self.data) % alignment))
        offset = len(self.data)
        self.data.extend(value)
        if len(self.data) >= 1 << 28:
            raise ValueError("APK metadata too large")
        return (kind << 28) | offset

    def number(self, value):
        if 0 <= value < 1 << 28:
            return 0x10000000 | value
        return self.store(2, pack("<I", value), 4)

    def blob(self, value):
        if isinstance(value, str):
            value = value.encode()
        if not value:
            return 0
        length = len(value)
        width = 1 if length <= 255 else 2 if length <= 65535 else 4
        return self.store({1: 8, 2: 9, 4: 10}[width], length.to_bytes(width, "little") + value, width)

    def record(self, *fields, kind=14):
        while fields and not fields[-1]:
            fields = fields[:-1]
        if not fields:
            return 0
        count = 1 + len(fields)
        return self.store(kind, pack(f"<{count}I", count, *fields), 4)

    def array(self, values):
        return self.record(*values, kind=13)


def block(kind, payload):
    size = len(payload) + 4
    if size >= 1 << 30:
        raise ValueError("APK block too large")
    return pack("<I", kind << 30 | size) + payload + bytes(-size % 8)


def build(name, version, description, license_id, epoch, files, postinst, prerm):
    db = Metadata()
    text, number, record = db.blob, db.number, db.record
    files = dict(files)
    files[f"lib/apk/packages/{name}.list"] = (
        0o644, "".join(f"/{path}\n" for path in sorted(files)).encode()
    )
    dirs = {"": []}
    for path, item in sorted(files.items()):
        source = PurePosixPath(path)
        for parent in source.parents:
            if str(parent) != ".":
                dirs.setdefault(str(parent), [])
        dirs[str(source.parent)].append((source.name, *item))

    root = text("root")
    acl = {mode: record(number(mode), root, root) for mode in (0o644, 0o755)}
    timestamp = number(epoch)
    paths, data = [], []
    for path_id, (parent, contents) in enumerate(sorted(dirs.items()), 1):
        members = []
        for file_id, (filename, mode, payload) in enumerate(contents, 1):
            members.append(record(text(filename), acl[mode], number(len(payload)),
                                  timestamp, text(hashlib.sha256(payload).digest())))
            if payload:
                data.append(block(2, pack("<II", path_id, file_id) + payload))
        paths.append(record(text(parent), acl[0o755], db.array(members)))

    # ADBI_PI_HASHES stores the first 20 octets of the SHA-256 digest of
    # the metadata block with this field zero-filled, as in apk mkpkg.
    uid = text(bytes(20))
    size = sum(len(payload) for mode, payload in files.values())
    info = record(text(name), text(version), uid, text(description),
                  text("noarch"), text(license_id), text(name), 0, 0, 0,
                  timestamp, number(size), 0, 0, db.array([record(text("luci-base"))]))
    post = text(postinst)
    scripts = record(0, 0, post, text(prerm), 0, 0, post)
    package = record(info, db.array(paths), scripts)
    pack_into("<I", db.data, 4, package)
    offset = (uid & 0x0fffffff) + 1
    db.data[offset:offset + 20] = hashlib.sha256(db.data).digest()[:20]
    stream = zlib.compressobj(level=9, wbits=-15)
    payload = b"ADB.pckg" + block(0, db.data) + b"".join(data)
    return b"ADBd" + stream.compress(payload) + stream.flush()
