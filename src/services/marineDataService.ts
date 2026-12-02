import { sampleLocalBathymetryElevation } from '../data/bathymetryGrid';
import { HOTSPOTS, haversineKm } from '../data/corridor';
import type { MarineGridPoint, MarineWeatherHour } from '../types/marine';

const GRID_ANCHORS = [
  { id: 'grid-newquay', name: 'New Quay Coastal Cell', lat: 52.2165, lng: -4.3585 },
  { id: 'grid-aberaeron', name: 'Aberaeron Coastal Cell', lat: 52.2435, lng: -4.2645 },
  { id: 'grid-llanrhystud', name: 'Llanrhystud Coastal Cell', lat: 52.3045, lng: -4.156 },
  { id: 'grid-aberystwyth', name: 'Aberystwyth Coastal Cell', lat: 52.4165, lng: -4.089 },
] as const;

export const EMODNET_WMS_URL = 'https://ows.emodnet-bathymetry.eu/wms';

interface OpenMeteoMarineRaw {
  latitude: number;
  longitude: number;
  hourly: {
    time: string[];
    sea_surface_temperature: (number | null)[];
    wave_height: (number | null)[];
    wave_direction: (number | null)[];
    wave_period: (number | null)[];
    swell_wave_height: (number | null)[];
    swell_wave_direction: (number | null)[];
    ocean_current_velocity: (number | null)[];
    ocean_current_direction: (number | null)[];
    sea_level_height_msl: (number | null)[];
  };
}

interface OpenMeteoWeatherRaw {
  latitude: number;
  longitude: number;
  hourly: {
    time: string[];
    wind_speed_10m: (number | null)[];
    wind_direction_10m: (number | null)[];
    wind_gusts_10m: (number | null)[];
    surface_pressure: (number | null)[];
    precipitation: (number | null)[];
    cloud_cover: (number | null)[];
  };
  daily: {
    time: string[];
    sunrise: string[];
    sunset: string[];
  };
}

export interface LiveCorridorData {
  source: 'live' | 'fallback';
  fetchedAtMs: number;
  gridPoints: MarineGridPoint[];
  /** Epoch ms of the "Now" hour (index 0 in each gridPoint.hours) */
  startEpochMs: number;
  /** Pre-interpolated 169-hour forecast arrays keyed by hotspot id */
  hotspotWeather: Record<string, MarineWeatherHour[]>;
  errorNote?: string;
}

