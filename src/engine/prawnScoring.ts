import {
  HOTSPOTS,
  getHotspotOperationalSite,
  inferCoastalContext,
  nearestRiverMouth,
} from '../data/corridor';
import type {
  DielState,
  FieldMode,
  Hotspot,
  LocationEvaluation,
  MarineWeatherHour,
  RecommendedWindow,
  SafetyAlert,
  ScoreBreakdown,
  SubstrateType,
  TidalState,
} from '../types/marine';
import { computeDielState } from './dielAstronomy';
import { computeTidalState } from './tidalHarmonics';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Shortest angular distance (0..180) between two compass bearings (deg).
 */
export function angularDifferenceDeg(a: number, b: number): number {
  const diff = Math.abs(((a - b + 540) % 360) - 180);
  return diff;
}

/**
 * Checks whether compass bearing `angleDeg` falls inside clockwise arc `[startDeg, endDeg]`.
 */
export function isBearingInArc(
  angleDeg: number,
  startDeg: number,
  endDeg: number
): boolean {
  const a = ((angleDeg % 360) + 360) % 360;
  const s = ((startDeg % 360) + 360) % 360;
  const e = ((endDeg % 360) + 360) % 360;
  if (s <= e) return a >= s && a <= e;
  return a >= s || a <= e;
}

/**
 * Computes exposure factor [0.18 .. 1.0] for an incoming wind/swell direction relative
 * to a coastal mark's sheltered vs exposed compass arcs.
 * 0.18 = tucked firmly in headland/pier lee; 1.0 = dead onshore exposure.
 */
export function computeExposureFactor(
  incomingDirDeg: number,
  exposedSector: [number, number],
  shelteredSector: [number, number]
): { exposureFactor: number; isSheltered: boolean } {
  if (isBearingInArc(incomingDirDeg, shelteredSector[0], shelteredSector[1])) {
    return { exposureFactor: 0.22, isSheltered: true };
  }
  if (isBearingInArc(incomingDirDeg, exposedSector[0], exposedSector[1])) {
    // Check how centered in the exposed sector it is
    const s = ((exposedSector[0] % 360) + 360) % 360;
    const e = ((exposedSector[1] % 360) + 360) % 360;
    const span = e >= s ? e - s : 360 - s + e;
    const center = (s + span / 2) % 360;
    const distFromCenter = angularDifferenceDeg(incomingDirDeg, center);
    const centrality = clamp(1 - distFromCenter / Math.max(25, span / 2), 0, 1);
    return {
      exposureFactor: round1(0.75 + 0.25 * centrality),
      isSheltered: false,
    };
  }
  // Grazing/cross-shore transitional angle
  return { exposureFactor: 0.55, isSheltered: false };
}

function scoreDielLight(
  diel: DielState,
  cloudCoverPct: number,
  mode: FieldMode
): ScoreBreakdown['dielLight'] {
  const alt = diel.solarAltitudeDeg;
  const cloudFrac = clamp(cloudCoverPct / 100, 0, 1);

  let baseScore: number;
  if (alt <= -6) {
    // Civil dusk through true night: peak emergence window
    baseScore = 25.0;
    // Lunar penalty only when moon is bright & sky is clear (attenuated in deeper water)
    const moonGlare = diel.moonIllumination * (1 - 0.85 * cloudFrac);
    const maxLunarPenalty =
      mode === 'shore' ? 4.5 : mode === 'boat' ? 2.0 : 1.0;
    baseScore -= moonGlare * maxLunarPenalty;
  } else if (alt <= 0) {
    // Civil twilight: rapid emergence ramp (-6° -> 24, 0° -> 14)
    const f = (0 - alt) / 6;
    baseScore = 14 + f * 10.5;
  } else if (alt <= 12) {
    // Low sun dawn/dusk: overcast helps slightly; commercial overnight strings still soak
    const f = 1 - alt / 12;
    const soakFloor = mode === 'commercial' ? 8.5 : 4.0;
    baseScore = soakFloor + f * 9 + cloudFrac * 2.5;
  } else {
    // Bright daytime: prawns retreat into crevices (commercial traps still retain moderate soak catch)
    baseScore =
      mode === 'commercial'
        ? 6.5 + cloudFrac * 2.5
        : mode === 'boat'
          ? 3.0 + cloudFrac * 2.5
          : 1.5 + cloudFrac * 2.5;
  }

  const score = round1(clamp(baseScore, 0, 25));
  const moonPct = Math.round(diel.moonIllumination * 100);
  const detail =
    alt <= -6
      ? `${diel.phaseLabel} · ${diel.moonPhaseName} (${moonPct}% lit, ${Math.round(cloudCoverPct)}% cloud)`
      : mode === 'commercial'
        ? `${diel.phaseLabel} (Deep soak retention in ${alt > 0 ? '+' : ''}${alt}° sun)`
        : `${diel.phaseLabel} (Sun ${alt > 0 ? '+' : ''}${alt}° · prawns shelter in crevices)`;

  return {
    score,
    max: 25,
    label: 'Diel & Light',
    detail,
  };
}

