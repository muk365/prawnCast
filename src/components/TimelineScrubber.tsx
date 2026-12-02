import { useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Waves,
  X,
} from 'lucide-react';
import { computeDielState } from '../engine/dielAstronomy';
import { computeTidalState } from '../engine/tidalHarmonics';
import type {
  HeatmapHorizonHours,
  MarineWeatherHour,
  WeeklyHeatmapData,
} from '../types/marine';
import {
  formatUkDateTime,
  formatUkDayShort,
  formatUkTime,
} from '../utils/timeFormat';
import { formatLength, type LengthUnit } from '../utils/units';

interface TimelineScrubberProps {
  hours: MarineWeatherHour[];
  hourIdx: number;
  lat: number;
  lng: number;
  unit: LengthUnit;
  isPlaying: boolean;
  weeklyHeatmap: WeeklyHeatmapData | null;
  onTogglePlay: () => void;
  onChangeHourIdx: (idx: number) => void;
  onJumpNextLowTide: () => void;
  onGenerateHeatmap: (horizonHours: HeatmapHorizonHours) => void;
  onClearHeatmap: () => void;
}

interface TrackBand {
  leftPct: number;
  widthPct: number;
  kind: 'night' | 'lowtide';
}

export function TimelineScrubber({
  hours,
  hourIdx,
  lat,
  lng,
  unit,
  isPlaying,
  weeklyHeatmap,
  onTogglePlay,
  onChangeHourIdx,
  onJumpNextLowTide,
  onGenerateHeatmap,
  onClearHeatmap,
}: TimelineScrubberProps) {
  const maxIdx = Math.max(0, hours.length - 1);
  const currentHour = hours[hourIdx];

  // Precompute shaded Nighttime Windows, Low-Tide Windows, and Day boundary ticks
  const { nightBands, lowTideBands, dayTicks } = useMemo(() => {
    if (hours.length < 2) {
      return { nightBands: [], lowTideBands: [], dayTicks: [] };
    }
    const nBands: TrackBand[] = [];
    const lwBands: TrackBand[] = [];
    const dTicks: { pct: number; label: string }[] = [];

    let curNightStart: number | null = null;
    let curLwStart: number | null = null;
    let prevDayStr = '';

    for (let i = 0; i < hours.length; i++) {
      const h = hours[i];
      const diel = computeDielState(h.epochMs, lat, lng);
      const tidal = computeTidalState(h.epochMs, lat);
      const isNight = diel.solarAltitudeDeg <= -4;
      const isLowWindow =
        tidal.minutesFromNearestLow >= -90 && tidal.minutesFromNearestLow <= 60;

      if (isNight && curNightStart === null) curNightStart = i;
      if ((!isNight || i === hours.length - 1) && curNightStart !== null) {
        const end = isNight ? i : i - 1;
        nBands.push({
          leftPct: (curNightStart / maxIdx) * 100,
          widthPct: Math.max(0.6, ((end - curNightStart + 1) / maxIdx) * 100),
          kind: 'night',
        });
        curNightStart = null;
      }

      if (isLowWindow && curLwStart === null) curLwStart = i;
      if ((!isLowWindow || i === hours.length - 1) && curLwStart !== null) {
        const end = isLowWindow ? i : i - 1;
        lwBands.push({
          leftPct: (curLwStart / maxIdx) * 100,
          widthPct: Math.max(0.5, ((end - curLwStart + 1) / maxIdx) * 100),
          kind: 'lowtide',
        });
        curLwStart = null;
      }

      const dayStr = formatUkDayShort(h.epochMs);
      if (dayStr !== prevDayStr) {
        dTicks.push({
          pct: (i / maxIdx) * 100,
          label: i === 0 ? 'Today' : dayStr,
        });
        prevDayStr = dayStr;
      }
    }

    return { nightBands: nBands, lowTideBands: lwBands, dayTicks: dTicks };
  }, [hours, lat, lng, maxIdx]);

  const currentDiel = currentHour
    ? computeDielState(currentHour.epochMs, lat, lng)
    : null;
  const currentTide = currentHour
    ? computeTidalState(currentHour.epochMs, lat)
    : null;
  const cursorPct = maxIdx > 0 ? (hourIdx / maxIdx) * 100 : 0;

  return (
    <footer className="border-t border-slate-800/90 bg-[#060e1b] px-3 py-2.5 sm:px-4">
      {/* Top Info & Controls Row */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0b1628] p-0.5">
            <button
              type="button"
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause timeline' : 'Play 7-day forecast'}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-cyan-500/15 text-cyan-300 transition hover:bg-cyan-500/25"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onChangeHourIdx(Math.max(0, hourIdx - 1))}
              disabled={hourIdx <= 0}
              title="Previous hour"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeHourIdx(Math.min(maxIdx, hourIdx + 1))}
              disabled={hourIdx >= maxIdx}
              title="Next hour"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeHourIdx(0)}
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-200"
          >
            <RotateCcw className="h-3 w-3" />
            Now
          </button>

          <button
            type="button"
            onClick={onJumpNextLowTide}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Waves className="h-3 w-3" />
            Next Low Water
          </button>

          {/* 24h / 48h / 7-Day Ahead Spatial Heatmap Buttons (starting from current timeline hour) */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                {
                  horizon: 24 as HeatmapHorizonHours,
                  label: '24h Heatmap',
                  shortLabel: '24h',
                  title:
                    'Show live moving 24-hour forecast heatmap (advances automatically on Play/scrub)',
                },
                {
                  horizon: 48 as HeatmapHorizonHours,
                  label: '48h Heatmap',
                  shortLabel: '48h',
                  title:
                    'Show live moving 48-hour forecast heatmap (advances automatically on Play/scrub)',
                },
                {
                  horizon: 168 as HeatmapHorizonHours,
                  label: '7-Day Heatmap',
                  shortLabel: '7-Day',
                  title:
                    'Generate a fixed 7-day spatial prawn heatmap starting from the current timeline position',
                },
              ] as const
            ).map(({ horizon, label, shortLabel, title }) => {
              const isSelectedHorizon = weeklyHeatmap?.horizonHours === horizon;
              const isRolling = horizon !== 168;
              const isCurrentHour =
                isSelectedHorizon &&
                (isRolling || weeklyHeatmap?.startHourIdx === hourIdx);
              const needsHourRefresh =
                isSelectedHorizon &&
                !isRolling &&
                weeklyHeatmap?.startHourIdx !== hourIdx;
              return (
                <button
                  key={horizon}
                  type="button"
                  onClick={() =>
                    isCurrentHour
                      ? onClearHeatmap()
                      : onGenerateHeatmap(horizon)
                  }
                  title={
                    isCurrentHour
                      ? `Hide active ${shortLabel} heatmap`
                      : needsHourRefresh
                        ? `Update fixed ${shortLabel} heatmap to start from +${hourIdx}h`
                        : title
                  }
                  className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                    isSelectedHorizon
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.25)] hover:bg-amber-500/30'
                      : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 text-amber-400" />
                  <span>
                    {isCurrentHour
                      ? isRolling
                        ? `${shortLabel} · Live`
                        : `${shortLabel} Active`
                      : needsHourRefresh
                        ? `Update ${shortLabel} (+${hourIdx}h)`
                        : label}
                  </span>
                </button>
              );
            })}
            {weeklyHeatmap && (
              <button
                type="button"
                onClick={onClearHeatmap}
                title="Clear active heatmap"
                className="flex h-[26px] items-center rounded-lg border border-amber-400/60 bg-amber-500/15 px-1.5 text-amber-200 hover:bg-amber-500/30"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {currentHour && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0b1628] px-2.5 py-1 text-xs">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              <span className="font-semibold text-slate-100">
                {formatUkDateTime(currentHour.epochMs)}
              </span>
              <span className="font-mono text-[10px] text-cyan-400">
                +{hourIdx}h
              </span>
            </div>
          )}
        </div>

        {/* Legend & Live Tide/Diel Pill */}
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {currentDiel && (
            <span className="flex items-center gap-1 text-slate-300">
              {currentDiel.isDarkOrTwilight ? (
                <Moon className="h-3.5 w-3.5 text-indigo-300" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span>{currentDiel.phaseLabel}</span>
            </span>
          )}
          {currentTide && (
            <span className="hidden items-center gap-1.5 text-slate-300 md:flex">
              <span className="font-semibold text-cyan-300">
                {formatLength(currentTide.heightCD, unit, 2, 1)} CD
              </span>
              <span className="text-slate-500">·</span>
              <span>{currentTide.phaseLabel}</span>
              <span className="text-slate-500">·</span>
              <span>
                LW {formatUkTime(currentTide.nearestLow.epochMs)} (
                {formatLength(currentTide.nearestLow.heightCD, unit, 1, 1)})
              </span>
            </span>
          )}
          <div className="hidden items-center gap-2.5 text-[10px] text-slate-400 sm:flex">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-3 rounded-xs bg-indigo-500/45 border border-indigo-400/40" />
              Night
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-3 rounded-xs bg-emerald-400/75" />
              Low-Tide Window
            </span>
          </div>
        </div>
      </div>

      {/* Custom Track with Night Shading, Low-Tide Windows & Interactive Range Input */}
      <div className="relative pt-1 pb-4">
        <div className="relative h-6 w-full overflow-hidden rounded-md border border-slate-800 bg-[#0b1628]">
          {/* Shaded Nighttime Windows */}
          {nightBands.map((b, idx) => (
            <div
              key={`n-${idx}`}
              style={{ left: `${b.leftPct}%`, width: `${b.widthPct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 bg-indigo-500/25 border-x border-indigo-400/20"
            />
          ))}

          {/* Highlighted Low-Tide Windows (bottom band) */}
          {lowTideBands.map((b, idx) => (
            <div
              key={`lw-${idx}`}
              style={{ left: `${b.leftPct}%`, width: `${b.widthPct}%` }}
              className="pointer-events-none absolute bottom-0 h-2 bg-emerald-400/70"
            />
          ))}

          {/* Active Weekly Heatmap Span Highlight */}
          {weeklyHeatmap && maxIdx > 0 && (
            <div
              style={{
                left: `${(weeklyHeatmap.startHourIdx / maxIdx) * 100}%`,
                width: `${((weeklyHeatmap.endHourIdx - weeklyHeatmap.startHourIdx) / maxIdx) * 100}%`,
              }}
              className="pointer-events-none absolute top-0 h-1.5 bg-amber-400/80"
            />
          )}

          {/* Active Cursor Marker */}
          <div
            style={{ left: `${cursorPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-amber-400 shadow-[0_0_8px_#fbbf24]"
          />

          {/* Transparent Interactive Range Slider */}
          <input
            type="range"
            aria-label="7-day hourly marine forecast scrubber"
            min={0}
            max={maxIdx}
            step={1}
            value={hourIdx}
            onChange={(e) => onChangeHourIdx(Number(e.target.value))}
            className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        {/* Day Ticks */}
        <div className="pointer-events-none relative mt-1 h-3 text-[10px] text-slate-400">
          {dayTicks.map((dt, idx) => (
            <span
              key={idx}
              style={{ left: `${Math.min(93, dt.pct)}%` }}
              className="absolute top-0 border-l border-slate-700/80 pl-1 font-medium whitespace-nowrap"
            >
              {dt.label}
            </span>
          ))}
        </div>
      </div>
    </footer>
  );
}
