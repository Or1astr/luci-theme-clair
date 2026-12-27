# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-theme-clair
PKG_VERSION:=0.1.11
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0

include $(INCLUDE_DIR)/package.mk

define Package/luci-theme-clair
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=4. Themes
  TITLE:=Clair theme for LuCI
  PKGARCH:=all
  DEPENDS:=+luci-base
endef

define Package/luci-theme-clair/description
  Responsive, self-contained LuCI theme with automatic dark mode.
endef

define Build/Prepare
	$(INSTALL_DIR) $(PKG_BUILD_DIR)
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/luci-theme-clair/install
	$(INSTALL_DIR) $(1)/www/luci-static/clair
	$(INSTALL_DATA) ./htdocs/luci-static/clair/*.css ./htdocs/luci-static/clair/*.js ./htdocs/luci-static/clair/*.svg ./htdocs/luci-static/clair/*.webp $(1)/www/luci-static/clair/
	$(INSTALL_DIR) $(1)/usr/share/ucode/luci/template/themes/clair
	$(INSTALL_DATA) ./ucode/template/themes/clair/*.ut $(1)/usr/share/ucode/luci/template/themes/clair/
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) ./root/usr/libexec/luci-theme-clair $(1)/usr/libexec/
endef

# On a running router use a targeted postinst, not /etc/uci-defaults. The
# default package handler otherwise commits pending changes in ALL configs.
define Package/luci-theme-clair/postinst
#!/bin/sh
if [ -n "$${IPKG_INSTROOT}" ]; then
	mkdir -p "$${IPKG_INSTROOT}/etc/uci-defaults" &&
	printf '%s\n' '/usr/libexec/luci-theme-clair register' > "$${IPKG_INSTROOT}/etc/uci-defaults/90_luci-theme-clair"
else
	/usr/libexec/luci-theme-clair register
fi
endef

define Package/luci-theme-clair/prerm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ "$${PKG_UPGRADE}" != 1 ]; then
	/usr/libexec/luci-theme-clair unregister
fi
endef

$(eval $(call BuildPackage,luci-theme-clair))
