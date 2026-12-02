const UK_TZ = 'Europe/London';

export function formatUkTime(epochMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: UK_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

export function formatUkDateTime(epochMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: UK_TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(new Date(epochMs));
}

export function formatUkDayShort(epochMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: UK_TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(epochMs));
}

export function formatCompassCard(deg: number): string {
  const dirs = [
    'N',
    'NNE',
    'NE',
    'ENE',
    'E',
    'ESE',
    'SE',
    'SSE',
    'S',
    'SSW',
    'SW',
    'WSW',
    'W',
    'WNW',
    'NW',
    'NNW',
  ];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

export function getScoreColor(score: number): string {
  if (score >= 78) return '#10b981'; // Emerald (Prime)
  if (score >= 60) return '#22d3ee'; // Cyan (Good)
  if (score >= 40) return '#f59e0b'; // Amber (Fair)
  return '#f87171'; // Coral/Red (Poor / Blown Out)
}

export function getScoreTextClass(score: number): string {
  if (score >= 78) return 'text-emerald-400';
  if (score >= 60) return 'text-cyan-400';
  if (score >= 40) return 'text-amber-400';
  return 'text-rose-400';
}

export function getScoreBadgeClasses(score: number): string {
  if (score >= 78)
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  if (score >= 60)
    return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
  if (score >= 40)
    return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
}
