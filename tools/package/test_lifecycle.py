#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Exercise the theme helper against a real, locally compiled OpenWrt UCI CLI.

Usage: python3 -B tools/package/test_lifecycle.py PATH_TO_UCI_SOURCES
No access to a router, system UCI, root privileges or external services needed.
"""

import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

import build


def compile_cli(source, workspace):
    source = source.resolve()
    private = workspace / "source"
    private.mkdir()
    units = ["cli.c", "libuci.c", "file.c", "util.c", "parse.c", "delta.c"]
    for name in (*units, "uci_internal.h", "uci.h", "list.c"):
        shutil.copyfile(source / name, private / name)
    (private / "uci_config.h").write_text("/* local unit test */\n")
    header = private / "uci.h"
    content = header.read_text()
    for path in ("/etc/config", "/tmp/.uci", "/var/run/uci"):
        assert f'"{path}"' in content
        content = content.replace(f'"{path}"', f'"{workspace}{path}"')
    header.write_text(content)
    subprocess.run([os.environ.get("CC", "cc"), "-I.", "-std=gnu99", "-o", "../uci", *units],
                   cwd=private, check=True)


def exercise(root):
    env = dict(os.environ, PATH=f"{root}:{os.environ['PATH']}")
    helper = root / build.HELPER
    config = root / "etc/config/luci"
    for path in ("etc/config", "tmp/.uci", "var/run/uci", "usr/share/ucode/luci/template"):
        (root / path).mkdir(parents=True)
    (root / "usr/share/ucode/luci/template/header.ut").write_text("LuCI\n")
    for name in ("bootstrap", "argon"):
        (root / "www/luci-static" / name).mkdir(parents=True)
        view = root / "usr/share/ucode/luci/template/themes" / name
        view.mkdir(parents=True)
        for file in ["header.ut", "footer.ut"]:
            (view / file).write_text(name)
    # Redirect the packaged helper and the standalone scripts to a private root.
    files = build.payload()
    source = files[build.HELPER][1].decode()
    for path in ("/usr/share/ucode", "/www/luci-static", "/etc/config", "/tmp/clair-uci"):
        source = source.replace(path, str(root) + path)
    files[build.HELPER] = (0o755, source.encode())
    with tarfile.open(fileobj=io.BytesIO(build.bundle(files)), mode="r:gz") as bundle:
        for member in bundle:
            path = (root / member.name).resolve()
            assert root in path.parents and member.isfile()
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(bundle.extractfile(member).read())
            path.chmod(member.mode)
    scripts = root / f"{build.NAME}-{build.VERSION}"
    for name in ("install.sh", "uninstall.sh"):
        script = scripts / name
        body = script.read_text()
        assert "dest=''" in body
        script.write_text(body.replace("dest=''", f"dest='{root}'").replace("$(id -u)", "0"))

    def run(name, ok=True):
        result = subprocess.run(["/bin/sh", str(scripts / name)], env=env, capture_output=True, text=True)
        assert (result.returncode == 0) == ok, (name, result.returncode, result.stderr)
    config.write_text("""config core 'main'
    option mediaurlbase '/luci-static/argon'
    option lang 'zh_cn'
config internal 'themes'
    option Bootstrap '/luci-static/bootstrap'
    option Argon '/luci-static/argon'
""")

    def uci(*args):
        return subprocess.check_output([str(root / "uci"), *args], env=env, text=True).strip()

    def invoke(action, ok=True):
        result = subprocess.run(["/bin/sh", str(helper), action], env=env, capture_output=True, text=True)
        assert (result.returncode == 0) == ok, (action, result.returncode, result.stderr)
        assert not list((root / "tmp").glob("clair-uci.*"))
        assert not list((root / "etc/config").glob(".clair.*"))

    media, entry = "luci.main.mediaurlbase", "luci.themes.Clair"
    before = uci("show", "luci")
    run("install.sh")
    run("install.sh", ok=False)
    invoke("check")
    # Missing overview assets must fail before changing the active theme.
    rates = root / build.STATIC / "rates.js"
    saved_rates = rates.read_bytes()
    rates.unlink()
    invoke("activate", ok=False)
    assert uci("get", media) == "/luci-static/argon"
    rates.write_bytes(saved_rates)
    invoke("register")
    assert uci("get", media) == "/luci-static/argon"
    assert uci("get", entry) == "/luci-static/clair"
    registered = config.stat().st_ino
    invoke("register")
    assert registered == config.stat().st_ino
    marker = root / "lib/apk/packages/luci-theme-clair.list"
    marker.parent.mkdir(parents=True)
    marker.touch()
    run("uninstall.sh", ok=False)
    marker.unlink()
    run("uninstall.sh")
    assert not any((root / item).exists() for item in files)
    assert uci("show", "luci") == before
    run("install.sh")
    invoke("unregister")
    invoke("unregister")
    assert uci("show", "luci") == before
    invoke("activate")
    assert uci("get", media) == "/luci-static/clair"
    invoke("register")
    assert uci("get", media) == "/luci-static/clair"
    uci("set", "luci.main.lang=en")
    pending = uci("changes", "luci")
    assert pending
    for action in ["check", "activate", "register"]:
        invoke(action, ok=False)
    invoke("unregister")
    assert uci("get", media) == "/luci-static/bootstrap"
    assert entry not in uci("show", "luci")
    assert pending == uci("changes", "luci")
    uci("revert", "luci")
    assert uci("get", "luci.main.lang") == "zh_cn"
    invoke("activate")
    (root / "usr/share/ucode/luci/template/themes/bootstrap/header.ut").unlink()
    invoke("unregister")
    assert uci("show", "luci") == before
    uci("set", entry + "=/luci-static/third-party")
    uci("commit", "luci")
    for action in ("register", "activate", "check"):
        invoke(action, ok=False)
    invoke("unregister")
    assert uci("get", entry) == "/luci-static/third-party"
    uci("delete", entry)
    uci("commit", "luci")
    invoke("activate")
    (root / "usr/share/ucode/luci/template/themes/argon/header.ut").unlink()
    invoke("unregister", ok=False)
    assert uci("get", media) == "/luci-static/clair"
    (root / build.STATIC / "port-down.svg").unlink()
    invoke("activate", ok=False)
    assert not uci("changes", "luci")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O")
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    testdir = build.ROOT / ".work/pkg"
    testdir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=testdir) as tmp:
        root = Path(tmp)
        compile_cli(Path(sys.argv[1]), root)
        exercise(root)
        print("PASS:", Path(sys.argv[1]).name, "register, activate, repeat, preserve pending edits, conflict and fallback checks")
