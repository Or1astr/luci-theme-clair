# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-theme-clair
PKG_VERSION:=0.1.30
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
PKG_BUILD_DEPENDS:=luci-base/host
CLAIR_LANGS:=$(notdir $(patsubst %/,%,$(dir $(wildcard $(CURDIR)/po/*/clair.po))))
CLAIR_ALIAS.zh_Hans:=zh-cn
CLAIR_ALIAS.zh_Hant:=zh-tw
CLAIR_ALIAS.pt_BR:=pt-br
CLAIR_ALIAS.nb_NO:=no
CLAIR_ALIAS.bn_BD:=bn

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
	$(INSTALL_DIR) $(PKG_BUILD_DIR)/i18n
	$(foreach lang,$(CLAIR_LANGS),po2lmo $(CURDIR)/po/$(lang)/clair.po $(PKG_BUILD_DIR)/i18n/clair.$(firstword $(CLAIR_ALIAS.$(lang)) $(lang)).lmo || exit 1;)
endef

define Package/luci-theme-clair/install
	$(INSTALL_DIR) $(1)/www/luci-static/clair
	$(INSTALL_DATA) ./htdocs/luci-static/clair/*.css ./htdocs/luci-static/clair/*.js ./htdocs/luci-static/clair/*.svg ./htdocs/luci-static/clair/*.png ./htdocs/luci-static/clair/*.webp $(1)/www/luci-static/clair/
	$(INSTALL_DIR) $(1)/usr/share/ucode/luci/template/themes/clair
	$(INSTALL_DATA) ./ucode/template/themes/clair/*.ut $(1)/usr/share/ucode/luci/template/themes/clair/
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) ./root/usr/libexec/luci-theme-clair $(1)/usr/libexec/
	$(INSTALL_DIR) $(1)/usr/lib/lua/luci/i18n
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/i18n/clair.*.lmo $(1)/usr/lib/lua/luci/i18n/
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
