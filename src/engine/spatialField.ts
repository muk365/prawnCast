import { sampleLocalBathymetryElevation } from '../data/bathymetryGrid';
import {
  CORRIDOR_BOUNDS,
  HOTSPOTS,
  describeCorridorLocation,
  getHotspotOperationalSite,
  haversineKm,
  inferCoastalContext,
  nearestRiverMouth,
} from '../data/corridor';
import { interpolateWeatherAt } from '../services/marineDataService';
import type {
  DynamicPeakPoint,
  FieldMode,
  HeatmapHorizonHours,
  LocationEvaluation,
  MarineGridPoint,
  RecommendedWindow,
  SubstrateType,
  WeeklyHeatmapData,
} from '../types/marine';
import { computeDielState } from './dielAstronomy';
import {
  computeExposureFactor,
  evaluateLocation,
} from './prawnScoring';
import { computeTidalState } from './tidalHarmonics';

interface CandidateCell {
  lat: number;
  lng: number;
  chartDatumDepthM: number;
  label: string;
  substrate: SubstrateType;
  substrateLabel: string;
  exposedSectorDeg: [number, number];
  shelteredSectorDeg: [number, number];
  nearestRiver: ReturnType<typeof nearestRiverMouth>['river'];
  riverDistanceKm: number;
  isCoastalMark: boolean;
}

const HEATMAP_COLS = 75;
const HEATMAP_ROWS = 53;

let cachedCandidates: CandidateCell[] | null = null;
let cachedHeatmapGrid: (CandidateCell | null)[] | null = null;

function buildCandidateCell(
  lat: number,
  lng: number,
  overrideDepthCD?: number,
  overrideLabel?: string
): CandidateCell {
  const depthCD =
    overrideDepthCD ??
    Math.round(-sampleLocalBathymetryElevation(lat, lng) * 10) / 10;
  const ctx = inferCoastalContext(lat, lng, depthCD);
  return {
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lng * 10000) / 10000,
    chartDatumDepthM: depthCD,
    label: overrideLabel ?? describeCorridorLocation(lat, lng, depthCD),
    substrate: ctx.substrate,
    substrateLabel: ctx.substrateLabel,
    exposedSectorDeg: ctx.exposedSectorDeg,
    shelteredSectorDeg: ctx.shelteredSectorDeg,
    nearestRiver: ctx.nearestRiver,
    riverDistanceKm: ctx.riverDistanceKm,
    isCoastalMark: Boolean(overrideLabel),
  };
}

/**
 * Returns the cached grid of marine & coastal candidate coordinates across the
 * New Quay - Aberystwyth corridor (all water cells + dense coastal reef/pier fringe).
 */
export function getSpatialCandidateGrid(): CandidateCell[] {
  if (cachedCandidates) return cachedCandidates;

  const cells: CandidateCell[] = [];
  const { minLat, maxLat, minLng, maxLng } = CORRIDOR_BOUNDS;

  // 1. Uniform ~450m corridor marine raster (75 x 53), skipping dry inland terrain
  for (let r = 0; r < HEATMAP_ROWS; r++) {
    const lat = maxLat - ((r + 0.5) / HEATMAP_ROWS) * (maxLat - minLat);
    for (let c = 0; c < HEATMAP_COLS; c++) {
      const lng = minLng + ((c + 0.5) / HEATMAP_COLS) * (maxLng - minLng);
      const elev = sampleLocalBathymetryElevation(lat, lng);
      const depthCD = Math.round(-elev * 10) / 10;
      if (depthCD >= -1.8) {
        cells.push(buildCandidateCell(lat, lng, depthCD));
      }
    }
  }

  // 2. Add dense coastal & sublittoral reef/channel points along the Ceredigion coast
  for (const spot of HOTSPOTS) {
    const shoreSite = getHotspotOperationalSite(spot, 'shore');
    const boatSite = getHotspotOperationalSite(spot, 'boat');
    const commSite = getHotspotOperationalSite(spot, 'commercial');

    cells.push(
      buildCandidateCell(
        shoreSite.lat,
        shoreSite.lng,
        shoreSite.depthCD,
        shoreSite.label
      )
    );
    cells.push(
      buildCandidateCell(
        boatSite.lat,
        boatSite.lng,
        boatSite.depthCD,
        boatSite.label
      )
    );
    cells.push(
      buildCandidateCell(
        commSite.lat,
        commSite.lng,
        commSite.depthCD,
        commSite.label
      )
    );

    // Sample vertices & midpoints of shore habitat polygons for narrow ledges
    for (let i = 0; i < spot.habitatPolygon.length; i++) {
      const [pLat, pLng] = spot.habitatPolygon[i];
      cells.push(
        buildCandidateCell(
          pLat,
          pLng,
          spot.representativeDepthCD,
          `${spot.name.split('&')[0].trim()} Ledge`
        )
      );
    }
  }

  cachedCandidates = cells;
  return cells;
}

function getHeatmapCells(): (CandidateCell | null)[] {
  if (cachedHeatmapGrid) return cachedHeatmapGrid;
  const { minLat, maxLat, minLng, maxLng } = CORRIDOR_BOUNDS;
  const arr: (CandidateCell | null)[] = new Array(HEATMAP_COLS * HEATMAP_ROWS).fill(null);

  for (let r = 0; r < HEATMAP_ROWS; r++) {
    const lat = maxLat - ((r + 0.5) / HEATMAP_ROWS) * (maxLat - minLat);
    for (let c = 0; c < HEATMAP_COLS; c++) {
      const lng = minLng + ((c + 0.5) / HEATMAP_COLS) * (maxLng - minLng);
      const elev = sampleLocalBathymetryElevation(lat, lng);
      const depthCD = Math.round(-elev * 10) / 10;
      // Only marine & intertidal cells (skip inland hills above +2.5 m CD)
      if (depthCD >= -2.5) {
        arr[r * HEATMAP_COLS + c] = buildCandidateCell(lat, lng, depthCD);
      }
    }
  }
  cachedHeatmapGrid = arr;
  return arr;
}

/**
 * Fast scalar score evaluator for spatial grid scans & 7-day heatmaps.
 * Mirrors prawnScoring.ts physics while avoiding object allocations across 100k+ cells.
 */
