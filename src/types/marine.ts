export type FieldMode = 'shore' | 'boat' | 'commercial';

export type SubstrateType =
  | 'rocky_reef_kelp'
  | 'boulder_rockpool'
  | 'harbour_armour'
  | 'shale_platform'
  | 'cobble_shale'
  | 'offshore_reef'
  | 'sand_shingle';

export type RiverName = 'Afon Aeron' | 'Afon Ystwyth' | 'Afon Rheidol';

export interface CorridorBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface OperationalSite {
  lat: number;
  lng: number;
  coordDisplay: string;
  label: string;
  depthCD: number;
  substrate: SubstrateType;
  substrateLabel: string;
  exposedSectorDeg: [number, number];
  shelteredSectorDeg: [number, number];
  polygon: [number, number][];
}

export interface Hotspot {
  id: string;
  index: number;
  name: string;
  welshName: string;
  lat: number;
  lng: number;
  coordDisplay: string;
  substrate: SubstrateType;
  substrateLabel: string;
  depthMinCD: number;
  depthMaxCD: number;
  representativeDepthCD: number;
  /** Sublittoral outer reef shelf depth (m CD) worked by coastal commercial creel vessels */
  commercialDepthCD: number;
  /** Preferred pin label direction to prevent map badge overlap */
  pinLabelDir: 'left' | 'right' | 'bottom';
  /** Bearing (deg true) the open sea faces from this mark */
  seawardAspectDeg: number;
  /** Sector [startDeg, endDeg] (clockwise) exposed to incoming wind/swell */
  exposedSectorDeg: [number, number];
  /** Sector [startDeg, endDeg] (clockwise) sheltered by headland/harbour */
  shelteredSectorDeg: [number, number];
  /** Maximum recommended swell height (m) for shore netting */
  maxSafeShoreSwellM: number;
  shelterNotes: string;
  accessNotes: string;
  nearestRiver: RiverName | null;
  riverDistanceKm: number;
  /** GeoJSON-style [lat, lng][] polygon representing shore kelp/reef habitat */
  habitatPolygon: [number, number][];
  /** Verified offshore mark for Small Boat / Kayak potting (4-18m) */
  boatSite: OperationalSite;
  /** Verified offshore mark for Industrial / Commercial coastal potting (8-35m) */
  commercialSite: OperationalSite;
}

export interface MarineWeatherHour {
  /** ISO string in UTC or Europe/London local ISO */
  timeIso: string;
  epochMs: number;
  sstC: number;
  waveHeightM: number;
  waveDirDeg: number;
  wavePeriodS: number;
  swellHeightM: number;
  swellDirDeg: number;
  currentSpeedMs: number;
  currentDirDeg: number;
  seaLevelMslM: number;
  windSpeedKmh: number;
  windDirDeg: number;
  windGustsKmh: number;
  pressureHpa: number;
  precipitationMm: number;
  cloudCoverPct: number;
  /** Cumulative rainfall over the preceding 48 hours (mm) */
  rain48hMm: number;
  /** Daily sunrise & sunset ISO timestamps for this date */
  sunriseIso: string;
  sunsetIso: string;
}

export interface MarineGridPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  hours: MarineWeatherHour[];
}

export type TidePhase = 'low_slack' | 'ebb' | 'flood' | 'high_slack';
export type TideClass = 'Spring' | 'Mean' | 'Neap';

export interface TideExtremum {
  type: 'HW' | 'LW';
  epochMs: number;
  heightCD: number;
}

export interface TidalState {
  portName: string;
  timeOffsetMin: number;
  heightOffsetM: number;
  heightCD: number;
  rateMPerHr: number;
  phase: TidePhase;
  phaseLabel: string;
  minutesFromNearestLow: number;
  minutesFromNearestHigh: number;
  dailyRangeM: number;
  springNeapCoeff: number; // 20 (extreme neap) to 115 (equinoctial spring)
  tideClass: TideClass;
  nearestLow: TideExtremum;
  nearestHigh: TideExtremum;
}