function scoreTidalPhaseRange(
  tidal: TidalState,
  mode: FieldMode
): ScoreBreakdown['tidalPhaseRange'] {
  const minsFromLW = tidal.minutesFromNearestLow; // negative = before LW (ebbing)

  if (mode === 'commercial') {
    // Commercial coastal potters favour slack/moderate streams so creel buoys don't submerge
    const streamSpeed = Math.abs(tidal.rateMPerHr);
    const streamScore =
      streamSpeed <= 0.35
        ? 16.0
        : streamSpeed <= 0.75
          ? 16.0 - ((streamSpeed - 0.35) / 0.4) * 4.5
          : Math.max(7.0, 11.5 - (streamSpeed - 0.75) * 6.0);
    // Neap & Mean tides avoid excessive pot-line drag while retaining feeding circulation
    const neapPreference =
      tidal.dailyRangeM <= 3.3
        ? 9.0
        : Math.max(5.0, 9.0 - (tidal.dailyRangeM - 3.3) * 2.5);
    const score = round1(clamp(streamScore + neapPreference, 0, 25));
    return {
      score,
      max: 25,
      label: 'Tide Stream & Hauling',
      detail: `${tidal.tideClass} (${tidal.dailyRangeM.toFixed(1)} m range, Coeff ${tidal.springNeapCoeff}) · Stream ${tidal.rateMPerHr >= 0 ? '+' : ''}${tidal.rateMPerHr.toFixed(2)} m/hr`,
    };
  }

  // Timing score (max 16 pts): peak last 90m of ebb (-90..0) through dead LW slack through +60m flood
  let timingScore: number;
  if (minsFromLW >= -90 && minsFromLW <= 60) {
    // Peak right around -15..+15 min dead low slack
    const dist = Math.abs(minsFromLW);
    timingScore = 16.0 - (dist / 90) * 2.5;
  } else if (minsFromLW > 60 && minsFromLW <= 180) {
    const f = 1 - (minsFromLW - 60) / 120;
    timingScore = mode === 'shore' ? 4.5 + f * 8.5 : 8.5 + f * 5.0;
  } else if (minsFromLW < -90 && minsFromLW >= -190) {
    const f = 1 - (-90 - minsFromLW) / 100;
    timingScore = mode === 'shore' ? 5.0 + f * 8.0 : 8.5 + f * 4.5;
  } else {
    // Near high water: shore netting loses lower-littoral access; boat potting retains moderate slack value
    const nearHigh = Math.abs(tidal.minutesFromNearestHigh) <= 45;
    timingScore = mode === 'shore' ? 3.0 : nearHigh ? 10.5 : 7.0;
  }

  // Spring vs Neap range score (max 9 pts): Spring 4.3-4.8m best; Neap 1.8-2.2m lower
  const rangeNorm = clamp((tidal.dailyRangeM - 1.8) / (4.6 - 1.8), 0, 1);
  const rangeScore =
    mode === 'shore'
      ? 2.0 + rangeNorm * 7.0 // Shore netters strongly depend on Spring lows exposing kelp fringes
      : 4.5 + rangeNorm * 4.5; // Boats/pots benefit from Spring nutrient flow, less hampered by Neap

  const score = round1(clamp(timingScore + rangeScore, 0, 25));
  const relStr =
    minsFromLW === 0
      ? 'At Low Water'
      : minsFromLW < 0
        ? `${Math.abs(minsFromLW)} min before LW`
        : `${minsFromLW} min after LW`;

  return {
    score,
    max: 25,
    label: 'Tide Phase & Spring',
    detail: `${tidal.tideClass} (${tidal.dailyRangeM.toFixed(1)} m range, Coeff ${tidal.springNeapCoeff}) · ${tidal.phaseLabel} (${relStr})`,
  };
}

