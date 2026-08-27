import QtQuick
import qs.Common
import qs.Modules.Plugins

PluginSettings {
    pluginId: "airGradientMonitor"

    StringSetting {
        settingKey: "serverUrl"
        label: "Device address"
        description: "Address of the AirGradient monitor on your local network with the local server enabled, e.g. 192.168.1.201 or http://airgradient.local"
        placeholder: "192.168.1.201"
        defaultValue: ""
    }

    SliderSetting {
        settingKey: "refreshSeconds"
        label: "Refresh interval (seconds)"
        minimum: 10
        maximum: 600
        defaultValue: 60
        unit: "s"
    }

    SelectionSetting {
        settingKey: "barDisplay"
        label: "Bar display"
        description: "What the bar pill shows next to the status-colored icon"
        options: [
            {
                label: "Icon only",
                value: "icon"
            },
            {
                label: "AQI",
                value: "aqi"
            },
            {
                label: "CO₂ (ppm)",
                value: "co2"
            },
            {
                label: "PM2.5 (µg/m³)",
                value: "pm25"
            }
        ]
        defaultValue: "aqi"
    }
}
