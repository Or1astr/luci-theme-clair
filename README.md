<p align="right"><strong>简体中文</strong> &nbsp;·&nbsp; <a href="./README.en.md">English</a></p>

<p align="center">
<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/clair-mobile-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/clair-mobile.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/clair-dark.webp">
  <img src="./docs/screenshots/clair.webp" width="100%" alt="Clair · 为 OpenWrt 设计的 LuCI 主题">
</picture>
</p>

<p align="center">
  <strong>Clair</strong> 自动适配手机、平板和电脑。
</p>

<p align="center">
  <a href="#安装">安装指南</a> &nbsp;·&nbsp; <a href="#常见问题">常见问题</a> &nbsp;·&nbsp; <a href="https://github.com/Or1astr/luci-theme-clair/archive/refs/heads/main.zip">下载源码</a>
</p>

## 状态概览

在同一页查看 WAN 实时速率、资源占用和各端口的累计流量。

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/capacity-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/capacity.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/overview-dark.webp">
  <img src="./docs/screenshots/overview.webp" width="100%" alt="路由器概览，展示内存、存储和物理端口的收发量">
</picture>

## 登录与设置

界面跟随系统切换深浅色。登录后，从侧栏搜索菜单即可跳转到相应的设置页。

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/login-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/login.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/mobile-dark.webp">
  <img src="./docs/screenshots/mobile.webp" width="100%" alt="Clair 的手机界面与登录壁纸">
</picture>

<details>
<summary>接口详情与收发统计</summary>

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/interface-phone-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/interface-phone.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/interface-dark.webp">
  <img src="./docs/screenshots/interface.webp" width="100%" alt="网络接口，展开 LAN 可查看收发量和端口状态">
</picture>

</details>

<details>
<summary>IPv4 和 IPv6 上游信息</summary>

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/ports-phone-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/ports-phone.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/ports-dark.webp">
  <img src="./docs/screenshots/ports.webp" width="100%" alt="端口状态与 IPv4、IPv6 上游信息">
</picture>

</details>

<sub>截图使用模拟数据。<a href="./docs/screenshots/overview.webp">浅色概览</a> · <a href="./docs/screenshots/overview-dark.webp">深色概览</a> · <a href="./docs/screenshots/mobile.webp">手机界面</a></sub>

## 安装

**0.1.29-r1** 适用于使用 ucode 模板的 LuCI。APK 已在 OpenWrt 25.12.5 上验证安装。IPK 已通过离线打包检查，尚未在 opkg 设备上实装。

### 1. 在电脑上构建