function scoreSstSeason(
  sstC: number,
  mode: FieldMode,
  waterDepthM: number
): ScoreBreakdown['sstSeason'] {
  let score: number;
  let note: string;

  if (sstC >= 12.0 && sstC <= 17.5) {
    // Optimal Cardigan Bay feeding temperature (Jul-Nov)
    const centerBonus = 1 - Math.abs(sstC - 14.8) / 5.0;
    score = 18.2 + clamp(centerBonus, 0, 1) * 1.8;
    note = 'Optimal inshore feeding band (12–17°C)';
  } else if (sstC > 17.5) {
    score = 18.0 - (sstC - 17.5) * 1.5;
    note = 'Warm summer peak';
  } else if (sstC >= 10.0) {
    // Shoulder transition 10-12°C
    const f = (sstC - 10.0) / 2.0;
    const deepCommercialBoost =
      mode === 'commercial' && waterDepthM >= 9 ? 1.5 : 0;
    score = 13.0 + f * 5.0 + deepCommercialBoost;
    note =
      deepCommercialBoost > 0
        ? '10–12°C outer shelf concentration (prime creel depth)'
        : 'Cool shoulder temp — slowing inshore activity';
  } else if (sstC >= 8.0) {
    // Progressive penalty <10°C: prawns move deeper (15-40m offshore)
    const f = (sstC - 8.0) / 2.0;
    const base = 5.5 + f * 7.5;
    const deepBonus =
      mode === 'commercial' && waterDepthM >= 10
        ? 5.0
        : mode === 'boat' && waterDepthM >= 8
          ? 2.5
          : 0;
    score = base + deepBonus;
    note =
      deepBonus > 0
        ? 'Sub-10°C offshore shift (deep pots intercept overwintering stock)'
        : 'Below 10°C — winter offshore migration underway';
  } else {
    // Severe penalty <8°C
    const f = clamp((sstC - 5.0) / 3.0, 0, 1);
    const deepBonus =
      mode === 'commercial' && waterDepthM >= 12
        ? 4.2
        : mode === 'boat' && waterDepthM >= 12
          ? 2.0
          : 0;
    score = 1.0 + f * 4.0 + deepBonus;
    note =
      deepBonus > 0
        ? 'Winter (<8°C) — deep sublittoral creel grounds only'
        : 'Cold (<8°C) — minimal inshore Palaemon serratus';
  }

  return {
    score: round1(clamp(score, 0, 20)),
    max: 20,
    label: 'SST & Season',
    detail: `${sstC.toFixed(1)}°C · ${note}`,
  };
}