function num(v: number | null | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Vector-averages compass bearings weighted by `weights`.
 */
export function interpolateBearingDeg(
  bearings: number[],
  weights: number[]
): number {
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < bearings.length; i++) {
    const rad = (bearings[i] * Math.PI) / 180;
    sx += Math.cos(rad) * weights[i];
    sy += Math.sin(rad) * weights[i];
  }
  const deg = (Math.atan2(sy, sx) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/**
 * Spatial IDW interpolation across the 4 Cardigan Bay coastal grid points
 * for any coordinate & timeline hour index `hourIdx`.
 */
export function interpolateWeatherAt(
  gridPoints: MarineGridPoint[],
  lat: number,
  lng: number,
  hourIdx: number
): MarineWeatherHour {
  const safeIdx = Math.max(
    0,
    Math.min(gridPoints[0].hours.length - 1, hourIdx)
  );
  const rawWeights = gridPoints.map((gp) => {
    const d = haversineKm(lat, lng, gp.lat, gp.lng);
    return 1 / Math.pow(Math.max(0.25, d), 2);
  });
  const wSum = rawWeights.reduce((a, b) => a + b, 0);
  const weights = rawWeights.map((w) => w / wSum);

  const sample = gridPoints.map((gp) => gp.hours[safeIdx]);
  const wAvg = (getter: (h: MarineWeatherHour) => number) =>
    sample.reduce((acc, h, idx) => acc + getter(h) * weights[idx], 0);

  return {
    timeIso: sample[0].timeIso,
    epochMs: sample[0].epochMs,
    sstC: Math.round(wAvg((h) => h.sstC) * 10) / 10,
    waveHeightM: Math.round(wAvg((h) => h.waveHeightM) * 100) / 100,
    waveDirDeg: Math.round(
      interpolateBearingDeg(
        sample.map((h) => h.waveDirDeg),
        weights
      )
    ),
    wavePeriodS: Math.round(wAvg((h) => h.wavePeriodS) * 10) / 10,
    swellHeightM: Math.round(wAvg((h) => h.swellHeightM) * 100) / 100,
    swellDirDeg: Math.round(
      interpolateBearingDeg(
        sample.map((h) => h.swellDirDeg),
        weights
      )
    ),
    currentSpeedMs: Math.round(wAvg((h) => h.currentSpeedMs) * 100) / 100,
    currentDirDeg: Math.round(
      interpolateBearingDeg(
        sample.map((h) => h.currentDirDeg),
        weights
      )
    ),
    seaLevelMslM: Math.round(wAvg((h) => h.seaLevelMslM) * 100) / 100,
    windSpeedKmh: Math.round(wAvg((h) => h.windSpeedKmh) * 10) / 10,
    windDirDeg: Math.round(
      interpolateBearingDeg(
        sample.map((h) => h.windDirDeg),
        weights
      )
    ),
    windGustsKmh: Math.round(wAvg((h) => h.windGustsKmh) * 10) / 10,
    pressureHpa: Math.round(wAvg((h) => h.pressureHpa) * 10) / 10,
    precipitationMm: Math.round(wAvg((h) => h.precipitationMm) * 10) / 10,
    cloudCoverPct: Math.round(wAvg((h) => h.cloudCoverPct)),
    rain48hMm: Math.round(wAvg((h) => h.rain48hMm) * 10) / 10,
    sunriseIso: sample[0].sunriseIso,
    sunsetIso: sample[0].sunsetIso,
  };
}

function buildHotspotWeatherCache(
  gridPoints: MarineGridPoint[]
): Record<string, MarineWeatherHour[]> {
  const len = gridPoints[0]?.hours.length ?? 0;
  const cache: Record<string, MarineWeatherHour[]> = {};
  for (const spot of HOTSPOTS) {
    const arr: MarineWeatherHour[] = [];
    for (let i = 0; i < len; i++) {
      arr.push(interpolateWeatherAt(gridPoints, spot.lat, spot.lng, i));
    }
    cache[spot.id] = arr;
  }
  return cache;
}

/**
 * Fetches live 7-day (+48h history for river runoff) marine + weather data
 * from Open-Meteo for the 4 coastal cells along the New Quay - Aberystwyth corridor.
 */
export async function fetchCorridorMarineWeather(): Promise<LiveCorridorData> {
  const lats = GRID_ANCHORS.map((a) => a.lat).join(',');
  const lons = GRID_ANCHORS.map((a) => a.lng).join(',');

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}` +
    `&hourly=sea_surface_temperature,wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,ocean_current_velocity,ocean_current_direction,sea_level_height_msl` +
    `&past_days=2&forecast_days=8&timezone=UTC`;

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,precipitation,cloud_cover` +
    `&daily=sunrise,sunset&past_days=2&forecast_days=8&timezone=UTC`;

  try {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 9000);

    const [mResp, wResp] = await Promise.all([
      fetch(marineUrl, { signal: controller.signal }),
      fetch(weatherUrl, { signal: controller.signal }),
    ]);
    globalThis.clearTimeout(timer);

    if (!mResp.ok || !wResp.ok) {
      throw new Error(`Open-Meteo HTTP ${mResp.status}/${wResp.status}`);
    }

    const mJsonRaw = await mResp.json();
    const wJsonRaw = await wResp.json();
    const mArr: OpenMeteoMarineRaw[] = Array.isArray(mJsonRaw)
      ? mJsonRaw
      : [mJsonRaw];
    const wArr: OpenMeteoWeatherRaw[] = Array.isArray(wJsonRaw)
      ? wJsonRaw
      : [wJsonRaw];

    // Align "Now" to current UTC floor-hour
    const nowHourMs = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    const rawTimes = wArr[0].hourly.time;
    const rawEpochs = rawTimes.map((t) => Date.parse(`${t}:00Z`));
    let nowIdx = rawEpochs.findIndex((ms) => ms >= nowHourMs);
    if (nowIdx < 0) nowIdx = Math.max(0, rawEpochs.length - 169);
    const endIdx = Math.min(rawEpochs.length, nowIdx + 169); // 0..168 (Now + 168h)

    const gridPoints: MarineGridPoint[] = GRID_ANCHORS.map((anchor, idx) => {
      const m = mArr[idx] ?? mArr[0];
      const w = wArr[idx] ?? wArr[0];
      const dailyMap = new Map<string, { sunrise: string; sunset: string }>();
      w.daily.time.forEach((dStr, di) => {
        dailyMap.set(dStr, {
          sunrise: `${w.daily.sunrise[di]}:00Z`,
          sunset: `${w.daily.sunset[di]}:00Z`,
        });
      });

      const precipArr = w.hourly.precipitation;
      const hours: MarineWeatherHour[] = [];

      for (let i = nowIdx; i < endIdx; i++) {
        // Compute trailing 48h cumulative precipitation
        let rain48 = 0;
        for (let k = Math.max(0, i - 47); k <= i; k++) {
          rain48 += num(precipArr[k], 0);
        }
        const dateKey = w.hourly.time[i].slice(0, 10);
        const sun = dailyMap.get(dateKey);

        hours.push({
          timeIso: `${w.hourly.time[i]}:00Z`,
          epochMs: rawEpochs[i],
          sstC: num(m.hourly.sea_surface_temperature[i], 11.0),
          waveHeightM: num(m.hourly.wave_height[i], 0.8),
          waveDirDeg: num(m.hourly.wave_direction[i], 255),
          wavePeriodS: num(m.hourly.wave_period[i], 7.0),
          swellHeightM: num(m.hourly.swell_wave_height[i], 0.6),
          swellDirDeg: num(m.hourly.swell_wave_direction[i], 255),
          currentSpeedMs: num(m.hourly.ocean_current_velocity[i], 0.4),
          currentDirDeg: num(m.hourly.ocean_current_direction[i], 25),
          seaLevelMslM: num(m.hourly.sea_level_height_msl[i], 0),
          windSpeedKmh: num(w.hourly.wind_speed_10m[i], 16),
          windDirDeg: num(w.hourly.wind_direction_10m[i], 240),
          windGustsKmh: num(w.hourly.wind_gusts_10m[i], 24),
          pressureHpa: num(w.hourly.surface_pressure[i], 1014),
          precipitationMm: num(precipArr[i], 0),
          cloudCoverPct: num(w.hourly.cloud_cover[i], 55),
          rain48hMm: Math.round(rain48 * 10) / 10,
          sunriseIso: sun?.sunrise ?? `${dateKey}T08:00:00Z`,
          sunsetIso: sun?.sunset ?? `${dateKey}T16:00:00Z`,
        });
      }

      return {
        id: anchor.id,
        name: anchor.name,
        lat: anchor.lat,
        lng: anchor.lng,
        hours,
      };
    });

    return {
      source: 'live',
      fetchedAtMs: Date.now(),
      gridPoints,
      startEpochMs: gridPoints[0]?.hours[0]?.epochMs ?? nowHourMs,
      hotspotWeather: buildHotspotWeatherCache(gridPoints),
    };
  } catch (err) {
    const fallback = generateFallbackCorridorData(
      err instanceof Error ? err.message : 'Network unavailable'
    );
    return fallback;
  }
}

