#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Standalone install, for devices without a compatible package manager.
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Run this installer as root." >&2; exit 1; }
( cd files && sha256sum -c ../SHA256SUMS )
dest=''
helper=usr/libexec/luci-theme-clair
static=www/luci-static/clair
views=usr/share/ucode/luci/template/themes/clair
for path in "$helper" "$static" "$views"; do
	if [ -e "$dest/$path" ] || [ -L "$dest/$path" ]; then
		echo "Existing /$path. Use the original package manager or uninstall the old standalone version first." >&2
		exit 1
	fi
done
sh "files/$helper" check
umask 022
mkdir -p "$dest/usr/libexec" "$dest/www/luci-static" "$dest/usr/share/ucode/luci/template/themes"
cleanup() {
	for source in files/"$static"/* files/"$views"/* files/"$helper"; do
		rm -f "$dest/${source#files/}"
	done
	rmdir "$dest/$static" "$dest/$views" 2>/dev/null || :
}
mkdir "$dest/$static"
mkdir "$dest/$views" || { rmdir "$dest/$static"; exit 1; }
trap cleanup EXIT
cp files/"$static"/* "$dest/$static/"
cp files/"$views"/* "$dest/$views/"
cp "files/$helper" "$dest/$helper"
chmod 755 "$dest/$helper"
"$dest/$helper" register
trap - EXIT
echo 'Clair installed. Select it in LuCI or run /usr/libexec/luci-theme-clair activate.'
