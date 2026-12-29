# 本机 LuCI 预览

需要 Python 3.9 或更高版本。将同一版本 LuCI 的公开前端资源放在项目根目录的 `.work/lab/`，保留下列相对路径。只需前端文件和菜单。

- `www/luci-static/resources/` 包含 LuCI 核心脚本、图标、协议、工具和要预览的页面脚本。
- `usr/share/luci/menu.d/*.json` 负责构建菜单。
- `usr/share/ucode/luci/template/view.ut` 和 `usr/share/ucode/luci/template/admin_status/index.ut` 提供页面结构。

在项目根目录运行以下命令。截图脚本默认使用 8732 端口。

```sh
python3 tests/render_shell.py
python3 tests/lab/serve.py --port 8732
```

打开 [概览](http://127.0.0.1:8732/)、[系统设置](http://127.0.0.1:8732/cgi-bin/luci/admin/system/system)、[网络接口](http://127.0.0.1:8732/cgi-bin/luci/admin/network/network) 或 [登录预览](http://127.0.0.1:8732/login)。页面可加 `?lang=en` 查看英文，`?pending=1` 查看待提交更改，`?readonly=1` 测试只读视图。更改模板后须重新生成 HTML。

服务仅绑定本机回环地址，使用合成的 RPC 数据和静态响应。登录预览禁止提交表单。菜单可见性、少量中文文案和硬件状态均为样例。未提供脚本的插件只显示标题。真实鉴权、插件权限、配置提交和网络诊断不在此预览中执行。

## 插件样例

将插件公开前端文件放入 `.work/plugin-check/static/`，其下的 `resources/` 和 `bootstrap/` 与 `www/luci-static/` 对应。当前主题从源码目录直接提供。需要提供与当前 LuCI 版本配套的 `ttyd.json`、`upnp.json` 菜单，以及 `attendedsysupgrade`、`dockerman`、`package-manager`、`statistics`、`ttyd` 和 `upnp` 的 `*.zh.json` 测试词条。词条和菜单放在 `.work/plugin-check/`。测试使用公开视图脚本和虚构响应，不需要导出设备的运行数据。

在另一个终端运行 `python3 -B tests/lab/plugins.py`。服务绑定在 `127.0.0.1:8738`。核心视图使用 `127.0.0.1:8732`，两个预览端口只供本机测试。

- 给概览或 DHCP 页面加 `?field=1`，可以看到双栈、同名本地域名、匿名设备和长字段。
- `node tests/breadth.cjs --both --wide` 逐页检查文档宽度、异常窄列、控件边界、错误和空白页面。结果在 `.work/v015/breadth/`。加上页面路径片段可只看一页。
- `node tests/regression.cjs` 使用本机合成环境。单项可以运行 `node tests/regression.cjs tables panels motion recovery`。在生成离线预览和图册后，运行 `node tests/regression.cjs --file`。
- `node tests/continuity.cjs` 记录连续帧的高度、相邻行和页脚位置。连续性检查会暂时停止样例轮询，刷新与焦点恢复由 `leases.cjs`、`uplinks.cjs`、`status-refresh.cjs` 分开验证。
- 登录错误样例来自 `sysauth.ut` 的提示分支，单独写到 `.work/login-invalid.html`。错误恢复检查只渲染这一分支，不尝试登录。
- `tests/templates.uc` 用于包含 LuCI 模块的 ucode 环境，在解包后的安装根目录运行，校验登录、状态、网络和插件视图各自加载的资源。


## 0.1.6 专项复查

在上述环境之外，准备本地插件资源副本。将原生公共脚本和插件资源放入 `.work/audit/static/resources/`，中文 LMO 打包为 `.work/audit/lang.tar`，OpenClash 的 HTM 视图放入 `.work/audit/view/`。运行 `python3 -B tests/lab/repair.py`，监听 127.0.0.1:8743。该服务只为离线样例提供模拟响应。OpenClash 页面使用模板片段和公共脚本，不执行服务动作。

```sh
node tests/repair-openclash.cjs
node tests/repair-tail.cjs --capture
node tests/repair-network.cjs
node tests/repair-panels.cjs
node tests/scroll.cjs --native
```

滚动检查仍用 8732 端口。默认加快样例轮询，传入 `--native` 时保留 5 秒间隔。每个阅读位置至少覆盖两次换表。


## 0.1.10 专项复测

生成样例页并启动 8732 服务后，运行 `node tests/regression.cjs contrast optics material wallpaper`。材质测试检查抽屉模糊、菜单边缘与登录文字的实际渲染。壁纸测试使用本地拦截响应。

`node tests/stats-layout.cjs` 读取 `.work/audit/static/resources/view/statistics/graphs.js` 和 `.work/plugin-check/statistics.zh.json`，用合成的 RRD 数据检查统计页。完整回归套件在这两个资源齐备时自动加入统计页测试。

## 0.1.12 语言与插件

运行 `node tests/regression.cjs addon language-setting languages`。默认使用英语和主题自带语言验证实际 cbi.js 的翻译查找。要覆盖其他 LuCI 语言，将官方 `modules/luci-base/po/<语言>/base.po` 通过 po2lmo 编译到 `.work/i18n/base-<语言>.lmo`。测试按目录名自动发现，例如 `base-pt_BR.lmo` 和 `base-zh_Hant.lmo`。这些外部基础词库只供测试。

## 0.1.14 桌面回归

按前文启动 8732、8738 和 8743 三个本地服务。`node tests/desktop-navigation.cjs --capture` 在隔离窗口中模拟滚轮、历史跳转和跨页导航。防火墙使用本机样例和已知视图的模拟加载函数。另可分别运行以下检查。

```sh
node tests/desktop-frame.cjs
node tests/rates.cjs
node tests/readings.cjs
node tests/firewall-status.cjs
node tests/firewall-status.cjs --after
```

## 0.1.15 界面一致性

启动三个本地样例服务后，运行以下命令。页签测试直接记录浏览器绘制的帧，建议单独运行，避免同时进行其他浏览器录制。

```sh
node tests/regression.cjs overview-layout action-width tab-stability device-icons argon zones-align
node tests/ports.cjs
```

- `overview-layout` 比较进度条起点、读数基线、上游卡片分隔线和网速曲线的中间帧，也覆盖没有端口模块、窄屏系统帮助和重启警告。
- `action-width` 用模拟响应切换启动项状态。`tab-stability` 检查长短页签往返、键盘操作、减少动态效果及滚动空间释放。
- `device-icons` 和 `argon` 分别提供设备状态、主题配置和背景文件的本地样例。`zones-align` 分别在标准样例与加载 LuCI 中文防火墙词库的样例中验证。
- `ports` 会额外生成 `review/ports.html`，可离线查看实际主题代码绘出的趋势图，切换深浅色、模拟端口插拔和读数变化。

## 0.1.16 多网口与手机顶栏

本地服务使用上面的 8732、8738 和 8743 端口。使用 `node tests/regression.cjs port-counts mobile-header rates` 运行三项检查。

- `node tests/port-counts.cjs --capture` 拦截本机样例的设备、计数与 PoE 数据，用原生 LuCI 端口视图对照核验。截图在 `.work/v0116/matrix/`。
- `node tests/mobile-header.cjs --capture` 检查滚动阈值两侧的颜色、吸顶位置、浏览器可见高度变化、抽屉与无障碍选项。截图在 `.work/v0116/scroll/`。
- `node tests/ports.cjs` 生成 `review/ports.html`，可在样例中切换 2、4、6、8 口。实际硬件按 LuCI 返回的端口列表自动排列。

## 0.1.17 概览采样与布局

按上文启动三个本地服务。运行 `node tests/regression.cjs rates cpu-details overview-layout port-counts`。

- `rates` 在同一页替换模拟的接口状态，通过 LuCI 刷新网络缓存，检查 PPPoE 和 DHCP 换口、主备切换、路由优先级、双栈去重、等价多出口、VPN 与 VLAN。另测计数器重置、面板不可见、暂停与权限不足。
- `cpu-details` 通过 LuCI 的文件接口返回模拟计数。检查默认零额外采样、能量计数回绕、部分传感器不可用、重新测量、键盘和提前关闭。
- `overview-layout` 逐帧检查 WAN 读数即时更新、双向曲线短暂滑动、图框和数字位置稳定，并验证减少动态效果时直接更新。`port-counts` 检查表头与端口名称对齐、图标间距和不同端口数量。
- 页面样例根据 `header.ut` 中的加载条件选择主题资产。用 `tests/templates.uc` 在 LuCI 的 ucode 环境复核实际输出。

## 0.1.19 物理 WAN 与概览分组

启动 8732、8738、8743 三个本地样例服务，运行 `node tests/regression.cjs rates capacity overview-layout port-counts contrast uplinks`。

- `rates` 区分 PPPoE 拨号设备和底层网口，覆盖双栈去重、单独 IPv6 默认路由、VLAN 父设备、多个出口、单位切换、计数重置、暂停与权限不足。在窄屏上核对 60 秒时间轴、峰值进出与请求次数，再用 1.75 秒的采样间隔检查左侧曲线的控制点只发生水平位移。
- `desktop-navigation` 在原生端口列表和曲线以不同间隔刷新的情况下，逐帧对比同一物理口的累计值和布局。
- `capacity` 验证内存构成、交换空间、每个文件系统的进度、同一块设备的多个挂载路径、嵌套 overlay 以及数值恰巧相同的独立卷。测试涵盖键盘展开路径、轮询换表和焦点恢复。
- `uplinks` 与 `overview-layout` 检查双栈分组、IPv6 复制、多个 DNS、统计展开、网关与连接时间对齐。
- `node tests/port-counts.cjs --capture` 用原生 LuCI 模块验证不同端口数量。当前版本无需旧包。可选的 `--before` 对照需要先把 0.1.18 源码解包到 `.work/v0119/base/`。
- `node tests/ports.cjs` 导出带真实主题采样代码的离线演示，演示用合成物理口字节计数器。

## 保存并应用、命令弹窗与 WAN 采样

在 8732 和 8738 两个本机样例服务运行时，执行 `node tests/regression.cjs apply command-dialogs rates rates-navigation`。

- `apply` 在浏览器中模拟 LuCI 的保存和确认响应，核对同页重新载入后的滚动位置、标签页、连接风险提示、取消、失败和超时回滚。页面真实跳转，所有配置请求都留在本机。
- `command-dialogs` 用合成响应测试软件包管理器的等待、输出、长报错、键盘关闭和重启提示。不会执行设备命令。前两项可单独加 `--capture` 将截图保存到 `.work/apply/`。
- `rates-navigation` 在同一标签页切换概览、设置和路由页，核对首帧速率、历史、请求次数、换口和过期行为。配合 `rates` 检查暂停、折叠、后台标签和权限变化。


## 玻璃边缘与阅读区

在 8732 端口启动本地样例，运行 `node tests/regression.cjs contrast optics material wallpaper desktop-frame`。登录框轮廓在 1、2、3 倍像素密度下检查，合成黑白条纹用于比较折射边缘与输入区下方的细节。桌面测试会延迟壁纸加载、滚动多屏、切换宽度，并比较顶栏内的像素。文字对比度采样覆盖登录、菜单、概览和系统设置。

## 桌面缩放与窗口背景

运行 `node tests/zoom.cjs --capture` 可在独立的临时 Chrome 配置中测试 80%、90%、100%、110%、125%、150%、175% 和 200% 的网页缩放。每一档都检查 850 个 CSS 像素附近的窗口宽度，截图写到 `.work/zoom/`。运行 `node tests/regression.cjs zoom desktop-frame desktop-navigation contrast` 可一并检查窗口裁切、吸顶顶栏、导航位置和文字对比度。
