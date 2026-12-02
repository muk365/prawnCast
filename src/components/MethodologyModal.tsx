import { useEffect } from 'react';
import {
  Anchor,
  BookOpen,
  Compass,
  Droplets,
  Flame,
  Layers,
  Moon,
  ShieldCheck,
  Thermometer,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { FieldMode } from '../types/marine';
import { formatMetricText, type LengthUnit } from '../utils/units';

interface MethodologyModalProps {
  isOpen: boolean;
  onClose: () => void;
  unit: LengthUnit;
  mode: FieldMode;
}

interface ScoreFactorCard {
  weight: string;
  title: string;
  accent: string;
  icon: React.ReactNode;
  summary: string;
  bullets: string[];
}

export function MethodologyModal({
  isOpen,
  onClose,
  unit,
  mode,
}: MethodologyModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const t = (s: string) => formatMetricText(s, unit);

  const factorCards: ScoreFactorCard[] = [
    {
      weight: '25%',
      title: 'Diel & Lunar Cycle (Nocturnal Emergence)',
      accent: 'border-indigo-500/40 bg-indigo-950/25',
      icon: <Moon className="h-4 w-4 text-indigo-300" />,
      summary:
        'Computed via solar altitude & lunar phase (SunCalc) calibrated to Ceredigion latitude/longitude.',
      bullets: [
        'Palaemon serratus remain hidden in rock crevices & kelp holdfasts in bright midday sun and emerge aggressively from civil dusk through night.',
        'Clear Full Moon skies slightly depress shallow shore foraging; overcast nights and New Moon dark skies retain peak nocturnal emergence.',
        'Deep offshore potters (Industrial Coastal) retain moderate daytime creel catchability beneath low-light depths.',
      ],
    },
    {
      weight: '25%',
      title: 'Harmonic Tides, Streams & Port Offsets',
      accent: 'border-cyan-500/40 bg-cyan-950/25',
      icon: <Waves className="h-4 w-4 text-cyan-300" />,
      summary: t(
        '8-constituent harmonic engine (M2, S2, N2, K2, K1, O1, M4, MS4) referenced to Aberystwyth Chart Datum (LAT), with New Quay (-12 min, +0.15 m) & Aberaeron (-6 min, +0.08 m) offsets.'
      ),
      bullets: [
        t(
          'Shore & Boat potting peak from 90 min before through 60 min after Low Water slack, especially on Spring tides (4.3–4.8 m range vs 1.8–2.2 m Neaps) that uncover deep kelp fringes.'
        ),
        t(
          'Industrial Coastal vessels prioritise moderate tidal streams (≤ 0.35 m/hr vertical rate) and Neap-to-mean cycles so fleets of creels hold position cleanly along contours.'
        ),
      ],
    },
    {
      weight: '20%',
      title: 'Sea Surface Temp (SST) & Offshore Shift',
      accent: 'border-amber-500/40 bg-amber-950/25',
      icon: <Thermometer className="h-4 w-4 text-amber-300" />,
      summary:
        'Live hourly Open-Meteo marine SST drives seasonal onshore vs deep-shelf prawn density.',
      bullets: [
        'Optimal inshore feeding occurs at 12.0–17.5°C (late July–November Cardigan Bay peak).',
        t(
          'Below 10°C (and steeply < 8°C), common prawns migrate off shallow beaches toward deeper sublittoral grounds — penalising shore scores while crediting 10–30 m creel lines.'
        ),
      ],
    },
    {
      weight: '20%',
      title: 'Wave Period, Swell & Headland Micro-Shelter',
      accent: 'border-emerald-500/40 bg-emerald-950/25',
      icon: <Wind className="h-4 w-4 text-emerald-300" />,
      summary:
        'Angular shelter vector math balances incoming wave/swell bearings and wind direction against local headland lee arcs.',
      bullets: [
        t(
          'Long-period Atlantic swells (≥ 10s) amplify bottom surge; prevailing SW/W winds leave New Quay Harbour & eastern lee pockets fishable while exposed W-facing reefs (Llanrhystud, Aberystwyth) take heavy surge.'
        ),
        'Thresholds adapt to category: Industrial Coastal hulls tolerate stronger open sea than Small Boat/Kayak or wader-level Shore Netting.',
      ],
    },
    {
      weight: '10%',
      title: 'Seabed Substrate, Live Depth & River Plumes',
      accent: 'border-sky-500/40 bg-sky-950/25',
      icon: <Droplets className="h-4 w-4 text-sky-300" />,
      summary: t(
        'Combines EMODnet Bathymetry + Live Tide (Dynamic Depth = Chart Datum + Tide) with habitat & 48h rainfall runoff.'
      ),
      bullets: [
        t(
          'Favouring kelp reefs, stone armour, shale shelves, and offshore boulder grounds; shallow < 10 m shifting sandbars stay suppressed (×0.30), while deeper transitional grounds (×0.82) allow daytime/swell offshore migration.'
        ),
        t(
          'Active depth sweet spots migrate dynamically deeper in bright sun/heavy swell and upslope at dusk/night (Commercial 8–35 m, Boat 4–18 m, Shore 0–3 m), modulated by ocean current velocity (≤ 0.42 m/s optimal vs fast headland rips).'
        ),
        'Cumulative 48h rainfall (> 8 mm) applies a proximity-decayed salinity/turbidity penalty within 6.2 km of Afon Aeron, Ystwyth, and Rheidol outflows.',
      ],
    },
  ];

  const activeModeLabel =
    mode === 'commercial'
      ? t('Industrial Coastal (8–35 m)')
      : mode === 'boat'
        ? t('Small Boat / Kayak (4–18 m)')
        : t('Shore Netting (0–3 m)');

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#02060d]/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="methodology-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-cyan-500/40 bg-[#07101f] text-slate-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 bg-[#091529] px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="methodology-modal-title"
                className="text-sm font-extrabold tracking-tight text-slate-100 sm:text-base"
              >
                How Cardigan Bay PrawnCast Predictions Work
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Deterministic{' '}
                <span className="italic text-cyan-300">Palaemon serratus</span>{' '}
                bio-physical scoring engine · Active view:{' '}
                <strong className="text-amber-300">{activeModeLabel}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prediction methodology modal"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 p-1.5 text-slate-400 transition hover:border-cyan-500/40 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 text-xs leading-relaxed text-slate-300 sm:px-6">
          {/* Live Corridor Data Sources */}
          <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-cyan-300">
              <Compass className="h-4 w-4" />
              <span>1. Live Marine &amp; Bathymetric Data Inputs</span>
            </div>
            <div className="grid gap-2 text-[11px] sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800/90 bg-[#07101f]/80 p-2.5">
                <div className="font-bold text-slate-100">Open-Meteo Marine</div>
                <p className="mt-1 text-slate-400">
                  168h forecasts sampled across 4 corridor grid anchors (New
                  Quay, Aberaeron, Llanrhystud, Aberystwyth) for SST, waves,
                  swell height/direction, wave period, and currents.
                </p>
              </div>
              <div className="rounded-lg border border-slate-800/90 bg-[#07101f]/80 p-2.5">
                <div className="font-bold text-slate-100">
                  Open-Meteo Weather
                </div>
                <p className="mt-1 text-slate-400">
                  Hourly 10m wind speed, direction &amp; gusts, sea-level
                  pressure, cloud cover, and precipitation accumulated over
                  trailing 48h windows to detect river runoff plumes.
                </p>
              </div>
              <div className="rounded-lg border border-slate-800/90 bg-[#07101f]/80 p-2.5">
                <div className="font-bold text-slate-100">
                  EMODnet Bathymetry
                </div>
                <p className="mt-1 text-slate-400">
                  Clicks query live EMODnet WMS depth (<code className="text-cyan-300">GetFeatureInfo</code>)
                  backed by a local 111×78 corridor LAT seabed grid, blended with
                  harmonic tide height for live depth.
                </p>
              </div>
            </div>
          </div>

          {/* 5 Weighted Biological & Environmental Sub-models */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Anchor className="h-4 w-4" />
              <span>
                2. Prawn Activity &amp; Catchability Score (0–100 Weights)
              </span>
            </div>
            <div className="space-y-2.5">
              {factorCards.map((card) => (
                <div
                  key={card.title}
                  className={`rounded-xl border p-3 ${card.accent}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-slate-100">
                      {card.icon}
                      <span>{card.title}</span>
                    </div>
                    <span className="shrink-0 rounded-md border border-slate-700 bg-[#050b14] px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">
                      {card.weight} weight
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] font-medium text-slate-200">
                    {card.summary}
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-300">
                    {card.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          {/* Spatial Peak Placement & Multi-Horizon Heatmaps */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                <Layers className="h-4 w-4" />
                <span>3. Optimal Line Placement (#1–#18)</span>
              </div>
              <p className="text-[11px] text-slate-300">
                {t(
                  'At every scrubbed hour, the engine scans a dense ~450 m coastal and offshore bathymetric raster plus habitat polygons, evaluates mode-specific depths, and uses Non-Maximum Suppression to place 18 separated, highest-scoring lines without pin crowding.'
                )}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0b1628] p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <Flame className="h-4 w-4" />
                <span>4. 24h vs 48h vs 7-Day Heatmaps</span>
              </div>
              <p className="text-[11px] text-slate-300">
                Moving forecasts track each timestamp&apos;s top active spatial
                concentration zones across depth bands, headland lee, current
                rips, and river runoff plumes:
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-400">
                <li>
                  <strong className="text-cyan-200">24h (Moving):</strong>{' '}
                  Tight leading-hour weather &amp; bathymetric migration wave
                  that moves smoothly across shallow/deep grounds on Play.
                </li>
                <li>
                  <strong className="text-cyan-200">48h (Moving):</strong>{' '}
                  Broader medium-range synoptic wave blending leading hours with
                  12h clearing windows across the bay.
                </li>
                <li>
                  <strong className="text-amber-200">7-Day (Fixed):</strong>{' '}
                  Static multi-day strategic overview on a fixed weekly threshold
                  until updated or cleared.
                </li>
              </ul>
            </div>
          </div>

          {/* Stewardship & Calibration Caveat */}
          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-[11px] text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p>
              <strong className="text-emerald-300">Field Guidance:</strong>{' '}
              Forecasts combine atmospheric, oceanographic, and harmonic models
              for tactical trip planning. Always cross-check on-site sea state,
              local harbour Notices to Mariners, and Welsh shellfish rules
              (releasing berried females and undersized stock).
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-800 bg-[#091529] px-4 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-cyan-500/40 bg-cyan-500/20 px-4 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/30"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
