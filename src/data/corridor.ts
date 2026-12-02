import type {
  CorridorBounds,
  FieldMode,
  Hotspot,
  OperationalSite,
  RiverName,
  SubstrateType,
} from '../types/marine';
import { sampleLocalBathymetrySlope } from './bathymetryGrid';

export const CORRIDOR_BOUNDS: CorridorBounds = {
  minLat: 52.19,
  maxLat: 52.45,
  minLng: -4.42,
  maxLng: -4.05,
};

export const CORRIDOR_CENTER: [number, number] = [52.318, -4.225];

export interface RiverMouth {
  name: RiverName;
  lat: number;
  lng: number;
  flowWeight: number;
}

export const RIVER_MOUTHS: RiverMouth[] = [
  { name: 'Afon Aeron', lat: 52.243, lng: -4.263, flowWeight: 1.0 },
  { name: 'Afon Ystwyth', lat: 52.406, lng: -4.092, flowWeight: 1.15 },
  { name: 'Afon Rheidol', lat: 52.4085, lng: -4.089, flowWeight: 1.2 },
];

export const HOTSPOTS: Hotspot[] = [
  {
    id: 'new-quay-head',
    index: 1,
    name: 'New Quay Head & Stone Pier',
    welshName: 'Pen Polion a Phier y Cei',
    lat: 52.2165,
    lng: -4.3585,
    coordDisplay: '52.2165°N, 4.3585°W',
    substrate: 'rocky_reef_kelp',
    substrateLabel: 'Steep rocky ledges, kelp gullies & stone pier walls',
    depthMinCD: 1.0,
    depthMaxCD: 8.0,
    representativeDepthCD: 2.2,
    commercialDepthCD: 18.2,
    pinLabelDir: 'left',
    seawardAspectDeg: 55,
    exposedSectorDeg: [355, 125],
    shelteredSectorDeg: [140, 315],
    maxSafeShoreSwellM: 1.35,
    shelterNotes:
      'Prime lee shore in prevailing S/SW/W swells and winds (140°–315°); only exposed to NNE–ESE fetch.',
    accessNotes:
      'Step access down Stone Pier steps & rocky ledges east of headland; watch slippery wrack on ebb.',
    nearestRiver: 'Afon Aeron',
    riverDistanceKm: 7.2,
    habitatPolygon: [
      [52.2188, -4.3612],
      [52.2178, -4.3562],
      [52.2145, -4.3552],
      [52.2142, -4.3592],
      [52.2170, -4.3622],
    ],
    boatSite: {
      lat: 52.2215,
      lng: -4.355,
      coordDisplay: '52.2215°N, 4.3550°W',
      label: 'New Quay Head Outer Ledge (Boat)',
      depthCD: 5.2,
      substrate: 'rocky_reef_kelp',
      substrateLabel: 'Inshore kelp edge & stone pier drop-off (5.2 m CD)',
      exposedSectorDeg: [350, 125],
      shelteredSectorDeg: [150, 295],
      polygon: [
        [52.2238, -4.3595],
        [52.2242, -4.3505],
        [52.2192, -4.3502],
        [52.2190, -4.3590],
      ],
    },
    commercialSite: {
      lat: 52.238,
      lng: -4.348,
      coordDisplay: '52.2380°N, 4.3480°W',
      label: 'New Quay Outer Grounds (18.2 m Shelf)',
      depthCD: 18.2,
      substrate: 'offshore_reef',
      substrateLabel: 'Sublittoral reef edge & shell-gravel creel ground (18.2 m CD)',
      exposedSectorDeg: [245, 70],
      shelteredSectorDeg: [145, 225],
      polygon: [
        [52.244, -4.356],
        [52.244, -4.339],
        [52.232, -4.339],
        [52.232, -4.356],
      ],
    },
  },
  {
    id: 'llanina-cei-bach',
    index: 2,
    name: 'Llanina Point & Cei Bach Reefs',
    welshName: 'Trwyn Llanina a Chraig Cei Bach',
    lat: 52.2125,
    lng: -4.342,
    coordDisplay: '52.2125°N, 4.3420°W',
    substrate: 'boulder_rockpool',
    substrateLabel: 'Intertidal boulder reefs & weed-filled rockpools',
    depthMinCD: 0.5,
    depthMaxCD: 5.0,
    representativeDepthCD: 0.9,
    commercialDepthCD: 13.8,
    pinLabelDir: 'right',
    seawardAspectDeg: 350,
    exposedSectorDeg: [305, 50],
    shelteredSectorDeg: [145, 270],
    maxSafeShoreSwellM: 1.15,
    shelterNotes:
      'Sheltered from S–WSW swells by New Quay headland; vulnerable to direct N/NW groundswell.',
    accessNotes:
      'Wading access across boulders from Cei Bach beach on low spring tides; strong torch required at night.',
    nearestRiver: 'Afon Aeron',
    riverDistanceKm: 6.4,
    habitatPolygon: [
      [52.2142, -4.3465],
      [52.2146, -4.3375],
      [52.2116, -4.3372],
      [52.2112, -4.3455],
    ],
    boatSite: {
      lat: 52.2185,
      lng: -4.342,
      coordDisplay: '52.2185°N, 4.3420°W',
      label: 'Llanina Reef Apron (Boat)',
      depthCD: 3.1,
      substrate: 'rocky_reef_kelp',
      substrateLabel: 'Sublittoral boulder apron & kelp channel (3.1 m CD)',
      exposedSectorDeg: [305, 55],
      shelteredSectorDeg: [150, 260],
      polygon: [
        [52.221, -4.3465],
        [52.221, -4.3365],
        [52.216, -4.3365],
        [52.216, -4.3465],
      ],
    },
    commercialSite: {
      lat: 52.234,
      lng: -4.33,
      coordDisplay: '52.2340°N, 4.3300°W',
      label: 'Llanina Offshore Bank (13.8 m Shelf)',
      depthCD: 13.8,
      substrate: 'offshore_reef',
      substrateLabel: 'Sublittoral boulder bank & coarse gravel (13.8 m CD)',
      exposedSectorDeg: [240, 60],
      shelteredSectorDeg: [130, 220],
      polygon: [
        [52.239, -4.337],
        [52.239, -4.321],
        [52.229, -4.321],
        [52.229, -4.337],
      ],
    },
  },
  {
    id: 'gilfachreda-aberarth',
    index: 3,
    name: 'Gilfachreda & Aberarth Reef Benches',
    welshName: 'Creigiau Gilfachreda ac Aberarth',
    lat: 52.238,
    lng: -4.273,
    coordDisplay: '52.2380°N, 4.2730°W',
    substrate: 'cobble_shale',
    substrateLabel: 'Shallow shale/cobble reef ledges & Fucus beds',
    depthMinCD: 0.5,
    depthMaxCD: 4.5,
    representativeDepthCD: 1.1,
    commercialDepthCD: 18.0,
    pinLabelDir: 'left',
    seawardAspectDeg: 315,
    exposedSectorDeg: [265, 25],
    shelteredSectorDeg: [95, 200],
    maxSafeShoreSwellM: 0.9,
    shelterNotes:
      'Open to WNW/NW swells; best on calm Easterlies or light SW breezes with minimal groundswell.',
    accessNotes:
      'Low-gradient shale benches accessed via Aberarth foreshore; beware fast-flooding outer runnels.',
    nearestRiver: 'Afon Aeron',
    riverDistanceKm: 0.9,
    habitatPolygon: [
      [52.2405, -4.2765],
      [52.2412, -4.2702],
      [52.2362, -4.2705],
      [52.2360, -4.2762],
    ],
    boatSite: {
      lat: 52.245,
      lng: -4.279,
      coordDisplay: '52.2450°N, 4.2790°W',
      label: 'Aberarth Outer Reef Edge (Boat)',
      depthCD: 7.1,
      substrate: 'offshore_reef',
      substrateLabel: 'Sublittoral shale reef margin & kelp fringe (7.1 m CD)',
      exposedSectorDeg: [250, 30],
      shelteredSectorDeg: [95, 195],
      polygon: [
        [52.2485, -4.2845],
        [52.2485, -4.2745],
        [52.242, -4.2745],
        [52.242, -4.2845],
      ],
    },
    commercialSite: {
      lat: 52.259,
      lng: -4.294,
      coordDisplay: '52.2590°N, 4.2940°W',
      label: 'Gilfachreda Deep Shelf (18.0 m)',
      depthCD: 18.0,
      substrate: 'offshore_reef',
      substrateLabel: 'Offshore glacial cobble & reef creel line (18.0 m CD)',
      exposedSectorDeg: [220, 40],
      shelteredSectorDeg: [80, 175],
      polygon: [
        [52.264, -4.303],
        [52.264, -4.285],
        [52.253, -4.285],
        [52.253, -4.303],
      ],
    },
  },
  {
    id: 'aberaeron-breakwaters',
    index: 4,
    name: 'Aberaeron North & South Breakwaters',
    welshName: 'Morgloddiau Aberaeron',
    lat: 52.2435,
    lng: -4.2645,
    coordDisplay: '52.2435°N, 4.2645°W',
    substrate: 'harbour_armour',
    substrateLabel: 'Rock armour boulders & harbour mouth channels',
    depthMinCD: 1.0,
    depthMaxCD: 6.0,
    representativeDepthCD: 1.9,
    commercialDepthCD: 18.4,
    pinLabelDir: 'right',
    seawardAspectDeg: 310,
    exposedSectorDeg: [255, 20],
    shelteredSectorDeg: [110, 225],
    maxSafeShoreSwellM: 1.1,
    shelterNotes:
      'Harbour lee protects inner channels from S/SSW winds; outer armour gets heavy spray in NW swells.',
    accessNotes:
      'Firm stone pier access; watch freshwater plume from Afon Aeron mouth after >15 mm 48h catchment rain.',
    nearestRiver: 'Afon Aeron',
    riverDistanceKm: 0.18,
    habitatPolygon: [
      [52.2456, -4.2672],
      [52.2458, -4.2618],
      [52.2416, -4.2622],
      [52.2418, -4.2676],
    ],
    boatSite: {
      lat: 52.25,
      lng: -4.269,
      coordDisplay: '52.2500°N, 4.2690°W',
      label: 'Aberaeron Approaches (Boat)',
      depthCD: 5.7,
      substrate: 'harbour_armour',
      substrateLabel: 'Harbour approach channel & submerged boulder shelf (5.7 m CD)',
      exposedSectorDeg: [250, 25],
      shelteredSectorDeg: [110, 210],
      polygon: [
        [52.253, -4.274],
        [52.253, -4.264],
        [52.247, -4.264],
        [52.247, -4.274],
      ],
    },
    commercialSite: {
      lat: 52.268,
      lng: -4.282,
      coordDisplay: '52.2680°N, 4.2820°W',
      label: 'Aberaeron Offshore Reef (18.4 m)',
      depthCD: 18.4,
      substrate: 'offshore_reef',
      substrateLabel: 'Offshore stony reef & deep channel potting lane (18.4 m CD)',
      exposedSectorDeg: [215, 35],
      shelteredSectorDeg: [75, 170],
      polygon: [
        [52.274, -4.291],
        [52.274, -4.273],
        [52.262, -4.273],
        [52.262, -4.291],
      ],
    },
  },
  {
    id: 'llanrhystud-platforms',
    index: 5,
    name: 'Llanrhystud Limekiln & Reef Platforms',
    welshName: 'Odyn Galch a Chreigiau Llanrhystud',
    lat: 52.3045,
    lng: -4.156,
    coordDisplay: '52.3045°N, 4.1560°W',
    substrate: 'shale_platform',
    substrateLabel: 'Broad low-tide reef platforms with deep gullies',
    depthMinCD: 0.5,
    depthMaxCD: 5.0,
    representativeDepthCD: 1.0,
    commercialDepthCD: 20.1,
    pinLabelDir: 'right',
    seawardAspectDeg: 300,
    exposedSectorDeg: [220, 30],
    shelteredSectorDeg: [65, 175],
    maxSafeShoreSwellM: 0.7,
    shelterNotes:
      'Fully exposed to SW/W/NW Atlantic swells; requires settled high pressure & swell < 0.7 m.',
    accessNotes:
      'Wide horizontal platforms extend 250 m at spring LW; serious cut-off hazard on early flood tide.',
    nearestRiver: 'Afon Aeron',
    riverDistanceKm: 10.0,
    habitatPolygon: [
      [52.3082, -4.1615],
      [52.3085, -4.1535],
      [52.3012, -4.1538],
      [52.3018, -4.1612],
    ],
    boatSite: {
      lat: 52.31,
      lng: -4.169,
      coordDisplay: '52.3100°N, 4.1690°W',
      label: 'Llanrhystud Reef Edge (Boat)',
      depthCD: 6.6,
      substrate: 'offshore_reef',
      substrateLabel: 'Outer Silurian reef drop-off & kelp ledges (6.6 m CD)',
      exposedSectorDeg: [215, 30],
      shelteredSectorDeg: [65, 170],
      polygon: [
        [52.314, -4.176],
        [52.314, -4.163],
        [52.306, -4.163],
        [52.306, -4.176],
      ],
    },
    commercialSite: {
      lat: 52.323,
      lng: -4.198,
      coordDisplay: '52.3230°N, 4.1980°W',
      label: 'Llanrhystud Outer Shelf (20.1 m)',
      depthCD: 20.1,
      substrate: 'offshore_reef',
      substrateLabel: 'Deep boulder/cobble winter prawn shelf (20.1 m CD)',
      exposedSectorDeg: [210, 35],
      shelteredSectorDeg: [65, 165],
      polygon: [
        [52.330, -4.208],
        [52.330, -4.188],
        [52.316, -4.188],
        [52.316, -4.208],
      ],
    },
  },
  {
    id: 'monks-cave-morfa-bychan',
    index: 6,
    name: "Monk's Cave & Morfa Bychan",
    welshName: 'Twll y Mynach a Morfa Bychan',
    lat: 52.371,
    lng: -4.113,
    coordDisplay: '52.3710°N, 4.1130°W',
    substrate: 'rocky_reef_kelp',
    substrateLabel: 'Rugged cliff-base reefs & deep tidal pools',
    depthMinCD: 1.0,
    depthMaxCD: 10.0,
    representativeDepthCD: 2.4,
    commercialDepthCD: 15.9,
    pinLabelDir: 'left',
    seawardAspectDeg: 285,
    exposedSectorDeg: [220, 15],
    shelteredSectorDeg: [55, 175],
    maxSafeShoreSwellM: 0.85,
    shelterNotes:
      'Cliffs shelter only from E–SSE offshore winds; open to W/SW/NW fetch across Cardigan Bay.',
    accessNotes:
      'Steep coastal path descent; only work bottom ledges around low slack in calm sea states.',
    nearestRiver: 'Afon Ystwyth',
    riverDistanceKm: 4.1,
    habitatPolygon: [
      [52.3745, -4.1172],
      [52.3748, -4.1105],
      [52.3676, -4.1112],
      [52.3678, -4.1178],
    ],
    boatSite: {
      lat: 52.374,
      lng: -4.125,
      coordDisplay: '52.3740°N, 4.1250°W',
      label: 'Morfa Bychan Sublittoral Reef (Boat)',
      depthCD: 12.9,
      substrate: 'offshore_reef',
      substrateLabel: 'Steep cliff-toe sublittoral reef wall & kelp (12.9 m CD)',
      exposedSectorDeg: [215, 20],
      shelteredSectorDeg: [55, 170],
      polygon: [
        [52.378, -4.132],
        [52.378, -4.120],
        [52.370, -4.120],
        [52.370, -4.132],
      ],
    },
    commercialSite: {
      lat: 52.384,
      lng: -4.155,
      coordDisplay: '52.3840°N, 4.1550°W',
      label: 'Morfa Bychan Deep Grounds (15.9 m)',
      depthCD: 15.9,
      substrate: 'offshore_reef',
      substrateLabel: 'Offshore shale ridge & coarse gravel creel line (15.9 m CD)',
      exposedSectorDeg: [210, 30],
      shelteredSectorDeg: [55, 165],
      polygon: [
        [52.391, -4.165],
        [52.391, -4.145],
        [52.377, -4.145],
        [52.377, -4.165],
      ],
    },
  },
  {
    id: 'aberystwyth-reefs-harbour',
    index: 7,
    name: 'Aberystwyth South Reefs, Harbour & Constitution Hill',
    welshName: 'Creigiau De Aberystwyth a Chraiglais',
    lat: 52.4165,
    lng: -4.089,
    coordDisplay: '52.4125°N–52.4235°N, 4.0865°W–4.0910°W',
    substrate: 'shale_platform',
    substrateLabel:
      'Ordovician/Silurian shale reef ledges, kelp beds & harbour rock armour',
    depthMinCD: 0.5,
    depthMaxCD: 9.0,
    representativeDepthCD: 1.6,
    commercialDepthCD: 13.1,
    pinLabelDir: 'right',
    seawardAspectDeg: 280,
    exposedSectorDeg: [215, 30],
    shelteredSectorDeg: [60, 185],
    maxSafeShoreSwellM: 0.9,
    shelterNotes:
      'South breakwater provides partial S/SSW lee; Castle Point & Consti Hill reefs are exposed to W/NW swell.',
    accessNotes:
      'Work Castle Point gullies (52.4138°N) & Consti ledges (52.4235°N) on spring lows; monitor Ystwyth/Rheidol runoff.',
    nearestRiver: 'Afon Rheidol',
    riverDistanceKm: 0.9,
    habitatPolygon: [
      [52.4245, -4.0925],
      [52.4245, -4.0858],
      [52.4112, -4.0885],
      [52.4112, -4.0942],
    ],
    boatSite: {
      lat: 52.4165,
      lng: -4.102,
      coordDisplay: '52.4165°N, 4.1020°W',
      label: 'Aberystwyth Outer Reefs (Boat)',
      depthCD: 4.8,
      substrate: 'rocky_reef_kelp',
      substrateLabel: 'Castle Point outer reef gullies & harbour approaches (4.8 m CD)',
      exposedSectorDeg: [215, 30],
      shelteredSectorDeg: [65, 175],
      polygon: [
        [52.422, -4.108],
        [52.422, -4.096],
        [52.411, -4.096],
        [52.411, -4.108],
      ],
    },
    commercialSite: {
      lat: 52.422,
      lng: -4.138,
      coordDisplay: '52.4220°N, 4.1380°W',
      label: 'Aberystwyth Patches (13.1 m Shelf)',
      depthCD: 13.1,
      substrate: 'offshore_reef',
      substrateLabel: 'Aberystwyth Patches offshore reef & stony grounds (13.1 m CD)',
      exposedSectorDeg: [205, 35],
      shelteredSectorDeg: [65, 165],
      polygon: [
        [52.430, -4.148],
        [52.430, -4.128],
        [52.414, -4.128],
        [52.414, -4.148],
      ],
    },
  },
];

