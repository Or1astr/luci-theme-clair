<p align="right"><a href="./README.md">简体中文</a> &nbsp;·&nbsp; <strong>English</strong></p>

<p align="center">
<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/en/clair-mobile-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/en/clair-mobile.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/en/clair-dark.webp">
  <img src="./docs/screenshots/en/clair.webp" width="100%" alt="Clair, a responsive LuCI theme for OpenWrt">
</picture>
</p>

<p align="center">
  <strong>Clair</strong> for mobile and desktop.
</p>

<p align="center">
  <a href="#installation">Install</a> &nbsp;·&nbsp; <a href="#faq">FAQ</a> &nbsp;·&nbsp; <a href="https://github.com/Or1astr/luci-theme-clair/archive/refs/heads/main.zip">Source ZIP</a>
</p>

## Router overview

Check live WAN speeds, memory and storage usage, and traffic totals for each port on one page.

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/en/capacity-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/en/capacity.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/en/overview-dark.webp">
  <img src="./docs/screenshots/en/overview.webp" width="100%" alt="Router overview with memory, storage and traffic counters for each port">
</picture>

## Sign-in and settings

Clair follows your system’s light or dark appearance. Once you sign in, use the sidebar search to jump to a setting.

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/en/login-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/en/login.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/en/mobile-dark.webp">
  <img src="./docs/screenshots/en/mobile.webp" width="100%" alt="Clair login screen and mobile navigation">
</picture>

<details>
<summary>Interface details and traffic counters</summary>

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/en/interface-phone-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/en/interface-phone.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/en/interface-dark.webp">
  <img src="./docs/screenshots/en/interface.webp" width="100%" alt="Expanded LAN interface with traffic counters and link status">
</picture>

</details>

<details>
<summary>IPv4 and IPv6 upstream connections</summary>

<picture>
  <source media="(max-width: 920px) and (prefers-color-scheme: dark)" srcset="./docs/screenshots/en/ports-phone-dark.webp">
  <source media="(max-width: 920px)" srcset="./docs/screenshots/en/ports-phone.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/en/ports-dark.webp">
  <img src="./docs/screenshots/en/ports.webp" width="100%" alt="IPv4 and IPv6 upstream addresses, gateways and connection times">
</picture>

</details>

<sub>Screenshots use sample data. Full size · <a href="./docs/screenshots/en/overview.webp">Light</a> · <a href="./docs/screenshots/en/overview-dark.webp">Dark</a> · <a href="./docs/screenshots/en/mobile.webp">Mobile</a></sub>

## Installation

**Clair 0.1.32-r1** requires a version of LuCI that uses ucode templates. We tested the APK on OpenWrt 25.12.5. The IPK passed offline checks and still needs testing on an opkg router.

### 1. Build on your computer

