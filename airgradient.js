// AirGradient local-server payload normalization and sensor-domain helpers.
// Ported from the airgradient-gnome-extension project so both frontends share
// the same thresholds. Keep this file framework-free: it returns plain data
// and status *names* ("green", "yellow", ...); the QML layer maps those names
// to theme colors.

.pragma library

// --- AQI history buffer ---
// The chart shows a rolling "last hour" window. Samples older than the window
// are dropped on every append and on every prune tick, so the buffer stays
// bounded (at most HISTORY_WINDOW_MS / HISTORY_MIN_SPACING_MS = 120 entries)
// even if the widget runs for days.
var HISTORY_WINDOW_MS = 60 * 60 * 1000;
// Collapse bursts (manual refreshes) so back-to-back samples don't pile up.
var HISTORY_MIN_SPACING_MS = 30 * 1000;

// Returns `history` with expired samples removed, or `history` itself when
// nothing expired (callers can use identity to skip redundant UI updates).
function pruneHistory(history, now) {
    if (!Array.isArray(history))
        return [];
    var cutoff = now - HISTORY_WINDOW_MS;
    if (history.length === 0 || history[0].t >= cutoff)
        return history;
    return history.filter(function (sample) {
        return sample.t >= cutoff;
    });
}

// Returns a new history array with `aqi` recorded at `now`, keeping only the
// rolling window and the minimum spacing between samples.
function appendHistorySample(history, aqi, now) {
    var pruned = pruneHistory(history, now);
    if (pruned === history)
        pruned = history.slice();
    var last = pruned[pruned.length - 1];
    if (!last || now - last.t >= HISTORY_MIN_SPACING_MS)
        pruned.push({
            t: now,
            aqi: aqi
        });
    return pruned;
}

// Keeps only well-formed samples from persisted state (which may come from an
// older version or be corrupted) and drops anything outside the window.
function sanitizeHistory(saved, now) {
    if (!Array.isArray(saved))
        return [];
    return pruneHistory(saved.filter(function (sample) {
        return isPlainObject(sample) && asFiniteNumber(sample.t) !== null && asFiniteNumber(sample.aqi) !== null;
    }), now);
}

var STATUS_ORDER = {
    green: 0,
    yellow: 1,
    orange: 2,
    red: 3,
    purple: 4,
    maroon: 5,
    gray: 6
};

function parseAirMeasurements(raw) {
    var payload = normalizePayload(raw);

    var noxTagged = extractUnitTaggedValue(payload, ["nox", "no2", "nox_ppb"], ["noxIndex", "nox_index"]);

    // A `tvoc_ppm` key is parts-per-*million*; the threshold bands below are
    // all parts-per-billion, so scale it before anything else sees the value.
    var tvocPpm = extractMeasurementValue(payload, ["tvoc_ppm"]);
    var tvocTagged = tvocPpm === null ? extractUnitTaggedValue(payload, ["tvoc", "tvoc_ppb", "voc"], ["tvocIndex", "tvoc_index"]) : {
        value: tvocPpm * 1000,
        unit: "ppb"
    };

    // Prefer the EPA-corrected reading: current firmware exposes it as
    // pm02Compensated, and it is what AirGradient's own LED logic uses.
    var pm25 = extractMeasurementValue(payload, ["pm02Compensated", "pm25Compensated", "pm02", "pm2_5", "pm25", "pm2.5"]);

    return {
        temperature: extractMeasurementValue(payload, ["atmpCompensated", "temperatureCompensated", "temperature_compensated", "atmp", "temperature", "temp", "temp_c", "temperature_c", "temperatureC"]),
        humidity: extractMeasurementValue(payload, ["rhumCompensated", "humidityCompensated", "humidity_compensated", "rhum", "humidity", "hum", "relative_humidity", "rh", "humidity_pct"]),
        aqi: firstNonNull(extractMeasurementValue(payload, ["aqi", "air_quality_index"]), pm25 === null ? null : pm25ToUsAqi(pm25)),
        co2: extractMeasurementValue(payload, ["rco2", "co2", "co2_ppm"]),
        nox: noxTagged.value,
        noxUnit: noxTagged.unit,
        tvoc: tvocTagged.value,
        tvocUnit: tvocTagged.unit,
        pm1: extractMeasurementValue(payload, ["pm1", "pm1.0", "pm01", "pm_1_0"]),
        pm25: pm25,
        pm10: extractMeasurementValue(payload, ["pm10", "pm10_0"])
    };
}