/**
 * Returns mode-specific operational coordinates, depth, substrate, polygon, and shelter sector
 * so Boat and Industrial Coastal marks sit genuinely offshore in 4-13 m and 13-20 m water.
 */
export function getHotspotOperationalSite(
  spot: Hotspot,
  mode: FieldMode
): OperationalSite {
  if (mode === 'boat') return spot.boatSite;
  if (mode === 'commercial') return spot.commercialSite;
  return {
    lat: spot.lat,
    lng: spot.lng,
    coordDisplay: spot.coordDisplay,
    label: spot.name,
    depthCD: spot.representativeDepthCD,
    substrate: spot.substrate,
    substrateLabel: spot.substrateLabel,
    exposedSectorDeg: spot.exposedSectorDeg,
    shelteredSectorDeg: spot.shelteredSectorDeg,
    polygon: spot.habitatPolygon,
  };
}

/** Haversine distance in kilometres */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isInsideCorridor(lat: number, lng: number): boolean {
  return (
    lat >= CORRIDOR_BOUNDS.minLat &&
    lat <= CORRIDOR_BOUNDS.maxLat &&
    lng >= CORRIDOR_BOUNDS.minLng &&
    lng <= CORRIDOR_BOUNDS.maxLng
  );
}

export function clampToCorridor(lat: number, lng: number): [number, number] {
  return [
    Math.max(CORRIDOR_BOUNDS.minLat, Math.min(CORRIDOR_BOUNDS.maxLat, lat)),
    Math.max(CORRIDOR_BOUNDS.minLng, Math.min(CORRIDOR_BOUNDS.maxLng, lng)),
  ];
}

