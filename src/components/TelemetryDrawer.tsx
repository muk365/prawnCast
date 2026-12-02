import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowUpRight,
  Compass,
  Droplets,
  Info,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCoordPair } from '../data/corridor';
import { evaluateLocation } from '../engine/prawnScoring';
import { interpolateWeatherAt } from '../services/marineDataService';
import type {
  DynamicPeakPoint,
  FieldMode,
  LocationEvaluation,
  MarineGridPoint,
  RecommendedWindow,
  WeeklyHeatmapData,
} from '../types/marine';
import {
  formatCompassCard,
  formatUkTime,
  getScoreBadgeClasses,
  getScoreColor,
  getScoreTextClass,
} from '../utils/timeFormat';
import {
  formatLength,
  formatLengthCompact,
  formatMetricText,
  metersToUnit,
  type LengthUnit,
} from '../utils/units';

interface TelemetryDrawerProps {
  mode: FieldMode;
  unit: LengthUnit;
  gridPoints: MarineGridPoint[];
  hourIdx: number;
  activeEval: LocationEvaluation | null;
  dynamicPeaks: DynamicPeakPoint[];
  selectedPeakId: string | null;
  weeklyHeatmap: WeeklyHeatmapData | null;
  topWindow: RecommendedWindow | null;
  topTwoSpots: RecommendedWindow[];
  startEpochMs: number;
  onSelectPeak: (peak: DynamicPeakPoint) => void;
  onSelectWeeklyLoc: (
    loc: WeeklyHeatmapData['topWeeklyLocations'][number]
  ) => void;
  onJumpToWindow: (win: RecommendedWindow) => void;
  onChangeHourIdx: (idx: number) => void;
}

