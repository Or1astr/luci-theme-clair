# Clair 打包与回归测试

在仓库根目录运行以下两条命令。需要 Python 3.9 或更新版本，仅使用标准库。

```sh
python3 -B tools/package/build.py
python3 -B tools/package/check.py
```

`dist/` 包含 APK、IPK、独立安装包和 `SHA256SUMS`。版本和安装钩子从根目录的 Makefile 读取。检查脚本会解包，逐项核对文件、权限、安装钩子和校验和。构建与检查时应使用同一 `SOURCE_DATE_EPOCH`，默认值为 0。

本地 APK 为未签名的 APK v3，格式参照 [apk-tools 3.0.5 的格式说明](https://github.com/alpinelinux/apk-tools/blob/b5a31c0d865342ad80be10d68f1bb3d3ad9b0866/doc/apk-v3.5.scd) 与 [OpenWrt 25.12.5 的打包规则](https://github.com/openwrt/openwrt/blob/v25.12.5/include/package-pack.mk)。IPK 使用 [OpenWrt 24.10 的 tar 封装](https://github.com/openwrt/openwrt/blob/openwrt-24.10/scripts/ipkg-build)。在 OpenWrt SDK 中可把源码放到 `package/luci-theme-clair`，安装 LuCI feed 的 `luci-base` 后运行 `make package/luci-theme-clair/compile V=s`。SDK 使用自己的打包工具。

## 配置与卸载

- 安装只注册 `luci.themes.Clair`。若安装前已有未提交的 LuCI 更改，应先处理这些更改。若安装后需重新注册，运行 `/usr/libexec/luci-theme-clair register`。
- 启用时可在 LuCI 中选择 Clair，或运行 `/usr/libexec/luci-theme-clair activate`。
- 卸载前建议在 LuCI 中先选好要使用的其他主题。若 Clair 仍在使用，卸载钩子按 Bootstrap、Argon、BootstrapLight、BootstrapDark 的顺序选择可用主题。即使前置脚本失败，[apk 仍会删除文件](https://github.com/alpinelinux/apk-tools/blob/b5a31c0d865342ad80be10d68f1bb3d3ad9b0866/src/database.c#L3222-L3231)，因此应先确保至少有一个其他可用主题。
- 独立安装包解压后运行 `sh install.sh`，请保留同版本解压目录供 `sh uninstall.sh` 校验与卸载使用。通过包管理器安装的版本应由同一包管理器卸载。

## 离线测试

`test_lifecycle.py` 在工作区临时目录里编译指定 UCI 源码的命令行工具。除 C 编译器外，还需系统提供 `sh` 与 `sha256sum`。可分别传入 [25.12.5 对应的 UCI 源码](https://github.com/openwrt/uci/tree/66127cd76c5d0bd46d5a90302cc6110f53a4e2f8) 和 [24.10 分支对应的 UCI 源码](https://github.com/openwrt/uci/tree/16ff0badbde7e17ec3bd1f827ffe45922956cf86)。测试使用合成配置，无需 root 权限。

```sh
python3 -B tools/package/test_lifecycle.py /path/to/uci-source
```

覆盖独立安装、重复安装、同名主题冲突、启用、保留未提交设置、卸载回切和缺少备用主题的情况。测试只验证打包与配置流程，页面兼容性需分别检查。

## 翻译词库

遵循 [LuCI 的语言代码和文件名规则](https://github.com/openwrt/luci/blob/openwrt-25.12/luci.mk)。更新自有文案时同步编辑 `po/templates/clair.pot` 与各个 `po/<语言>/clair.po`，使用 `msgctxt "Clair"`。通用词条优先使用 LuCI 原有的 `_('…')`。当前校验器检查单数词条、占位符与源文件的一致性。

SDK 构建使用 luci-base 的主机端 po2lmo。独立打包使用仓库中预编译的词库，在构建前核对 PO、LMO 与校验清单。编辑翻译后，用官方 po2lmo 重新生成并提交词库及清单。

```sh
python3 -B tools/package/catalogs.py --update --compiler /path/to/po2lmo
python3 -B tools/package/catalogs.py --compiler /path/to/po2lmo
```