// Bands follow the AirGradient firmware's own LED thresholds
// (AgStateMachine.cpp): green to 800 ppm, yellow to 1000, orange to 1500,
// red to 2000, purple to 3000, worst beyond.
function co2StatusColor(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";
    if (n < 800)
        return "green";
    if (n < 1000)
        return "yellow";
    if (n < 1500)
        return "orange";
    if (n < 2000)
        return "red";
    if (n < 3000)
        return "purple";
    return "maroon";
}

// 2024 EPA PM2.5 AQI category edges (µg/m³): Good to 9.0, Moderate to 35.4,
// Sensitive Groups to 55.4, Unhealthy to 125.4, Very Unhealthy to 225.4.
function pm25StatusColor(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";
    if (n <= 9.0)
        return "green";
    if (n <= 35.4)
        return "yellow";
    if (n <= 55.4)
        return "orange";
    if (n <= 125.4)
        return "red";
    if (n <= 225.4)
        return "purple";
    return "maroon";
}

// EPA PM10 AQI category edges (24h µg/m³): Good to 54, Moderate to 154,
// Sensitive Groups to 254, Unhealthy to 354, Very Unhealthy to 424.
function pm10StatusColor(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";
    if (n <= 54)
        return "green";
    if (n <= 154)
        return "yellow";
    if (n <= 254)
        return "orange";
    if (n <= 354)
        return "red";
    if (n <= 424)
        return "purple";
    return "maroon";
}

// Sensirion VOC/NOx sensors report either a raw ppb concentration or a
// unitless 0-500 "index" relative to a rolling baseline; the two scales need
// different cutoffs.
function tvocStatusColor(value, unit) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";

    // The Sensirion VOC index is relative to a learned 24h baseline (100 =
    // typical air for this room), so these are conventional dashboard bands,
    // not health thresholds — AirGradient publishes none for the index.
    if (unit === "index") {
        if (n < 150)
            return "green";
        if (n < 250)
            return "yellow";
        if (n < 400)
            return "orange";
        return "red";
    }

    if (n < 65)
        return "green";
    if (n < 220)
        return "yellow";
    if (n < 660)
        return "orange";
    return "red";
}

function noxStatusColor(value, unit) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";

    if (unit === "index") {
        if (n < 20)
            return "green";
        if (n < 50)
            return "yellow";
        if (n < 200)
            return "orange";
        return "red";
    }

    if (n < 20)
        return "green";
    if (n < 50)
        return "yellow";
    if (n < 150)
        return "orange";
    return "red";
}

function humidityStatusColor(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";
    if (n >= 30 && n <= 60)
        return "green";
    if (n >= 20 && n <= 70)
        return "yellow";
    return "orange";
}

function aqiStatusColor(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "gray";
    if (n <= 50)
        return "green";
    if (n <= 100)
        return "yellow";
    if (n <= 150)
        return "orange";
    if (n <= 200)
        return "red";
    if (n <= 300)
        return "purple";
    return "maroon";
}

function overallStatus(snapshot) {
    if (!snapshot || typeof snapshot !== "object")
        return "gray";

    var colors = [metricStatus(snapshot.aqi, aqiStatusColor), metricStatus(snapshot.pm25, pm25StatusColor), metricStatus(snapshot.co2, co2StatusColor), metricStatus(snapshot.tvoc, tvocStatusColor, snapshot.tvocUnit), metricStatus(snapshot.nox, noxStatusColor, snapshot.noxUnit)].filter(function (c) {
        return c !== null;
    });

    if (colors.length === 0)
        return "gray";

    return colors.reduce(function (worst, color) {
        return STATUS_ORDER[color] > STATUS_ORDER[worst] ? color : worst;
    }, "green");
}

function statusLabel(status) {
    switch (status) {
    case "green":
        return "Good";
    case "yellow":
        return "Moderate";
    case "orange":
        return "Poor";
    case "red":
        return "Unhealthy";
    case "purple":
        return "Very Unhealthy";
    case "maroon":
        return "Hazardous";
    default:
        return "No data";
    }
}

function statusDescription(status) {
    switch (status) {
    case "green":
        return "Air quality is satisfactory, and air pollution poses little or no risk.";
    case "yellow":
        return "Air quality is acceptable. However, there may be a moderate health concern for a very small number of people who are unusually sensitive to air pollution.";
    case "orange":
        return "Members of sensitive groups may experience health effects. The general public is less likely to be affected.";
    case "red":
        return "Some members of the general public may experience health effects; members of sensitive groups may experience more serious effects.";
    case "purple":
        return "Health alert: the risk of health effects is increased for everyone.";
    case "maroon":
        return "Health warning of emergency conditions: everyone is more likely to be affected.";
    default:
        return "Waiting for measurements from the AirGradient device.";
    }
}

