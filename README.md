# Clair for LuCI

Clair 是为 OpenWrt 路由器设计的响应式 LuCI 主题。手机和电脑共用一套界面，自动适配窗口宽度和系统深浅色。导航、表单与插件沿用原有 LuCI 权限和操作。

![Clair 浅色模式下的网络接口列表](docs/screenshots/interfaces.png)

| 登录 | 侧栏 | 网络接口 |
| --- | --- | --- |
| ![深色登录](docs/screenshots/login.png) | ![深色侧栏](docs/screenshots/sidebar.png) | ![手机接口列表](docs/screenshots/interfaces-phone.png) |

截图来自本地 LuCI 样例，使用模拟数据。

## 功能

- 在概览里查看端口连接、协商速率、上下游地址和 DHCP 租约。实时读数采用等宽数字。
- 从侧栏搜索菜单，使用手机时可展开设备详情和配置表单。重载同一页面时，等内容就绪后恢复阅读位置。
- 针对防火墙、统计、Tailscale、OpenClash 和 BetterDPI 等页面调整布局。插件独立安装，内嵌的第三方管理界面保留自身样式。
- 支持减少动态效果、降低透明度和增强对比度。

## 安装与启用

当前版本为 **0.1.11-r1**，适用于使用 ucode 模板的 LuCI。已在 OpenWrt 25.12.5 环境验证 APK 安装。IPK 已通过离线打包检查，尚未在 opkg 设备上实装。

先保留一个可用的备用主题，处理好 LuCI 中尚未应用的改动。使用 Python 3.9 或以上版本，在源码根目录构建并检查安装包。

```sh
python3 -B tools/package/build.py
python3 -B tools/package/check.py
```

把 `dist/` 中与设备包管理器匹配的安装包及 `SHA256SUMS` 复制到路由器的 `/tmp`。在路由器上运行相应的一组命令。APK 未签名，请仅安装自己构建或确认来源可信的包。

**使用 apk 的设备**

```sh
cd /tmp
grep '  luci-theme-clair-0.1.11-r1.apk$' SHA256SUMS | sha256sum -c - &&
apk add --allow-untrusted ./luci-theme-clair-0.1.11-r1.apk
```

**使用 opkg 的设备**

```sh
cd /tmp
grep '  luci-theme-clair_0.1.11-r1_all.ipk$' SHA256SUMS | sha256sum -c - &&
opkg install ./luci-theme-clair_0.1.11-r1_all.ipk
```

安装只注册主题。在 LuCI 的系统设置中选择 Clair 并应用，或通过 SSH 运行以下命令。

```sh
/usr/libexec/luci-theme-clair activate
```

卸载前先切回其他主题，再运行 `apk del luci-theme-clair` 或 `opkg remove luci-theme-clair`。独立安装包、SDK 构建和回退方式见[打包说明](tools/package/README.md)。

## 登录壁纸

默认使用随包附带的蓝色背景。自定义图片可放在 `/www/luci-static/clair/background/`，支持 JPG、PNG、WebP 和 AVIF。多张图片在打开登录页时轮换。壁纸可以在登录前查看，请只使用适合公开的图片。

如已安装 Argon 设置插件，Clair 会沿用其壁纸来源。使用 Bing 每日壁纸时，浏览器会请求外部图片。选择「内置」可使用本地图片。在线图片加载失败时依次尝试 Clair 本地目录、Argon 上传目录和默认背景。登录后的管理页面不使用在线壁纸。

## 开发

- [设计与适配](docs/DESIGN.md) · [0.1.11 刷新修复](docs/REVIEW-0.1.11.md)
- [本地 LuCI 测试环境](tests/lab/README.md) · [自带背景的渲染方法](tools/optics/README.md)
- [Apache License 2.0](LICENSE) · [来源和修改说明](NOTICE)
