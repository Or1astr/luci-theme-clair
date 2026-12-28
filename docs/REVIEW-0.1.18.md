# 概览与容量显示

## 先看外网，再看设备

外网带宽置于概览顶部。上传和下载各占一行，实时速率用大号数字，累计量放在同行。两条曲线共享最近 30 秒的时间轴和速率刻度。宽屏将曲线放在读数旁，窄屏放到读数下方。其余状态模块由 LuCI 排列。常见顺序为系统、内存、存储、端口、网络。没有物理端口模块时，外网统计仍可使用。

布局参考 [Apple 的图表指南](https://developer.apple.com/design/human-interface-guidelines/charts)、[布局指南](https://developer.apple.com/design/human-interface-guidelines/layout)和 [WWDC 图表设计示例](https://developer.apple.com/videos/play/wwdc2022/110340/)。原生模块的排序及折叠机制见 [LuCI 状态视图](https://github.com/openwrt/luci/blob/openwrt-25.12/modules/luci-mod-status/htdocs/luci-static/resources/view/status/index.js)。

## 两种累计量

- **外网**显示当前在线出口的三层设备计数器。首次读取就有累计值，第二次才有速率。IPv4 和 IPv6 共用一个设备时只计一次。出口集合改变、接口重建或计数器清零都可能改变累计值。它没有固定的日、月统计周期。
- **端口**保留 LuCI 原始的物理接口收发字节数。LAN 发出的流量可能来自 WAN 下载，因此各端口收发量不能直接相加作为外网统计。

外网与端口分别折叠。收起外网、将曲线滚出屏幕、切到后台或暂停轮询时，额外的 WAN 采样暂停。收起端口不影响仍可见的外网图表。用户对外网区域的折叠选择保存在本地浏览器。

## 容量各用一条轴

**内存**沿用 [LuCI 的计算方式](https://github.com/openwrt/luci/blob/openwrt-25.12/modules/luci-mod-status/htdocs/luci-static/resources/view/status/include/20_memory.js)。已使用量等于总量减去完全空闲的内存。缓存和缓冲已包含其中，分别在已用的范围内着色。可用量还会考虑能回收的部分，单独显示。交换空间有独立容量，保留原始空闲量。图形沿用 LuCI 进度条给出的百分比，小于一个百分点的项目可能只显示数值。

**存储**沿用[原生磁盘与挂载点视图](https://github.com/openwrt/luci/blob/openwrt-25.12/modules/luci-mod-status/htdocs/luci-static/resources/view/status/include/25_storage.js)的每卷用量和容量。参考 [Apple 的分卷储存空间视图](https://support.apple.com/guide/mac-help/change-storage-settings-mchl3d437fbc/mac)，每个卷有自己的分母。屏幕上只显示一条 0 到 100% 的轴，默认标在磁盘空间下。点按其他卷或使用键盘切换，轴移到对应行，所有数字和路径仍在原位。

只有设备名相同、以 `/dev/` 开头且 LuCI 用量读数一致的行才合并显示，保留所有路径。不同设备即便用量相同也独立列出。长挂载路径中的十六进制标识可点按展开，复制时保留原文。

## 验证

- 容量展示只读取原生组件已渲染的标题，无法识别的数据保留原生显示。外网累计复用速率查询得到的计数器，无额外采集服务或权限。
- 本地 Chromium 模拟四个物理端口和双栈共用的一个 PPPoE 出口。持续可见时，每分钟 30 次 WAN 查询，和 0.1.17 相同。折叠端口后仍为 30 次，折叠外网、滚出视口或暂停刷新后均为 0 次。每个条件独立观察 60 秒。
- WebKit 和 Chromium 用合成数据检查 1 至 6 口及 8 口、深浅外观、窄屏、键盘操作、滚动与设备更新。容量专项覆盖六种语言、六种宽度、交换空间、挂载点变化及数据缺失。

复测方式见[本地 LuCI 测试环境](../tests/lab/README.md)。