function generateFallbackCorridorData(errorNote: string): LiveCorridorData {
  const nowHourMs = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const month = new Date(nowHourMs).getUTCMonth(); // 0-11
  // Seasonal Cardigan Bay baseline SST curve
  const seasonalSst = [7.8, 7.2, 7.6, 8.8, 11.2, 13.8, 15.8, 16.5, 15.4, 13.2, 11.2, 9.6][month];

  const gridPoints: MarineGridPoint[] = GRID_ANCHORS.map((anchor, gIdx) => {
    const hours: MarineWeatherHour[] = [];
    for (let h = 0; h < 169; h++) {
      const epochMs = nowHourMs + h * 3_600_000;
      const iso = new Date(epochMs).toISOString();
      const dateStr = iso.slice(0, 10);
      const waveBase = 0.65 + 0.35 * Math.sin(h / 18 + gIdx * 0.25);
      hours.push({
        timeIso: iso,
        epochMs,
        sstC: Math.round((seasonalSst - gIdx * 0.12) * 10) / 10,
        waveHeightM: Math.round(waveBase * 100) / 100,
        waveDirDeg: 245,
        wavePeriodS: 7.5,
        swellHeightM: Math.round((waveBase * 0.85) * 100) / 100,
        swellDirDeg: 250,
        currentSpeedMs: 0.35,
        currentDirDeg: 20,
        seaLevelMslM: 0,
        windSpeedKmh: Math.round(14 + 8 * Math.sin(h / 14)),
        windDirDeg: 235,
        windGustsKmh: Math.round(21 + 10 * Math.sin(h / 14)),
        pressureHpa: 1016,
        precipitationMm: 0,
        cloudCoverPct: 55,
        rain48hMm: 4.5,
        sunriseIso: `${dateStr}T07:55:00Z`,
        sunsetIso: `${dateStr}T16:15:00Z`,
      });
    }
    return {
      id: anchor.id,
      name: anchor.name,
      lat: anchor.lat,
      lng: anchor.lng,
      hours,
    };
  });

  return {
    source: 'fallback',
    fetchedAtMs: Date.now(),
    gridPoints,
    startEpochMs: nowHourMs,
    hotspotWeather: buildHotspotWeatherCache(gridPoints),
    errorNote,
  };
}