function scoreSwellWindShelter(
  weather: MarineWeatherHour,
  exposedSector: [number, number],
  shelteredSector: [number, number],
  mode: FieldMode
): ScoreBreakdown['swellWindShelter'] {
  // Primary wave/swell direction & wind direction
  const swellCheck = computeExposureFactor(
    weather.swellDirDeg,
    exposedSector,
    shelteredSector
  );
  const windCheck = computeExposureFactor(
    weather.windDirDeg,
    exposedSector,
    shelteredSector
  );

  // Wave period energy multiplier: long Atlantic groundswell (>10s) carries extra surge
  const periodFactor =
    weather.wavePeriodS >= 10
      ? 1 + (weather.wavePeriodS - 10) * 0.06
      : 1.0;

  const rawWave = Math.max(weather.swellHeightM, weather.waveHeightM * 0.85);
  const effectiveSwellM = round1(rawWave * swellCheck.exposureFactor * periodFactor);
  const effectiveWindKmh = Math.round(weather.windSpeedKmh * (0.45 + 0.55 * windCheck.exposureFactor));

  const localExposure = Math.max(
    swellCheck.exposureFactor,
    windCheck.exposureFactor
  );
  const localWaveM = weather.waveHeightM * (0.38 + 0.62 * localExposure);

  let score: number;
  if (mode === 'shore') {
    // Shore netters need calm clear gullies (<0.5m effective swell, low wind)
    const swellPenalty =
      effectiveSwellM <= 0.35
        ? effectiveSwellM * 3
        : effectiveSwellM <= 0.85
          ? 1.05 + (effectiveSwellM - 0.35) * 14
          : 8.05 + (effectiveSwellM - 0.85) * 20;
    const windPenalty =
      effectiveWindKmh <= 14
        ? 0
        : (effectiveWindKmh - 14) * 0.25;
    score = 20 - swellPenalty - windPenalty;
  } else if (mode === 'boat') {
    // Boat/Kayak potting respects headland lee against wind-waves & swell
    const seaState = Math.max(localWaveM, effectiveSwellM);
    const wavePenalty =
      seaState <= 0.6
        ? seaState * 2
        : seaState <= 1.2
          ? 1.2 + (seaState - 0.6) * 11
          : 7.8 + (seaState - 1.2) * 18;
    const windPenalty =
      effectiveWindKmh <= 15
        ? 0
        : (effectiveWindKmh - 15) * 0.34;
    score = 20 - wavePenalty - windPenalty;
  } else {
    // Commercial coastal potter boats (6-12m): coastal shelter strongly improves haulability
    const seaState = Math.max(localWaveM, effectiveSwellM);
    const wavePenalty =
      seaState <= 0.6
        ? seaState * 2.2
        : seaState <= 1.3
          ? 1.32 + (seaState - 0.6) * 9.5
          : 7.97 + (seaState - 1.3) * 14.5;
    const windPenalty =
      effectiveWindKmh <= 15
        ? 0
        : (effectiveWindKmh - 15) * 0.35;
    score = 20 - wavePenalty - windPenalty;
  }

  const isSheltered = swellCheck.isSheltered && windCheck.exposureFactor <= 0.55;
  const leeLabel = isSheltered
    ? 'Sheltered lee'
    : swellCheck.exposureFactor >= 0.75
      ? 'Exposed onshore'
      : 'Cross-shore';

  return {
    score: round1(clamp(score, 0, 20)),
    max: 20,
    label: 'Swell & Headland Shelter',
    detail: `${leeLabel} · Eff. swell ${effectiveSwellM.toFixed(1)} m (offshore ${weather.waveHeightM.toFixed(1)} m @ ${Math.round(weather.wavePeriodS)}s), wind ${Math.round(weather.windSpeedKmh)} km/h`,
    isSheltered,
    exposureFactor: swellCheck.exposureFactor,
    effectiveSwellM,
    effectiveWindKmh,
  };
}

