import type { TideClass, TideExtremum, TidePhase, TidalState } from '../types/marine';

interface HarmonicConstituent {
  name: string;
  // Doodson multipliers: [tau, s, h, p, shiftDeg]
  doodson: [number, number, number, number, number];
  amplitudeM: number;
  phaseLagDeg: number;
}

/**
 * Calibrated harmonic constituents for Aberystwyth (Standard Port, UKHO LAT datum).
 * Z0 = 2.75 m above Chart Datum (MHWS 5.0 m, MHWN 3.5 m, MLWN 1.8 m, MLWS 0.7 m).
 * Produces Spring ranges ~4.3-4.8 m and Neap ranges ~1.8-2.2 m.
 */
const ABERYSTWYTH_Z0_M = 2.75;

const ABERYSTWYTH_CONSTITUENTS: HarmonicConstituent[] = [
  { name: 'M2', doodson: [2, 0, 0, 0, 0], amplitudeM: 1.48, phaseLagDeg: 234.0 },
  { name: 'S2', doodson: [2, 2, -2, 0, 0], amplitudeM: 0.64, phaseLagDeg: 270.0 },
  { name: 'N2', doodson: [2, -1, 0, 1, 0], amplitudeM: 0.29, phaseLagDeg: 212.0 },
  { name: 'K2', doodson: [2, 2, 0, 0, 0], amplitudeM: 0.17, phaseLagDeg: 270.0 },
  { name: 'K1', doodson: [1, 1, 0, 0, 90], amplitudeM: 0.10, phaseLagDeg: 162.0 },
  { name: 'O1', doodson: [1, -1, 0, 0, -90], amplitudeM: 0.11, phaseLagDeg: 30.0 },
  { name: 'M4', doodson: [4, 0, 0, 0, 0], amplitudeM: 0.11, phaseLagDeg: 105.0 },
  { name: 'MS4', doodson: [4, 2, -2, 0, 0], amplitudeM: 0.06, phaseLagDeg: 130.0 },
];

const J2000_UTC_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const DEG2RAD = Math.PI / 180;

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function astronomicalArguments(epochMs: number) {
  const daysSinceJ2000 = (epochMs - J2000_UTC_MS) / 86_400_000;
  const T = daysSinceJ2000 / 36525.0;

  const s = normalizeDeg(218.3164477 + 481267.88123421 * T);
  const h = normalizeDeg(280.46646 + 36000.76983 * T);
  const p = normalizeDeg(83.3532465 + 4069.0137287 * T);

  const d = new Date(epochMs);
  const utcHours =
    d.getUTCHours() +
    d.getUTCMinutes() / 60 +
    d.getUTCSeconds() / 3600 +
    d.getUTCMilliseconds() / 3_600_000;
  const tau = normalizeDeg(utcHours * 15.0 + h - s);

  return { tau, s, h, p };
}

/**
 * Port time and height offsets relative to Aberystwyth Standard Port:
 * - New Quay (52.2165°N): -12 min, +0.15 m
 * - Aberaeron (52.2435°N): -6 min, +0.08 m
 * - Aberystwyth (52.4165°N): 0 min, +0.00 m
 */
export function getPortOffsets(lat: number): {
  portName: string;
  timeOffsetMin: number;
  heightOffsetM: number;
} {
  const nqLat = 52.2165;
  const aberaeronLat = 52.2435;
  const aberLat = 52.4165;

  if (lat <= nqLat) {
    return { portName: 'New Quay', timeOffsetMin: -12, heightOffsetM: 0.15 };
  }
  if (lat >= aberLat) {
    return { portName: 'Aberystwyth (Std)', timeOffsetMin: 0, heightOffsetM: 0 };
  }
  if (lat <= aberaeronLat) {
    const f = (lat - nqLat) / (aberaeronLat - nqLat);
    const timeOffsetMin = Math.round((-12 + f * 6) * 10) / 10;
    const heightOffsetM = Math.round((0.15 - f * 0.07) * 100) / 100;
    const portName = f < 0.45 ? 'New Quay' : 'Aberaeron';
    return { portName, timeOffsetMin, heightOffsetM };
  }
  const f = (lat - aberaeronLat) / (aberLat - aberaeronLat);
  const timeOffsetMin = Math.round((-6 + f * 6) * 10) / 10;
  const heightOffsetM = Math.round((0.08 - f * 0.08) * 100) / 100;
  const portName = f < 0.35 ? 'Aberaeron' : f < 0.7 ? 'Llanrhystud' : 'Aberystwyth (Std)';
  return { portName, timeOffsetMin, heightOffsetM };
}

/**
 * Predicts tide height (metres above Chart Datum / LAT) at `epochMs` for latitude `lat`.
 * Note: negative timeOffsetMin (-12 min at New Quay) means the same tidal phase occurs
 * 12 minutes earlier, so we evaluate Aberystwyth at (epochMs - timeOffsetMs).
 */
export function predictTideHeightCD(epochMs: number, lat = 52.4165): number {
  const { timeOffsetMin, heightOffsetM } = getPortOffsets(lat);
  const evalMs = epochMs - timeOffsetMin * 60_000;
  const { tau, s, h, p } = astronomicalArguments(evalMs);

  let z = ABERYSTWYTH_Z0_M + heightOffsetM;
  for (const c of ABERYSTWYTH_CONSTITUENTS) {
    const [dTau, dS, dH, dP, shift] = c.doodson;
    const V = dTau * tau + dS * s + dH * h + dP * p + shift;
    z += c.amplitudeM * Math.cos((V - c.phaseLagDeg) * DEG2RAD);
  }
  return Math.round(z * 1000) / 1000;
}

