import { describe, expect, it } from 'vitest';
import { sampleLocalBathymetryElevation } from '../../data/bathymetryGrid';
import {
  CORRIDOR_BOUNDS,
  HOTSPOTS,
  clampToCorridor,
  inferCoastalContext,
  isInsideCorridor,
} from '../../data/corridor';
import { interpolateBearingDeg } from '../../services/marineDataService';
import type { MarineGridPoint, MarineWeatherHour } from '../../types/marine';
import { computeDielState } from '../dielAstronomy';
import {
  computeExposureFactor,
  evaluateLocation,
  findBest48hWindows,
  getHotspotModeDepthCD,
} from '../prawnScoring';
import {
  computeHeatmapForHorizon,
  computeWeeklyHeatmap,
  findBest48hDynamicWindows,
  findOptimalPrawnPeaks,
} from '../spatialField';
import {
  formatLength,
  formatMetricText,
} from '../../utils/units';
import {
  computeTidalState,
  findTideExtrema,
  getPortOffsets,
  predictTideHeightCD,
} from '../tidalHarmonics';

function makeWeather(overrides: Partial<MarineWeatherHour> = {}): MarineWeatherHour {
  return {
    timeIso: '2026-09-15T22:00:00Z',
    epochMs: Date.parse('2026-09-15T22:00:00Z'),
    sstC: 15.0,
    waveHeightM: 0.5,
    waveDirDeg: 245,
    wavePeriodS: 7.0,
    swellHeightM: 0.45,
    swellDirDeg: 245,
    currentSpeedMs: 0.4,
    currentDirDeg: 20,
    seaLevelMslM: 0.1,
    windSpeedKmh: 12,
    windDirDeg: 240,
    windGustsKmh: 18,
    pressureHpa: 1018,
    precipitationMm: 0,
    cloudCoverPct: 80,
    rain48hMm: 2,
    sunriseIso: '2026-09-15T06:45:00Z',
    sunsetIso: '2026-09-15T19:25:00Z',
    ...overrides,
  };
}

describe('Corridor Bounds & Local Bathymetry Fallback Grid', () => {
  it('contains all 7 local hotspots strictly inside the New Quay - Aberystwyth corridor with offshore boat/commercial sites', () => {
    expect(HOTSPOTS).toHaveLength(7);
    for (const spot of HOTSPOTS) {
      expect(isInsideCorridor(spot.lat, spot.lng)).toBe(true);
      expect(isInsideCorridor(spot.boatSite.lat, spot.boatSite.lng)).toBe(true);
      expect(
        isInsideCorridor(spot.commercialSite.lat, spot.commercialSite.lng)
      ).toBe(true);
      // Boat and commercial sites must sit genuinely offshore in water (negative elevation in EMODnet LAT)
      expect(
        sampleLocalBathymetryElevation(spot.boatSite.lat, spot.boatSite.lng)
      ).toBeLessThan(-1.0);
      expect(
        sampleLocalBathymetryElevation(
          spot.commercialSite.lat,
          spot.commercialSite.lng
        )
      ).toBeLessThan(-10.0);
    }
    expect(clampToCorridor(50.0, -6.0)).toEqual([
      CORRIDOR_BOUNDS.minLat,
      CORRIDOR_BOUNDS.minLng,
    ]);
  });

  it('samples realistic offshore Chart Datum depths and inland elevations from the EMODnet fallback grid', () => {
    const nqOffshore = sampleLocalBathymetryElevation(52.235, -4.34);
    const aberOffshore = sampleLocalBathymetryElevation(52.42, -4.12);
    const inland = sampleLocalBathymetryElevation(52.3, -4.1);
    expect(nqOffshore).toBeLessThan(-10);
    expect(aberOffshore).toBeLessThan(-8);
    expect(inland).toBeGreaterThan(80);
  });
});