function scoreSubstrateDepthRunoff(
  substrate: SubstrateType,
  dynamicWaterDepthM: number,
  isExposedIntertidal: boolean,
  isDryLandAboveHAT: boolean,
  weather: MarineWeatherHour,
  nearestRiver: ScoreBreakdown['substrateDepthRunoff']['nearestRiver'],
  riverDistanceKm: number,
  mode: FieldMode,
  isSurveyedHotspot: boolean
): ScoreBreakdown['substrateDepthRunoff'] {
  if (isDryLandAboveHAT && !isSurveyedHotspot) {
    return {
      score: 0,
      max: 10,
      label: 'Substrate, Depth & Runoff',
      detail: 'Above Highest Astronomical Tide (dry land / cliff)',
      runoffPenalty: 0,
      nearestRiver,
      riverDistanceKm,
    };
  }

  const substratePtsMap: Record<SubstrateType, number> = {
    rocky_reef_kelp: 5.0,
    harbour_armour: 4.8,
    shale_platform: 4.7,
    boulder_rockpool: mode === 'commercial' ? 3.5 : 4.6,
    cobble_shale: 3.6,
    offshore_reef: mode === 'commercial' ? 4.9 : mode === 'boat' ? 4.4 : 3.4,
    sand_shingle: 0.7,
  };
  const subPts = substratePtsMap[substrate];

  // Depth score (max 5.0 pts, before freshwater runoff penalty)
  let depthPts = 0;
  if (mode === 'shore') {
    if (isExposedIntertidal && !isSurveyedHotspot) {
      // Slightly drying reefs still hold rockpools if reef/boulder; high drying >1.2m is dry
      depthPts = dynamicWaterDepthM > -0.8 ? 3.2 : 1.0;
    } else if (dynamicWaterDepthM <= 0.4) {
      depthPts = isSurveyedHotspot ? 3.8 : 2.5;
    } else if (dynamicWaterDepthM <= 4.2) {
      depthPts = 5.0; // Sweet spot 0.4 - 4.2 m for long-handled shore nets & gullies
    } else if (dynamicWaterDepthM <= 7.0) {
      depthPts = 5.0 - ((dynamicWaterDepthM - 4.2) / 2.8) * 3.0;
    } else {
      depthPts = 0.6; // Too deep for shore netters
    }
  } else if (mode === 'boat') {
    // Boat / Kayak potting: optimal 4 - 18 m
    if (isExposedIntertidal || dynamicWaterDepthM < 1.5) {
      depthPts = 0.5;
    } else if (dynamicWaterDepthM < 4.0) {
      depthPts = 2.0 + ((dynamicWaterDepthM - 1.5) / 2.5) * 2.5;
    } else if (dynamicWaterDepthM <= 18.0) {
      depthPts = 5.0;
    } else if (dynamicWaterDepthM <= 28.0) {
      depthPts = 5.0 - ((dynamicWaterDepthM - 18.0) / 10.0) * 2.2;
    } else {
      depthPts = 1.8;
    }
  } else {
    // Industrial / Commercial coastal potter vessels: optimal 8 - 30 m sublittoral grounds
    if (isExposedIntertidal || dynamicWaterDepthM < 4.0) {
      depthPts = 0.4; // Too shallow / dangerous for commercial coastal potters
    } else if (dynamicWaterDepthM < 8.0) {
      depthPts = 1.5 + ((dynamicWaterDepthM - 4.0) / 4.0) * 3.2;
    } else if (dynamicWaterDepthM <= 30.0) {
      depthPts = 5.0;
    } else if (dynamicWaterDepthM <= 42.0) {
      depthPts = 5.0 - ((dynamicWaterDepthM - 30.0) / 12.0) * 1.8;
    } else {
      depthPts = 2.2;
    }
  }

  // Freshwater runoff plume penalty near Afon Aeron, Ystwyth, Rheidol
  let runoffPenalty = 0;
  if (weather.rain48hMm > 8 && riverDistanceKm <= 3.5) {
    const rainSeverity = clamp((weather.rain48hMm - 8) / 28, 0, 1);
    const proximityDecay = Math.exp(-riverDistanceKm / 1.3);
    runoffPenalty = round1(rainSeverity * proximityDecay * 2.8);
  }

  const totalSub = clamp(subPts + depthPts - runoffPenalty, 0, 10);
  const runoffText =
    runoffPenalty >= 0.5
      ? ` · Plume alert (-${runoffPenalty.toFixed(1)} near ${nearestRiver}, ${weather.rain48hMm.toFixed(0)}mm/48h)`
      : ` · Clean salinity (${weather.rain48hMm.toFixed(0)}mm/48h rain)`;

  return {
    score: round1(totalSub),
    max: 10,
    label: 'Substrate, Depth & Runoff',
    detail: `Depth ${dynamicWaterDepthM.toFixed(1)} m live${runoffText}`,
    runoffPenalty,
    nearestRiver,
    riverDistanceKm: round1(riverDistanceKm),
  };
}