export type DielPhase =
  | 'night'
  | 'astronomical_twilight'
  | 'nautical_twilight'
  | 'civil_twilight'
  | 'day';

export interface DielState {
  solarAltitudeDeg: number;
  phase: DielPhase;
  phaseLabel: string;
  isDarkOrTwilight: boolean;
  moonIllumination: number; // 0.0 to 1.0
  moonPhaseFraction: number; // 0.0 to 1.0
  moonPhaseName: string;
  sunriseMs: number;
  sunsetMs: number;
  civilDuskMs: number;
  civilDawnMs: number;
}

export interface ScoreComponent {
  score: number;
  max: number;
  label: string;
  detail: string;
}

export interface ScoreBreakdown {
  total: number;
  ratingLabel: 'Prime' | 'Good' | 'Fair' | 'Poor' | 'Blown Out';
  dielLight: ScoreComponent;
  tidalPhaseRange: ScoreComponent;
  sstSeason: ScoreComponent;
  swellWindShelter: ScoreComponent & {
    isSheltered: boolean;
    exposureFactor: number;
    effectiveSwellM: number;
    effectiveWindKmh: number;
  };
  substrateDepthRunoff: ScoreComponent & {
    runoffPenalty: number;
    nearestRiver: RiverName | null;
    riverDistanceKm: number;
  };
}

export interface SafetyAlert {
  level: 'safe' | 'caution' | 'danger';
  title: string;
  message: string;
}

export interface LocationEvaluation {
  lat: number;
  lng: number;
  label: string;
  isHotspot: boolean;
  hotspot?: Hotspot;
  /** Depth below Chart Datum (LAT) in metres; negative means intertidal drying height above LAT */
  chartDatumDepthM: number;
  /** Live dynamic water depth = chartDatumDepthM + tidalState.heightCD */
  dynamicWaterDepthM: number;
  /** True if currently exposed above water level (dynamicWaterDepthM <= 0) */
  isExposedIntertidal: boolean;
  /** True if above Highest Astronomical Tide (> 5.3m above CD) */
  isDryLandAboveHAT: boolean;
  bathySource: 'EMODnet Live' | 'Local EMODnet Grid' | 'Surveyed Mark';
  substrate: SubstrateType;
  substrateLabel: string;
  seawardAspectDeg: number;
  weather: MarineWeatherHour;
  tidal: TidalState;
  diel: DielState;
  breakdown: ScoreBreakdown;
  safety: SafetyAlert;
}

export interface RecommendedWindow {
  spotId: string;
  spotLabel: string;
  lat: number;
  lng: number;
  chartDatumDepthM: number;
  startEpochMs: number;
  endEpochMs: number;
  peakEpochMs: number;
  peakScore: number;
  avgScore: number;
  reasonSummary: string;
  tideNote: string;
  shelterNote: string;
}

export interface DynamicPeakPoint {
  id: string;
  rank: number;
  label: string;
  lat: number;
  lng: number;
  chartDatumDepthM: number;
  pinLabelDir: 'left' | 'right';
  evaluation: LocationEvaluation;
}

export type HeatmapHorizonHours = 24 | 48 | 168;

export interface WeeklyHeatmapData {
  mode: FieldMode;
  horizonHours: HeatmapHorizonHours;
  horizonLabel: '24h' | '48h' | '7-Day';
  startHourIdx: number;
  endHourIdx: number;
  startEpochMs: number;
  endEpochMs: number;
  cols: number;
  rows: number;
  /** Row-major 0..100 prawn concentration index per cell (-1 = land/dry above HAT) */
  scores: Float32Array;
  maxScore: number;
  meanSeaScore: number;
  /** Data-URL PNG image rendered via thresholded smooth bilinear thermal ramp */
  imageDataUrl: string;
  /** Top 18 highest-scoring prawn lines extracted from the horizon heatmap */
  topWeeklyLocations: {
    rank: number;
    label: string;
    lat: number;
    lng: number;
    chartDatumDepthM: number;
    weeklyScore: number;
  }[];
}