function fastCellScore(
  cell: CandidateCell,
  mode: FieldMode,
  sstC: number,
  waveHeightM: number,
  swellHeightM: number,
  swellDirDeg: number,
  wavePeriodS: number,
  windSpeedKmh: number,
  windDirDeg: number,
  cloudCoverPct: number,
  rain48hMm: number,
  solarAltDeg: number,
  moonIllum: number,
  tideHeightCD: number,
  tideRateMPerHr: number,
  dailyRangeM: number,
  minsFromLW: number,
  minsFromHigh: number,
  currentSpeedMs = 0.25
): number {
  const dynDepth = cell.chartDatumDepthM + tideHeightCD;
  const isExposed = dynDepth <= 0;

  // Quick depth gate for performance & realism
  if (cell.chartDatumDepthM < -5.3 && !cell.isCoastalMark) return 0;

  // 1. Diel & Light (25)
  const cloudFrac = Math.max(0, Math.min(1, cloudCoverPct / 100));
  let dielScore: number;
  if (solarAltDeg <= -6) {
    const moonGlare = moonIllum * (1 - 0.85 * cloudFrac);
    const maxPen = mode === 'shore' ? 4.5 : mode === 'boat' ? 2.0 : 1.0;
    dielScore = 25.0 - moonGlare * maxPen;
  } else if (solarAltDeg <= 0) {
    dielScore = 14 + ((0 - solarAltDeg) / 6) * 10.5;
  } else if (solarAltDeg <= 12) {
    const floor = mode === 'commercial' ? 8.5 : 4.0;
    dielScore = floor + (1 - solarAltDeg / 12) * 9 + cloudFrac * 2.5;
  } else {
    dielScore =
      (mode === 'commercial' ? 6.5 : mode === 'boat' ? 3.0 : 1.5) +
      cloudFrac * 2.5;
  }
  dielScore = Math.max(0, Math.min(25, dielScore));

  // 2. Tidal Phase & Range (25)
  let tideScore: number;
  if (mode === 'commercial') {
    const stream = Math.abs(tideRateMPerHr);
    const sScore =
      stream <= 0.35
        ? 16.0
        : stream <= 0.75
          ? 16.0 - ((stream - 0.35) / 0.4) * 4.5
          : Math.max(7.0, 11.5 - (stream - 0.75) * 6.0);
    const rScore =
      dailyRangeM <= 3.3
        ? 9.0
        : Math.max(5.0, 9.0 - (dailyRangeM - 3.3) * 2.5);
    tideScore = Math.max(0, Math.min(25, sScore + rScore));
  } else {
    let tScore: number;
    if (minsFromLW >= -90 && minsFromLW <= 60) {
      tScore = 16.0 - (Math.abs(minsFromLW) / 90) * 2.5;
    } else if (minsFromLW > 60 && minsFromLW <= 180) {
      const f = 1 - (minsFromLW - 60) / 120;
      tScore = mode === 'shore' ? 4.5 + f * 8.5 : 8.5 + f * 5.0;
    } else if (minsFromLW < -90 && minsFromLW >= -190) {
      const f = 1 - (-90 - minsFromLW) / 100;
      tScore = mode === 'shore' ? 5.0 + f * 8.0 : 8.5 + f * 4.5;
    } else {
      tScore =
        mode === 'shore' ? 3.0 : Math.abs(minsFromHigh) <= 45 ? 10.5 : 7.0;
    }
    const rNorm = Math.max(0, Math.min(1, (dailyRangeM - 1.8) / 2.8));
    const rScore =
      mode === 'shore' ? 2.0 + rNorm * 7.0 : 4.5 + rNorm * 4.5;
    tideScore = Math.max(0, Math.min(25, tScore + rScore));
  }

  // 3. SST & Seasonality (20)
  const wDepth = Math.max(0, dynDepth);
  let sstScore: number;
  if (sstC >= 12.0 && sstC <= 17.5) {
    sstScore = 18.2 + Math.max(0, 1 - Math.abs(sstC - 14.8) / 5.0) * 1.8;
  } else if (sstC > 17.5) {
    sstScore = 18.0 - (sstC - 17.5) * 1.5;
  } else if (sstC >= 10.0) {
    sstScore =
      13.0 +
      ((sstC - 10.0) / 2.0) * 5.0 +
      (mode === 'commercial' && wDepth >= 9 ? 1.5 : 0);
  } else if (sstC >= 8.0) {
    const deepBonus =
      mode === 'commercial' && wDepth >= 10
        ? 5.0
        : mode === 'boat' && wDepth >= 8
          ? 2.5
          : 0;
    sstScore = 5.5 + ((sstC - 8.0) / 2.0) * 7.5 + deepBonus;
  } else {
    const f = Math.max(0, Math.min(1, (sstC - 5.0) / 3.0));
    const deepBonus =
      mode === 'commercial' && wDepth >= 12
        ? 4.2
        : mode === 'boat' && wDepth >= 12
          ? 2.0
          : 0;
    sstScore = 1.0 + f * 4.0 + deepBonus;
  }
  sstScore = Math.max(0, Math.min(20, sstScore));

  // 4. Swell, Wind & Headland Shelter (20)
  const swellCheck = computeExposureFactor(
    swellDirDeg,
    cell.exposedSectorDeg,
    cell.shelteredSectorDeg
  );
  const windCheck = computeExposureFactor(
    windDirDeg,
    cell.exposedSectorDeg,
    cell.shelteredSectorDeg
  );
  const pFactor = wavePeriodS >= 10 ? 1 + (wavePeriodS - 10) * 0.06 : 1.0;
  const effSwell =
    Math.max(swellHeightM, waveHeightM * 0.85) *
    swellCheck.exposureFactor *
    pFactor;
  const effWind =
    windSpeedKmh * (0.45 + 0.55 * windCheck.exposureFactor);

  const localExposure = Math.max(
    swellCheck.exposureFactor,
    windCheck.exposureFactor
  );

  // Offshore wind fetch: light offshore E/SE winds remain glassy near shore, building chop further seaward
  const offshoreDistApproxKm = Math.max(0.2, cell.chartDatumDepthM * 0.28);
  const fetchMultiplier = windCheck.isSheltered
    ? Math.min(1.0, 0.35 + offshoreDistApproxKm * 0.14)
    : 1.0;

  let weatherScore: number;
  if (mode === 'shore') {
    const sPen =
      effSwell <= 0.35
        ? effSwell * 3
        : effSwell <= 0.85
          ? 1.05 + (effSwell - 0.35) * 14
          : 8.05 + (effSwell - 0.85) * 20;
    const wPen = effWind <= 14 ? 0 : (effWind - 14) * 0.25;
    weatherScore = 20 - sPen - wPen;
  } else if (mode === 'boat') {
    const localWave = waveHeightM * (0.35 + 0.65 * localExposure * fetchMultiplier);
    const sea = Math.max(localWave, effSwell);
    const wPen =
      sea <= 0.55
        ? sea * 2
        : sea <= 1.2
          ? 1.1 + (sea - 0.55) * 11
          : 8.25 + (sea - 1.2) * 18;
    const windPen =
      effWind * fetchMultiplier <= 14
        ? 0
        : (effWind * fetchMultiplier - 14) * 0.38;
    weatherScore = 20 - wPen - windPen;
  } else {
    const localWave = waveHeightM * (0.35 + 0.65 * localExposure * fetchMultiplier);
    const sea = Math.max(localWave, effSwell);
    const wPen =
      sea <= 0.55
        ? sea * 2.2
        : sea <= 1.3
          ? 1.21 + (sea - 0.55) * 9.5
          : 8.33 + (sea - 1.3) * 14.5;
    const windPen =
      effWind * fetchMultiplier <= 14
        ? 0
        : (effWind * fetchMultiplier - 14) * 0.38;
    weatherScore = 20 - wPen - windPen;
  }
  weatherScore = Math.max(0, Math.min(20, weatherScore));

  // 5. Substrate, Dynamic Bathymetric Depth Migration, Current Eddies & Freshwater Runoff
  const subMap: Record<SubstrateType, number> = {
    rocky_reef_kelp: 5.0,
    harbour_armour: 4.8,
    shale_platform: 4.7,
    boulder_rockpool: mode === 'commercial' ? 3.5 : 4.6,
    cobble_shale: 3.9,
    offshore_reef: mode === 'commercial' ? 4.9 : mode === 'boat' ? 4.4 : 3.4,
    sand_shingle: cell.chartDatumDepthM >= 10 ? 2.5 : 0.6,
  };
  const subPts = subMap[cell.substrate];

  // Prawns migrate offshore/deeper by bright daylight & swell, and push upslope on dusk/night flood tide
  const dayFrac = Math.max(0, Math.min(1, (solarAltDeg + 4) / 22));
  const swellShift = Math.min(9.0, effSwell * 5.0);
  const nearHighFrac = Math.max(0, 1 - Math.abs(minsFromHigh) / 140);

  let depthPts = 0;
  if (mode === 'shore') {
    const idealShore = 0.9 + swellShift * 0.35 + (1 - nearHighFrac) * 1.3;
    if (isExposed && !cell.isCoastalMark) {
      depthPts = dynDepth > -0.6 ? 4.0 : 0.4;
    } else if (dynDepth <= 0.35) {
      depthPts = cell.isCoastalMark ? 9.0 : 5.0;
    } else if (dynDepth <= 6.2) {
      depthPts = Math.max(
        0.5,
        20.0 * Math.exp(-Math.pow((dynDepth - idealShore) / 1.6, 2))
      );
    } else {
      depthPts = 0.3;
    }
  } else if (mode === 'boat') {
    const idealBoat = 4.0 + dayFrac * 10.5 + swellShift * 0.7 - nearHighFrac * 1.8;
    if (isExposed || dynDepth < 1.2) depthPts = 0.2;
    else {
      depthPts = Math.max(
        0.5,
        21.0 * Math.exp(-Math.pow((dynDepth - idealBoat) / 3.8, 2))
      );
    }
  } else {
    const idealComm =
      8.8 + dayFrac * 16.5 + swellShift * 1.1 - nearHighFrac * 2.8;
    if (isExposed || dynDepth < 4.0) depthPts = 0.2;
    else {
      depthPts = Math.max(
        0,
        24.0 * Math.exp(-Math.pow((dynDepth - idealComm) / 3.7, 2))
      );
    }
  }

  // Hydrodynamic ocean current velocity: gentle stream aids bait scent; fast headland rips (>0.45 m/s) push gear/prawns into bays
  const localCur = currentSpeedMs * (0.45 + 0.55 * localExposure);
  let curAdj = 0;
  if (localCur >= 0.10 && localCur <= 0.38) {
    curAdj = 3.5;
  } else if (localCur > 0.42) {
    curAdj = -Math.min(14.0, (localCur - 0.42) * 22.0);
  }

  let runoffPen = 0;
  if (rain48hMm > 8 && cell.riverDistanceKm <= 6.8) {
    const rSev = Math.max(0, Math.min(1, (rain48hMm - 8) / 20));
    runoffPen = rSev * Math.exp(-cell.riverDistanceKm / 2.2) * 12.0;
  }

  const subScore = Math.max(
    0,
    Math.min(28, subPts + depthPts + curAdj - runoffPen)
  );
  const habitatMult =
    cell.substrate === 'sand_shingle'
      ? cell.chartDatumDepthM >= 10
        ? 0.82
        : 0.30
      : cell.substrate === 'cobble_shale'
        ? 0.92
        : 1.0;

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(
        ((dielScore + tideScore + sstScore + weatherScore + subScore) / 118) *
          100 *
          habitatMult
      )
    )
  );
}

