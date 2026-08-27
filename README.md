# AirGradient Monitor — DankMaterialShell plugin

A [DankMaterialShell](https://danklinux.com) (DMS) bar widget that shows live air
quality from an [AirGradient](https://www.airgradient.com) monitor (ONE or Open
Air) on your local network. It is the DMS counterpart of the
[airgradient-gnome-extension](https://github.com/worxbend/airgradient-gnome-extension)
and shares the same payload parsing. Sensor thresholds follow the 2024 EPA AQI
breakpoints and AirGradient's own firmware LED bands.

## What it looks like

- **Bar pill**: a wind icon tinted by the overall air-quality status
  (green → good, yellow → moderate, orange → poor, red and beyond → unhealthy),
  optionally followed by the current AQI, CO2, or PM2.5 value.
- **Popout** (click the pill): "Today's air quality" — a large AQI ring with the
  status word and a plain-language health description, an AQI history chart
  colored by severity, and a grid of pollutant cards (PM2.5, CO2, PM10, TVOC,
  NOx, humidity), each with its own value, status, and mini ring gauge. The
  header shows the device address, temperature, and last update time, plus a
  manual refresh button.

Everything uses the DMS `Theme` singleton, so the widget follows your Dank
theme in light and dark modes.

## Requirements

- DankMaterialShell with plugin support.
- `curl` (used to query the device; almost certainly already installed).
- An AirGradient monitor on the same network with the **local server** enabled
  in the device's own settings. Verify it answers before installing:

```sh
curl http://192.168.1.201/measures/current
```

You should get JSON with keys such as `pm02`, `rco2`, `atmp`, `rhum`,
`tvocIndex`, and `noxIndex`. If that fails, fix the device address or its
local-server setting first — the widget cannot work without it.

## Install

```sh
git clone https://github.com/worxbend/airgradient-dms-widget \
    ~/.config/DankMaterialShell/plugins/airGradientMonitor
dms ipc call plugins enable airGradientMonitor
```

Then open DMS Settings → Plugins → AirGradient Monitor, set the **device
address** (e.g. `192.168.1.201`), and add the widget to a bar section in
Settings → Bar → Widgets.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| Device address | *(empty)* | Host or URL of the AirGradient local server. `http://` is assumed when no scheme is given. |
| Refresh interval | 60 s | How often `/measures/current` is polled. |
| Bar display | AQI | What the bar pill shows next to the status icon: icon only, AQI, CO2 (ppm), or PM2.5 (µg/m³). |

## How it works

- `airgradient.js` — framework-free port of the GNOME extension's sensor
  module: payload normalization (many firmware key spellings are accepted;
  the EPA-corrected `pm02Compensated` reading is preferred when present),
  EPA PM2.5 → US AQI conversion using the May 2024 revised breakpoints,
  per-metric status thresholds (CO₂ matches the AirGradient firmware's LED
  bands; PM follows EPA AQI categories), the worst-of-all-metrics overall
  status, and the rolling last-hour AQI history buffer. It returns status
  *names* (`green` … `maroon`); QML maps them onto theme colors.
- `AirGradientWidget.qml` — the `PluginComponent`: polls the device with
  `curl` through a Quickshell `Process`, keeps a rolling last-hour AQI history
  buffer (auto-pruned every refresh tick and persisted via the plugin state API
  so a shell reload keeps the chart), and renders the bar pills and popout.
- `AirGradientSettings.qml` — the settings pane built from DMS's
  `PluginSettings` primitives.

## License

GPL-2.0-or-later, same as the GNOME extension this project ports its sensor
logic from.