function formatMetricValue(value) {
    var n = asFiniteNumber(value);
    if (n === null)
        return "--";
    if (Math.abs(n) >= 100 || Math.abs(fraction(n)) < 0.05)
        return n.toFixed(0);
    return n.toFixed(1);
}

function normalizePayload(raw) {
    if (raw === null || raw === undefined)
        return {};
    if (typeof raw !== "string")
        return raw;
    return JSON.parse(raw);
}

function firstNonNull(a, b) {
    return a !== null && a !== undefined ? a : b;
}

function extractMeasurementValue(raw, candidates) {
    for (var i = 0; i < candidates.length; i++) {
        var found = findNestedKey(raw, candidates[i]);
        if (found !== null)
            return found;
    }
    return null;
}

function extractUnitTaggedValue(raw, primaryCandidates, indexCandidates) {
    var primary = extractMeasurementValue(raw, primaryCandidates);
    if (primary !== null)
        return {
            value: primary,
            unit: "ppb"
        };

    var index = extractMeasurementValue(raw, indexCandidates);
    if (index !== null)
        return {
            value: index,
            unit: "index"
        };

    return {
        value: null,
        unit: null
    };
}

function directKeyValue(raw, key) {
    if (!isPlainObject(raw) || !Object.prototype.hasOwnProperty.call(raw, key))
        return null;
    return asFiniteNumber(raw[key]);
}

function findNestedKey(raw, key) {
    if (Array.isArray(raw)) {
        for (var i = 0; i < raw.length; i++) {
            var foundInItem = findNestedKey(raw[i], key);
            if (foundInItem !== null)
                return foundInItem;
        }
        return null;
    }

    if (!isPlainObject(raw))
        return null;

    var direct = directKeyValue(raw, key);
    if (direct !== null)
        return direct;

    var lowerDirect = directKeyValue(raw, key.toLowerCase());
    if (lowerDirect !== null)
        return lowerDirect;

    var values = Object.keys(raw);
    for (var j = 0; j < values.length; j++) {
        var found = findNestedKey(raw[values[j]], key);
        if (found !== null)
            return found;
    }

    return null;
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asFiniteNumber(value) {
    if (typeof value === "number")
        return isFinite(value) ? value : null;
    if (typeof value !== "string")
        return null;
    var trimmed = value.trim();
    if (trimmed.length === 0)
        return null;
    var n = Number(trimmed);
    return isFinite(n) ? n : null;
}

// EPA PM2.5-to-AQI breakpoints, as revised May 2024 (89 FR 16202): the "Good"
// ceiling dropped from 12.0 to 9.0 µg/m³ and the upper bands were retightened.
// Ranges are kept contiguous (EPA's tables leave 0.1 µg/m³ gaps that only
// matter after truncation) so every non-negative value matches exactly one band.
function pm25ToUsAqi(pm25) {
    if (pm25 < 0)
        return 0;

    var breakpoints = [[0, 9.0, 0, 50], [9.0, 35.4, 51, 100], [35.4, 55.4, 101, 150], [55.4, 125.4, 151, 200], [125.4, 225.4, 201, 300], [225.4, 325.4, 301, 500]];

    for (var i = 0; i < breakpoints.length; i++) {
        var cLow = breakpoints[i][0], cHigh = breakpoints[i][1], iLow = breakpoints[i][2], iHigh = breakpoints[i][3];
        if (pm25 <= cHigh)
            return ((iHigh - iLow) / (cHigh - cLow)) * (pm25 - cLow) + iLow;
    }

    return 500;
}

function metricStatus(value, classifier, unit) {
    return asFiniteNumber(value) === null ? null : classifier(value, unit);
}

function fraction(value) {
    return value - Math.trunc(value);
}

// Normalizes a user-entered address into a `scheme://host` base URL and
// returns the local-server measurements endpoint.
function endpointForServerUrl(serverUrl) {
    var trimmed = (serverUrl || "").trim();
    if (trimmed.length === 0)
        return "";
    if (!/^https?:\/\//i.test(trimmed))
        trimmed = "http://" + trimmed;
    return trimmed.replace(/\/+$/, "") + "/measures/current";
}
