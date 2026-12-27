#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Run this uninstaller as root." >&2; exit 1; }
dest=''
if [ -e "$dest/lib/apk/packages/luci-theme-clair.list" ] || [ -e "$dest/usr/lib/opkg/info/luci-theme-clair.list" ]; then
	echo "Clair is managed by apk or opkg. Remove it through the same package manager." >&2
	exit 1
fi
manifest="$PWD/SHA256SUMS"
( cd files && sha256sum -c "$manifest" )
( cd "$dest/" && sha256sum -c "$manifest" )
helper=usr/libexec/luci-theme-clair
static=www/luci-static/clair
views=usr/share/ucode/luci/template/themes/clair
"$dest/$helper" unregister
for source in files/"$static"/* files/"$views"/* files/"$helper" files/usr/lib/lua/luci/i18n/clair.*.lmo; do
	rm -f "$dest/${source#files/}"
done
rmdir "$dest/$static" "$dest/$views" 2>/dev/null || :
echo 'Clair removed.'
