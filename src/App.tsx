import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  BookOpen,
  Compass,
  Radio,
  RefreshCw,
  Ruler,
  Ship,
  Waves,
} from 'lucide-react';
import {
  MarineMap,
  type MapLayerToggles,
} from './components/MarineMap';
import { MethodologyModal } from './components/MethodologyModal';
import { TelemetryDrawer } from './components/TelemetryDrawer';
import { TimelineScrubber } from './components/TimelineScrubber';
import { evaluateLocation } from './engine/prawnScoring';
import {
  computeHeatmapForHorizon,
  findBest48hDynamicWindows,
  findOptimalPrawnPeaks,
} from './engine/spatialField';
import { computeTidalState } from './engine/tidalHarmonics';
import {
  fetchCorridorMarineWeather,
  getLocalChartDatumDepth,
  interpolateWeatherAt,
  queryEmodnetDepth,
  type LiveCorridorData,
} from './services/marineDataService';
import type {
  DynamicPeakPoint,
  FieldMode,
  HeatmapHorizonHours,
  RecommendedWindow,
} from './types/marine';
import type { LengthUnit } from './utils/units';

export function App() {
  const [corridorData, setCorridorData] = useState<LiveCorridorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hourIdx, setHourIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [fieldMode, setFieldMode] = useState<FieldMode>('commercial');
  const [unit, setUnit] = useState<LengthUnit>('m');
  const [showMethodology, setShowMethodology] = useState(false);

  const [selectedPeakId, setSelectedPeakId] = useState<string | null>(null);
  const [customCoord, setCustomCoord] = useState<{
    lat: number;
    lng: number;
    label?: string;
    chartDatumDepthM: number;
    bathySource: 'EMODnet Live' | 'Local EMODnet Grid';
  } | null>(null);
  const [activeHeatmapConfig, setActiveHeatmapConfig] = useState<{
    horizonHours: HeatmapHorizonHours;
    fixedStartHourIdx: number;
  } | null>(null);

  const weeklyHeatmap = useMemo(() => {
    if (
      !corridorData ||
      corridorData.gridPoints.length === 0 ||
      !activeHeatmapConfig
    ) {
      return null;
    }
    const startForHorizon =
      activeHeatmapConfig.horizonHours === 168
        ? activeHeatmapConfig.fixedStartHourIdx
        : hourIdx;
    return computeHeatmapForHorizon(
      corridorData.gridPoints,
      startForHorizon,
      fieldMode,
      activeHeatmapConfig.horizonHours
    );
  }, [corridorData, activeHeatmapConfig, hourIdx, fieldMode]);

  const [layers, setLayers] = useState<MapLayerToggles>({
    bathymetry: true,
    habitats: true,
    vectors: true,
    hotspots: true,
    seamarks: true,
  });

  const emodnetReqSeq = useRef(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    const data = await fetchCorridorMarineWeather();
    setCorridorData(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchCorridorMarineWeather().then((data) => {
      if (!active) return;
      setCorridorData(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || !corridorData) return;
    const maxIdx = Math.max(0, (corridorData.gridPoints[0]?.hours.length ?? 1) - 1);
    const id = window.setInterval(() => {
      setHourIdx((prev) => {
        if (prev >= maxIdx) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 650);
    return () => window.clearInterval(id);
  }, [isPlaying, corridorData]);

  const handleToggleLayer = useCallback((key: keyof MapLayerToggles) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleChangeMode = useCallback((nextMode: FieldMode) => {
    setFieldMode(nextMode);
    setSelectedPeakId(null);
    setCustomCoord(null);
  }, []);

  const handleSelectPeak = useCallback((peak: DynamicPeakPoint) => {
    setSelectedPeakId(peak.id);
    setCustomCoord(null);
  }, []);

  const handleSelectCustomCoord = useCallback(
    (lat: number, lng: number, label?: string, presetDepthCD?: number) => {
      const seq = ++emodnetReqSeq.current;
      const local = getLocalChartDatumDepth(lat, lng);
      setCustomCoord({
        lat,
        lng,
        label,
        chartDatumDepthM: presetDepthCD ?? local.chartDatumDepthM,
        bathySource: local.source,
      });

      if (presetDepthCD === undefined) {
        void queryEmodnetDepth(lat, lng).then((res) => {
          if (seq !== emodnetReqSeq.current) return;
          setCustomCoord((prev) =>
            prev && prev.lat === lat && prev.lng === lng
              ? {
                  lat,
                  lng,
                  label,
                  chartDatumDepthM: res.chartDatumDepthM,
                  bathySource: res.source,
                }
              : prev
          );
        });
      }
    },
    []
  );

  // Dynamically compute Top 18 highest-density prawn lines across the corridor for current hour & mode
  const dynamicPeaks = useMemo(() => {
    if (!corridorData || corridorData.gridPoints.length === 0) return [];
    return findOptimalPrawnPeaks(
      corridorData.gridPoints,
      hourIdx,
      fieldMode,
      18
    );
  }, [corridorData, hourIdx, fieldMode]);

  // Active evaluation: either custom clicked/selected location or selected dynamic #1..#7 peak
  const activeEval = useMemo(() => {
    if (!corridorData || corridorData.gridPoints.length === 0) return null;

    if (customCoord) {
      const w = interpolateWeatherAt(
        corridorData.gridPoints,
        customCoord.lat,
        customCoord.lng,
        hourIdx
      );
      return evaluateLocation({
        lat: customCoord.lat,
        lng: customCoord.lng,
        epochMs: w.epochMs,
        weather: w,
        chartDatumDepthM: customCoord.chartDatumDepthM,
        bathySource: customCoord.bathySource,
        mode: fieldMode,
        customLabel: customCoord.label,
      });
    }

    const matchedPeak =
      dynamicPeaks.find((p) => p.id === selectedPeakId) ?? dynamicPeaks[0];
    return matchedPeak?.evaluation ?? null;
  }, [corridorData, customCoord, hourIdx, fieldMode, dynamicPeaks, selectedPeakId]);

  // Best 2-hour window & top 2 optimal locations over next 48 hours from Now
  const { topWindow, topTwoSpots } = useMemo(() => {
    if (!corridorData) return { topWindow: null, topTwoSpots: [] };
    return findBest48hDynamicWindows(corridorData.gridPoints, 0, fieldMode);
  }, [corridorData, fieldMode]);

  const handleJumpToWindow = useCallback(
    (win: RecommendedWindow) => {
      if (!corridorData) return;
      const hours = corridorData.gridPoints[0]?.hours ?? [];
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < hours.length; i++) {
        const diff = Math.abs(hours[i].epochMs - win.peakEpochMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      setHourIdx(bestIdx);
      setIsPlaying(false);
      handleSelectCustomCoord(
        win.lat,
        win.lng,
        win.spotLabel,
        win.chartDatumDepthM
      );
    },
    [corridorData, handleSelectCustomCoord]
  );

  const handleGenerateHeatmap = useCallback(
    (horizonHours: HeatmapHorizonHours) => {
      if (!corridorData || corridorData.gridPoints.length === 0) return;
      setActiveHeatmapConfig({
        horizonHours,
        fixedStartHourIdx: hourIdx,
      });
    },
    [corridorData, hourIdx]
  );

  const handleClearHeatmap = useCallback(() => {
    setActiveHeatmapConfig(null);
  }, []);

  const handleJumpNextLowTide = useCallback(() => {
    if (!corridorData || !activeEval) return;
    const hours = corridorData.gridPoints[0]?.hours ?? [];
    for (let i = hourIdx + 1; i < hours.length; i++) {
      const tidal = computeTidalState(hours[i].epochMs, activeEval.lat);
      if (Math.abs(tidal.minutesFromNearestLow) <= 32) {
        setHourIdx(i);
        setIsPlaying(false);
        return;
      }
    }
  }, [corridorData, activeEval, hourIdx]);

  const primaryHours = corridorData?.gridPoints[0]?.hours ?? [];

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#050b14] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Top Night-Vision Telemetry Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#07101f] px-3 py-2 sm:px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
            <Compass className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-extrabold tracking-tight text-slate-100 sm:text-base">
                Cardigan Bay PrawnCast
              </h1>
              <span className="hidden rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium italic text-cyan-300 sm:inline-block">
                Palaemon serratus
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              Ceredigion Corridor · New Quay (52.213°N) – Aberystwyth (52.425°N)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Field Mode Toggle (3 Coastal Categories — Industrial Coastal default) */}
          <div
            className="flex flex-wrap items-center rounded-lg border border-slate-700/80 bg-[#050b14] p-0.5 text-[11px]"
            role="group"
            aria-label="Field Mode Toggle"
          >
            <button
              type="button"
              onClick={() => handleChangeMode('commercial')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition ${
                fieldMode === 'commercial'
                  ? 'bg-amber-500/20 text-amber-300 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Anchor className="h-3.5 w-3.5" />
              <span>Industrial Coastal</span>
              <span className="hidden text-[9px] opacity-75 xl:inline">
                {unit === 'ft' ? '(26–115ft)' : '(8–35m)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode('boat')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition ${
                fieldMode === 'boat'
                  ? 'bg-cyan-500/20 text-cyan-300 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Ship className="h-3.5 w-3.5" />
              <span>Small Boat / Kayak</span>
              <span className="hidden text-[9px] opacity-75 xl:inline">
                {unit === 'ft' ? '(13–59ft)' : '(4–18m)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode('shore')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition ${
                fieldMode === 'shore'
                  ? 'bg-emerald-500/20 text-emerald-300 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Waves className="h-3.5 w-3.5" />
              <span>Shore Netting</span>
              <span className="hidden text-[9px] opacity-75 xl:inline">
                {unit === 'ft' ? '(0–10ft)' : '(0–3m)'}
              </span>
            </button>
          </div>

          {/* Global Meters ↔ Feet Unit Converter */}
          <div
            className="flex items-center rounded-lg border border-slate-700/80 bg-[#0b1628] p-0.5 text-[11px]"
            role="group"
            aria-label="Measurement Unit Toggle"
            title="Convert all depth, wave, swell, and tide heights between meters and feet"
          >
            <span className="hidden items-center px-1.5 text-slate-400 sm:flex">
              <Ruler className="h-3 w-3" />
            </span>
            <button
              type="button"
              onClick={() => setUnit('m')}
              className={`rounded-md px-2 py-1 font-bold transition ${
                unit === 'm'
                  ? 'bg-cyan-500/25 text-cyan-200 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              m
            </button>
            <button
              type="button"
              onClick={() => setUnit('ft')}
              className={`rounded-md px-2 py-1 font-bold transition ${
                unit === 'ft'
                  ? 'bg-amber-500/25 text-amber-200 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              ft
            </button>
          </div>

          {/* Live Data Status Pill */}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0b1628] px-2.5 py-1 text-[11px]">
            <Radio
              className={`h-3.5 w-3.5 ${
                loading
                  ? 'animate-pulse text-amber-400'
                  : corridorData?.source === 'live'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
              }`}
            />
            <span className="hidden text-slate-300 sm:inline">
              {loading
                ? 'Syncing Open-Meteo…'
                : corridorData?.source === 'live'
                  ? 'Live Open-Meteo + EMODnet'
                  : 'Offline Model Fallback'}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              title="Refresh live marine telemetry"
              className="ml-0.5 rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Prediction Methodology Modal Trigger */}
          <button
            type="button"
            onClick={() => setShowMethodology(true)}
            title="Explain how prawn predictions, scores, and heatmaps are calculated"
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            <BookOpen className="h-3.5 w-3.5 text-cyan-300" />
            <span>How It Works</span>
          </button>
        </div>
      </header>

      {/* Main Split View: 70% Interactive Map + 30% Telemetry Drawer */}
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left/Top Map Pane */}
        <section className="relative h-[48vh] min-h-[300px] w-full shrink-0 lg:h-full lg:w-[68%] xl:w-[70%]">
          <MarineMap
            mode={fieldMode}
            unit={unit}
            gridPoints={corridorData?.gridPoints ?? []}
            hourIdx={hourIdx}
            dynamicPeaks={dynamicPeaks}
            activeEvaluation={activeEval}
            selectedPeakId={selectedPeakId ?? dynamicPeaks[0]?.id ?? null}
            customCoord={
              customCoord
                ? { lat: customCoord.lat, lng: customCoord.lng }
                : null
            }
            weeklyHeatmap={weeklyHeatmap}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            onSelectPeak={handleSelectPeak}
            onSelectCustomCoord={handleSelectCustomCoord}
            onClearCustomCoord={() => setCustomCoord(null)}
            onGenerateHeatmap={handleGenerateHeatmap}
            onClearHeatmap={handleClearHeatmap}
          />
          {loading && !corridorData && (
            <div className="absolute inset-0 z-[500] flex items-center justify-center bg-[#050b14]/80 backdrop-blur-xs">
              <div className="flex items-center gap-2.5 rounded-xl border border-cyan-500/30 bg-[#081222] px-4 py-3 text-sm text-cyan-200 shadow-2xl">
                <Anchor className="h-4 w-4 animate-bounce text-cyan-400" />
                <span>Loading Cardigan Bay bathymetry & marine telemetry…</span>
              </div>
            </div>
          )}
        </section>

        {/* Right/Bottom Telemetry & Prediction Drawer */}
        <div className="min-h-0 flex-1 lg:w-[32%] xl:w-[30%]">
          <TelemetryDrawer
            mode={fieldMode}
            unit={unit}
            gridPoints={corridorData?.gridPoints ?? []}
            hourIdx={hourIdx}
            activeEval={activeEval}
            dynamicPeaks={dynamicPeaks}
            selectedPeakId={
              customCoord ? null : selectedPeakId ?? dynamicPeaks[0]?.id ?? null
            }
            weeklyHeatmap={weeklyHeatmap}
            topWindow={topWindow}
            topTwoSpots={topTwoSpots}
            startEpochMs={corridorData?.startEpochMs ?? 0}
            onSelectPeak={handleSelectPeak}
            onSelectWeeklyLoc={(loc) =>
              handleSelectCustomCoord(
                loc.lat,
                loc.lng,
                `${loc.label} (${weeklyHeatmap?.horizonLabel ?? '7-Day'} Peak)`,
                loc.chartDatumDepthM
              )
            }
            onJumpToWindow={handleJumpToWindow}
            onChangeHourIdx={(idx) => {
              setIsPlaying(false);
              setHourIdx(idx);
            }}
          />
        </div>
      </main>

      {/* Bottom Interactive 7-Day Timeline Scrubber */}
      <TimelineScrubber
        hours={primaryHours}
        hourIdx={hourIdx}
        lat={activeEval?.lat ?? 52.32}
        lng={activeEval?.lng ?? -4.23}
        unit={unit}
        isPlaying={isPlaying}
        weeklyHeatmap={weeklyHeatmap}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onChangeHourIdx={(idx) => {
          setIsPlaying(false);
          setHourIdx(idx);
        }}
        onJumpNextLowTide={handleJumpNextLowTide}
        onGenerateHeatmap={handleGenerateHeatmap}
        onClearHeatmap={handleClearHeatmap}
      />

      <MethodologyModal
        isOpen={showMethodology}
        onClose={() => setShowMethodology(false)}
        unit={unit}
        mode={fieldMode}
      />
    </div>
  );
}

export default App;