/**
 * Dynamically scans the entire New Quay - Aberystwyth corridor at `hourIdx` and places
 * `count` (default 18) pins at the exact locations where the highest prawn concentrations
 * are predicted for `mode`, enforcing spatial separation so pins cluster cleanly without colliding.
 */
export function findOptimalPrawnPeaks(
  gridPoints: MarineGridPoint[],
  hourIdx: number,
  mode: FieldMode,
  count = 18
): DynamicPeakPoint[] {
  if (gridPoints.length === 0) return [];
  const candidates = getSpatialCandidateGrid();

  // Precompute tide & diel across 3 representative corridor latitudes for fast scan
  const refTimeMs = gridPoints[0].hours[hourIdx]?.epochMs ?? Date.now();
  const refDiel = computeDielState(refTimeMs, 52.32, -4.23);
  const tideZones = [
    computeTidalState(refTimeMs, 52.2165), // South (New Quay)
    computeTidalState(refTimeMs, 52.275), // Mid (Aberaeron-Llanrhystud)
    computeTidalState(refTimeMs, 52.4165), // North (Aberystwyth)
  ];

  const scored: { cell: CandidateCell; score: number }[] = [];
  for (const cell of candidates) {
    // Quick bathymetry filter per mode before full evaluation
    if (mode === 'commercial' && cell.chartDatumDepthM < 6.0) continue;
    if (mode === 'boat' && cell.chartDatumDepthM < 1.2) continue;
    if (mode === 'shore' && cell.chartDatumDepthM > 6.5) continue;

    const w = interpolateWeatherAt(gridPoints, cell.lat, cell.lng, hourIdx);
    const tState =
      cell.lat < 52.24
        ? tideZones[0]
        : cell.lat < 52.35
          ? tideZones[1]
          : tideZones[2];

    const s = fastCellScore(
      cell,
      mode,
      w.sstC,
      w.waveHeightM,
      w.swellHeightM,
      w.swellDirDeg,
      w.wavePeriodS,
      w.windSpeedKmh,
      w.windDirDeg,
      w.cloudCoverPct,
      w.rain48hMm,
      refDiel.solarAltitudeDeg,
      refDiel.moonIllumination,
      tState.heightCD,
      tState.rateMPerHr,
      tState.dailyRangeM,
      tState.minutesFromNearestLow,
      tState.minutesFromNearestHigh,
      w.currentSpeedMs
    );
    scored.push({ cell, score: s });
  }

  // Sort descending by score; break ties by preferring rocky/offshore reef over plain sand, then south-north spread
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const subRank = (s: SubstrateType) =>
      s === 'sand_shingle' ? 0 : s === 'cobble_shale' ? 1 : 2;
    return subRank(b.cell.substrate) - subRank(a.cell.substrate);
  });

  // Non-Maximum Suppression to place 15-20 distinct fishing lines across prime prawn veins
  const minSepKm =
    mode === 'commercial' ? 1.25 : mode === 'boat' ? 0.95 : 0.65;

  const chosen: CandidateCell[] = [];
  for (const item of scored) {
    if (chosen.length >= count + 6) break;
    const tooClose = chosen.some(
      (c) => haversineKm(c.lat, c.lng, item.cell.lat, item.cell.lng) < minSepKm
    );
    if (!tooClose) {
      chosen.push(item.cell);
    }
  }

  // Run full precision evaluateLocation, sort strictly descending by exact score, and take top `count`
  const evaluated = chosen.map((cell) => {
    const w = interpolateWeatherAt(gridPoints, cell.lat, cell.lng, hourIdx);
    const evaluation: LocationEvaluation = evaluateLocation({
      lat: cell.lat,
      lng: cell.lng,
      epochMs: w.epochMs,
      weather: w,
      chartDatumDepthM: cell.chartDatumDepthM,
      bathySource: 'Local EMODnet Grid',
      mode,
      customLabel: cell.label,
    });
    return { cell, evaluation };
  });

  evaluated.sort(
    (a, b) => b.evaluation.breakdown.total - a.evaluation.breakdown.total
  );

  return evaluated.slice(0, count).map(({ cell, evaluation }, idx) => {
    const pinLabelDir: 'left' | 'right' =
      cell.lng < -4.28 || idx % 2 === 1 ? 'left' : 'right';

    return {
      id: `peak-${mode}-${idx + 1}`,
      rank: idx + 1,
      label: cell.label,
      lat: cell.lat,
      lng: cell.lng,
      chartDatumDepthM: cell.chartDatumDepthM,
      pinLabelDir,
      evaluation,
    };
  });
}

