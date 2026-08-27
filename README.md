# 🌬️ AirGradient Monitor — DankMaterialShell plugin

Live air quality from your [AirGradient](https://www.airgradient.com) monitor
(ONE or Open Air), right in your [DankMaterialShell](https://danklinux.com)
(DMS) bar. The DMS counterpart of the
[airgradient-gnome-extension](https://github.com/worxbend/airgradient-gnome-extension).

## ✨ Features

- 📊 **Bar pill** — a wind icon tinted by overall air-quality status
  (🟢 good → 🟡 moderate → 🟠 poor → 🔴 unhealthy and beyond), optionally with
  the live AQI, CO₂, or PM2.5 value next to it.
- 🪟 **Popout** (click the pill) — a large AQI ring with a plain-language
  health description, a last-hour AQI trend chart colored by severity, and
  pollutant cards for PM2.5, CO₂, PM10, TVOC, NOx, and humidity, each with its
  own mini ring gauge. Header shows device address, temperature, and last
  update time, plus a manual refresh button.
- 🎯 **Accurate thresholds** — US AQI uses the **May 2024 revised EPA
  breakpoints**; CO₂ bands match AirGradient's own firmware LED logic; the
  EPA-corrected `pm02Compensated` reading is preferred when the firmware
  provides it.
- 🧠 **Lean by design** — the trend chart keeps a rolling one-hour window that
  auto-prunes every refresh tick (bounded at ~120 samples), and survives shell
  reloads via the DMS plugin state API.
- 🎨 **Theme-native** — everything uses the DMS `Theme` singleton, so the
  widget follows your Dank theme in light and dark modes.

## 📋 Requirements

- DankMaterialShell with plugin support.
- `curl` (used to query the device; almost certainly already installed).
- An AirGradient monitor with the **local server** enabled in the device's own
  settings, reachable from your machine.

Verify the device answers before installing (replace the address with yours):

```sh
curl http://192.168.1.201/measures/current
```

You should get JSON with keys such as `pm02`, `rco2`, `atmp`, `rhum`,
`tvocIndex`, and `noxIndex`. If that fails, fix the device address or its
local-server setting first — the widget cannot work without it.

## 📦 Install

```sh
git clone https://github.com/worxbend/airgradient-dms-widget \
    ~/.config/DankMaterialShell/plugins/airGradientMonitor
dms ipc call plugins enable airGradientMonitor
```

Then add the widget to a bar section in **Settings → Bar → Widgets**.

## ⚙️ Configuration

### The easy way (GUI)

Open **DMS Settings → Plugins → AirGradient Monitor** and set:

| Setting | Default | Meaning |
| --- | --- | --- |
| 📡 Device address | *(empty)* | Host or URL of the AirGradient local server. `http://` is assumed when no scheme is given. |
| ⏱️ Refresh interval | 60 s | How often `/measures/current` is polled (10–600 s). |
| 🏷️ Bar display | AQI | What the bar pill shows next to the status icon: icon only, AQI, CO₂ (ppm), or PM2.5 (µg/m³). |

### Where the configuration lives

DMS stores all plugin settings in one JSON file — this plugin's section sits
under the `airGradientMonitor` key:

```
~/.config/DankMaterialShell/plugin_settings.json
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

You can edit this file directly instead of using the GUI — restart DMS (or
disable/enable the plugin) afterwards so the change is picked up:

```sh
dms ipc call plugins disable airGradientMonitor
dms ipc call plugins enable airGradientMonitor
```

The chart's sample history is not configuration; it is kept separately in

```
~/.local/state/DankMaterialShell/plugins/airGradientMonitor_state.json
```

and is safe to delete at any time (you only lose the current chart trace).

### Connecting to a remote or non-default server

`serverUrl` accepts anything from a bare host to a full URL, so the monitor
does not have to sit on your local subnet:

| You have | Set `serverUrl` to |
| --- | --- |
| A device on your LAN | `192.168.1.201` |
| mDNS name | `airgradient-xxxx.local` |
| A non-standard port (e.g. port-forwarded) | `192.168.1.201:8080` or `http://my-host:8080` |
| A remote device behind a reverse proxy with TLS | `https://air.example.com` |

Whatever you enter, the widget normalizes it to `scheme://host[:port]` and
polls `<that base>/measures/current` with `curl` (8-second timeout). For a
device that is truly remote, anything that makes that URL reachable works:
a VPN (WireGuard/Tailscale) into the device's network, an SSH tunnel
(`ssh -L 8080:192.168.1.201:80 host` then `serverUrl: 127.0.0.1:8080`), or a
reverse proxy. ⚠️ Don't expose the monitor's plain-HTTP local server directly
to the internet — it has no authentication; put a proxy or VPN in front of it.

## 🎨 Status colors

The overall status is the **worst** of all individual metrics:

| Status | AQI | CO₂ (ppm) | PM2.5 (µg/m³) |
| --- | --- | --- | --- |
| 🟢 Good | 0–50 | < 800 | ≤ 9.0 |
| 🟡 Moderate | 51–100 | < 1000 | ≤ 35.4 |
| 🟠 Poor | 101–150 | < 1500 | ≤ 55.4 |
| 🔴 Unhealthy | 151–200 | < 2000 | ≤ 125.4 |
| 🟣 Very unhealthy | 201–300 | < 3000 | ≤ 225.4 |
| 🟤 Hazardous | 300+ | 3000+ | 225.4+ |

AQI and PM follow the EPA's 2024 AQI category edges; CO₂ follows the
AirGradient firmware's LED thresholds. The TVOC/NOx *index* values are
relative to a learned 24-hour baseline (100 ≈ typical air for that room), so
their bands are conventional dashboard bands, not health thresholds.

## 🔧 How it works

- `airgradient.js` — framework-free sensor module (ported from the GNOME
  extension): payload normalization (many firmware key spellings are accepted;
  `pm02Compensated` preferred), EPA PM2.5 → US AQI conversion (2024
  breakpoints), per-metric status thresholds, the worst-of-all-metrics overall
  status, and the rolling last-hour history buffer. It returns status *names*
  (`green` … `maroon`); QML maps them onto theme colors.
- `AirGradientWidget.qml` — the `PluginComponent`: polls the device with
  `curl` through a Quickshell `Process`, prunes and persists the history
  buffer, and renders the bar pills and popout.
- `AirGradientSettings.qml` — the settings pane built from DMS's
  `PluginSettings` primitives.

## 🩺 Troubleshooting

- **"Device not reachable"** in the popout — run the `curl` command from the
  Requirements section; if it fails, the problem is the network or the
  device's local-server setting, not the widget.
- **"Request timed out"** — the device answered slowly (> 8 s); check Wi-Fi
  signal or move the poll interval up.
- **Widget shows `--`** — no address configured yet, or the first poll hasn't
  completed.

## 📄 License

GPL-2.0-or-later, same as the GNOME extension this project ports its sensor
logic from.
