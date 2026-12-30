# Clair 设计与验收记录

## 阅读顺序

先看各端口是否接通、协商速率和流量，再读系统与资源用量，最后进入网络和租约。配置页适合逐项修改，监控页适合横向比较。两类页面沿用同一套导航、字体和交互反馈，各自保留合适的信息密度。

## 官方示例和设计取舍

| 观察对象 | 放到 LuCI 里怎么用 |
|---|---|
| [Apple 设计原则](https://developer.apple.com/design/human-interface-guidelines/design-principles) 与 [布局](https://developer.apple.com/design/human-interface-guidelines/layout) | 删掉重复标题，留出一个明确的主操作。页面只显示原有数据。不要在已有数据外再放“运行正常”、假拓扑、额外的统计摘要或欢迎语。 |
| [Mac 系统设置](https://support.apple.com/zh-cn/guide/mac-help/mh15217/mac)、[iPhone 无线局域网](https://support.apple.com/zh-cn/111107) 与 [侧栏](https://developer.apple.com/design/human-interface-guidelines/sidebars) | 桌面保留分组侧栏，当前页面用背景和字重标记。手机把相同的导航放进可关闭的抽屉。第三层菜单就近显示，避免反复展开多层目录。 |
| [AirPort 实用工具](https://support.apple.com/en-ca/guide/aputility/aprt0783d962/mac) 与 [活动监视器](https://support.apple.com/guide/activity-monitor/welcome/mac) | 保留主机名、型号和实际平台名。侧栏使用字标，登录页只放主机名和原生表单。端口、租约和流量保留数字、单位与多列对照，实时页面使用等宽数字，避免刷新时左右跳动。 |
| [界面图标](https://developer.apple.com/design/human-interface-guidelines/icons)、[图标层次](https://developer.apple.com/design/human-interface-guidelines/app-icons) 与 [WWDC25 图标示例](https://developer.apple.com/videos/play/wwdc2025/220/) | 一级导航使用统一色调的自绘符号，通过线宽、留白与文字对齐。二级菜单只排文字。搜索、收起与关闭等动作使用中性色。网口轮廓保持不动，蓝色线形插头和线缆覆盖或露出触点，避免只靠颜色区分状态。 |
| [材质](https://developer.apple.com/design/human-interface-guidelines/materials)、[Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) 与 [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass) | 侧栏、浮动操作、菜单和短提示用透光边缘、反射与模糊来区分前后层次。文字背后保留足够明度，数据表、代码、日志使用稳定实底。用 CSS 和本地图形实现 Web 表达。 |
| [图像与分辨率](https://developer.apple.com/design/human-interface-guidelines/images) | 用 SVG 绘制插头、网线、触点和导航符号。横版和竖版各自取景，分别渲染浅深两套光照。浏览器根据可用空间、方向和像素密度选取背景。文字与控件始终由浏览器绘制。 |
| [WWDC25 设计系统](https://developer.apple.com/videos/play/wwdc2025/356/) 与 [工具栏](https://developer.apple.com/design/human-interface-guidelines/toolbars) | 相邻控件共用一个外轮廓，内部圆角随内距收小。常驻内容不堆阴影。主操作与弹性触摸区用圆弧，桌面密集行内的次要按钮用较小圆角。 |
| [字体](https://developer.apple.com/design/human-interface-guidelines/typography)、[颜色](https://developer.apple.com/design/human-interface-guidelines/color) 与 [无障碍](https://developer.apple.com/design/human-interface-guidelines/accessibility) | 桌面页标题约 28px，分区约 19px，常用正文 15–16px，辅助信息约 13–14px。手机以 16px 表单控件和约 44px 的主要触控区为基准。用系统字体和相对单位，状态同时用文字、形状或字重表达。 |
| [表格](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)、[数据图表](https://developer.apple.com/design/human-interface-guidelines/charting-data) 与 [渐进披露](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) | 内存和存储保留原始数值及占比。租约以设备为单位，主机名、地址、MAC 和剩余时间可同时阅读。接口状态与操作分开。 |
| [搜索](https://developer.apple.com/design/human-interface-guidelines/search-fields)、[菜单](https://developer.apple.com/design/human-interface-guidelines/menus) 与 [文本框](https://developer.apple.com/design/human-interface-guidelines/text-fields) | 就地检索可见菜单的中英文名称及原始路径。退出与明确的动作不作为回车搜索结果。键盘可定位搜索框、退出抽屉和返回触发控件。表单保留持久标签、原有帮助和错误反馈。 |
| [图表](https://developer.apple.com/design/human-interface-guidelines/charts) | WAN 的上传和下载共享最近 60 秒的时间轴和纵向刻度。看图时每秒更新，滚出屏幕或切到其他页面后每 2 秒采样，曲线用 240 毫秒平滑移动。图框裁切左侧曲线，保留原有弧度。最高峰完整移出后，两条线用 120 毫秒同步调整刻度。首次显示、采样中断或开启“减少动态效果”时直接画出结果。 |
| [按钮](https://developer.apple.com/design/human-interface-guidelines/buttons)、[开关](https://developer.apple.com/design/human-interface-guidelines/toggles) 与 [分段控件](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) | 开关用滑块位置和轨道颜色表达两种状态。普通设置支持点击、拖动和键盘。多选列表保留整行选择。保存并应用、仅保存和重置仍有独立入口。 |
| [提示框](https://developer.apple.com/design/human-interface-guidelines/alerts)、[表单弹层](https://developer.apple.com/design/human-interface-guidelines/sheets) 与 [反馈](https://developer.apple.com/design/human-interface-guidelines/feedback) | 短确认中，实际变更优先于图例。长编辑器让标题、关闭和保存常驻，只有表单正文滚动。保留 LuCI 原始处理函数、只读状态、校验与应用回退。 |
| [动效](https://developer.apple.com/design/human-interface-guidelines/motion)、[反馈](https://developer.apple.com/design/human-interface-guidelines/feedback) 与 [深色模式](https://developer.apple.com/design/human-interface-guidelines/dark-mode) | 点按、开关和分段选择都有短促反馈。菜单和接口行按实际高度展开，周围内容一起移动。计数刷新时端口保持静止，链路变化才播放插拔动效。系统开启“减少动态效果”后保留颜色、位置和选中状态。 |

Apple 采用平台点数和原生材质。这里的 CSS 尺寸、颜色和布局比例是针对 Web 及路由器内容的设计选择。普通文字按 [WCAG 2.2 对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 的 4.5∶1 目标选色，触控参考 [目标大小](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)。验证按场景进行。

## 登录和导航的光线

默认背景是[本地渲染的三片透明曲面](../tools/optics/README.md)。横向画幅在登录框两侧保留曲线，纵向画幅把相交的边缘移到上方和下方。横版最高 5120 × 3200，竖版最高 1600 × 3376。全部 WebP 带 sRGB ICC 色彩配置。

登录框取样当前壁纸。标题和输入区下方保留磨砂，只有最外侧不超过 7 个 CSS 像素的区域显示较清晰的折射。阴影取自同一张画布的透明轮廓，避免浏览器圆角和折射边缘错位。

平板宽屏和电脑的侧栏、阅读区和吸顶工具栏使用同一幅本地横向背景，随窗口等比裁切。右侧以炭灰或浅灰为底，只混入少量经过模糊的壁纸色。分组使用半透明材质，输入框保留实底。顶栏单独绘制同一位置的壁纸，避免滚动时出现文字重叠。

浏览器缩放时，视口宽度可能带有小数。窄屏布局覆盖不超过 850 个 CSS 像素的宽度，桌面采用同一个条件的反向查询。背景和圆角遮罩跟随浏览器布局同步调整。

手机、平板和电脑上的概览都用同一张固定壁纸衬托各个分组。标题和折叠按钮在分组上方，图表、系统信息和表单各自使用半透明底色。顶部工具栏取相同位置的背景，滚动时挡住下方的文字。

手机抽屉打开时模糊底下的实际页面，抽屉内的文字和图标保持清晰。浏览器无法创建画布时保留 CSS 底色和模糊。开启“减少透明度”或“增强对比度”时隐藏背景和折射层。

登录框外圆角取按钮高度的一半加上外框内距。表单弹层的内圆角由外圆角减去内距，窄屏底部与屏幕贴合。开关按 Mac 与 iPhone 官方示例的横椭圆比例绘制。常规轨道为 50 × 22 CSS 像素，触屏为 54 × 24，触控高度至少 44 像素。密集表格和日志筛选器缩短滑轨。输入控件本身保留原生值和事件，拖动超过阈值且方向以水平为主时才跟随指针。

## 详情页和操作位置

弧线连接直边时采用[连续曲率圆角](https://developer.apple.com/documentation/swiftui/roundedcornerstyle/continuous)的理念。Web 版在每个角用两段相切的贝塞尔曲线近似 2.5 次超椭圆，两个端点的曲率趋近零。登录面板按圆角轮廓的法线计算边缘折射。浏览器只支持常规圆角时使用基础样式。菜单与键盘焦点允许越出背景边界。

参考 Apple 的[设置](https://developer.apple.com/design/human-interface-guidelines/settings)、[列表与表格](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)、[就地帮助](https://developer.apple.com/design/human-interface-guidelines/offering-help)与[渐进披露](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls)，各页按主要任务安排内容。

| 场景 | 打开后能看到什么 | 下一步在哪里 |
|---|---|---|
| 系统 | 路由器提供的时间、设备信息和时区格式 | 同步按钮紧挨时间，选取来源后才触发原动作。桌面分栏，窄屏顺序排列。 |
| 接口 | 接口名、设备、地址、协议和链路 | 右侧直接编辑。展开后再看计数或操作连接，删除和常用操作分开。编辑器用一层分段控件和一层下划线区分设置深度。 |
| DNS 和 DHCP | DNS 有分类目录和字段检索，静态租约与活动租约分开 | 输入字段名可跳到原设置。常驻说明过长时按需展开。窄屏活动租约按设备排，原始列仍可排序。 |
| 防火墙和诊断 | 默认策略、按区域划分的转发关系和动作。诊断一次显示一种工具的输入区。 | 诊断工具的切换只改变当前面板。选择运行后才触发原有动作。 |
| 日志、进程和路由 | 先显示关键词搜索和关键数据 | 筛选面板、完整命令、行操作与较少使用的路由属性可以就近展开。 |

表单的重置靠左，保存和保存并应用靠右，操作区紧跟其所属表单，避免盖住输入行。变更确认的关闭放在上方，撤销和应用位于底部两侧。接口及区域编辑的关闭、保存保留在标题栏里。系统页、网络列表和弹窗都保留 LuCI 输入节点和原有事件，提交时机仍由各视图决定。

## 人机交互复查

参考 [Nielsen 十项可用性原则](https://www.nngroup.com/articles/ten-usability-heuristics/)，以用户任务检查交互，不把检查项写到页面上。

| 任务 | 验收行为 |
|---|---|
| 查当前状态 | 页面名、所选菜单、暂停与继续刷新、待应用变更始终有明确对应关系。 |
| 切换功能 | 保留 LuCI 的原菜单与权限，支持鼠标、触摸、键盘检索和原生链接。 |
| 输入并返回 | 在设置标签间切换不丢输入。关闭弹窗后焦点回到发起位置。 |
| 发现和修正错误 | 保留字段说明、错误提示、重置动作与实际变更列表。用户能找到取消或关闭，不误触提交。 |
| 快速比较 | 主机名、IP、单位、趋势图和列表使用各自合适的布局。宽表不把整页撑开。 |

## 验证边界

- 本地使用 OpenWrt 25.12.5 的 LuCI JS 视图和合成 RPC 回应。图册由 WebKit 直接绘制 30 个场景在两种窗口与两种外观下的画面，横版为 5120 × 3200 像素，竖版为 1320 × 2868 像素。单独的 HTML 交互预览包含 22 个页面和 7 个弹窗样例。
- 光学图层在 Chrome 与 WebKit 下分别测试 1 倍、2 倍和 3 倍像素密度。检查横竖屏切换、跟随系统深浅变化、减少动态效果、高对比度以及长主机名与放大字号的组合。这里的手机画幅由浏览器模拟。
- 在 Chrome 和 WebKit 上检查导航与检索、分区折叠、暂停与恢复、表单重置、只读权限、变更弹窗、编辑弹层以及插件交互。布局检查覆盖 320 至 1600 CSS 像素的多个宽度。
- 两种浏览器各通过 11 组常规交互检查。离线图册共有 120 张图。另对登录、切换分区、搜索定位、深层标签、变更确认和弹层焦点做了专项检查。
- 开关专项验证了鼠标点按、设置名称点按、横向拖动、手势取消、纵向滚动、空格键、半选态、禁用、只读及从右往左的操作。每次有效切换只触发一次原生变更。触控在 Chrome 中用浏览器模拟输入验证，在 WebKit 中用点按和合成指针事件验证。
- 按 WCAG 相对亮度公式抽查浅色和深色的 18 组实色文字与背景组合，最低 5.10∶1。另在 1440 × 900 和 390 × 844 窗口中，对登录、概览和导航的 320 处文字区域抽样，最低 5.068∶1。隐藏文字绘制后，读取原字形所在区域的合成背景，与样式中定义的前景色比较。桌面还测了登录按钮悬停时的颜色。该抽样只覆盖给定页面和尺寸。
- 在 320、390、768、1170 和 1440 像素宽度下复查了 1、2、3、5、6、8 和 12 个端口的排列。还检查了 `x86 / 64` 和 `x86 - 64` 这两类输入的紧凑显示，保留原始分隔符。
- 在合成设备上让 eth1 从接通变为断开，维持一轮刷新，再接回。正常动效和减少动态效果下，符号、状态、速率与累计流量均按预期呈现。图标表达 LuCI 读取的链路状态，未使用物理插头传感器。
- 单独对比测试可复现一个原生刷新问题。在内存区收起时开始一次刷新，若在收到响应前重新展开该区，LuCI 可能给内存模块传入空值。Bootstrap 与 Clair 的错误堆栈均指向同一份 LuCI 原生视图，下一次刷新恢复。可用 `node tests/status-refresh.cjs` 在离线环境复查。
- 0.1.5 审核涵盖手机布局、界面反馈及插件样例。离线测试不执行真实登录、配置写入、服务重启或网络诊断。


## 0.1.10 专项复测

本地对照中的新版登录图取自测试路由的公开页面，旧版登录图通过相同的极光壁纸在本地复现。导航使用合成数据。统计页使用与设备同版本的 LuCI graphs.js，RRD 响应来自测试数据。

- WebKit 和 Chromium 在深色与浅色下检查图标、菜单滚动、登录框、自动填充、错误提示与系统显示偏好。小屏上下滚动时，只有仍有内容的边缘会淡出。
- 两种浏览器在六种纯色明暗背景上抽查了 120 处登录文字和错误提示，对比度最低 5.388∶1。用 4 像素宽的黑白条纹测量抽屉下方细节，模糊后的灰度差不超过 4 级，开启增强对比度后实底不透出页面。
- 统计页检查 320 到 1440 像素的 80 组中英文布局，验证切换主机、时间段、开始和停止刷新。仅修改已知时长的选项标签，例如在中文显示“1 天”，插件继续接收 `1day`。自定义时长原样保留。
