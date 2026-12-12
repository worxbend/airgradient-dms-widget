<div align="center">

<img src="assets/logo.svg" width="128" alt="AirGradient Monitor logo"/>

# AirGradient Monitor

**Your air has opinions. Now your bar does too.** 🌬️

A [dux-shell](https://github.com/duxlabs-dev/dux-shell) widget that streams live air quality
from your [AirGradient](https://www.airgradient.com) monitor (ONE or Open Air)
straight into your bar — AQI, CO₂, PM2.5, PM10, TVOC, NOx, temperature and
humidity, with a last-hour trend chart.

[![Release](https://img.shields.io/github/v/release/worxbend/airgradient-dms-widget?style=flat-square&color=8be9a2)](https://github.com/worxbend/airgradient-dms-widget/releases)
[![License](https://img.shields.io/badge/license-GPL--2.0--or--later-blue?style=flat-square)](LICENSE)
[![Made for dux-shell](https://img.shields.io/badge/made%20for-dux--shell-b48cf2?style=flat-square)](https://github.com/duxlabs-dev/dux-shell)
[![QML](https://img.shields.io/badge/QML%20%2B%20JS-zero%20build%20steps-f7a41d?style=flat-square)](#-under-the-hood)

<img src="assets/bar-pill.png" alt="The bar pill: wind icon tinted by air quality status, next to the live AQI"/>

*The pill. Small, honest, and slightly judgmental about your CO₂.*

</div>

---

## ✨ What you get

- 📊 **Bar pill** — a wind icon tinted by the overall status
  (🟢 good → 🟡 moderate → 🟠 poor → 🔴 unhealthy → 🟣🟤 *open a window, now*),
  optionally with the live AQI, CO₂, or PM2.5 value.
- 🪟 **Popout** — click the pill for the full picture: a big AQI ring with a
  plain-language health description, a severity-colored AQI chart of the last
  hour, and per-pollutant cards (PM2.5, CO₂, PM10, TVOC, NOx, humidity), each
  with its own mini ring gauge.
- 🎯 **Numbers you can trust** — US AQI uses the **May 2024 revised EPA
  breakpoints**, CO₂ bands mirror AirGradient's own firmware LED logic, and the
  EPA-corrected `pm02Compensated` reading is preferred when the firmware
  provides it. No vibes-based thresholds here.
- 🧠 **Lean by design** — the chart keeps a rolling one-hour window that
  auto-prunes every refresh tick (hard-bounded at ~120 samples), and survives
  shell reloads via the DMS plugin state API.
- 🎨 **Theme-native** — everything uses the dux-shell `Theme` singleton, so the
  widget follows your shell theme in light and dark modes like it was born there.

## 📋 Before you start

You need:

- dux-shell (DMS) 2.0.0 or newer (built against v2.1.2)
- `curl` (you almost certainly have it)
- An AirGradient monitor with its **local server** enabled, reachable from
  your machine

Sanity-check the device first (replace the address with yours):

```sh
curl http://192.168.1.201/measures/current
```

JSON with keys like `pm02`, `rco2`, `atmp`, `rhum`, `tvocIndex`, `noxIndex`?
Great, carry on. An error? Fix the device address or its local-server setting
first — the widget can't invent air data.

## 📦 Install

```sh
git clone https://github.com/worxbend/airgradient-dms-widget \
    ~/.config/dms/plugins/airGradientMonitor
dms ipc call plugins enable airGradientMonitor
```

Then add the widget to a bar section in **Settings → Bar → Widgets**.

## ⚙️ Configuration

### The comfy way (GUI)

**DMS Settings → Plugins → AirGradient Monitor**:

| Setting | Default | Meaning |
| --- | --- | --- |
| 📡 Device address | *(empty)* | Host or URL of the AirGradient local server. `http://` is assumed when no scheme is given. |
| ⏱️ Refresh interval | 60 s | How often `/measures/current` is polled (10–600 s). |
| 🏷️ Bar display | AQI | What the pill shows next to the status icon: icon only, AQI, CO₂ (ppm), or PM2.5 (µg/m³). |

### The hands-on way (config file)

DMS keeps all plugin settings in one JSON file; this plugin lives under the
`airGradientMonitor` key:

```
~/.config/dms/plugin_settings.json
```

```json
{
  "airGradientMonitor": {
    "enabled": true,
    "serverUrl": "192.168.1.201",
    "refreshSeconds": 60,
    "barDisplay": "aqi"
  }
}
```

Edit it directly if that's your style, then bounce the plugin so the change is
picked up:

```sh
dms ipc call plugins disable airGradientMonitor
dms ipc call plugins enable airGradientMonitor
```

The chart's sample history is *state*, not configuration — it lives in

```
~/.local/state/dms/plugins/airGradientMonitor_state.json
```

and is safe to delete whenever (you only lose the current chart trace).

### 🌍 Remote or non-default servers

`serverUrl` takes anything from a bare host to a full URL, so the monitor
doesn't have to sit on your local subnet:

| You have | Set `serverUrl` to |
| --- | --- |
| A device on your LAN | `192.168.1.201` |
| An mDNS name | `airgradient-xxxx.local` |
| A non-standard port (e.g. forwarded) | `192.168.1.201:8080` or `http://my-host:8080` |
| A remote device behind a TLS reverse proxy | `https://air.example.com` |

Whatever you enter is normalized to `scheme://host[:port]/measures/current`
(pasting a full `.../measures/current` URL works too), and the widget polls it
with `curl` (8-second timeout). For a truly
remote device, anything that makes that URL reachable works: a VPN
(WireGuard/Tailscale), an SSH tunnel
(`ssh -L 8080:192.168.1.201:80 host`, then `serverUrl: 127.0.0.1:8080`), or a
reverse proxy.

> ⚠️ Don't point the raw internet at the monitor's plain-HTTP local server —
> it has no authentication. Put a VPN or authenticated proxy in front of it.

## 🎨 Status colors

The overall status is the **worst** of all pollutant metrics (AQI, PM2.5, PM10,
CO₂, TVOC, NOx) — one bad pollutant is enough to tint the pill (humidity is
shown on its own comfort card without overriding air quality):

| Status | AQI | CO₂ (ppm) | PM2.5 (µg/m³) | PM10 (µg/m³) |
| --- | --- | --- | --- | --- |
| 🟢 Good | 0–50 | < 800 | ≤ 9.0 | ≤ 54 |
| 🟡 Moderate | 51–100 | < 1000 | ≤ 35.4 | ≤ 154 |
| 🟠 Poor | 101–150 | < 1500 | ≤ 55.4 | ≤ 254 |
| 🔴 Unhealthy | 151–200 | < 2000 | ≤ 125.4 | ≤ 354 |
| 🟣 Very unhealthy | 201–300 | < 3000 | ≤ 225.4 | ≤ 424 |
| 🟤 Hazardous | 300+ | 3000+ | 225.4+ | 424+ |

AQI and PM follow the EPA's 2024 AQI category edges; CO₂ follows the
AirGradient firmware's LED thresholds. TVOC/NOx *index* values are relative to
a learned 24-hour baseline (100 ≈ typical air for that room), so their bands
are conventional dashboard bands, not health thresholds.

## 🔧 Under the hood

Three files, no build step, nothing to compile:

- **`airgradient.js`** — framework-free sensor domain (ported from the
  [GNOME extension](https://github.com/worxbend/airgradient-gnome-extension)):
  payload normalization tolerant of many firmware key spellings
  (`pm02Compensated` preferred), EPA PM2.5 → US AQI conversion (2024
  breakpoints), per-metric thresholds, worst-of-all overall status, and the
  rolling last-hour history buffer. Returns status *names* (`green` …
  `maroon`); QML maps them onto theme colors.
- **`AirGradientWidget.qml`** — the `PluginComponent`: polls the device with
  `curl` through a Quickshell `Process`, prunes and persists the history
  buffer, renders the pill and popout.
- **`AirGradientSettings.qml`** — the settings pane, built from DMS's
  `PluginSettings` primitives.

## 🩺 Troubleshooting

- **"Device not reachable"** — run the `curl` check from
  [Before you start](#-before-you-start); if it fails, the problem is the
  network or the device's local-server setting, not the widget.
- **"Request timed out"** — the device answered slowly (> 8 s); check the
  Wi-Fi signal or raise the poll interval.
- **Pill shows `--`** — no address configured yet, or the first poll hasn't
  finished.

## 📄 License

GPL-2.0-or-later, same as the GNOME extension this project ports its sensor
logic from.

<div align="center">

*Breathe easy. Or at least know exactly how uneasy to breathe.* 😤

</div>