function evaluateSafety(
  mode: FieldMode,
  hotspot: Hotspot | undefined,
  tidal: TidalState,
  weather: MarineWeatherHour,
  swellInfo: ScoreBreakdown['swellWindShelter'],
  dynamicWaterDepthM: number
): SafetyAlert {
  const maxShoreSwell = hotspot?.maxSafeShoreSwellM ?? 1.1;

  if (mode === 'shore') {
    const rapidFloodCutOff =
      tidal.rateMPerHr > 0.42 &&
      tidal.minutesFromNearestLow > 35 &&
      tidal.minutesFromNearestLow < 160 &&
      tidal.dailyRangeM >= 3.6;

    if (
      swellInfo.effectiveSwellM >= 1.2 ||
      (hotspot !== undefined && swellInfo.effectiveSwellM > maxShoreSwell) ||
      weather.windGustsKmh > 58
    ) {
      return {
        level: 'danger',
        title: 'Hazardous Reef Surge / Swell > 1.2 m',
        message: `Effective swell (${swellInfo.effectiveSwellM.toFixed(1)} m) and gusts (${Math.round(weather.windGustsKmh)} km/h) make wet shale ledges unsafe. Move to sheltered inner stone pier walls or abort.`,
      };
    }

    if (rapidFloodCutOff) {
      return {
        level: 'danger',
        title: 'Spring Flood Cut-Off Warning',
        message: `Fast rising spring tide (+${tidal.rateMPerHr.toFixed(2)} m/hr, ${tidal.dailyRangeM.toFixed(1)} m range). Outer reef benches & runnels flood rapidly behind netters — retreat to high beach access now.`,
      };
    }

    if (
      swellInfo.effectiveSwellM > 0.75 ||
      (tidal.rateMPerHr > 0.28 && tidal.minutesFromNearestLow > 25)
    ) {
      return {
        level: 'caution',
        title: 'Watch Surge & Rising Tide',
        message: `Monitor breaking sets (${swellInfo.effectiveSwellM.toFixed(1)} m effective swell) and maintain a dry retreat route across shore gullies.`,
      };
    }

    return {
      level: 'safe',
      title: 'Safe Shoreline Conditions',
      message: `Manageable swell (${swellInfo.effectiveSwellM.toFixed(1)} m) and predictable tidal stream. Wear studded rock-boots and carry a backup headtorch.`,
    };
  }

  if (mode === 'commercial') {
    if (
      weather.waveHeightM > 2.5 ||
      weather.windSpeedKmh > 48 ||
      weather.windGustsKmh > 65
    ) {
      return {
        level: 'danger',
        title: 'Commercial Fleet Gale / Bar Hold',
        message: `Heavy sea (${weather.waveHeightM.toFixed(1)} m waves, gusts ${Math.round(weather.windGustsKmh)} km/h) creates breaking bar hazards off Aberystwyth, Aberaeron & New Quay approaches.`,
      };
    }

    if (
      weather.waveHeightM > 1.7 ||
      weather.windSpeedKmh > 35 ||
      weather.currentSpeedMs > 1.1 ||
      dynamicWaterDepthM < 4.0
    ) {
      return {
        level: 'caution',
        title:
          dynamicWaterDepthM < 4.0
            ? 'Shoal Water / Reef Edge Warning'
            : 'Rough Working Deck & Tide Stream',
        message:
          dynamicWaterDepthM < 4.0
            ? `Water depth (${dynamicWaterDepthM.toFixed(1)} m live) is too shallow for commercial potters — shoot strings seaward on 8–30 m reef margins.`
            : `Moderate sea (${weather.waveHeightM.toFixed(1)} m) and tidal stream (${weather.currentSpeedMs.toFixed(1)} m/s) — add weighted dahn buoys to prevent pot-marker dipping.`,
      };
    }

    return {
      level: 'safe',
      title: 'Workable Coastal Potter Sea State',
      message: `Clean commercial hauling conditions (${weather.waveHeightM.toFixed(1)} m waves, ${Math.round(weather.windSpeedKmh)} km/h wind) along 8–35 m sublittoral prawn grounds.`,
    };
  }

  // Boat / Kayak Potting mode
  if (
    weather.waveHeightM > 1.5 ||
    weather.windSpeedKmh > 38 ||
    weather.windGustsKmh > 52
  ) {
    return {
      level: 'danger',
      title: 'Small Craft / Kayak Hold Warning',
      message: `Offshore sea state (${weather.waveHeightM.toFixed(1)} m waves, ${Math.round(weather.windSpeedKmh)} km/h wind) unsuitable for small potting boats or kayaks.`,
    };
  }

  if (
    weather.waveHeightM > 1.0 ||
    weather.windSpeedKmh > 25 ||
    dynamicWaterDepthM < 1.5
  ) {
    return {
      level: 'caution',
      title:
        dynamicWaterDepthM < 1.5
          ? 'Shallow Reef Clearance Caution'
          : 'Moderate Offshore Chop',
      message:
        dynamicWaterDepthM < 1.5
          ? `Shallow water (${dynamicWaterDepthM.toFixed(1)} m live) near submerged reefs — set pots seaward in 4–15 m.`
          : `Choppy ${weather.waveHeightM.toFixed(1)} m sea & ${Math.round(weather.windSpeedKmh)} km/h wind; secure pot lines and buoy weights.`,
    };
  }

  return {
    level: 'safe',
    title: 'Good Potting & Kayak Sea State',
    message: `Light sea (${weather.waveHeightM.toFixed(1)} m) and manageable drift (${weather.currentSpeedMs.toFixed(1)} m/s) for setting creels along 4–18 m reef edges.`,
  };
}

export function getHotspotModeDepthCD(spot: Hotspot, mode: FieldMode): number {
  return getHotspotOperationalSite(spot, mode).depthCD;
}

function ratingFromScore(
  total: number,
  effectiveSwellM: number,
  mode: FieldMode
): ScoreBreakdown['ratingLabel'] {
  if (mode === 'shore' && effectiveSwellM > 1.35) return 'Blown Out';
  if (total >= 78) return 'Prime';
  if (total >= 60) return 'Good';
  if (total >= 40) return 'Fair';
  return 'Poor';
}