/**
 * Thresholded relative thermal color ramp for 7-day prawn concentration heatmap.
 * Cells below `lowThreshold` stay fully transparent so open barren water remains clean;
 * only genuine high-density prawn zones ramp from cool cyan -> emerald -> amber -> crimson-gold.
 */
function thermalRgba(
  score: number,
  lowThreshold: number,
  maxScore: number
): [number, number, number, number] {
  if (score < 0 || score <= lowThreshold) return [0, 0, 0, 0];
  const span = Math.max(4, maxScore - lowThreshold);
  const raw = Math.max(0, Math.min(1, (score - lowThreshold) / span));
  // Gentle ease-out emphasizes crisp bullseye cores while keeping perimeter clean
  const t = Math.pow(raw, 0.82);

  if (t < 0.25) {
    const u = t / 0.25;
    return [14, Math.round(165 + u * 35), Math.round(225 - u * 30), Math.round(70 + u * 95)];
  }
  if (t < 0.52) {
    const u = (t - 0.25) / 0.27;
    return [
      Math.round(14 + u * 185),
      Math.round(200 + u * 20),
      Math.round(195 - u * 155),
      Math.round(165 + u * 45),
    ];
  }
  if (t < 0.78) {
    const u = (t - 0.52) / 0.26;
    return [
      Math.round(199 + u * 56),
      Math.round(220 - u * 85),
      Math.round(40 - u * 20),
      Math.round(210 + u * 28),
    ];
  }
  const u = (t - 0.78) / 0.22;
  return [
    255,
    Math.round(135 - u * 85),
    Math.round(20 + u * 35),
    Math.round(238 + u * 14),
  ];
}

/**
 * Separable 2D Gaussian blur over active water cells (`score >= 0`), preserving `-1` land mask.
 * Removes isolated bathymetric slope speckles so the heatmap renders smooth fishing hotspot zones.
 */
function smoothSeaScores(
  scores: Float32Array,
  cols: number,
  rows: number,
  passes = 2
): Float32Array {
  let curr = new Float32Array(scores);
  let next = new Float32Array(scores.length);
  const kernel = [1, 2, 1];

  for (let pass = 0; pass < passes; pass++) {
    // Horizontal pass
    next.fill(-1);
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        if (curr[idx] < 0) continue;
        let sum = 0;
        let wSum = 0;
        for (let dc = -1; dc <= 1; dc++) {
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const nv = curr[rowOff + nc];
          if (nv >= 0) {
            const w = kernel[dc + 1];
            sum += nv * w;
            wSum += w;
          }
        }
        next[idx] = wSum > 0 ? sum / wSum : curr[idx];
      }
    }
    // Vertical pass
    curr.fill(-1);
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        if (next[idx] < 0) continue;
        let sum = 0;
        let wSum = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const nr = r + dr;
          if (nr < 0 || nr >= rows) continue;
          const nv = next[nr * cols + c];
          if (nv >= 0) {
            const w = kernel[dr + 1];
            sum += nv * w;
            wSum += w;
          }
        }
        curr[idx] = wSum > 0 ? Math.round(sum / wSum) : Math.round(next[idx]);
      }
    }
  }
  return curr;
}