export function TelemetryDrawer({
  mode,
  unit,
  gridPoints,
  hourIdx,
  activeEval,
  dynamicPeaks,
  selectedPeakId,
  weeklyHeatmap,
  topWindow,
  topTwoSpots,
  startEpochMs,
  onSelectPeak,
  onSelectWeeklyLoc,
  onJumpToWindow,
  onChangeHourIdx,
}: TelemetryDrawerProps) {
  const [breakdownView, setBreakdownView] = useState<'bars' | 'radar'>('bars');
  const [spotListTab, setSpotListTab] = useState<'live' | 'weekly'>('live');

  // 24-hour synchronized curve data around current hourIdx
  const { chartData, nightSpans, selectedEpochMs } = useMemo(() => {
    if (!activeEval || gridPoints.length === 0) {
      return { chartData: [], nightSpans: [], selectedEpochMs: null };
    }
    const totalHours = gridPoints[0].hours.length;
    const winStart = Math.max(0, Math.min(totalHours - 24, hourIdx - 6));
    const winEnd = Math.min(totalHours, winStart + 24);

    const rows: {
      hourIdx: number;
      timeLabel: string;
      epochMs: number;
      tideCD: number;
      score: number;
      isNight: boolean;
      phaseLabel: string;
    }[] = [];

    for (let i = winStart; i < winEnd; i++) {
      const w = interpolateWeatherAt(
        gridPoints,
        activeEval.lat,
        activeEval.lng,
        i
      );
      const ev = evaluateLocation({
        lat: activeEval.lat,
        lng: activeEval.lng,
        epochMs: w.epochMs,
        weather: w,
        chartDatumDepthM: activeEval.chartDatumDepthM,
        bathySource: activeEval.bathySource,
        mode,
        hotspot: activeEval.hotspot,
      });
      rows.push({
        hourIdx: i,
        timeLabel: formatUkTime(w.epochMs),
        epochMs: w.epochMs,
        tideCD: Math.round(metersToUnit(ev.tidal.heightCD, unit) * 100) / 100,
        score: ev.breakdown.total,
        isNight: ev.diel.solarAltitudeDeg <= -4,
        phaseLabel: ev.diel.phaseLabel,
      });
    }

    const spans: { x1: number; x2: number }[] = [];
    let spanStart: number | null = null;
    for (let r = 0; r < rows.length; r++) {
      if (rows[r].isNight && spanStart === null) {
        spanStart = rows[r].epochMs;
      }
      if ((!rows[r].isNight || r === rows.length - 1) && spanStart !== null) {
        const endMs = rows[r].isNight
          ? rows[r].epochMs
          : rows[r - 1].epochMs;
        spans.push({ x1: spanStart, x2: endMs });
        spanStart = null;
      }
    }

    const selRow = rows.find((r) => r.hourIdx === hourIdx);
    return {
      chartData: rows,
      nightSpans: spans,
      selectedEpochMs: selRow?.epochMs ?? null,
    };
  }, [activeEval, gridPoints, hourIdx, mode, unit]);

  if (!activeEval) {
    return (
      <aside className="flex h-full items-center justify-center bg-[#07101f] p-6 text-sm text-slate-400">
        Initialising Cardigan Bay telemetry…
      </aside>
    );
  }

  const b = activeEval.breakdown;
  const breakdownItems = [
    b.dielLight,
    b.tidalPhaseRange,
    b.sstSeason,
    b.swellWindShelter,
    b.substrateDepthRunoff,
  ];

  const radarData = breakdownItems.map((item) => ({
    axis: item.label.split(' ')[0],
    pct: Math.round((item.score / item.max) * 100),
    raw: `${item.score}/${item.max}`,
  }));

  const modeBannerLabel =
    mode === 'shore'
      ? 'Shore'
      : mode === 'boat'
        ? 'Small Boat / Kayak'
        : 'Industrial Coastal';

  const formatWindowTime = (ms: number) => {
    const ukDateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
    });
    const dNow = ukDateFmt.format(new Date(startEpochMs));
    const dWin = ukDateFmt.format(new Date(ms));
    const ukHour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London',
        hour: '2-digit',
        hour12: false,
      }).format(new Date(ms))
    );
    const dayPrefix =
      dWin === dNow
        ? ukHour >= 17
          ? 'Tonight'
          : 'Today'
        : new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/London',
            weekday: 'short',
            day: 'numeric',
          }).format(new Date(ms));
    return `${dayPrefix} ${formatUkTime(ms)}`;
  };

  return (
    <aside className="flex flex-col gap-3 border-t border-slate-800/90 bg-[#07101f] p-3.5 lg:h-full lg:overflow-y-auto lg:border-t-0 lg:border-l">
      {/* 1. Top Recommended 48h Window Banner */}
      {topWindow && (
        <div className="rounded-xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 via-[#091b26] to-[#081222] p-3 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-emerald-300 uppercase">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Best 48h Window ({modeBannerLabel})
            </div>
            <button
              type="button"
              onClick={() => onJumpToWindow(topWindow)}
              className="flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              Jump
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
          <div className="mt-1 text-xs font-bold text-slate-100">
            {formatWindowTime(topWindow.startEpochMs)}–
            {formatUkTime(topWindow.endEpochMs)} at{' '}
            {formatMetricText(topWindow.spotLabel, unit)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-cyan-300/90">
            GPS: {formatCoordPair(topWindow.lat, topWindow.lng)} ·{' '}
            {formatLengthCompact(topWindow.chartDatumDepthM, unit, 1, 1)} CD
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">
              Peak {topWindow.peakScore}/100 (2h avg {topWindow.avgScore})
            </span>
            <span className="text-slate-300">
              {formatMetricText(topWindow.tideNote, unit)} ·{' '}
              {formatMetricText(topWindow.shelterNote, unit)}
            </span>
          </div>
          {topTwoSpots.length > 1 && (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-emerald-500/20 pt-1.5 text-[10px] text-slate-300">
              <div className="min-w-0">
                <span>
                  #2 Peak:{' '}
                  <strong className="text-cyan-300">
                    {formatMetricText(topTwoSpots[1].spotLabel, unit)}
                  </strong>{' '}
                  ({topTwoSpots[1].peakScore}/100 @{' '}
                  {formatUkTime(topTwoSpots[1].peakEpochMs)})
                </span>
                <div className="font-mono text-[9px] text-slate-400">
                  GPS: {formatCoordPair(topTwoSpots[1].lat, topTwoSpots[1].lng)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onJumpToWindow(topTwoSpots[1])}
                className="shrink-0 text-cyan-300 underline-offset-2 hover:underline"
              >
                Inspect #2
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. Active Location & Live Score Header */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-cyan-400 uppercase">
              <Anchor className="h-3 w-3" />
              {activeEval.hotspot
                ? `Mark #${activeEval.hotspot.index} · ${activeEval.hotspot.welshName}`
                : 'Selected Map Point'}
            </div>
            <h2 className="mt-0.5 text-sm font-bold leading-snug text-slate-100">
              {formatMetricText(activeEval.label, unit)}
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              {formatCoordPair(activeEval.lat, activeEval.lng)}
            </p>
          </div>
          <div className="flex flex-col items-end">
            <div
              className="flex h-14 w-16 flex-col items-center justify-center rounded-xl border-2 bg-[#050b14]"
              style={{ borderColor: getScoreColor(b.total) }}
            >
              <span
                className={`text-xl font-black leading-none ${getScoreTextClass(b.total)}`}
              >
                {b.total}
              </span>
              <span className="mt-0.5 text-[9px] font-bold tracking-wide text-slate-400 uppercase">
                {b.ratingLabel}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-slate-300">
          <span className="font-semibold text-slate-200">Substrate:</span>{' '}
          {formatMetricText(activeEval.substrateLabel, unit)}
        </p>
        {activeEval.hotspot && (
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            {formatMetricText(activeEval.hotspot.shelterNotes, unit)}{' '}
            <span className="text-slate-500">
              ({formatMetricText(activeEval.hotspot.accessNotes, unit)})
            </span>
          </p>
        )}

        {/* Key Telemetry Metrics */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4 lg:grid-cols-2">
          <MetricBox
            icon={<Waves className="h-3.5 w-3.5 text-cyan-400" />}
            label={`Tide (${activeEval.tidal.portName})`}
            value={`${formatLength(activeEval.tidal.heightCD, unit, 2, 1)} CD`}
            sub={`${activeEval.tidal.tideClass} · Coeff ${activeEval.tidal.springNeapCoeff} (${activeEval.tidal.timeOffsetMin >= 0 ? '+' : ''}${activeEval.tidal.timeOffsetMin} min)`}
          />
          <MetricBox
            icon={<Droplets className="h-3.5 w-3.5 text-emerald-400" />}
            label="Dynamic Depth"
            value={
              activeEval.isDryLandAboveHAT
                ? 'Dry Land'
                : activeEval.isExposedIntertidal
                  ? `Exposed ${formatLength(Math.abs(activeEval.dynamicWaterDepthM), unit, 1, 1)}`
                  : `${formatLength(activeEval.dynamicWaterDepthM, unit, 1, 1)} live`
            }
            sub={`CD ${activeEval.chartDatumDepthM >= 0 ? formatLength(activeEval.chartDatumDepthM, unit, 1, 1) : '+' + formatLength(Math.abs(activeEval.chartDatumDepthM), unit, 1, 1) + ' dry'} · ${activeEval.bathySource}`}
          />
          <MetricBox
            icon={<Thermometer className="h-3.5 w-3.5 text-amber-400" />}
            label="Sea Temp & Rain"
            value={`${activeEval.weather.sstC.toFixed(1)}°C SST`}
            sub={`48h rain: ${activeEval.weather.rain48hMm.toFixed(1)} mm · ${Math.round(activeEval.weather.pressureHpa)} hPa`}
          />
          <MetricBox
            icon={<Wind className="h-3.5 w-3.5 text-cyan-300" />}
            label="Sea State & Wind"
            value={`${formatLength(activeEval.weather.waveHeightM, unit, 1, 1)} @ ${Math.round(activeEval.weather.wavePeriodS)}s`}
            sub={`Wind ${Math.round(activeEval.weather.windSpeedKmh)} km/h ${formatCompassCard(activeEval.weather.windDirDeg)} (eff. ${formatLengthCompact(b.swellWindShelter.effectiveSwellM, unit, 1, 1)})`}
          />
        </div>
      </div>

      {/* 3. Score Breakdown Bars / Radar */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Compass className="h-3.5 w-3.5 text-cyan-400" />
            <span>Palaemon serratus Score Breakdown</span>
          </div>
          <div className="flex rounded-md border border-slate-700 bg-[#060e1b] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setBreakdownView('bars')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                breakdownView === 'bars'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Bars
            </button>
            <button
              type="button"
              onClick={() => setBreakdownView('radar')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                breakdownView === 'radar'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Radar
            </button>
          </div>
        </div>

        {breakdownView === 'bars' ? (
          <div className="flex flex-col gap-2">
            {breakdownItems.map((item) => {
              const pct = Math.round((item.score / item.max) * 100);
              const barColor =
                pct >= 75
                  ? 'bg-emerald-400'
                  : pct >= 50
                    ? 'bg-cyan-400'
                    : pct >= 30
                      ? 'bg-amber-400'
                      : 'bg-rose-400';
              return (
                <div key={item.label}>
                  <div className="flex items-baseline justify-between text-[11px]">
                    <span className="font-semibold text-slate-200">
                      {item.label}
                    </span>
                    <span className="font-mono font-bold text-cyan-300">
                      {item.score.toFixed(1)} / {item.max}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {formatMetricText(item.detail, unit)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} outerRadius="72%">
                <PolarGrid stroke="#1e2d45" />
                <PolarAngleAxis
                  dataKey="axis"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                />
                <PolarRadiusAxis
                  domain={[0, 100]}
                  tick={false}
                  axisLine={false}
                />
                <Radar
                  name="Score %"
                  dataKey="pct"
                  stroke="#22d3ee"
                  fill="#22d3ee"
                  fillOpacity={0.28}
                  strokeWidth={2}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#07101f',
                    borderColor: '#1e3250',
                    fontSize: '11px',
                    borderRadius: '8px',
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 4. 24-Hour Synchronized Tide + Activity + Night Chart */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Moon className="h-3.5 w-3.5 text-indigo-300" />
            <span>24h Synchronized Tide & Prawn Curve</span>
          </div>
          <span className="text-[10px] text-slate-400">
            Click chart to scrub
          </span>
        </div>
        <div className="h-48 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 4, left: -18, bottom: 0 }}
              onClick={(state) => {
                const idx = state?.activeTooltipIndex;
                if (typeof idx === 'number' && chartData[idx]) {
                  onChangeHourIdx(chartData[idx].hourIdx);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#162238" />
              {nightSpans.map((sp, i) => (
                <ReferenceArea
                  key={i}
                  yAxisId="score"
                  x1={sp.x1}
                  x2={sp.x2}
                  fill="#312e81"
                  fillOpacity={0.32}
                />
              ))}
              <XAxis
                dataKey="epochMs"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(ms) => formatUkTime(Number(ms))}
                tick={{ fill: '#94a3b8', fontSize: 10 }}
                tickCount={7}
                stroke="#1e2d45"
              />
              <YAxis
                yAxisId="tide"
                domain={unit === 'ft' ? [0, 18] : [0, 5.5]}
                tick={{ fill: '#38bdf8', fontSize: 10 }}
                stroke="#1e2d45"
                unit={unit}
              />
              <YAxis
                yAxisId="score"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: '#34d399', fontSize: 10 }}
                stroke="#1e2d45"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#050b14',
                  borderColor: '#1e3250',
                  borderRadius: '8px',
                  fontSize: '11px',
                }}
                labelFormatter={(ms) => formatUkTime(Number(ms))}
                formatter={(val, name) => [
                  name === 'tideCD' ? `${val} ${unit} CD` : `${val}/100`,
                  name === 'tideCD' ? 'Tide Height' : 'Prawn Score',
                ]}
              />
              {selectedEpochMs !== null && (
                <ReferenceLine
                  yAxisId="score"
                  x={selectedEpochMs}
                  stroke="#fbbf24"
                  strokeWidth={2}
                />
              )}
              <Area
                yAxisId="tide"
                type="monotone"
                dataKey="tideCD"
                stroke="#38bdf8"
                fill="#0284c7"
                fillOpacity={0.2}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Line
                yAxisId="score"
                type="monotone"
                dataKey="score"
                stroke="#34d399"
                strokeWidth={2.2}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-1 flex items-center justify-center gap-4 text-[10px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-xs bg-sky-400" />
            Tide ({unit} CD)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-xs bg-emerald-400" />
            Prawn Score (0–100)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-3 rounded-xs bg-indigo-500/40" />
            Night Window
          </span>
        </div>
      </div>

      {/* 5. Shoreline Safety & Welsh Shellfish Regulations */}
      <div
        className={`rounded-xl border p-3 ${
          activeEval.safety.level === 'danger'
            ? 'border-rose-500/50 bg-rose-950/35'
            : activeEval.safety.level === 'caution'
              ? 'border-amber-500/45 bg-amber-950/30'
              : 'border-emerald-500/30 bg-emerald-950/20'
        }`}
      >
        <div className="flex items-start gap-2">
          {activeEval.safety.level === 'danger' ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          ) : activeEval.safety.level === 'caution' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <div>
            <div className="text-xs font-bold text-slate-100">
              {formatMetricText(activeEval.safety.title, unit)}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
              {formatMetricText(activeEval.safety.message, unit)}
            </p>
          </div>
        </div>
        <div className="mt-2.5 flex items-start gap-2 border-t border-slate-700/50 pt-2 text-[10px] leading-relaxed text-slate-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
          {mode === 'commercial' ? (
            <span>
              <strong className="text-cyan-200">
                Welsh Commercial Shellfish Regulations:
              </strong>{' '}
              Valid commercial vessel licence &amp; Welsh shellfish entitlement
              required. Observe Cardigan Bay SAC mobile-gear restrictions, mark
              creel end-buoys clearly, maintain escape gaps, and return{' '}
              <strong>berried females</strong> &amp; undersized stock.
            </span>
          ) : (
            <span>
              <strong className="text-cyan-200">
                Welsh &amp; UK Shellfish Stewardship:
              </strong>{' '}
              Always return <strong>berried (egg-carrying) females</strong> and
              undersized juveniles (&lt; ~50 mm total length) immediately to the
              water. Take only what you need; inspect rocks gently and replace
              turned boulders.
            </span>
          )}
        </div>
      </div>

      {/* 6. Dynamic Highest-Density Prawn Lines (Live Hour or 7-Day Heatmap Peaks) */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs font-bold text-slate-200">
          <span>18 Optimal Prawn Lines</span>
          {weeklyHeatmap ? (
            <div className="flex rounded-md border border-slate-700 bg-[#060e1b] p-0.5 text-[10px] font-semibold">
              <button
                type="button"
                onClick={() => setSpotListTab('live')}
                className={`rounded px-1.5 py-0.5 transition ${
                  spotListTab === 'live'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Live Hour
              </button>
              <button
                type="button"
                onClick={() => setSpotListTab('weekly')}
                className={`rounded px-1.5 py-0.5 transition ${
                  spotListTab === 'weekly'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {weeklyHeatmap.horizonLabel} Heatmap
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-normal text-slate-400">
              Auto-placed by Prawn Score
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          {weeklyHeatmap && spotListTab === 'weekly'
            ? weeklyHeatmap.topWeeklyLocations.map((loc) => {
                const isSelected =
                  Math.abs(activeEval.lat - loc.lat) < 0.002 &&
                  Math.abs(activeEval.lng - loc.lng) < 0.002;
                return (
                  <button
                    key={`wk-${loc.rank}`}
                    type="button"
                    onClick={() => onSelectWeeklyLoc(loc)}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'border-amber-400/60 bg-amber-500/10'
                        : 'border-slate-800/90 bg-[#07101f]/70 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-xs font-semibold text-slate-100">
                        <span className="font-mono text-[10px] text-amber-400">
                          #{loc.rank}
                        </span>
                        <span className="truncate">
                          {formatMetricText(loc.label, unit)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                        <span>{formatCoordPair(loc.lat, loc.lng)}</span>
                        <span>·</span>
                        <span>
                          {formatLengthCompact(loc.chartDatumDepthM, unit, 1, 1)}{' '}
                          CD
                        </span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-bold ${getScoreBadgeClasses(loc.weeklyScore)}`}
                    >
                      {loc.weeklyScore}
                    </span>
                  </button>
                );
              })
            : dynamicPeaks.map((peak) => {
                const ev = peak.evaluation;
                const score = ev.breakdown.total;
                const isSelected = selectedPeakId === peak.id;
                const sheltered = ev.breakdown.swellWindShelter.isSheltered;
                return (
                  <button
                    key={peak.id}
                    type="button"
                    onClick={() => onSelectPeak(peak)}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-slate-800/90 bg-[#07101f]/70 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-xs font-semibold text-slate-100">
                        <span className="font-mono text-[10px] text-amber-400">
                          #{peak.rank}
                        </span>
                        <span className="truncate">
                          {formatMetricText(peak.label, unit)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                        <span className="font-mono text-cyan-300/85">
                          {formatCoordPair(peak.lat, peak.lng)}
                        </span>
                        <span>·</span>
                        <span
                          className={
                            sheltered ? 'text-emerald-400' : 'text-amber-300/90'
                          }
                        >
                          {sheltered ? 'Sheltered Lee' : 'Open/Cross'}
                        </span>
                        <span>·</span>
                        <span>
                          Eff. swell{' '}
                          {formatLengthCompact(
                            ev.breakdown.swellWindShelter.effectiveSwellM,
                            unit,
                            1,
                            1
                          )}
                        </span>
                        <span>·</span>
                        <span>
                          {formatLengthCompact(peak.chartDatumDepthM, unit, 1, 1)}{' '}
                          CD
                        </span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-bold ${getScoreBadgeClasses(score)}`}
                    >
                      {score}
                    </span>
                  </button>
                );
              })}
        </div>
      </div>
    </aside>
  );
}

function MetricBox({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-lg border border-slate-800/90 bg-[#07101f]/80 p-2">
      <div className="flex items-center gap-1 text-[10px] text-slate-400">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-0.5 text-xs font-bold text-slate-100">{value}</div>
      <div className="truncate text-[10px] text-slate-400">{sub}</div>
    </div>
  );
}