export interface EvaluateLocationParams {
  lat: number;
  lng: number;
  epochMs: number;
  weather: MarineWeatherHour;
  /** Depth below Chart Datum (LAT) in metres; negative = drying height above LAT */
  chartDatumDepthM: number;
  bathySource: LocationEvaluation['bathySource'];
  mode: FieldMode;
  hotspot?: Hotspot;
  customLabel?: string;
}

export function evaluateLocation(params: EvaluateLocationParams): LocationEvaluation {
  const {
    lat,
    lng,
    epochMs,
    weather,
    chartDatumDepthM,
    bathySource,
    mode,
    hotspot,
    customLabel,
  } = params;

  const opSite = hotspot ? getHotspotOperationalSite(hotspot, mode) : null;
  const evalLat = opSite ? opSite.lat : lat;
  const evalLng = opSite ? opSite.lng : lng;

  const tidal = computeTidalState(epochMs, evalLat);
  const diel = computeDielState(epochMs, evalLat, evalLng);

  const opRiver = opSite ? nearestRiverMouth(opSite.lat, opSite.lng) : null;
  const ctx =
    hotspot && opSite && opRiver
      ? {
          matchedHotspot: hotspot,
          substrate: opSite.substrate,
          substrateLabel: opSite.substrateLabel,
          seawardAspectDeg: hotspot.seawardAspectDeg,
          exposedSectorDeg: opSite.exposedSectorDeg,
          shelteredSectorDeg: opSite.shelteredSectorDeg,
          nearestRiver: opRiver.river,
          riverDistanceKm: round1(opRiver.distanceKm),
        }
      : inferCoastalContext(evalLat, evalLng, chartDatumDepthM);

  const effectiveSpot = hotspot ?? ctx.matchedHotspot;

  // For surveyed marks, use the operational site's EMODnet-calibrated depth when chartDatumDepthM
  // is missing/drying (< -0.5 m) or matches shore cliff cells; custom map clicks keep exact clicked depth.
  const effectiveCD =
    hotspot && opSite && (bathySource === 'Surveyed Mark' || chartDatumDepthM < -0.5)
      ? opSite.depthCD
      : chartDatumDepthM;

  const dynamicWaterDepthM = round1(effectiveCD + tidal.heightCD);
  const isDryLandAboveHAT = effectiveCD < -5.3;
  const isExposedIntertidal = dynamicWaterDepthM <= 0;

  const dielLight = scoreDielLight(diel, weather.cloudCoverPct, mode);
  const tidalPhaseRange = scoreTidalPhaseRange(tidal, mode);
  const sstSeason = scoreSstSeason(
    weather.sstC,
    mode,
    Math.max(0, dynamicWaterDepthM)
  );
  const swellWindShelter = scoreSwellWindShelter(
    weather,
    ctx.exposedSectorDeg,
    ctx.shelteredSectorDeg,
    mode
  );
  const substrateDepthRunoff = scoreSubstrateDepthRunoff(
    ctx.substrate,
    dynamicWaterDepthM,
    isExposedIntertidal,
    isDryLandAboveHAT,
    weather,
    ctx.nearestRiver,
    ctx.riverDistanceKm,
    mode,
    Boolean(effectiveSpot)
  );

  let rawTotal =
    dielLight.score +
    tidalPhaseRange.score +
    sstSeason.score +
    swellWindShelter.score +
    substrateDepthRunoff.score;

  // Obligate rocky/kelp habitat gate: barren shifting sand holds very few Palaemon serratus
  const habitatMultiplier =
    ctx.substrate === 'sand_shingle'
      ? 0.35
      : ctx.substrate === 'cobble_shale'
        ? 0.78
        : 1.0;
  rawTotal *= habitatMultiplier;

  // Hard override if clicked well inland above HAT
  if (isDryLandAboveHAT && !effectiveSpot) {
    rawTotal = 0;
  }

  const total = Math.round(clamp(rawTotal, 0, 100));
  const ratingLabel = ratingFromScore(
    total,
    swellWindShelter.effectiveSwellM,
    mode
  );

  const safety = evaluateSafety(
    mode,
    effectiveSpot,
    tidal,
    weather,
    swellWindShelter,
    dynamicWaterDepthM
  );

  return {
    lat: evalLat,
    lng: evalLng,
    label:
      customLabel ??
      opSite?.label ??
      effectiveSpot?.name ??
      'Custom Coastal Coordinate',
    isHotspot: Boolean(hotspot),
    hotspot: effectiveSpot,
    chartDatumDepthM: round1(effectiveCD),
    dynamicWaterDepthM,
    isExposedIntertidal,
    isDryLandAboveHAT: isDryLandAboveHAT && !effectiveSpot,
    bathySource: hotspot && opSite ? 'Surveyed Mark' : bathySource,
    substrate: ctx.substrate,
    substrateLabel: ctx.substrateLabel,
    seawardAspectDeg: ctx.seawardAspectDeg,
    weather,
    tidal,
    diel,
    breakdown: {
      total,
      ratingLabel,
      dielLight,
      tidalPhaseRange,
      sstSeason,
      swellWindShelter,
      substrateDepthRunoff,
    },
    safety,
  };
}