export interface BathymetryResult {
  /** Depth below Chart Datum (LAT) in metres; negative means drying height above LAT */
  chartDatumDepthM: number;
  source: 'EMODnet Live' | 'Local EMODnet Grid';
}

/**
 * Queries instantaneous local EMODnet-derived bathymetric grid (zero latency).
 */
export function getLocalChartDatumDepth(lat: number, lng: number): BathymetryResult {
  const elev = sampleLocalBathymetryElevation(lat, lng);
  return {
    chartDatumDepthM: Math.round(-elev * 10) / 10,
    source: 'Local EMODnet Grid',
  };
}

/**
 * Queries live EMODnet Bathymetry WMS GetFeatureInfo (`emodnet:mean`) for a clicked coordinate,
 * falling back seamlessly to our local 111x78 EMODnet bathymetric grid if unavailable or slow.
 */
export async function queryEmodnetDepth(
  lat: number,
  lng: number
): Promise<BathymetryResult> {
  const local = getLocalChartDatumDepth(lat, lng);
  const d = 0.004;
  const url =
    `${EMODNET_WMS_URL}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo` +
    `&LAYERS=emodnet:mean&QUERY_LAYERS=emodnet:mean&INFO_FORMAT=application/json&SRS=EPSG:4326` +
    `&BBOX=${lng - d},${lat - d},${lng + d},${lat + d}&WIDTH=101&HEIGHT=101&X=50&Y=50`;

  try {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(url, { signal: controller.signal });
    globalThis.clearTimeout(timer);
    if (!resp.ok) return local;
    const json = await resp.json();
    const depthProp = json?.features?.[0]?.properties?.Depth;
    if (typeof depthProp === 'number' && Number.isFinite(depthProp)) {
      return {
        // EMODnet returns negative elevation for underwater depths; convert to positive depth below LAT
        chartDatumDepthM: Math.round(-depthProp * 10) / 10,
        source: 'EMODnet Live',
      };
    }
    return local;
  } catch {
    return local;
  }
}
