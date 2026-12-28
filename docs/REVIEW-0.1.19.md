# 物理 WAN、存储与网络

## 同一个端口，同一份累计

概览标题旁显示正在取数的设备。Clair 根据 LuCI 的运行态接口关系，将默认出口映射到下层端口。IPv4 和 IPv6 都经过同一条 PPPoE 链路时，使用承载拨号的物理口，排除上层拨号设备的重复计数。端口名称由设备提供。多个出口共用同一个物理口时只计算一次。

累计发送和接收直接取自端口字节计数器，单位与精度沿用 [LuCI 端口视图](https://github.com/openwrt/luci/blob/openwrt-25.12/modules/luci-mod-status/htdocs/luci-static/resources/view/status/include/29_ports.js)。实时速率使用同一设备的两次计数差和实际时间差。图表和原生端口表分别更新时，同一物理口的两个累计读数同步显示。多个出口的汇总不回写到任何单个端口。

计数周期取决于物理设备的计数器何时重置。比如 PPPoE 重新拨号后，网口计数可以继续增长。共享物理链路上的其他流量也会计入端口总量。拨号接口有单独的计数器，仍可在「网络 → 接口」查看。设备识别使用 [LuCI 的网络模型](https://github.com/openwrt/luci/blob/openwrt-25.12/modules/luci-base/htdocs/luci-static/resources/network.js)。

## 一份容量画一次

内存保留一条已用容量轴，在其中区分缓存与缓冲区，去掉独立的可用量行。交换空间仍保留单独的读数。

磁盘、临时空间和各个独立数据卷分别显示用量、容量、百分比和进度条。对同一块设备、原生读数一致的多个挂载点，保留一行和完整的路径清单。嵌套的 overlay 仅在最近的父挂载为块设备且 LuCI 用量读数匹配时合并显示。这个分组依据来自 LuCI 可见的路径和读数，仅用于展示。没有改动文件系统、容器配置或存储权限。

## 同一上游只显示一次

共享同一设备和 MAC 信息的两种地址族共用标题。地址、协议、网关、DNS、分发前缀、有效期和连接时长仍归属于各自的 IP 版本。宽屏使用相同的行位置，窄屏依次排列。DHCPv6 统计可直接展开，保留原有报文计数。不同设备各自成组。

布局参考 [Apple 列表与表格规范](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)及[自适应布局规范](https://developer.apple.com/design/human-interface-guidelines/layout)。测试入口见[本地 LuCI 测试环境](../tests/lab/README.md)。
