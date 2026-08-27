import QtQuick
import Quickshell
import Quickshell.Io
import qs.Common
import qs.Services
import qs.Widgets
import qs.Modules.Plugins
import "airgradient.js" as Air

PluginComponent {
    id: root

    // --- Settings (see AirGradientSettings.qml) ---
    property string serverUrl: pluginData.serverUrl || ""
    property int refreshSeconds: pluginData.refreshSeconds || 60
    property string barDisplay: pluginData.barDisplay || "aqi"

    // --- Live data ---
    property var snapshot: null
    property string fetchError: ""
    property bool hasFetched: false
    property real lastUpdated: 0

    // AQI history for the trend chart: array of { t: epochMs, aqi: number },
    // covering the last hour only (see airgradient.js HISTORY_WINDOW_MS).
    // Persisted through plugin state so a shell reload keeps the chart.
    property var history: []
    // Right edge of the chart's time window; bumped whenever history changes
    // so the chart and its axis labels track "now" even between samples.
    property real historyNow: Date.now()

    readonly property string overall: Air.overallStatus(snapshot)
    readonly property var aqiValue: snapshot ? Air.asFiniteNumber(snapshot.aqi) : null

    popoutWidth: 420
    popoutHeight: 660

    // Maps a status name from airgradient.js onto the Dank theme palette.
    // Green/orange/red reuse theme semantic colors so custom themes carry
    // through; the AQI-only purple/maroon bands have no theme equivalent.
    function statusColor(status) {
        switch (status) {
        case "green":
            return Theme.success;
        case "yellow":
            return "#e6c229";
        case "orange":
            return Theme.warning;
        case "red":
            return Theme.error;
        case "purple":
            return "#ab47bc";
        case "maroon":
            return "#a03050";
        default:
            return Theme.surfaceVariantText;
        }
    }

    function metricValue(key) {
        return snapshot ? Air.formatMetricValue(snapshot[key]) : "--";
    }

    function fetchNow() {
        var endpoint = Air.endpointForServerUrl(serverUrl);
        if (endpoint === "") {
            fetchError = "";
            snapshot = null;
            return;
        }
        if (fetchProcess.running)
            return;
        fetchProcess.command = ["curl", "-sf", "--max-time", "8", endpoint];
        fetchProcess.running = true;
    }

    function recordSample(aqi) {
        if (aqi === null)
            return;
        var now = Date.now();
        history = Air.appendHistorySample(history, aqi, now);
        historyNow = now;
        if (pluginService)
            pluginService.savePluginState(pluginId, "history", history);
    }

    // Drops expired samples even when no new ones arrive (device offline,
    // fetch errors), so the chart never shows data older than the window.
    function pruneHistory() {
        var now = Date.now();
        var pruned = Air.pruneHistory(history, now);
        if (pruned !== history) {
            history = pruned;
            if (pluginService)
                pluginService.savePluginState(pluginId, "history", history);
        }
        historyNow = now;
    }

    Component.onCompleted: {
        if (pluginService)
            history = Air.sanitizeHistory(pluginService.loadPluginState(pluginId, "history", []), Date.now());
    }

    onServerUrlChanged: fetchNow()

    Process {
        id: fetchProcess
        running: false

        stdout: StdioCollector {
            id: fetchStdout
        }

        onExited: exitCode => {
            root.hasFetched = true;
            if (exitCode !== 0) {
                root.fetchError = exitCode === 28 ? "Request timed out" : "Device not reachable (curl exit " + exitCode + ")";
                return;
            }
            try {
                root.snapshot = Air.parseAirMeasurements(fetchStdout.text);
                root.fetchError = "";
                root.lastUpdated = Date.now();
                root.recordSample(Air.asFiniteNumber(root.snapshot.aqi));
            } catch (e) {
                root.fetchError = "Invalid response from device";
            }
        }
    }

    Timer {
        interval: Math.max(10, root.refreshSeconds) * 1000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: {
            root.pruneHistory();
            root.fetchNow();
        }
    }

    // --- Bar pills ---

    Component {
        id: pillContent
        Row {
            spacing: Theme.spacingXS

            DankIcon {
                name: "air"
                size: root.iconSize
                color: root.statusColor(root.overall)
                anchors.verticalCenter: parent.verticalCenter
            }

            StyledText {
                visible: root.barDisplay !== "icon"
                text: {
                    if (!root.snapshot)
                        return "--";
                    if (root.barDisplay === "co2")
                        return root.metricValue("co2");
                    if (root.barDisplay === "pm25")
                        return root.metricValue("pm25");
                    return root.aqiValue === null ? "--" : Math.round(root.aqiValue).toString();
                }
                font.pixelSize: Theme.barTextSize(root.barThickness, root.barConfig?.fontScale, root.barConfig?.maximizeWidgetText)
                color: Theme.surfaceText
                anchors.verticalCenter: parent.verticalCenter
            }
        }
    }

    horizontalBarPill: pillContent

    verticalBarPill: Component {
        Column {
            spacing: 2

            DankIcon {
                name: "air"
                size: root.iconSize
                color: root.statusColor(root.overall)
                anchors.horizontalCenter: parent.horizontalCenter
            }

            StyledText {
                visible: root.barDisplay !== "icon"
                text: root.aqiValue === null ? "--" : Math.round(root.aqiValue).toString()
                font.pixelSize: Theme.barTextSize(root.barThickness, root.barConfig?.fontScale, root.barConfig?.maximizeWidgetText)
                color: Theme.surfaceText
                anchors.horizontalCenter: parent.horizontalCenter
            }
        }
    }

    // --- Reusable ring gauge ---

    component RingGauge: Item {
        id: gauge

        property real value: 0
        property real maxValue: 100
        property string status: "gray"
        property string label: "--"
        property real thickness: width * 0.09

        onValueChanged: ringCanvas.requestPaint()
        onStatusChanged: ringCanvas.requestPaint()

        Canvas {
            id: ringCanvas
            anchors.fill: parent
            renderStrategy: Canvas.Cooperative

            // Repaint when the theme changes under us.
            property color trackColor: Theme.surfaceVariant
            property color fillColor: root.statusColor(gauge.status)
            onTrackColorChanged: requestPaint()
            onFillColorChanged: requestPaint()

            onPaint: {
                var ctx = getContext("2d");
                ctx.reset();
                var lw = gauge.thickness;
                var cx = width / 2, cy = height / 2, r = width / 2 - lw / 2 - 1;

                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, 2 * Math.PI);
                ctx.lineWidth = lw;
                ctx.strokeStyle = trackColor;
                ctx.stroke();

                var frac = gauge.maxValue > 0 ? Math.min(Math.max(gauge.value / gauge.maxValue, 0), 1) : 0;
                if (frac > 0) {
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * frac);
                    ctx.lineWidth = lw;
                    ctx.lineCap = "round";
                    ctx.strokeStyle = fillColor;
                    ctx.stroke();
                }
            }
        }

        StyledText {
            anchors.centerIn: parent
            text: gauge.label
            font.pixelSize: Math.max(11, gauge.width * 0.28)
            font.weight: Font.DemiBold
            color: Theme.surfaceText
        }
    }

    // --- Pollutant card ---

    component MetricCard: StyledRect {
        id: card

        property string title: ""
        property string subtitle: ""
        property string status: "gray"
        property string valueText: "--"
        property string unit: ""
        property real ringValue: 0
        property real ringMax: 100
        property string ringLabel: "--"

        height: 92
        radius: Theme.cornerRadius
        color: Theme.surfaceContainerHigh

        Item {
            anchors.fill: parent
            anchors.margins: Theme.spacingM

            Column {
                anchors.left: parent.left
                anchors.right: cardRing.left
                anchors.rightMargin: Theme.spacingS
                anchors.verticalCenter: parent.verticalCenter
                spacing: 3

                Row {
                    spacing: Theme.spacingXS
                    width: parent.width

                    StyledText {
                        text: card.title
                        font.pixelSize: Theme.fontSizeSmall
                        font.weight: Font.DemiBold
                        color: Theme.surfaceText
                    }

                    StyledText {
                        text: card.subtitle
                        font.pixelSize: Theme.fontSizeSmall - 1
                        color: Theme.surfaceVariantText
                        elide: Text.ElideRight
                        width: Math.max(0, parent.width - x)
                        anchors.verticalCenter: parent.verticalCenter
                    }
                }

                Row {
                    spacing: Theme.spacingXS

                    StyledText {
                        text: Air.statusLabel(card.status)
                        font.pixelSize: Theme.fontSizeMedium
                        font.weight: Font.Bold
                        color: Theme.surfaceText
                    }

                    Rectangle {
                        width: 7
                        height: 7
                        radius: 3.5
                        color: root.statusColor(card.status)
                        anchors.verticalCenter: parent.verticalCenter
                    }
                }

                StyledText {
                    text: card.valueText + (card.unit ? " " + card.unit : "")
                    font.pixelSize: Theme.fontSizeSmall
                    color: Theme.surfaceVariantText
                }
            }

            RingGauge {
                id: cardRing
                width: 52
                height: 52
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                value: card.ringValue
                maxValue: card.ringMax
                status: card.status
                label: card.ringLabel
            }
        }
    }

    // --- Popout ---

    popoutContent: Component {
        PopoutComponent {
            id: popout
            headerText: "Today's air quality"
            detailsText: {
                var parts = [];
                if (root.serverUrl)
                    parts.push(root.serverUrl.replace(/^https?:\/\//, ""));
                if (root.snapshot && Air.asFiniteNumber(root.snapshot.temperature) !== null)
                    parts.push(Air.formatMetricValue(root.snapshot.temperature) + "°C");
                if (root.lastUpdated > 0)
                    parts.push("updated " + new Date(root.lastUpdated).toLocaleTimeString(Qt.locale(), "HH:mm"));
                return parts.join("  ·  ");
            }
            showCloseButton: true

            headerActions: Component {
                DankActionButton {
                    iconName: "refresh"
                    onClicked: root.fetchNow()
                }
            }

            Column {
                width: parent.width - Theme.spacingM * 2
                anchors.horizontalCenter: parent.horizontalCenter
                spacing: Theme.spacingM

                // Setup / error banner
                StyledRect {
                    width: parent.width
                    height: bannerText.implicitHeight + Theme.spacingM * 2
                    radius: Theme.cornerRadius
                    color: Theme.surfaceContainerHigh
                    visible: root.serverUrl === "" || root.fetchError !== ""

                    StyledText {
                        id: bannerText
                        anchors.fill: parent
                        anchors.margins: Theme.spacingM
                        text: root.serverUrl === "" ? "Set the AirGradient device address in the plugin settings, e.g. 192.168.1.201." : root.fetchError
                        font.pixelSize: Theme.fontSizeSmall
                        color: root.serverUrl === "" ? Theme.surfaceVariantText : Theme.error
                        wrapMode: Text.WordWrap
                    }
                }

                // Overall status card
                Row {
                    width: parent.width
                    spacing: Theme.spacingL

                    RingGauge {
                        width: 84
                        height: 84
                        value: root.aqiValue === null ? 0 : root.aqiValue
                        maxValue: 300
                        status: Air.aqiStatusColor(root.aqiValue)
                        label: root.aqiValue === null ? "--" : Math.round(root.aqiValue).toString()
                        anchors.verticalCenter: parent.verticalCenter
                    }

                    Column {
                        width: parent.width - 84 - Theme.spacingL
                        spacing: Theme.spacingXS
                        anchors.verticalCenter: parent.verticalCenter

                        StyledText {
                            text: Air.statusLabel(root.overall)
                            font.pixelSize: Theme.fontSizeLarge
                            font.weight: Font.Bold
                            color: Theme.surfaceText
                        }

                        StyledText {
                            width: parent.width
                            text: Air.statusDescription(root.overall)
                            font.pixelSize: Theme.fontSizeSmall
                            color: Theme.surfaceVariantText
                            wrapMode: Text.WordWrap
                        }
                    }
                }

                // AQI history chart
                Column {
                    width: parent.width
                    spacing: Theme.spacingXS
                    visible: root.history.length >= 2

                    Canvas {
                        id: chart
                        width: parent.width
                        height: 64
                        renderStrategy: Canvas.Cooperative

                        property var samples: root.history
                        property real windowEnd: root.historyNow
                        onSamplesChanged: requestPaint()
                        onWindowEndChanged: requestPaint()
                        onWidthChanged: requestPaint()

                        onPaint: {
                            var ctx = getContext("2d");
                            ctx.reset();
                            var pts = samples;
                            if (!pts || pts.length < 2)
                                return;

                            // Fixed viewport: the last hour ending at "now",
                            // regardless of how much of it has samples.
                            var t1 = windowEnd;
                            var t0 = t1 - Air.HISTORY_WINDOW_MS;
                            var span = t1 - t0;
                            var maxAqi = 50;
                            for (var i = 0; i < pts.length; i++)
                                maxAqi = Math.max(maxAqi, pts[i].aqi);
                            maxAqi *= 1.15;

                            function px(t) {
                                return (t - t0) / span * (width - 4) + 2;
                            }
                            function py(v) {
                                return height - 4 - (v / maxAqi) * (height - 8);
                            }

                            // Per-segment stroke so line color follows the AQI band,
                            // as in the reference design's green/yellow trace.
                            ctx.lineWidth = 2;
                            ctx.lineCap = "round";
                            for (var s = 1; s < pts.length; s++) {
                                ctx.beginPath();
                                ctx.moveTo(px(pts[s - 1].t), py(pts[s - 1].aqi));
                                ctx.lineTo(px(pts[s].t), py(pts[s].aqi));
                                ctx.strokeStyle = root.statusColor(Air.aqiStatusColor((pts[s - 1].aqi + pts[s].aqi) / 2));
                                ctx.stroke();
                            }

                            // Marker on the latest sample.
                            var lx = px(pts[pts.length - 1].t), ly = py(pts[pts.length - 1].aqi);
                            ctx.beginPath();
                            ctx.arc(lx, ly, 3.5, 0, 2 * Math.PI);
                            ctx.fillStyle = Theme.surfaceText;
                            ctx.fill();
                        }
                    }

                    Item {
                        width: parent.width
                        height: axisStart.implicitHeight

                        StyledText {
                            id: axisStart
                            text: new Date(root.historyNow - Air.HISTORY_WINDOW_MS).toLocaleTimeString(Qt.locale(), "HH:mm")
                            font.pixelSize: Theme.fontSizeSmall - 1
                            color: Theme.surfaceVariantText
                        }

                        StyledText {
                            anchors.right: parent.right
                            text: new Date(root.historyNow).toLocaleTimeString(Qt.locale(), "HH:mm")
                            font.pixelSize: Theme.fontSizeSmall - 1
                            color: Theme.surfaceVariantText
                        }
                    }
                }

                // Pollutant grid
                Grid {
                    width: parent.width
                    columns: 2
                    columnSpacing: Theme.spacingS
                    rowSpacing: Theme.spacingS

                    readonly property real cardWidth: (width - columnSpacing) / 2

                    MetricCard {
                        width: parent.cardWidth
                        title: "PM2.5"
                        subtitle: "(Particles < 2.5 µm)"
                        status: root.snapshot ? Air.pm25StatusColor(root.snapshot.pm25) : "gray"
                        valueText: root.metricValue("pm25")
                        unit: "µg/m³"
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.pm25) || 0) : 0
                        ringMax: 55
                        ringLabel: root.metricValue("pm25")
                    }

                    MetricCard {
                        width: parent.cardWidth
                        title: "CO₂"
                        subtitle: "(Carbon Dioxide)"
                        status: root.snapshot ? Air.co2StatusColor(root.snapshot.co2) : "gray"
                        valueText: root.metricValue("co2")
                        unit: "ppm"
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.co2) || 0) : 0
                        ringMax: 2000
                        ringLabel: root.metricValue("co2")
                    }

                    MetricCard {
                        width: parent.cardWidth
                        title: "PM10"
                        subtitle: "(Particles < 10 µm)"
                        status: root.snapshot ? Air.pm10StatusColor(root.snapshot.pm10) : "gray"
                        valueText: root.metricValue("pm10")
                        unit: "µg/m³"
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.pm10) || 0) : 0
                        ringMax: 154
                        ringLabel: root.metricValue("pm10")
                    }

                    MetricCard {
                        width: parent.cardWidth
                        title: "TVOC"
                        subtitle: root.snapshot && root.snapshot.tvocUnit === "index" ? "(VOC Index)" : "(Volatile Organics)"
                        status: root.snapshot ? Air.tvocStatusColor(root.snapshot.tvoc, root.snapshot.tvocUnit) : "gray"
                        valueText: root.metricValue("tvoc")
                        unit: root.snapshot && root.snapshot.tvocUnit === "ppb" ? "ppb" : ""
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.tvoc) || 0) : 0
                        ringMax: root.snapshot && root.snapshot.tvocUnit === "index" ? 500 : 660
                        ringLabel: root.metricValue("tvoc")
                    }

                    MetricCard {
                        width: parent.cardWidth
                        title: "NOx"
                        subtitle: root.snapshot && root.snapshot.noxUnit === "index" ? "(NOx Index)" : "(Nitrogen Oxides)"
                        status: root.snapshot ? Air.noxStatusColor(root.snapshot.nox, root.snapshot.noxUnit) : "gray"
                        valueText: root.metricValue("nox")
                        unit: root.snapshot && root.snapshot.noxUnit === "ppb" ? "ppb" : ""
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.nox) || 0) : 0
                        ringMax: root.snapshot && root.snapshot.noxUnit === "index" ? 200 : 150
                        ringLabel: root.metricValue("nox")
                    }

                    MetricCard {
                        width: parent.cardWidth
                        title: "Humidity"
                        subtitle: "(Relative)"
                        status: root.snapshot ? Air.humidityStatusColor(root.snapshot.humidity) : "gray"
                        valueText: root.metricValue("humidity")
                        unit: "%"
                        ringValue: root.snapshot ? (Air.asFiniteNumber(root.snapshot.humidity) || 0) : 0
                        ringMax: 100
                        ringLabel: root.metricValue("humidity")
                    }
                }

                Item {
                    width: 1
                    height: 1
                }
            }
        }
    }
}