/**
 * Finds High Water and Low Water extrema around `centerEpochMs` (+/- windowHours).
 * Scans in 5-minute steps then refines to 1-minute accuracy.
 */
export function findTideExtrema(
  centerEpochMs: number,
  lat = 52.4165,
  windowHours = 28
): TideExtremum[] {
  const stepMs = 5 * 60_000;
  const startMs = centerEpochMs - windowHours * 3_600_000;
  const endMs = centerEpochMs + windowHours * 3_600_000;

  const extrema: TideExtremum[] = [];
  let prev = predictTideHeightCD(startMs - stepMs, lat);
  let curr = predictTideHeightCD(startMs, lat);

  for (let t = startMs + stepMs; t <= endMs; t += stepMs) {
    const next = predictTideHeightCD(t, lat);
    const candTime = t - stepMs;
    if (curr > prev && curr >= next) {
      // Refine HW to 1-minute resolution
      let bestT = candTime;
      let bestH = curr;
      for (let m = -4; m <= 4; m++) {
        const mt = candTime + m * 60_000;
        const mh = predictTideHeightCD(mt, lat);
        if (mh > bestH) {
          bestH = mh;
          bestT = mt;
        }
      }
      extrema.push({ type: 'HW', epochMs: bestT, heightCD: bestH });
    } else if (curr < prev && curr <= next) {
      // Refine LW to 1-minute resolution
      let bestT = candTime;
      let bestH = curr;
      for (let m = -4; m <= 4; m++) {
        const mt = candTime + m * 60_000;
        const mh = predictTideHeightCD(mt, lat);
        if (mh < bestH) {
          bestH = mh;
          bestT = mt;
        }
      }
      extrema.push({ type: 'LW', epochMs: bestT, heightCD: bestH });
    }
    prev = curr;
    curr = next;
  }

  return extrema;
}

export function computeTidalState(epochMs: number, lat = 52.4165): TidalState {
  const offsets = getPortOffsets(lat);
  const heightCD = predictTideHeightCD(epochMs, lat);
  const hMinus = predictTideHeightCD(epochMs - 10 * 60_000, lat);
  const hPlus = predictTideHeightCD(epochMs + 10 * 60_000, lat);
  const rateMPerHr = Math.round(((hPlus - hMinus) / (20 / 60)) * 100) / 100;

  const extrema = findTideExtrema(epochMs, lat, 20);
  const lows = extrema.filter((e) => e.type === 'LW');
  const highs = extrema.filter((e) => e.type === 'HW');

  const nearestLow = lows.reduce((best, cur) =>
    Math.abs(cur.epochMs - epochMs) < Math.abs(best.epochMs - epochMs) ? cur : best
  );
  const nearestHigh = highs.reduce((best, cur) =>
    Math.abs(cur.epochMs - epochMs) < Math.abs(best.epochMs - epochMs) ? cur : best
  );

  // Signed minutes relative to nearest Low/High (negative = before LW/HW, positive = after)
  const minutesFromNearestLow = Math.round((epochMs - nearestLow.epochMs) / 60_000);
  const minutesFromNearestHigh = Math.round((epochMs - nearestHigh.epochMs) / 60_000);

  let phase: TidePhase;
  let phaseLabel: string;
  if (Math.abs(minutesFromNearestLow) <= 30) {
    phase = 'low_slack';
    phaseLabel = 'Low Water Slack';
  } else if (Math.abs(minutesFromNearestHigh) <= 30) {
    phase = 'high_slack';
    phaseLabel = 'High Water Slack';
  } else if (rateMPerHr >= 0) {
    phase = 'flood';
    phaseLabel = 'Flooding Tide';
  } else {
    phase = 'ebb';
    phaseLabel = 'Ebbing Tide';
  }

  // Daily range around current cycle (use nearby HW and LW within +/- 15 hours)
  const localHighs = highs.filter((h) => Math.abs(h.epochMs - epochMs) <= 15 * 3_600_000);
  const localLows = lows.filter((l) => Math.abs(l.epochMs - epochMs) <= 15 * 3_600_000);
  const maxHW =
    localHighs.length > 0
      ? Math.max(...localHighs.map((h) => h.heightCD))
      : nearestHigh.heightCD;
  const minLW =
    localLows.length > 0
      ? Math.min(...localLows.map((l) => l.heightCD))
      : nearestLow.heightCD;
  const dailyRangeM = Math.round((maxHW - minLW) * 100) / 100;

  // Map Cardigan Bay range (Neap ~1.8-2.2m, Mean ~3.2m, Spring ~4.3-4.8m) to coefficient ~30..110
  const springNeapCoeff = Math.max(
    20,
    Math.min(115, Math.round(((dailyRangeM - 1.45) / (4.7 - 1.45)) * 75 + 25))
  );

  let tideClass: TideClass;
  if (dailyRangeM >= 3.8) {
    tideClass = 'Spring';
  } else if (dailyRangeM <= 2.55) {
    tideClass = 'Neap';
  } else {
    tideClass = 'Mean';
  }

  return {
    portName: offsets.portName,
    timeOffsetMin: offsets.timeOffsetMin,
    heightOffsetM: offsets.heightOffsetM,
    heightCD: Math.round(heightCD * 100) / 100,
    rateMPerHr,
    phase,
    phaseLabel,
    minutesFromNearestLow,
    minutesFromNearestHigh,
    dailyRangeM,
    springNeapCoeff,
    tideClass,
    nearestLow,
    nearestHigh,
  };
}