[下载源码](https://github.com/Or1astr/luci-theme-clair/archive/refs/heads/main.zip)并解压，在项目根目录用 Python 3.9 或更高版本运行以下命令。

```sh
python3 -B tools/package/build.py
python3 -B tools/package/check.py
```

### 2. 在路由器上安装

保留一个备用主题，先处理 LuCI 中尚未应用的更改。把 `dist/` 中对应的安装包和 `SHA256SUMS` 复制到路由器的 `/tmp`，再通过 SSH 执行对应命令。

<details>
<summary>使用 <strong>apk</strong> 安装</summary>

本地构建的 APK 未签名，请仅安装自己构建或已确认来源可信的包。

```sh
cd /tmp
grep '  luci-theme-clair-0.1.29-r1.apk$' SHA256SUMS | sha256sum -c - &&
apk add --allow-untrusted ./luci-theme-clair-0.1.29-r1.apk
```

</details>

<details>
<summary>使用 <strong>opkg</strong> 安装</summary>

```sh
cd /tmp
grep '  luci-theme-clair_0.1.29-r1_all.ipk$' SHA256SUMS | sha256sum -c - &&
opkg install ./luci-theme-clair_0.1.29-r1_all.ipk
```

</details>

### 3. 启用 Clair

在 LuCI 的 **系统 → 系统 → 语言和界面** 中选择 **Clair** 并应用。也可以通过 SSH 启用。

```sh
/usr/libexec/luci-theme-clair activate
```

卸载前先切回其他主题，再运行 `apk del luci-theme-clair` 或 `opkg remove luci-theme-clair`。独立安装包和 SDK 构建方式见[打包说明](tools/package/README.md)。

## 常见问题

<details>
<summary>WAN 流量取自哪个端口，累计值从什么时候算起？</summary>

Clair 分别按 LuCI 的 IPv4 和 IPv6 默认路由，选择优先级最高（metric 最小）的在线出口。PPPoE 和 DHCP 都统计承载连接的底层网口。同优先级的出口合并统计，共用的端口只算一次。

累计值从物理端口计数器上次重置时算起。重新拨号后，原网口可能继续累计。换口后直接显示新口的累计值，曲线重新开始。

Clair 保留最近 60 秒的流量曲线。曲线在屏幕内时每秒读取一次端口计数。滚出屏幕或在同一标签页切换到其他 LuCI 页面后，每 2 秒读取一次。折叠「WAN 流量」、暂停自动刷新或将标签页切到后台即可暂停。第一次测速需要两次读数。

关于双栈连接和物理端口的计量方式，见[外网与存储](docs/REVIEW-0.1.19.md)。

</details>

<details>
<summary>如何查看 CPU 使用率和磁盘挂载路径？</summary>

如果设备在「架构」下提供主频读数，点按「瞬时频率」即可测量约 3 秒的 CPU 使用率。封装功耗与深度空闲数据取决于硬件和现有读取权限。详见[采样与性能](docs/REVIEW-0.1.17.md)。

内存条按占用构成分段。磁盘、临时空间和独立卷各有一条进度条。点开存储设备名可以查看合并的挂载路径。

</details>

<details>
<summary>如何切换语言？</summary>

Clair 沿用 LuCI 的语言设置。在 **系统 → 系统 → 语言和界面** 中选择语言或「自动」。需要其他语言时，安装相应的 `luci-i18n-base-<语言代码>`，插件另装 `luci-i18n-<插件名>-<语言代码>`。

主题自有文字提供英文原文，以及简体中文、繁体中文、日语、德语、法语、西班牙语和阿拉伯语译文。缺少译文时回退到原文。

[语言与插件验证](docs/REVIEW-0.1.12.md)

</details>

<details>
<summary>新安装的 LuCI 插件能直接用吗？</summary>

Clair 保留 LuCI 原有的菜单和权限。使用标准 LuCI 表单、列表、弹窗和选项卡的插件会继承通用样式。自绘图表和内嵌网页保留插件自己的样式。Clair 还对防火墙、统计、Tailscale、OpenClash 和 BetterDPI 等页面做了专门适配。

在「状态 → 防火墙」可以查找规则、跳转到指定链。重新加载页面时，Clair 会在内容就绪后恢复阅读位置。主题还支持减少动态效果、降低透明度和增强对比度。

[插件适配](docs/REVIEW-0.1.13.md) · [防火墙](docs/REVIEW-0.1.14.md) · [表单与控件](docs/REVIEW-0.1.15.md) · [刷新与滚动](docs/REVIEW-0.1.11.md)

</details>

<details>
<summary>如何更换登录壁纸？</summary>

将 JPG、PNG、WebP 或 AVIF 文件放入 `/www/luci-static/clair/background/`。有多张图片时，每次打开登录页会轮换。登录前即可访问这些图片，请使用适合公开展示的内容。

安装 Argon 设置插件后，Clair 会沿用其壁纸来源。选择 Bing 每日壁纸时，浏览器会请求外部图片。加载失败时依次尝试 Clair 本地目录、Argon 上传目录和默认背景。登录后的管理页面只使用本地背景。

</details>

## 开发

[设计与适配](docs/DESIGN.md) · [本地 LuCI 测试](tests/lab/README.md) · [壁纸渲染](tools/optics/README.md) · [Apache 2.0](LICENSE) · [来源与修改说明](NOTICE)
