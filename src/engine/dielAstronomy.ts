import { getMoonIllumination, getPosition, getTimes } from 'suncalc';
import type { DielPhase, DielState } from '../types/marine';

const RAD2DEG = 180 / Math.PI;

function getMoonPhaseName(phase: number): string {
  if (phase < 0.0625 || phase >= 0.9375) return 'New Moon';
  if (phase < 0.1875) return 'Waxing Crescent';
  if (phase < 0.3125) return 'First Quarter';
  if (phase < 0.4375) return 'Waxing Gibbous';
  if (phase < 0.5625) return 'Full Moon';
  if (phase < 0.6875) return 'Waning Gibbous';
  if (phase < 0.8125) return 'Last Quarter';
  return 'Waning Crescent';
}

export function computeDielState(
  epochMs: number,
  lat = 52.32,
  lng = -4.23
): DielState {
  const date = new Date(epochMs);
  const pos = getPosition(date, lat, lng);
  const solarAltitudeDeg = Math.round(pos.altitude * RAD2DEG * 10) / 10;

  const times = getTimes(date, lat, lng);
  const moon = getMoonIllumination(date);

  let phase: DielPhase;
  let phaseLabel: string;
  if (solarAltitudeDeg <= -18) {
    phase = 'night';
    phaseLabel = 'True Night';
  } else if (solarAltitudeDeg <= -12) {
    phase = 'astronomical_twilight';
    phaseLabel = 'Astro Twilight (Dark)';
  } else if (solarAltitudeDeg <= -6) {
    phase = 'nautical_twilight';
    phaseLabel = 'Post-Dusk / Pre-Dawn';
  } else if (solarAltitudeDeg <= 0) {
    phase = 'civil_twilight';
    phaseLabel = 'Civil Twilight';
  } else {
    phase = 'day';
    phaseLabel = solarAltitudeDeg > 20 ? 'Bright Daylight' : 'Low Sun';
  }

  return {
    solarAltitudeDeg,
    phase,
    phaseLabel,
    isDarkOrTwilight: solarAltitudeDeg <= -4,
    moonIllumination: Math.round(moon.fraction * 1000) / 1000,
    moonPhaseFraction: Math.round(moon.phase * 1000) / 1000,
    moonPhaseName: getMoonPhaseName(moon.phase),
    sunriseMs: times.sunrise?.getTime() ?? epochMs,
    sunsetMs: times.sunset?.getTime() ?? epochMs,
    civilDuskMs: times.dusk?.getTime() ?? epochMs,
    civilDawnMs: times.dawn?.getTime() ?? epochMs,
  };
}