[Download the source ZIP](https://github.com/Or1astr/luci-theme-clair/archive/refs/heads/main.zip) and extract it. From the project directory, run these commands with Python 3.9 or later.

```sh
python3 -B tools/package/build.py
python3 -B tools/package/check.py
```

### 2. Install on your router

Keep a fallback theme installed. Apply or discard any pending LuCI changes before you start. Copy `SHA256SUMS` and the package for your router from `dist/` to `/tmp` on the router. Connect over SSH and follow the instructions for your package manager.

<details>
<summary>Install with <strong>apk</strong></summary>

Locally built APKs are unsigned. Only use a package you built yourself or obtained from a source you trust.

```sh
cd /tmp
grep '  luci-theme-clair-0.1.32-r1.apk$' SHA256SUMS | sha256sum -c - &&
apk add --allow-untrusted ./luci-theme-clair-0.1.32-r1.apk
```

</details>

<details>
<summary>Install with <strong>opkg</strong></summary>

```sh
cd /tmp
grep '  luci-theme-clair_0.1.32-r1_all.ipk$' SHA256SUMS | sha256sum -c - &&
opkg install ./luci-theme-clair_0.1.32-r1_all.ipk
```

</details>

### 3. Enable Clair

In LuCI, go to **System → System → Language and Style**, select **Clair**, then save and apply your changes. You can also enable the theme over SSH.

```sh
/usr/libexec/luci-theme-clair activate
```

To uninstall, switch to another theme first. Then run `apk del luci-theme-clair` or `opkg remove luci-theme-clair`. The [packaging guide](tools/package/README.md) covers standalone installation and OpenWrt SDK builds in Chinese.

## FAQ

<details>
<summary>Which WAN port does Clair measure, and when do the counters start?</summary>

Clair follows LuCI’s IPv4 and IPv6 default routes to the ports carrying PPPoE or DHCP traffic. For each address family, it selects online uplinks with the lowest route metric. It combines tied uplinks and counts each shared port once.

Totals count bytes since the physical port’s counters last reset. A PPPoE reconnect can leave those counters intact. When the port changes, Clair shows the new port’s totals and starts a fresh chart.

Clair keeps 60 seconds of WAN history. It samples port counters every second while the chart is visible and every two seconds when you scroll past it or visit another LuCI page in the same tab. Collapse **WAN traffic**, pause automatic refresh, or put the tab in the background to pause sampling. The first speed reading requires two samples.

[WAN counters and storage (Chinese)](docs/REVIEW-0.1.19.md)

</details>

<details>
<summary>Where can I find CPU usage and mount paths?</summary>

If your router shows a clock speed under **Architecture**, select **Instantaneous frequency** to measure CPU usage over about three seconds. Package power and deep idle readings depend on hardware support and your LuCI permissions. See [sampling and performance (Chinese)](docs/REVIEW-0.1.17.md).

The memory bar shows how much RAM is used, including cache and buffers. Each independent volume has its own usage bar. Select a storage device to see the mount paths grouped under it.

</details>

<details>
<summary>How do I change the language?</summary>

Clair uses LuCI’s language setting. Under **System → System → Language and Style**, choose a language or select **auto**. For an additional language, install `luci-i18n-base-<language>`. Individual apps may also need `luci-i18n-<app>-<language>`.

Clair’s own labels are available in English, Simplified Chinese, Traditional Chinese, Japanese, German, French, Spanish and Arabic. Missing translations fall back to English.

[Language and app compatibility tests (Chinese)](docs/REVIEW-0.1.12.md)

</details>

<details>
<summary>Will newly installed LuCI apps pick up the theme?</summary>

Clair keeps LuCI’s menus and permissions. Apps that use standard LuCI forms, tables, dialogs and tabs inherit the theme. Custom charts and embedded web pages keep their own styling. Clair also includes layouts for Firewall, Statistics, Tailscale, OpenClash and BetterDPI.

In **Status → Firewall**, you can search rules and jump to a chain. When you reload a page, Clair restores your reading position once the content is ready. The theme also respects preferences for reduced motion, reduced transparency and increased contrast.

Test reports in Chinese · [Apps](docs/REVIEW-0.1.13.md) · [Firewall](docs/REVIEW-0.1.14.md) · [Form controls](docs/REVIEW-0.1.15.md) · [Scroll restoration](docs/REVIEW-0.1.11.md)

</details>

<details>
<summary>How do I change the login wallpaper?</summary>

Place JPG, PNG, WebP or AVIF images in `/www/luci-static/clair/background/`. If the directory contains several images, Clair rotates them on successive visits to the login page. Anyone who can reach that page can see the images before signing in.

If you have Argon Config installed, Clair uses its wallpaper source. Selecting Bing’s daily wallpaper makes the browser request an external image. If the request fails, Clair checks its local directory, then Argon’s uploads, then uses the default wallpaper. After login, the admin interface uses only local backgrounds.

</details>

## Development

[Design notes](docs/DESIGN.md) · [Local LuCI testing](tests/lab/README.md) · [Wallpaper rendering](tools/optics/README.md) (Chinese)

[Apache License 2.0](LICENSE) · [Attribution and changes](NOTICE)