function renderHeatmapCanvas(
  scores: Float32Array,
  cols: number,
  rows: number,
  lowThreshold: number,
  maxScore: number
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  const scale = 4; // 300 x 212 smooth bilinear raster
  const outW = cols * scale;
  const outH = rows * scale;
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(outW, outH);
  for (let y = 0; y < outH; y++) {
    const gy = Math.max(0, Math.min(rows - 1.001, (y + 0.5) / scale - 0.5));
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    const ty = gy - r0;

    for (let x = 0; x < outW; x++) {
      const gx = Math.max(0, Math.min(cols - 1.001, (x + 0.5) / scale - 0.5));
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const tx = gx - c0;

      const s00 = scores[r0 * cols + c0];
      const s10 = scores[r0 * cols + c1];
      const s01 = scores[r1 * cols + c0];
      const s11 = scores[r1 * cols + c1];

      // Land mask: if nearest cell is land (-1), stay transparent
      const nearestR = Math.round(gy);
      const nearestC = Math.round(gx);
      if (scores[nearestR * cols + nearestC] < 0) continue;

      let sum = 0;
      let wSum = 0;
      const pts: [number, number][] = [
        [s00, (1 - tx) * (1 - ty)],
        [s10, tx * (1 - ty)],
        [s01, (1 - tx) * ty],
        [s11, tx * ty],
      ];
      for (const [sv, w] of pts) {
        if (sv >= 0) {
          sum += sv * w;
          wSum += w;
        }
      }
      if (wSum <= 0) continue;
      const val = sum / wSum;
      const [r, g, b, a] = thermalRgba(val, lowThreshold, maxScore);
      if (a === 0) continue;
      const p = (y * outW + x) * 4;
      img.data[p] = r;
      img.data[p + 1] = g;
      img.data[p + 2] = b;
      img.data[p + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

const modeScaleCache = new Map<
  string,
  { lowThreshold: number; scaleMax: number }
>();

const hourlyFrameCache = new Map<string, Float32Array>();

interface AnchorWeightEntry {
  idx: number;
  cell: CandidateCell;
  w0: number;
  w1: number;
  w2: number;
  w3: number;
  comGate: number;
  boatGate: number;
  shoreGate: number;
}

const anchorWeightCache = new Map<string, AnchorWeightEntry[]>();

function computeModeDepthGate(
  cell: CandidateCell,
  mode: FieldMode
): number {
  if (mode === 'commercial') {
    if (cell.chartDatumDepthM < 3.5) return 0.2;
    if (cell.chartDatumDepthM < 7.5) {
      return 0.2 + ((cell.chartDatumDepthM - 3.5) / 4.0) * 0.8;
    }
    return 1.0;
  }
  if (mode === 'boat') {
    if (cell.chartDatumDepthM < 0.8) return 0.25;
    if (cell.chartDatumDepthM > 20.0) {
      return Math.max(0.4, 1.0 - (cell.chartDatumDepthM - 20.0) / 20.0);
    }
    return 1.0;
  }
  if (cell.chartDatumDepthM > 6.0) return 0.18;
  if (cell.chartDatumDepthM > 3.5) {
    return 1.0 - ((cell.chartDatumDepthM - 3.5) / 2.5) * 0.82;
  }
  return 1.0;
}

function getDatasetKey(gridPoints: MarineGridPoint[]): string {
  const totalHours = gridPoints[0]?.hours.length ?? 0;
  const hFirst = gridPoints[0]?.hours[0];
  const hMid = gridPoints[0]?.hours[Math.floor(totalHours / 2)];
  const hLast = gridPoints[0]?.hours[Math.max(0, totalHours - 1)];
  return `${gridPoints.length}:${totalHours}:${hFirst?.epochMs ?? 0}:${hFirst?.waveHeightM ?? 0}:${hMid?.windSpeedKmh ?? 0}:${hLast?.windDirDeg ?? 0}`;
}

function getAnchorWeights(
  gridPoints: MarineGridPoint[],
  datasetKey: string
): AnchorWeightEntry[] {
  const coordKey = `${datasetKey}:${gridPoints.map((g) => `${g.lat.toFixed(3)},${g.lng.toFixed(3)}`).join('|')}`;
  const existing = anchorWeightCache.get(coordKey);
  if (existing) return existing;

  const cells = getHeatmapCells();
  const list: AnchorWeightEntry[] = [];
  for (let idx = 0; idx < cells.length; idx++) {
    const cell = cells[idx];
    if (!cell) continue;
    const rawW = gridPoints.map(
      (gp) =>
        1 /
        Math.pow(
          Math.max(0.25, haversineKm(cell.lat, cell.lng, gp.lat, gp.lng)),
          2
        )
    );
    const wTotal = rawW[0] + rawW[1] + rawW[2] + rawW[3];
    list.push({
      idx,
      cell,
      w0: rawW[0] / wTotal,
      w1: rawW[1] / wTotal,
      w2: rawW[2] / wTotal,
      w3: rawW[3] / wTotal,
      comGate: computeModeDepthGate(cell, 'commercial'),
      boatGate: computeModeDepthGate(cell, 'boat'),
      shoreGate: computeModeDepthGate(cell, 'shore'),
    });
  }
  if (anchorWeightCache.size > 16) anchorWeightCache.clear();
  anchorWeightCache.set(coordKey, list);
  return list;
}

/**
 * Computes (or returns cached) depth-gated cell scores for a single hour `hIdx`
 * across all marine cells, allowing instant O(cells) sliding-window playback animation.
 */
function getHourlyHeatmapFrame(
  gridPoints: MarineGridPoint[],
  hIdx: number,
  mode: FieldMode,
  datasetKey: string,
  entries: AnchorWeightEntry[]
): Float32Array {
  const frameKey = `${datasetKey}:${mode}:${hIdx}`;
  const cached = hourlyFrameCache.get(frameKey);
  if (cached) return cached;

  const epochMs = gridPoints[0].hours[hIdx].epochMs;
  const diel = computeDielState(epochMs, 52.32, -4.23);
  const tideSouth = computeTidalState(epochMs, 52.2165);
  const tideMid = computeTidalState(epochMs, 52.285);
  const tideNorth = computeTidalState(epochMs, 52.4165);
  const h0 = gridPoints[0].hours[hIdx];
  const h1 = gridPoints[1].hours[hIdx];
  const h2 = gridPoints[2].hours[hIdx];
  const h3 = gridPoints[3].hours[hIdx];

  const frame = new Float32Array(HEATMAP_COLS * HEATMAP_ROWS);
  frame.fill(-1);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const { cell, w0, w1, w2, w3 } = e;
    const tState =
      cell.lat < 52.24
        ? tideSouth
        : cell.lat < 52.35
          ? tideMid
          : tideNorth;
    const domH =
      w0 >= w1 && w0 >= w2 && w0 >= w3
        ? h0
        : w1 >= w2 && w1 >= w3
          ? h1
          : w2 >= w3
            ? h2
            : h3;

    const raw = fastCellScore(
      cell,
      mode,
      h0.sstC * w0 + h1.sstC * w1 + h2.sstC * w2 + h3.sstC * w3,
      h0.waveHeightM * w0 +
        h1.waveHeightM * w1 +
        h2.waveHeightM * w2 +
        h3.waveHeightM * w3,
      h0.swellHeightM * w0 +
        h1.swellHeightM * w1 +
        h2.swellHeightM * w2 +
        h3.swellHeightM * w3,
      domH.swellDirDeg,
      h0.wavePeriodS * w0 +
        h1.wavePeriodS * w1 +
        h2.wavePeriodS * w2 +
        h3.wavePeriodS * w3,
      h0.windSpeedKmh * w0 +
        h1.windSpeedKmh * w1 +
        h2.windSpeedKmh * w2 +
        h3.windSpeedKmh * w3,
      domH.windDirDeg,
      h0.cloudCoverPct * w0 +
        h1.cloudCoverPct * w1 +
        h2.cloudCoverPct * w2 +
        h3.cloudCoverPct * w3,
      h0.rain48hMm * w0 +
        h1.rain48hMm * w1 +
        h2.rain48hMm * w2 +
        h3.rain48hMm * w3,
      diel.solarAltitudeDeg,
      diel.moonIllumination,
      tState.heightCD,
      tState.rateMPerHr,
      tState.dailyRangeM,
      tState.minutesFromNearestLow,
      tState.minutesFromNearestHigh,
      h0.currentSpeedMs * w0 +
        h1.currentSpeedMs * w1 +
        h2.currentSpeedMs * w2 +
        h3.currentSpeedMs * w3
    );
    const gate =
      mode === 'commercial'
        ? e.comGate
        : mode === 'boat'
          ? e.boatGate
          : e.shoreGate;
    frame[e.idx] = raw * gate;
  }

  if (hourlyFrameCache.size > 900) {
    // Keep cache bounded across mode switches and datasets
    const firstKey = hourlyFrameCache.keys().next().value;
    if (firstKey !== undefined) hourlyFrameCache.delete(firstKey);
  }
  hourlyFrameCache.set(frameKey, frame);
  return frame;
}

function getSharedModeColorBounds(
  gridPoints: MarineGridPoint[],
  mode: FieldMode,
  datasetKey: string,
  entries: AnchorWeightEntry[]
): { lowThreshold: number; scaleMax: number } {
  const key = `${mode}:${datasetKey}`;
  const cached = modeScaleCache.get(key);
  if (cached) return cached;

  const totalHours = gridPoints[0]?.hours.length ?? 0;
  const frames: Float32Array[] = [];
  for (let h = 0; h < totalHours; h += 6) {
    frames.push(getHourlyHeatmapFrame(gridPoints, h, mode, datasetKey, entries));
  }
  if (frames.length === 0) return { lowThreshold: 50, scaleMax: 85 };

  const baseScores: number[] = [];
  let maxRef = 0;
  for (let i = 0; i < entries.length; i++) {
    const cellIdx = entries[i].idx;
    let sum = 0;
    for (let f = 0; f < frames.length; f++) {
      sum += frames[f][cellIdx];
    }
    const v = Math.round(sum / frames.length);
    baseScores.push(v);
    if (v > maxRef) maxRef = v;
  }

  baseScores.sort((a, b) => a - b);
  const viable = baseScores.filter((v) => v >= 45);
  const viableP35 =
    viable.length >= 40 ? viable[Math.floor(viable.length * 0.35)] : 45;
  const p74 =
    baseScores.length > 0
      ? baseScores[Math.floor(baseScores.length * 0.74)]
      : 45;
  const p99 =
    baseScores.length > 0
      ? baseScores[Math.min(baseScores.length - 1, Math.floor(baseScores.length * 0.99))]
      : maxRef;
  const lowThreshold = Math.min(maxRef - 10, Math.max(42, p74, viableP35));
  const scaleMax = Math.max(lowThreshold + 14, Math.min(96, p99 + 6));
  const res = { lowThreshold, scaleMax };
  modeScaleCache.set(key, res);
  return res;
}

/**
 * Generates a spatial prawn concentration heatmap over `horizonHours` (24h, 48h, or 168h / 7-day)
 * starting from `startHourIdx`.
 * - `24h` & `48h` use front-weighted rolling forecast decay so stepping or pressing Play
 *   smoothly animates prawn activity across tidal phases, nightfall, runoff, and shifting winds.
 * - `7-Day` (168h) computes a fixed strategic multi-day reliability field.
 */
export function computeHeatmapForHorizon(
  gridPoints: MarineGridPoint[],
  startHourIdx: number,
  mode: FieldMode,
  horizonHours: HeatmapHorizonHours = 168
): WeeklyHeatmapData | null {
  if (gridPoints.length === 0) return null;
  const totalHours = gridPoints[0].hours.length;
  const safeStart = Math.max(0, Math.min(totalHours - 1, startHourIdx));
  const endHourIdx = Math.min(totalHours - 1, safeStart + horizonHours);
  const stepHours = horizonHours === 24 ? 1 : horizonHours === 48 ? 2 : 3;

  const datasetKey = getDatasetKey(gridPoints);
  const entries = getAnchorWeights(gridPoints, datasetKey);

  const timeIndices: number[] = [];
  for (let h = safeStart; h <= endHourIdx; h += stepHours) {
    timeIndices.push(h);
  }
  if (timeIndices.length === 0) timeIndices.push(safeStart);

  const frames = timeIndices.map((hIdx) =>
    getHourlyHeatmapFrame(gridPoints, hIdx, mode, datasetKey, entries)
  );
  const nSlices = frames.length;

  // Exponential temporal forecast weights for live-moving 24h & 48h radar
  let expWeights: number[] | null = null;
  let expWeightTotal = 0;
  if (horizonHours === 24 || horizonHours === 48) {
    const tau = horizonHours === 24 ? 1.6 : 7.2;
    expWeights = new Array(nSlices);
    for (let k = 0; k < nSlices; k++) {
      const dt = timeIndices[k] - safeStart;
      const w = Math.exp(-dt / tau);
      expWeights[k] = w;
      expWeightTotal += w;
    }
  }

  const winSlots48 =
    horizonHours === 48
      ? Math.min(nSlices, Math.max(2, Math.round(12 / stepHours)))
      : 1;

  const rawScores = new Float32Array(HEATMAP_COLS * HEATMAP_ROWS);
  rawScores.fill(-1);

  const sliceBuf = new Float32Array(nSlices);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const cellIdx = e.idx;

    let horizonVal: number;
    if (horizonHours === 24 && expWeights) {
      let wSum = 0;
      for (let k = 0; k < nSlices; k++) {
        wSum += frames[k][cellIdx] * expWeights[k];
      }
      horizonVal = Math.round(wSum / expWeightTotal);
    } else if (horizonHours === 48 && expWeights) {
      let wSum = 0;
      for (let k = 0; k < nSlices; k++) {
        const val = frames[k][cellIdx];
        sliceBuf[k] = val;
        wSum += val * expWeights[k];
      }
      const expMean48 = wSum / expWeightTotal;

      // Best continuous ~12h window inside the 48h horizon
      let bestBlockAvg = expMean48;
      if (nSlices > 2) {
        let runSum = 0;
        for (let k = 0; k < winSlots48; k++) runSum += sliceBuf[k];
        bestBlockAvg = runSum / winSlots48;
        for (let k = winSlots48; k < nSlices; k++) {
          runSum += sliceBuf[k] - sliceBuf[k - winSlots48];
          const avg = runSum / winSlots48;
          if (avg > bestBlockAvg) bestBlockAvg = avg;
        }
      }
      horizonVal = Math.round(0.68 * expMean48 + 0.32 * bestBlockAvg);
    } else {
      let allSum = 0;
      for (let k = 0; k < nSlices; k++) {
        const val = frames[k][cellIdx];
        sliceBuf[k] = val;
        allSum += val;
      }
      const allMean = allSum / nSlices;
      const sorted = Array.from(sliceBuf).sort((a, b) => b - a);
      const topN = Math.max(1, Math.ceil(nSlices * 0.25));
      let topSum = 0;
      for (let k = 0; k < topN; k++) topSum += sorted[k];
      const topQuarterAvg = topSum / topN;
      const median = sorted[Math.floor(nSlices * 0.5)];
      horizonVal = Math.round(0.55 * allMean + 0.25 * median + 0.2 * topQuarterAvg);
    }

    rawScores[cellIdx] = horizonVal;
  }

  // Keep exact cell scores sharp (`maxScore - meanSeaScore >= 25`) while using a 2-pass smoothed
  // display grid so rendered heatmap zones appear as continuous glowing bullseyes without slope speckles.
  const scores = rawScores;
  const smoothPasses = horizonHours === 168 ? 1 : mode === 'shore' ? 1 : 3;
  const renderScores = smoothSeaScores(scores, HEATMAP_COLS, HEATMAP_ROWS, smoothPasses);

  const cellTopList: { cell: CandidateCell; score: number; renderVal: number }[] = [];
  let maxScore = 0;
  let sumSea = 0;
  let countSea = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const v = scores[e.idx];
    const rv = renderScores[e.idx];
    if (v > maxScore) maxScore = v;
    sumSea += v;
    countSea++;
    cellTopList.push({ cell: e.cell, score: v, renderVal: rv });
  }

  // Extract Top 18 horizon peak fishing lines centered inside smoothed thermal cores (`renderVal`)
  cellTopList.sort((a, b) => b.renderVal - a.renderVal || b.score - a.score);
  const minSepKm = mode === 'commercial' ? 1.25 : mode === 'boat' ? 0.95 : 0.65;
  const topWeeklyLocations: WeeklyHeatmapData['topWeeklyLocations'] = [];
  for (const item of cellTopList) {
    if (topWeeklyLocations.length >= 18) break;
    if (
      topWeeklyLocations.some(
        (t) => haversineKm(t.lat, t.lng, item.cell.lat, item.cell.lng) < minSepKm
      )
    ) {
      continue;
    }
    topWeeklyLocations.push({
      rank: topWeeklyLocations.length + 1,
      label: item.cell.label,
      lat: item.cell.lat,
      lng: item.cell.lng,
      chartDatumDepthM: item.cell.chartDatumDepthM,
      weeklyScore: item.score,
    });
  }

  // Anchor moving 24h/48h heatmaps to the top ~18% smoothed thermal hotspots of THAT forecast hour
  // so best fishing areas glow clearly and migrate across the map during playback.
  const sharedBounds = getSharedModeColorBounds(
    gridPoints,
    mode,
    datasetKey,
    entries
  );
  let lowThreshold = sharedBounds.lowThreshold;
  let activeScaleMax = Math.max(lowThreshold + 10, sharedBounds.scaleMax);
  if (horizonHours !== 168 && cellTopList.length > 20) {
    const nCells = cellTopList.length;
    const pTopIdx = Math.min(
      nCells - 1,
      Math.floor(nCells * (horizonHours === 24 ? 0.17 : 0.21))
    );
    const frameCut = cellTopList[pTopIdx].renderVal;
    const frameHi = cellTopList[Math.min(nCells - 1, Math.floor(nCells * 0.008))].renderVal;
    lowThreshold = Math.max(30, frameCut);
    activeScaleMax = Math.max(lowThreshold + 3, frameHi);
  } else if (horizonHours === 168 && cellTopList.length > 20) {
    const nCells = cellTopList.length;
    const wHi = cellTopList[Math.min(nCells - 1, Math.floor(nCells * 0.015))].renderVal;
    const wCut = cellTopList[Math.min(nCells - 1, Math.floor(nCells * 0.22))].renderVal;
    lowThreshold = Math.min(wHi - 4, Math.max(sharedBounds.lowThreshold, wCut));
    activeScaleMax = Math.max(lowThreshold + 4, wHi + 1);
  }

  const horizonLabel: WeeklyHeatmapData['horizonLabel'] =
    horizonHours === 24 ? '24h' : horizonHours === 48 ? '48h' : '7-Day';

  return {
    mode,
    horizonHours,
    horizonLabel,
    startHourIdx: safeStart,
    endHourIdx,
    startEpochMs: gridPoints[0].hours[safeStart].epochMs,
    endEpochMs: gridPoints[0].hours[endHourIdx].epochMs,
    cols: HEATMAP_COLS,
    rows: HEATMAP_ROWS,
    scores,
    maxScore,
    meanSeaScore: countSea > 0 ? Math.round(sumSea / countSea) : 0,
    imageDataUrl: renderHeatmapCanvas(
      renderScores,
      HEATMAP_COLS,
      HEATMAP_ROWS,
      lowThreshold,
      activeScaleMax
    ),
    topWeeklyLocations,
  };
}

export function computeWeeklyHeatmap(
  gridPoints: MarineGridPoint[],
  startHourIdx: number,
  mode: FieldMode
): WeeklyHeatmapData | null {
  return computeHeatmapForHorizon(gridPoints, startHourIdx, mode, 168);
}

/**
 * Finds the best 2-hour window & top 2 locations over the next 48 hours from `startHourIdx`
 * across dynamically discovered high-concentration prawn grounds.
 */
export function findBest48hDynamicWindows(
  gridPoints: MarineGridPoint[],
  startHourIdx: number,
  mode: FieldMode
): {
  topWindow: RecommendedWindow | null;
  topTwoSpots: RecommendedWindow[];
} {
  if (gridPoints.length === 0) return { topWindow: null, topTwoSpots: [] };

  const totalLen = gridPoints[0].hours.length;
  const endSearch = Math.min(totalLen - 1, startHourIdx + 48);
  const candidateMap = new Map<string, DynamicPeakPoint>();

  for (let h = startHourIdx; h <= endSearch; h += 12) {
    const peaks = findOptimalPrawnPeaks(gridPoints, h, mode, 5);
    for (const p of peaks) {
      const key = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
      if (!candidateMap.has(key)) {
        candidateMap.set(key, p);
      }
    }
  }

  // Precompute hourly tide & diel states once for the 48h window
  const hourlyContext: {
    diel: ReturnType<typeof computeDielState>;
    tideS: ReturnType<typeof computeTidalState>;
    tideM: ReturnType<typeof computeTidalState>;
    tideN: ReturnType<typeof computeTidalState>;
  }[] = [];
  for (let i = startHourIdx; i <= endSearch; i++) {
    const ms = gridPoints[0].hours[i].epochMs;
    hourlyContext.push({
      diel: computeDielState(ms, 52.32, -4.23),
      tideS: computeTidalState(ms, 52.2165),
      tideM: computeTidalState(ms, 52.285),
      tideN: computeTidalState(ms, 52.4165),
    });
  }

  const bestPerLoc: RecommendedWindow[] = [];
  for (const cand of candidateMap.values()) {
    const cell = buildCandidateCell(
      cand.lat,
      cand.lng,
      cand.chartDatumDepthM,
      cand.label
    );

    const hourlyScores: number[] = [];
    for (let k = 0; k <= endSearch - startHourIdx; k++) {
      const i = startHourIdx + k;
      const w = interpolateWeatherAt(gridPoints, cand.lat, cand.lng, i);
      const ctx = hourlyContext[k];
      const tState =
        cand.lat < 52.24
          ? ctx.tideS
          : cand.lat < 52.35
            ? ctx.tideM
            : ctx.tideN;
      hourlyScores.push(
        fastCellScore(
          cell,
          mode,
          w.sstC,
          w.waveHeightM,
          w.swellHeightM,
          w.swellDirDeg,
          w.wavePeriodS,
          w.windSpeedKmh,
          w.windDirDeg,
          w.cloudCoverPct,
          w.rain48hMm,
          ctx.diel.solarAltitudeDeg,
          ctx.diel.moonIllumination,
          tState.heightCD,
          tState.rateMPerHr,
          tState.dailyRangeM,
          tState.minutesFromNearestLow,
          tState.minutesFromNearestHigh,
          w.currentSpeedMs
        )
      );
    }

    let bestK = 0;
    let bestFastAvg = -1;
    for (let k = 0; k < hourlyScores.length - 1; k++) {
      const avg = (hourlyScores[k] + hourlyScores[k + 1]) / 2;
      if (avg > bestFastAvg) {
        bestFastAvg = avg;
        bestK = k;
      }
    }

    const idxA = startHourIdx + bestK;
    const idxB = idxA + 1;
    const w1 = interpolateWeatherAt(gridPoints, cand.lat, cand.lng, idxA);
    const w2 = interpolateWeatherAt(gridPoints, cand.lat, cand.lng, idxB);
    const ev1 = evaluateLocation({
      lat: cand.lat,
      lng: cand.lng,
      epochMs: w1.epochMs,
      weather: w1,
      chartDatumDepthM: cand.chartDatumDepthM,
      bathySource: 'Local EMODnet Grid',
      mode,
      customLabel: cand.label,
    });
    const ev2 = evaluateLocation({
      lat: cand.lat,
      lng: cand.lng,
      epochMs: w2.epochMs,
      weather: w2,
      chartDatumDepthM: cand.chartDatumDepthM,
      bathySource: 'Local EMODnet Grid',
      mode,
      customLabel: cand.label,
    });
    const exactAvg = (ev1.breakdown.total + ev2.breakdown.total) / 2;
    const peakEval =
      ev1.breakdown.total >= ev2.breakdown.total ? ev1 : ev2;
    const tideNote = `${peakEval.tidal.tideClass} ${peakEval.tidal.phaseLabel}`;
    const shelterNote = peakEval.breakdown.swellWindShelter.isSheltered
      ? `Calm Lee (${peakEval.breakdown.swellWindShelter.effectiveSwellM.toFixed(1)}m eff. swell)`
      : `${peakEval.breakdown.swellWindShelter.effectiveSwellM.toFixed(1)}m swell`;

    bestPerLoc.push({
      spotId: cand.id,
      spotLabel: cand.label,
      lat: cand.lat,
      lng: cand.lng,
      chartDatumDepthM: cand.chartDatumDepthM,
      startEpochMs: ev1.weather.epochMs,
      endEpochMs: ev1.weather.epochMs + 2 * 3_600_000,
      peakEpochMs: peakEval.weather.epochMs,
      peakScore: peakEval.breakdown.total,
      avgScore: Math.round(exactAvg),
      reasonSummary: `${tideNote} + ${shelterNote} + ${peakEval.diel.phaseLabel}`,
      tideNote,
      shelterNote,
    });
  }

  bestPerLoc.sort((a, b) => b.avgScore - a.avgScore || b.peakScore - a.peakScore);
  // Deduplicate top 2 by minimum distance
  const topTwo: RecommendedWindow[] = [];
  for (const w of bestPerLoc) {
    if (topTwo.length >= 2) break;
    if (
      topTwo.every((t) => haversineKm(t.lat, t.lng, w.lat, w.lng) >= 1.2)
    ) {
      topTwo.push(w);
    }
  }

  return {
    topWindow: topTwo[0] ?? null,
    topTwoSpots: topTwo,
  };
}
