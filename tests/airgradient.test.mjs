import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const libraryPath = path.resolve(here, "..", "airgradient.js");

function loadAirGradientLibrary() {
    const rawSource = fs.readFileSync(libraryPath, "utf8");
    const jsSource = rawSource.replace(/^\.pragma\s+.*$/gm, "");
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(jsSource, sandbox, { filename: libraryPath });
    return sandbox;
}

const Air = loadAirGradientLibrary();

test("endpointForServerUrl normalizes hosts, schemes, ports, and existing paths", () => {
    assert.equal(Air.endpointForServerUrl(""), "");
    assert.equal(Air.endpointForServerUrl("   "), "");
    assert.equal(Air.endpointForServerUrl(null), "");
    assert.equal(Air.endpointForServerUrl("http://"), "");
    assert.equal(Air.endpointForServerUrl("https:///"), "");
    assert.equal(Air.endpointForServerUrl("192.0.2.10 bad"), "");

    assert.equal(Air.endpointForServerUrl("192.0.2.10"), "http://192.0.2.10/measures/current");
    assert.equal(Air.endpointForServerUrl("monitor.example.local"), "http://monitor.example.local/measures/current");
    assert.equal(Air.endpointForServerUrl("192.0.2.10:8080/"), "http://192.0.2.10:8080/measures/current");
    assert.equal(Air.endpointForServerUrl("HTTPS://air.example.com///"), "HTTPS://air.example.com/measures/current");
    assert.equal(Air.endpointForServerUrl("http://192.0.2.10/measures/current"), "http://192.0.2.10/measures/current");
    assert.equal(Air.endpointForServerUrl("https://air.example.com/proxy/measures/current/"), "https://air.example.com/proxy/measures/current");
});

test("displayHostForServerUrl strips scheme, trailing slashes, and endpoint suffix", () => {
    assert.equal(Air.displayHostForServerUrl(""), "");
    assert.equal(Air.displayHostForServerUrl("HTTP://192.0.2.10/measures/current/"), "192.0.2.10");
    assert.equal(Air.displayHostForServerUrl("https://air.example.com:8443/"), "air.example.com:8443");
});

test("parseAirMeasurements prefers compensated aliases and derives EPA 2024 US AQI", () => {
    const payload = JSON.stringify({
        atmp: 24.0,
        atmpCompensated: 21.4,
        rhum: 40,
        rhumCompensated: 48.2,
        pm01: 4,
        pm02: 20.0,
        pm02Compensated: 9.0,
        pm10: 18,
        rco2: 640,
        tvocIndex: 112,
        noxIndex: 3
    });

    const parsed = Air.parseAirMeasurements(payload);
    assert.equal(parsed.temperature, 21.4);
    assert.equal(parsed.humidity, 48.2);
    assert.equal(parsed.pm1, 4);
    assert.equal(parsed.pm25, 9.0);
    assert.equal(parsed.pm10, 18);
    assert.equal(parsed.co2, 640);
    assert.equal(parsed.aqi, 50);
    assert.equal(parsed.tvoc, 112);
    assert.equal(parsed.tvocUnit, "index");
    assert.equal(parsed.nox, 3);
    assert.equal(parsed.noxUnit, "index");
});

test("parseAirMeasurements respects unit-tagged precedence, tvoc_ppm scaling, and nested/mixed-case keys", () => {
    const withConcentrationAndIndex = Air.parseAirMeasurements({
        nested: {
            tvoc_ppm: "0.25",
            tvocIndex: 120,
            nox_ppb: 42,
            noxIndex: 10,
            AQI: 77,
            PM02COMPENSATED: 10
        }
    });

    assert.equal(withConcentrationAndIndex.tvoc, 250);
    assert.equal(withConcentrationAndIndex.tvocUnit, "ppb");
    assert.equal(withConcentrationAndIndex.nox, 42);
    assert.equal(withConcentrationAndIndex.noxUnit, "ppb");
    assert.equal(withConcentrationAndIndex.aqi, 77);
    assert.equal(withConcentrationAndIndex.pm25, 10);
});

test("parseAirMeasurements keeps explicit zeros, preserves negative temperature, and rejects negative sentinels", () => {
    const parsed = Air.parseAirMeasurements({
        atmpCompensated: -12.5,
        rhumCompensated: -1,
        pm02Compensated: -1,
        pm02: 0,
        pm10: -100,
        pm01: 0,
        rco2: -1,
        tvoc_ppm: -0.5,
        tvocIndex: -1,
        noxIndex: -1
    });

    assert.equal(parsed.temperature, -12.5);
    assert.equal(parsed.humidity, null);
    assert.equal(parsed.pm25, 0);
    assert.equal(parsed.aqi, 0);
    assert.equal(parsed.pm10, null);
    assert.equal(parsed.pm1, 0);
    assert.equal(parsed.co2, null);
    assert.equal(parsed.tvoc, null);
    assert.equal(parsed.tvocUnit, null);
    assert.equal(parsed.nox, null);
    assert.equal(parsed.noxUnit, null);
});