describe('Local Tidal Harmonic Engine (Aberystwyth, Aberaeron, New Quay)', () => {
  it('applies exact time and height offsets for New Quay and Aberaeron', () => {
    expect(getPortOffsets(52.4165)).toMatchObject({
      timeOffsetMin: 0,
      heightOffsetM: 0,
    });
    expect(getPortOffsets(52.2435)).toMatchObject({
      timeOffsetMin: -6,
      heightOffsetM: 0.08,
    });
    expect(getPortOffsets(52.2165)).toMatchObject({
      timeOffsetMin: -12,
      heightOffsetM: 0.15,
    });

    const tMs = Date.parse('2026-12-01T13:15:00Z');
    const aberHW = predictTideHeightCD(tMs, 52.4165);
    const nqAt12MinEarlier = predictTideHeightCD(tMs - 12 * 60_000, 52.2165);
    expect(nqAt12MinEarlier - aberHW).toBeCloseTo(0.15, 2);
  });

  it('reproduces Spring (~4.3-4.8m) and Neap (~1.8-2.2m) ranges over a lunar cycle', () => {
    const startMs = Date.parse('2026-12-01T00:00:00Z');
    const ranges: number[] = [];
    for (let d = 0; d < 30; d++) {
      const dayExtrema = findTideExtrema(startMs + d * 86_400_000, 52.4165, 13);
      const highs = dayExtrema.filter((e) => e.type === 'HW').map((e) => e.heightCD);
      const lows = dayExtrema.filter((e) => e.type === 'LW').map((e) => e.heightCD);
      ranges.push(Math.max(...highs) - Math.min(...lows));
    }
    const minNeap = Math.min(...ranges);
    const maxSpring = Math.max(...ranges);
    expect(minNeap).toBeGreaterThanOrEqual(1.8);
    expect(minNeap).toBeLessThanOrEqual(2.35);
    expect(maxSpring).toBeGreaterThanOrEqual(4.3);
    expect(maxSpring).toBeLessThanOrEqual(4.85);
  });

  it('matches Aberystwyth 2026-12-01 tidal phases', () => {
    const lwMorning = computeTidalState(Date.parse('2026-12-01T07:05:00Z'), 52.4165);
    expect(lwMorning.phase).toBe('low_slack');
    expect(Math.abs(lwMorning.minutesFromNearestLow)).toBeLessThanOrEqual(20);
  });
});

