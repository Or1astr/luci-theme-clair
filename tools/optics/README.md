# Clair 光学背景

这组画面由本地 C++ 渲染器生成。三片有厚度的透明曲面在空间中错开，左侧的钴蓝色玻璃最靠近相机。光穿过弧形边缘时发生偏转，在后方的柔光面上形成焦散。日间与夜间各有一套灯光。竖版重新布置取景方向，保留上下沿的玻璃交叠。

## 输出

| 画幅 | 日间文件 | 夜间文件 | 原生分辨率 | WebP 质量 |
| --- | --- | --- | --- | --- |
| 桌面 | `glass-day.webp` | `glass-night.webp` | 2240 × 1400 | 92 |
| 桌面高清 | `glass-day-5k.webp` | `glass-night-5k.webp` | 5120 × 3200 | 94 |
| 竖屏 | `glass-phone.webp` | `glass-phone-night.webp` | 1120 × 2364 | 91 |
| 竖屏高清 | `glass-phone-hd.webp` | `glass-phone-night-hd.webp` | 1600 × 3376 | 94 |

每一张都从三维场景直接渲染到目标尺寸。PNG 与 WebP 都嵌入了显式 sRGB ICC 色彩配置，便于支持色彩管理的浏览器在广色域屏幕上正确解释颜色。静态背景记录的是玻璃本身的折射，叠加在背景上的动态控件由网页单独绘制。部署时只需要 WebP。

## 本地复现

在项目根目录运行。编译器需要 C++17 和线程支持，Node.js 需要能加载支持 `withIccProfile` 的 `sharp`，本次使用 0.35.6。渲染时无需联网。生成文件放在 `.work/optics`。

```sh
mkdir -p .work/optics
clang++ -std=c++17 -O3 -ffast-math -pthread tools/optics/optics.cpp -o .work/optics/render

render_clair_optics() {
    out=".work/optics/$1"
    .work/optics/render "$out.rgb" "$2" "$3" "$4" "$5" ${7:+"$7"} &&
        node tools/optics/encode.cjs "$out" "$2" "$3" "$6"
}

render_clair_optics glass-day            2240 1400 4 0 92
render_clair_optics glass-night          2240 1400 4 1 92
render_clair_optics glass-phone          1120 2364 4 0 91
render_clair_optics glass-phone-night    1120 2364 4 1 91
render_clair_optics glass-day-5k         5120 3200 3 0 94 --fine
render_clair_optics glass-night-5k       5120 3200 3 1 94 --fine
render_clair_optics glass-phone-hd       1600 3376 3 0 94 --fine
render_clair_optics glass-phone-night-hd 1600 3376 3 1 94 --fine
```

`render_clair_optics` 依次接收文件名、宽度、高度、每边采样数、夜间开关和编码质量。初步预览可用 720 × 450 和每边 2 次采样。

## 渲染细节

- `Ribbon` 以隐式曲面定义可扭转的弧形玻璃，沿曲面法线计算入射角。
- `Scene::illuminate` 从面光源发射光线，在后方柔光面上累积能量，并做有限范围扩散。
- `Scene::trace` 对 RGB 三个波段分别估算折射率，用斯涅尔定律计算透射方向。光线在玻璃内传播时衰减，遇到全反射会继续追踪。其他镜面反射直接采样棚灯环境。
- 高清档 `--fine` 缩小取景光圈，减少颗粒。每像素先取 3 × 3 组样本，在反差明显的区域追加 5 × 5、8 × 8 或 12 × 12 组样本。细边缘最多使用 153 组 RGB 样本。
- 编码脚本读取程序生成的原始 RGB 字节，使用 `withIccProfile('srgb', { attach: true })` 同尺寸输出 PNG 与 WebP，随后重新读取两个文件的尺寸和 ICC 配置。再次调整编码质量时可以直接复用对应的 `.rgb` 原始帧。

桌面管理区还使用四份小尺寸 WebP，作为高清图解码前的底图和侧栏采样源。使用同一版本渲染器和编码器，横屏为 640 × 400、每边 2 个采样、质量 76，竖屏为 280 × 591、每边 2 个采样、质量 74。每个方向分别渲染日间与夜间，将 WebP 编为 Base64 写入 `optics.css` 对应的 `--cl-start`。改变取景时请同时更新大图和底图。