test("parseAirMeasurements keeps missing/malformed fields null and throws on invalid JSON", () => {
    const parsed = Air.parseAirMeasurements({
        pm02: "",
        rco2: "not-a-number",
        atmp: null,
        rhum: undefined
    });

    assert.equal(parsed.pm25, null);
    assert.equal(parsed.aqi, null);
    assert.equal(parsed.co2, null);
    assert.equal(parsed.temperature, null);
    assert.equal(parsed.humidity, null);

    assert.throws(() => Air.parseAirMeasurements("{not-json"));
});

test("pm25ToUsAqi follows May 2024 EPA breakpoints and rejects negative or non-finite inputs", () => {
    assert.equal(Air.pm25ToUsAqi(-1), null);
    assert.equal(Air.pm25ToUsAqi(NaN), null);
    assert.equal(Air.pm25ToUsAqi(null), null);

    assert.equal(Air.pm25ToUsAqi(0), 0);
    assert.equal(Air.pm25ToUsAqi(9.0), 50);
    assert.ok(Air.pm25ToUsAqi(9.1) > 51 && Air.pm25ToUsAqi(9.1) < 52);
    assert.equal(Air.pm25ToUsAqi(35.4), 100);
    assert.equal(Air.pm25ToUsAqi(55.4), 150);
    assert.equal(Air.pm25ToUsAqi(125.4), 200);
    assert.equal(Air.pm25ToUsAqi(225.4), 300);
    assert.equal(Air.pm25ToUsAqi(325.4), 500);
    assert.equal(Air.pm25ToUsAqi(999), 500);
});

test("status classifiers enforce band edges and return gray for missing or negative sentinels", () => {
    assert.equal(Air.co2StatusColor(-1), "gray");
    assert.equal(Air.co2StatusColor(null), "gray");
    assert.equal(Air.co2StatusColor(799), "green");
    assert.equal(Air.co2StatusColor(800), "yellow");
    assert.equal(Air.co2StatusColor(1000), "orange");
    assert.equal(Air.co2StatusColor(1500), "red");
    assert.equal(Air.co2StatusColor(2000), "purple");
    assert.equal(Air.co2StatusColor(3000), "maroon");

    assert.equal(Air.pm25StatusColor(-1), "gray");
    assert.equal(Air.pm25StatusColor(9.0), "green");
    assert.equal(Air.pm25StatusColor(9.1), "yellow");
    assert.equal(Air.pm25StatusColor(35.4), "yellow");
    assert.equal(Air.pm25StatusColor(55.4), "orange");
    assert.equal(Air.pm25StatusColor(125.4), "red");
    assert.equal(Air.pm25StatusColor(225.4), "purple");
    assert.equal(Air.pm25StatusColor(225.5), "maroon");

    assert.equal(Air.pm10StatusColor(-1), "gray");
    assert.equal(Air.pm10StatusColor(54), "green");
    assert.equal(Air.pm10StatusColor(154), "yellow");
    assert.equal(Air.pm10StatusColor(254), "orange");
    assert.equal(Air.pm10StatusColor(354), "red");
    assert.equal(Air.pm10StatusColor(424), "purple");
    assert.equal(Air.pm10StatusColor(425), "maroon");

    assert.equal(Air.tvocStatusColor(-1, "index"), "gray");
    assert.equal(Air.tvocStatusColor(149, "index"), "green");
    assert.equal(Air.tvocStatusColor(150, "index"), "yellow");
    assert.equal(Air.tvocStatusColor(250, "index"), "orange");
    assert.equal(Air.tvocStatusColor(400, "index"), "red");
    assert.equal(Air.tvocStatusColor(64, "ppb"), "green");
    assert.equal(Air.tvocStatusColor(65, "ppb"), "yellow");
    assert.equal(Air.tvocStatusColor(220, "ppb"), "orange");
    assert.equal(Air.tvocStatusColor(660, "ppb"), "red");

    assert.equal(Air.noxStatusColor(-1, "index"), "gray");
    assert.equal(Air.noxStatusColor(19, "index"), "green");
    assert.equal(Air.noxStatusColor(20, "index"), "yellow");
    assert.equal(Air.noxStatusColor(50, "index"), "orange");
    assert.equal(Air.noxStatusColor(200, "index"), "red");
    assert.equal(Air.noxStatusColor(150, "ppb"), "red");

    assert.equal(Air.humidityStatusColor(-1), "gray");
    assert.equal(Air.humidityStatusColor(19), "orange");
    assert.equal(Air.humidityStatusColor(20), "yellow");
    assert.equal(Air.humidityStatusColor(30), "green");
    assert.equal(Air.humidityStatusColor(60), "green");
    assert.equal(Air.humidityStatusColor(70), "yellow");
    assert.equal(Air.humidityStatusColor(71), "orange");

    assert.equal(Air.aqiStatusColor(-1), "gray");
    assert.equal(Air.aqiStatusColor(0), "green");
    assert.equal(Air.aqiStatusColor(50), "green");
    assert.equal(Air.aqiStatusColor(51), "yellow");
    assert.equal(Air.aqiStatusColor(101), "orange");
    assert.equal(Air.aqiStatusColor(151), "red");
    assert.equal(Air.aqiStatusColor(201), "purple");
    assert.equal(Air.aqiStatusColor(301), "maroon");
});