export function formatCoordPair(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${ns}, ${Math.abs(lng).toFixed(4)}°${ew}`;
}

export function nearestRiverMouth(lat: number, lng: number): {
  river: RiverName;
  distanceKm: number;
  flowWeight: number;
} {
  let best = RIVER_MOUTHS[0];
  let bestDist = Infinity;
  for (const r of RIVER_MOUTHS) {
    const d = haversineKm(lat, lng, r.lat, r.lng);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return { river: best.name, distanceKm: bestDist, flowWeight: best.flowWeight };
}

/** Point-in-polygon check for reef habitat overlays */
function pointInPoly(lat: number, lng: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > lng !== yj > lng &&
      lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface InferredCoastalContext {
  matchedHotspot?: Hotspot;
  substrate: SubstrateType;
  substrateLabel: string;
  seawardAspectDeg: number;
  exposedSectorDeg: [number, number];
  shelteredSectorDeg: [number, number];
  nearestRiver: RiverName;
  riverDistanceKm: number;
}

/**
 * Determines local substrate, coastal aspect, and shelter arc for ANY clicked
 * coordinate within the New Quay - Aberystwyth corridor.
 */
export function inferCoastalContext(
  lat: number,
  lng: number,
  chartDatumDepthM: number
): InferredCoastalContext {
  const riverInfo = nearestRiverMouth(lat, lng);

  let closestSpot = HOTSPOTS[0];
  let closestDist = Infinity;
  for (const spot of HOTSPOTS) {
    const d = haversineKm(lat, lng, spot.lat, spot.lng);
    if (d < closestDist) {
      closestDist = d;
      closestSpot = spot;
    }
    if (pointInPoly(lat, lng, spot.habitatPolygon)) {
      return {
        matchedHotspot: d <= 0.6 ? spot : undefined,
        substrate: spot.substrate,
        substrateLabel: spot.substrateLabel,
        seawardAspectDeg: spot.seawardAspectDeg,
        exposedSectorDeg: spot.exposedSectorDeg,
        shelteredSectorDeg: spot.shelteredSectorDeg,
        nearestRiver: riverInfo.river,
        riverDistanceKm: riverInfo.distanceKm,
      };
    }
    if (pointInPoly(lat, lng, spot.commercialSite.polygon)) {
      return {
        substrate: spot.commercialSite.substrate,
        substrateLabel: spot.commercialSite.substrateLabel,
        seawardAspectDeg: spot.seawardAspectDeg,
        exposedSectorDeg: spot.commercialSite.exposedSectorDeg,
        shelteredSectorDeg: spot.commercialSite.shelteredSectorDeg,
        nearestRiver: riverInfo.river,
        riverDistanceKm: riverInfo.distanceKm,
      };
    }
  }

  if (closestDist <= 0.35) {
    return {
      matchedHotspot: closestSpot,
      substrate: closestSpot.substrate,
      substrateLabel: closestSpot.substrateLabel,
      seawardAspectDeg: closestSpot.seawardAspectDeg,
      exposedSectorDeg: closestSpot.exposedSectorDeg,
      shelteredSectorDeg: closestSpot.shelteredSectorDeg,
      nearestRiver: riverInfo.river,
      riverDistanceKm: riverInfo.distanceKm,
    };
  }

  const isNewQuayInnerLee = lat < 52.226 && lng < -4.328;
  const isNewQuayOuterLee =
    !isNewQuayInnerLee && lat < 52.248 && lng < -4.325;
  const seawardAspectDeg = isNewQuayInnerLee
    ? 40
    : isNewQuayOuterLee
      ? 355
      : lat < 52.28
        ? 315
        : lat < 52.35
          ? 300
          : 282;

  const exposedSectorDeg: [number, number] = isNewQuayInnerLee
    ? [345, 120]
    : isNewQuayOuterLee
      ? [255, 70]
      : [(seawardAspectDeg - 65 + 360) % 360, (seawardAspectDeg + 65) % 360];
  const shelteredSectorDeg: [number, number] = isNewQuayInnerLee
    ? [140, 315]
    : isNewQuayOuterLee
      ? [145, 230]
      : [
          (exposedSectorDeg[1] + 20) % 360,
          (exposedSectorDeg[0] - 20 + 360) % 360,
        ];

  const slopeMPerKm = sampleLocalBathymetrySlope(lat, lng);

  let substrate: SubstrateType;
  let substrateLabel: string;
  if (
    chartDatumDepthM <= 5.5 &&
    (closestDist <= 1.1 || slopeMPerKm >= 7.0)
  ) {
    substrate = 'rocky_reef_kelp';
    substrateLabel = 'Inshore reef fringe & Laminaria kelp zone';
  } else if (
    chartDatumDepthM > 5.5 &&
    chartDatumDepthM <= 25.0 &&
    (closestDist <= 1.8 || slopeMPerKm >= 5.8)
  ) {
    substrate = 'offshore_reef';
    substrateLabel = 'Sublittoral reef drop-off & stony creel ledge';
  } else if (
    chartDatumDepthM <= 24.0 &&
    (closestDist <= 2.5 || slopeMPerKm >= 4.6)
  ) {
    substrate = 'cobble_shale';
    substrateLabel = 'Mixed cobble, shale outcrops & gravel margin';
  } else {
    substrate = 'sand_shingle';
    substrateLabel = 'Open bay sand & shifting shingle plain';
  }

  return {
    substrate,
    substrateLabel,
    seawardAspectDeg,
    exposedSectorDeg,
    shelteredSectorDeg,
    nearestRiver: riverInfo.river,
    riverDistanceKm: riverInfo.distanceKm,
  };
}

/**
 * Generates an accurate coastal/offshore place label for any dynamically discovered
 * prawn concentration point inside the New Quay - Aberystwyth corridor.
 */
export function describeCorridorLocation(
  lat: number,
  lng: number,
  chartDatumDepthM: number
): string {
  let closest = HOTSPOTS[0];
  let bestD = Infinity;
  for (const s of HOTSPOTS) {
    const d = haversineKm(lat, lng, s.lat, s.lng);
    if (d < bestD) {
      bestD = d;
      closest = s;
    }
  }

  const baseShort = closest.name
    .replace(' & Stone Pier', '')
    .replace(' & Cei Bach Reefs', '')
    .replace(' & Aberarth Reef Benches', '')
    .replace(' North & South Breakwaters', '')
    .replace(' Limekiln & Reef Platforms', '')
    .replace(' & Morfa Bychan', '')
    .replace(' South Reefs, Harbour & Constitution Hill', '');

  if (bestD <= 0.35 && chartDatumDepthM <= 4.5) {
    return closest.name;
  }
  if (chartDatumDepthM >= 10) {
    return `${baseShort} Outer Shelf (${chartDatumDepthM.toFixed(1)}m)`;
  }
  if (chartDatumDepthM >= 4) {
    return `${baseShort} Reef Edge (${chartDatumDepthM.toFixed(1)}m)`;
  }
  if (chartDatumDepthM >= 0.3) {
    return `${baseShort} Shallows (${chartDatumDepthM.toFixed(1)}m)`;
  }
  return `${baseShort} Intertidal`;
}