/**
 * Finds the single best 2-hour window and top 2 spots over the next 48 hours
 * using interpolated hourly forecasts for each of the 7 pre-mapped marks.
 */
export function findBest48hWindows(
  hourlyWeatherByHotspot: Record<string, MarineWeatherHour[]>,
  startHourIndex: number,
  mode: FieldMode
): {
  topWindow: RecommendedWindow | null;
  topTwoSpots: RecommendedWindow[];
} {
  const bestPerSpot: RecommendedWindow[] = [];

  for (const spot of HOTSPOTS) {
    const hours = hourlyWeatherByHotspot[spot.id];
    if (!hours || hours.length < startHourIndex + 3) continue;

    const opSite = getHotspotOperationalSite(spot, mode);
    const endSearch = Math.min(hours.length - 1, startHourIndex + 48);
    let best2hAvg = -1;
    let bestIdx = startHourIndex;
    let bestEvalA: LocationEvaluation | null = null;
    let bestEvalB: LocationEvaluation | null = null;

    for (let i = startHourIndex; i < endSearch; i++) {
      const h1 = hours[i];
      const h2 = hours[i + 1];
      const ev1 = evaluateLocation({
        lat: opSite.lat,
        lng: opSite.lng,
        epochMs: h1.epochMs,
        weather: h1,
        chartDatumDepthM: opSite.depthCD,
        bathySource: 'Surveyed Mark',
        mode,
        hotspot: spot,
      });
      const ev2 = evaluateLocation({
        lat: opSite.lat,
        lng: opSite.lng,
        epochMs: h2.epochMs,
        weather: h2,
        chartDatumDepthM: opSite.depthCD,
        bathySource: 'Surveyed Mark',
        mode,
        hotspot: spot,
      });
      const avg = (ev1.breakdown.total + ev2.breakdown.total) / 2;
      if (avg > best2hAvg) {
        best2hAvg = avg;
        bestIdx = i;
        bestEvalA = ev1;
        bestEvalB = ev2;
      }
    }

    if (bestEvalA && bestEvalB) {
      const peakEval =
        bestEvalA.breakdown.total >= bestEvalB.breakdown.total
          ? bestEvalA
          : bestEvalB;
      const tideNote = `${peakEval.tidal.tideClass} ${peakEval.tidal.phaseLabel}`;
      const shelterNote = peakEval.breakdown.swellWindShelter.isSheltered
        ? `Calm Lee (${peakEval.breakdown.swellWindShelter.effectiveSwellM.toFixed(1)}m eff. swell)`
        : `${peakEval.breakdown.swellWindShelter.effectiveSwellM.toFixed(1)}m swell`;

      bestPerSpot.push({
        spotId: spot.id,
        spotLabel: opSite.label,
        lat: opSite.lat,
        lng: opSite.lng,
        chartDatumDepthM: opSite.depthCD,
        startEpochMs: hours[bestIdx].epochMs,
        endEpochMs: hours[bestIdx].epochMs + 2 * 3_600_000,
        peakEpochMs: peakEval.weather.epochMs,
        peakScore: peakEval.breakdown.total,
        avgScore: Math.round(best2hAvg),
        reasonSummary: `${tideNote} + ${shelterNote} + ${peakEval.diel.phaseLabel}`,
        tideNote,
        shelterNote,
      });
    }
  }

  bestPerSpot.sort((a, b) => b.avgScore - a.avgScore || b.peakScore - a.peakScore);
  return {
    topWindow: bestPerSpot[0] ?? null,
    topTwoSpots: bestPerSpot.slice(0, 2),
  };
}