test("overallStatus takes the worst pollutant status including pm10 and excludes humidity", () => {
    assert.equal(Air.overallStatus(null), "gray");
    assert.equal(Air.overallStatus({}), "gray");
    assert.equal(Air.overallStatus({ aqi: -1, pm25: -1, pm10: -1, co2: -1 }), "gray");

    assert.equal(Air.overallStatus({
        aqi: 20,
        pm25: 3,
        pm10: 260,
        co2: 500,
        tvoc: 100,
        tvocUnit: "index",
        nox: 1,
        noxUnit: "index",
        humidity: 45
    }), "red");

    // Humidity alone does not turn clean pollutant air orange.
    assert.equal(Air.overallStatus({
        aqi: 15,
        pm25: 2,
        pm10: 10,
        co2: 500,
        humidity: 12
    }), "green");
});

test("formatMetricValue formats integers, decimals, missing values, and avoids -0", () => {
    assert.equal(Air.formatMetricValue(null), "--");
    assert.equal(Air.formatMetricValue(NaN), "--");
    assert.equal(Air.formatMetricValue(0), "0");
    assert.equal(Air.formatMetricValue(-0.01), "0");
    assert.equal(Air.formatMetricValue(12.02), "12");
    assert.equal(Air.formatMetricValue(12.44), "12.4");
    assert.equal(Air.formatMetricValue(-4.5), "-4.5");
    assert.equal(Air.formatMetricValue(123.4), "123");
});

test("history helpers prune expired and future samples, preserve identity when unchanged, and bound bursts", () => {
    const base = 1_700_000_000_000;
    const hour = Air.HISTORY_WINDOW_MS;
    const minSpacing = Air.HISTORY_MIN_SPACING_MS;

    let h = [];
    h = Air.appendHistorySample(h, 25, base);
    assert.equal(h.length, 1);

    // Burst within 30s is collapsed.
    h = Air.appendHistorySample(h, 30, base + minSpacing - 1);
    assert.equal(h.length, 1);

    // After 30s, sample is recorded.
    h = Air.appendHistorySample(h, 35, base + minSpacing);
    assert.equal(h.length, 2);

    // Identity preserved when nothing expired or out of order.
    assert.strictEqual(Air.pruneHistory(h, base + minSpacing + 1000), h);

    // Negative/invalid AQI is not appended.
    const unchanged = Air.appendHistorySample(h, -5, base + minSpacing * 2);
    assert.equal(unchanged.length, 2);

    // Expired samples drop past the 1-hour boundary.
    const pruned = Air.pruneHistory(h, base + hour + 1);
    assert.equal(pruned.length, 1);
    assert.equal(pruned[0].aqi, 35);

    // Backward clock jump drops future timestamps so new samples still record.
    const recovered = Air.appendHistorySample(h, 42, base + 10_000);
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].t, base);
    const afterSpacing = Air.appendHistorySample(recovered, 42, base + minSpacing);
    assert.equal(afterSpacing.length, 2);
    assert.equal(afterSpacing[1].aqi, 42);
});

test("sanitizeHistory filters corrupt entries, sorts, drops future/expired, and enforces spacing", () => {
    const now = 1_700_000_000_000;
    const saved = [
        null,
        "bad",
        { t: now - 10_000, aqi: -5 },
        { t: now + 5_000, aqi: 20 },
        { t: now - Air.HISTORY_WINDOW_MS - 1, aqi: 10 },
        { t: now - 30_000, aqi: 40 },
        { t: now - 90_000, aqi: 15 },
        { t: now - 85_000, aqi: 18 },
        { t: now - 60_000, aqi: 25, extra: "ignored" }
    ];

    const sanitized = Air.sanitizeHistory(saved, now);
    assert.deepEqual(structuredClone(sanitized), [
        { t: now - 90_000, aqi: 15 },
        { t: now - 60_000, aqi: 25 },
        { t: now - 30_000, aqi: 40 }
    ]);
});