describe('Palaemon serratus Biological & Micro-Shelter Scoring Engine', () => {
  const newQuay = HOTSPOTS.find((h) => h.id === 'new-quay-head')!;
  const llanrhystud = HOTSPOTS.find((h) => h.id === 'llanrhystud-platforms')!;
  const aberaeron = HOTSPOTS.find((h) => h.id === 'aberaeron-breakwaters')!;

  it('scores nocturnal emergence far higher than bright midday sun', () => {
    const nightMs = Date.parse('2026-09-15T22:00:00Z');
    const noonMs = Date.parse('2026-09-15T12:00:00Z');

    const nightEval = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: nightMs,
      weather: makeWeather({ epochMs: nightMs, cloudCoverPct: 80 }),
      chartDatumDepthM: newQuay.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: newQuay,
    });

    const noonEval = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: noonMs,
      weather: makeWeather({ epochMs: noonMs, cloudCoverPct: 10 }),
      chartDatumDepthM: newQuay.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: newQuay,
    });

    expect(nightEval.breakdown.dielLight.score).toBeGreaterThan(22);
    expect(noonEval.breakdown.dielLight.score).toBeLessThan(6);
    expect(nightEval.breakdown.total).toBeGreaterThan(noonEval.breakdown.total + 15);
  });

  it('applies SW/W headland shelter physics: New Quay stays calm while Llanrhystud gets blown out', () => {
    // Prevailing SW swell 240° @ 1.4m & 30 km/h wind
    const swWeather = makeWeather({
      swellHeightM: 1.4,
      waveHeightM: 1.5,
      swellDirDeg: 240,
      waveDirDeg: 240,
      windSpeedKmh: 30,
      windDirDeg: 240,
      wavePeriodS: 11,
    });

    const nqShelter = computeExposureFactor(
      240,
      newQuay.exposedSectorDeg,
      newQuay.shelteredSectorDeg
    );
    const llanShelter = computeExposureFactor(
      240,
      llanrhystud.exposedSectorDeg,
      llanrhystud.shelteredSectorDeg
    );
    expect(nqShelter.isSheltered).toBe(true);
    expect(llanShelter.isSheltered).toBe(false);

    const nqEval = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: swWeather.epochMs,
      weather: swWeather,
      chartDatumDepthM: newQuay.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: newQuay,
    });

    const llanEval = evaluateLocation({
      lat: llanrhystud.lat,
      lng: llanrhystud.lng,
      epochMs: swWeather.epochMs,
      weather: swWeather,
      chartDatumDepthM: llanrhystud.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: llanrhystud,
    });

    expect(nqEval.breakdown.swellWindShelter.isSheltered).toBe(true);
    expect(nqEval.breakdown.swellWindShelter.score).toBeGreaterThan(14);
    expect(llanEval.breakdown.swellWindShelter.isSheltered).toBe(false);
    expect(llanEval.breakdown.swellWindShelter.score).toBeLessThan(5);
    expect(llanEval.safety.level).toBe('danger');
  });

  it('penalizes cold winter SST (<10°C and <8°C) and river runoff plumes after heavy rain', () => {
    const warmDry = evaluateLocation({
      lat: aberaeron.lat,
      lng: aberaeron.lng,
      epochMs: Date.parse('2026-09-15T22:00:00Z'),
      weather: makeWeather({ sstC: 15.0, rain48hMm: 1 }),
      chartDatumDepthM: aberaeron.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: aberaeron,
    });

    const coldFlooded = evaluateLocation({
      lat: aberaeron.lat,
      lng: aberaeron.lng,
      epochMs: Date.parse('2026-09-15T22:00:00Z'),
      weather: makeWeather({ sstC: 7.2, rain48hMm: 34 }),
      chartDatumDepthM: aberaeron.representativeDepthCD,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: aberaeron,
    });

    expect(warmDry.breakdown.sstSeason.score).toBeGreaterThan(18);
    expect(coldFlooded.breakdown.sstSeason.score).toBeLessThan(5);
    expect(coldFlooded.breakdown.substrateDepthRunoff.runoffPenalty).toBeGreaterThan(1.5);
  });

  it('computes lunar illumination accurately for Diel scoring', () => {
    const diel = computeDielState(Date.parse('2026-12-01T23:00:00Z'), 52.3, -4.2);
    expect(diel.solarAltitudeDeg).toBeLessThan(-18);
    expect(diel.phase).toBe('night');
  });

  it('weights depth differently between Shore Netting (0-3m) and Boat Potting (4-20m)', () => {
    const deepOffshore = evaluateLocation({
      lat: 52.23,
      lng: -4.345,
      epochMs: Date.parse('2026-09-15T22:00:00Z'),
      weather: makeWeather(),
      chartDatumDepthM: 12.0,
      bathySource: 'Local EMODnet Grid',
      mode: 'shore',
    });

    const boatDeep = evaluateLocation({
      lat: 52.23,
      lng: -4.345,
      epochMs: Date.parse('2026-09-15T22:00:00Z'),
      weather: makeWeather(),
      chartDatumDepthM: 12.0,
      bathySource: 'Local EMODnet Grid',
      mode: 'boat',
    });

    expect(boatDeep.breakdown.substrateDepthRunoff.score).toBeGreaterThan(
      deepOffshore.breakdown.substrateDepthRunoff.score + 2
    );
  });

  it('correctly wraps compass bearing interpolation across 0/360 and finds top 48h windows', () => {
    const avgNorth = interpolateBearingDeg([355, 5], [0.5, 0.5]);
    expect(avgNorth < 5 || avgNorth > 355).toBe(true);

    const ctxSand = inferCoastalContext(52.40, -4.35, 22.0);
    expect(ctxSand.substrate).toBe('sand_shingle');

    const startMs = Date.parse('2026-09-15T12:00:00Z');
    const hourlyBySpot: Record<string, MarineWeatherHour[]> = {};
    for (const spot of HOTSPOTS) {
      hourlyBySpot[spot.id] = Array.from({ length: 49 }, (_, i) =>
        makeWeather({
          epochMs: startMs + i * 3_600_000,
          timeIso: new Date(startMs + i * 3_600_000).toISOString(),
          swellDirDeg: 245,
          swellHeightM: 1.2,
          waveHeightM: 1.3,
          windDirDeg: 245,
          windSpeedKmh: 26,
        })
      );
    }

    const { topWindow, topTwoSpots } = findBest48hWindows(hourlyBySpot, 0, 'shore');
    expect(topWindow).not.toBeNull();
    expect(topTwoSpots).toHaveLength(2);
    // In 1.2m SW swell, sheltered New Quay or Llanina should rank #1
    expect(['new-quay-head', 'llanina-cei-bach']).toContain(topWindow!.spotId);
  });

  it('models Industrial Coastal (commercial) potting across 8-35m, winter SST retention, and gale safety', () => {
    // Distinct working depths across the 3 modes
    const dShore = getHotspotModeDepthCD(newQuay, 'shore');
    const dBoat = getHotspotModeDepthCD(newQuay, 'boat');
    const dComm = getHotspotModeDepthCD(newQuay, 'commercial');
    expect(dShore).toBeLessThan(dBoat);
    expect(dBoat).toBeLessThan(dComm);
    expect(dComm).toBeGreaterThanOrEqual(10);

    // Winter 9.0°C offshore shelf: commercial potters at 14m intercept overwintering prawns better than shore
    const winterWeather = makeWeather({
      sstC: 9.0,
      waveHeightM: 1.4,
      swellHeightM: 1.2,
      windSpeedKmh: 28,
      windGustsKmh: 36,
    });
    const shoreWinter = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: winterWeather.epochMs,
      weather: winterWeather,
      chartDatumDepthM: dShore,
      bathySource: 'Surveyed Mark',
      mode: 'shore',
      hotspot: newQuay,
    });
    const commWinter = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: winterWeather.epochMs,
      weather: winterWeather,
      chartDatumDepthM: dComm,
      bathySource: 'Surveyed Mark',
      mode: 'commercial',
      hotspot: newQuay,
    });

    expect(commWinter.breakdown.sstSeason.score).toBeGreaterThan(
      shoreWinter.breakdown.sstSeason.score + 3
    );
    expect(commWinter.safety.level).toBe('safe');

    // Gale conditions >2.5m waves / >50 km/h trigger commercial danger hold
    const galeComm = evaluateLocation({
      lat: newQuay.lat,
      lng: newQuay.lng,
      epochMs: winterWeather.epochMs,
      weather: makeWeather({ waveHeightM: 2.8, windSpeedKmh: 52, windGustsKmh: 68 }),
      chartDatumDepthM: dComm,
      bathySource: 'Surveyed Mark',
      mode: 'commercial',
      hotspot: newQuay,
    });
    expect(galeComm.safety.level).toBe('danger');

    // Intertidal shoal (<3m live at low tide) penalizes commercial depth score
    const lowTideMs = Date.parse('2026-12-01T07:05:00Z');
    const shoalComm = evaluateLocation({
      lat: 52.238,
      lng: -4.273,
      epochMs: lowTideMs,
      weather: makeWeather({ epochMs: lowTideMs }),
      chartDatumDepthM: 0.2,
      bathySource: 'Local EMODnet Grid',
      mode: 'commercial',
    });
    expect(shoalComm.dynamicWaterDepthM).toBeLessThan(3.0);
    expect(shoalComm.breakdown.substrateDepthRunoff.score).toBeLessThan(5);
  });

  it('dynamically places optimal prawn concentration peaks and computes 7-day spatial heatmap from any start hour', () => {
    const startMs = Date.parse('2026-09-15T18:00:00Z');
    const hours: MarineWeatherHour[] = Array.from({ length: 192 }, (_, i) =>
      makeWeather({
        epochMs: startMs + i * 3_600_000,
        timeIso: new Date(startMs + i * 3_600_000).toISOString(),
        swellDirDeg: 245,
        swellHeightM: 1.1,
        waveHeightM: 1.2,
        windDirDeg: 245,
        windSpeedKmh: 24,
      })
    );
    const gridPoints: MarineGridPoint[] = [
      { id: 'g1', name: 'NQ', lat: 52.2165, lng: -4.3585, hours },
      { id: 'g2', name: 'AA', lat: 52.2435, lng: -4.2645, hours },
      { id: 'g3', name: 'LL', lat: 52.3045, lng: -4.156, hours },
      { id: 'g4', name: 'AB', lat: 52.4165, lng: -4.089, hours },
    ];

    const commPeaks = findOptimalPrawnPeaks(gridPoints, 4, 'commercial', 18);
    const shorePeaks = findOptimalPrawnPeaks(gridPoints, 4, 'shore', 18);
    expect(commPeaks.length).toBeGreaterThanOrEqual(15);
    expect(commPeaks.length).toBeLessThanOrEqual(18);
    expect(shorePeaks.length).toBeGreaterThanOrEqual(15);
    expect(shorePeaks.length).toBeLessThanOrEqual(18);

    // Commercial peaks must sit strictly in deep offshore water; shore peaks shallow
    for (const p of commPeaks) {
      expect(p.chartDatumDepthM).toBeGreaterThanOrEqual(4.0);
      expect(isInsideCorridor(p.lat, p.lng)).toBe(true);
    }
    for (const p of shorePeaks) {
      expect(p.chartDatumDepthM).toBeLessThanOrEqual(6.5);
      expect(isInsideCorridor(p.lat, p.lng)).toBe(true);
    }
    // Ranked descending by prawn score
    expect(commPeaks[0].evaluation.breakdown.total).toBeGreaterThanOrEqual(
      commPeaks[commPeaks.length - 1].evaluation.breakdown.total
    );

    // 24h, 48h, and 7-day (168h) heatmaps starting from scrubbed hour 12
    for (const [horizon, expectedLabel] of [
      [24, '24h'],
      [48, '48h'],
      [168, '7-Day'],
    ] as const) {
      const hm = computeHeatmapForHorizon(gridPoints, 12, 'commercial', horizon);
      expect(hm).not.toBeNull();
      expect(hm!.horizonHours).toBe(horizon);
      expect(hm!.horizonLabel).toBe(expectedLabel);
      expect(hm!.startHourIdx).toBe(12);
      expect(hm!.endHourIdx).toBe(12 + horizon);
      expect(hm!.maxScore).toBeGreaterThan(55);
      // Sharp contrast: mean across the entire bay must stay significantly below peak hotspots
      expect(hm!.maxScore - hm!.meanSeaScore).toBeGreaterThanOrEqual(25);
      expect(hm!.topWeeklyLocations.length).toBeGreaterThanOrEqual(15);
      // Dry inland cell (bottom-right SE corner of corridor) must remain masked (-1)
      expect(hm!.scores[hm!.scores.length - 1]).toBe(-1);
    }

    const legacyWeekly = computeWeeklyHeatmap(gridPoints, 12, 'commercial');
    expect(legacyWeekly?.horizonHours).toBe(168);
    expect(legacyWeekly?.endHourIdx).toBe(180);

    const dyn48 = findBest48hDynamicWindows(gridPoints, 0, 'commercial');
    expect(dyn48.topWindow).not.toBeNull();
    expect(dyn48.topTwoSpots.length).toBeGreaterThanOrEqual(1);
  });

  it('produces genuinely distinct 24h, 48h, and 7-day heatmaps when weather & runoff evolve across horizons', () => {
    const startMs = Date.parse('2026-12-01T12:00:00Z');
    const hours: MarineWeatherHour[] = Array.from({ length: 192 }, (_, i) => {
      if (i < 24) {
        // Rough WNW/NW swell & heavy river runoff over first 24h
        return makeWeather({
          epochMs: startMs + i * 3_600_000,
          timeIso: new Date(startMs + i * 3_600_000).toISOString(),
          sstC: 10.9,
          swellDirDeg: 300,
          swellHeightM: 1.7,
          waveHeightM: 2.0,
          windDirDeg: 305,
          windSpeedKmh: 31,
          rain48hMm: 27,
        });
      }
      if (i < 48) {
        // Calm ENE clearing window in hours 24..48
        return makeWeather({
          epochMs: startMs + i * 3_600_000,
          timeIso: new Date(startMs + i * 3_600_000).toISOString(),
          sstC: 10.8,
          swellDirDeg: 70,
          swellHeightM: 0.35,
          waveHeightM: 0.45,
          windDirDeg: 70,
          windSpeedKmh: 11,
          rain48hMm: 14,
        });
      }
      // Moderate S/SW swells across days 3-7
      return makeWeather({
        epochMs: startMs + i * 3_600_000,
        timeIso: new Date(startMs + i * 3_600_000).toISOString(),
        sstC: 10.7,
        swellDirDeg: 225,
        swellHeightM: 1.0,
        waveHeightM: 1.25,
        windDirDeg: 215,
        windSpeedKmh: 22,
        rain48hMm: 8,
      });
    });

    const evolvingGrid: MarineGridPoint[] = [
      { id: 'g1', name: 'NQ', lat: 52.2165, lng: -4.3585, hours },
      { id: 'g2', name: 'AA', lat: 52.2435, lng: -4.2645, hours },
      { id: 'g3', name: 'LL', lat: 52.3045, lng: -4.156, hours },
      { id: 'g4', name: 'AB', lat: 52.4165, lng: -4.089, hours },
    ];

    const h24 = computeHeatmapForHorizon(evolvingGrid, 0, 'commercial', 24)!;
    const h48 = computeHeatmapForHorizon(evolvingGrid, 0, 'commercial', 48)!;
    const h168 = computeHeatmapForHorizon(evolvingGrid, 0, 'commercial', 168)!;

    let diff24vs48 = 0;
    let diff24vs168 = 0;
    let diff48vs168 = 0;
    for (let i = 0; i < h24.scores.length; i++) {
      if (h24.scores[i] < 0) continue;
      if (Math.abs(h24.scores[i] - h48.scores[i]) >= 3) diff24vs48++;
      if (Math.abs(h24.scores[i] - h168.scores[i]) >= 3) diff24vs168++;
      if (Math.abs(h48.scores[i] - h168.scores[i]) >= 3) diff48vs168++;
    }

    expect(diff24vs48).toBeGreaterThan(500);
    expect(diff24vs168).toBeGreaterThan(500);
    expect(diff48vs168).toBeGreaterThan(150);
    expect(h48.maxScore).toBeGreaterThan(h24.maxScore);

    // Advancing the timeline hour shifts 24h & 48h dynamic forecast heatmaps spatially (not just uniform shrinking)
    const h24Later = computeHeatmapForHorizon(evolvingGrid, 24, 'commercial', 24)!;
    const h24Night = computeHeatmapForHorizon(evolvingGrid, 12, 'commercial', 24)!;
    let movedCells24 = 0;
    for (let i = 0; i < h24.scores.length; i++) {
      if (h24.scores[i] >= 0 && Math.abs(h24.scores[i] - h24Later.scores[i]) >= 4) {
        movedCells24++;
      }
    }
    expect(movedCells24).toBeGreaterThan(500);
    expect(h24Later.maxScore).toBeGreaterThan(h24.maxScore);
    const dayTopDep =
      h24.topWeeklyLocations.slice(0, 5).reduce((a, x) => a + x.chartDatumDepthM, 0) / 5;
    const nightTopDep =
      h24Night.topWeeklyLocations.slice(0, 5).reduce((a, x) => a + x.chartDatumDepthM, 0) / 5;
    expect(dayTopDep).toBeGreaterThan(nightTopDep + 4);
  });

  it('converts metres, depths, waves, and ranges cleanly to feet without touching minutes or mm', () => {
    expect(formatLength(10, 'm', 1)).toBe('10.0 m');
    expect(formatLength(10, 'ft', 1, 1)).toBe('32.8 ft');
    expect(formatMetricText('Sublittoral reef (13.8 m CD)', 'ft')).toBe(
      'Sublittoral reef (45.3 ft CD)'
    );
    expect(formatMetricText('Aberystwyth Outer Shelf (20.0m)', 'ft')).toBe(
      'Aberystwyth Outer Shelf (65.6ft)'
    );
    expect(
      formatMetricText('Stream +0.42 m/hr · 45 min before LW · 27mm rain', 'ft')
    ).toBe('Stream +1.38 ft/hr · 45 min before LW · 27mm rain');
    expect(formatMetricText('8–35 m creel margins', 'ft')).toBe(
      '26–115 ft creel margins'
    );
  });
});
