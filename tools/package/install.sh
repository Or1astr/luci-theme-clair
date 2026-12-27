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
i18n=usr/lib/lua/luci/i18n
for path in "$helper" "$static" "$views"; do
	if [ -e "$dest/$path" ] || [ -L "$dest/$path" ]; then
		echo "Existing /$path. Use the original package manager or uninstall the old standalone version first." >&2
		exit 1
	fi
done
sh "files/$helper" check
for file in files/"$i18n"/clair.*.lmo; do
    target="$dest/${file#files/}"
    if [ -e "$target" ] || [ -L "$target" ]; then
        echo "Existing $target. Use the original package manager or uninstall the old version." >&2
        exit 1
    fi
done
umask 022
mkdir -p "$dest/usr/libexec" "$dest/www/luci-static" "$dest/usr/share/ucode/luci/template/themes"
cleanup() {
    for source in files/"$static"/* files/"$views"/* files/"$helper" files/"$i18n"/clair.*.lmo; do
		rm -f "$dest/${source#files/}"
	done
	rmdir "$dest/$static" "$dest/$views" 2>/dev/null || :
}
mkdir "$dest/$static"
mkdir "$dest/$views" || { rmdir "$dest/$static"; exit 1; }
trap cleanup EXIT
mkdir -p "$dest/$i18n"
cp files/"$i18n"/clair.*.lmo "$dest/$i18n/"
cp files/"$static"/* "$dest/$static/"
cp files/"$views"/* "$dest/$views/"
cp "files/$helper" "$dest/$helper"
chmod 755 "$dest/$helper"
"$dest/$helper" register
trap - EXIT
echo 'Clair installed. Select it in LuCI or run /usr/libexec/luci-theme-clair activate.'
