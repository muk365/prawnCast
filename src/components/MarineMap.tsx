import L from 'leaflet';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Compass,
  Crosshair,
  Flame,
  HelpCircle,
  Layers,
  MapPin,
  Navigation,
  ShieldCheck,
  SlidersHorizontal,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { BATHY_GRID } from '../data/bathymetryGrid';
import {
  CORRIDOR_BOUNDS,
  HOTSPOTS,
  RIVER_MOUTHS,
  clampToCorridor,
  formatCoordPair,
  getHotspotOperationalSite,
} from '../data/corridor';
import {
  EMODNET_WMS_URL,
  interpolateWeatherAt,
} from '../services/marineDataService';
import type {
  DynamicPeakPoint,
  FieldMode,
  HeatmapHorizonHours,
  LocationEvaluation,
  MarineGridPoint,
  WeeklyHeatmapData,
} from '../types/marine';
import {
  formatCompassCard,
  formatUkDayShort,
  formatUkTime,
  getScoreColor,
} from '../utils/timeFormat';
import {
  formatLength,
  formatLengthCompact,
  formatMetricText,
  type LengthUnit,
} from '../utils/units';

export type BasemapId =
  | 'esri-dark'
  | 'esri-ocean'
  | 'osm-dark'
  | 'offline-bathy'
  | 'carto-key'
  | 'custom';

export interface MapLayerToggles {
  bathymetry: boolean;
  habitats: boolean;
  vectors: boolean;
  hotspots: boolean;
  seamarks: boolean;
}

interface MarineMapProps {
  mode: FieldMode;
  unit: LengthUnit;
  gridPoints: MarineGridPoint[];
  hourIdx: number;
  dynamicPeaks: DynamicPeakPoint[];
  activeEvaluation: LocationEvaluation | null;
  selectedPeakId: string | null;
  customCoord: { lat: number; lng: number } | null;
  weeklyHeatmap: WeeklyHeatmapData | null;
  layers: MapLayerToggles;
  onToggleLayer: (key: keyof MapLayerToggles) => void;
  onSelectPeak: (peak: DynamicPeakPoint) => void;
  onSelectCustomCoord: (lat: number, lng: number) => void;
  onClearCustomCoord: () => void;
  onGenerateHeatmap: (horizonHours: HeatmapHorizonHours) => void;
  onClearHeatmap: () => void;
}

const VECTOR_STATIONS = [
  { name: 'New Quay Off.', lat: 52.238, lng: -4.382 },
  { name: 'Aberaeron Off.', lat: 52.266, lng: -4.298 },
  { name: 'Llanrhystud Off.', lat: 52.322, lng: -4.198 },
  { name: 'Morfa Bychan Off.', lat: 52.376, lng: -4.152 },
  { name: 'Aberystwyth Off.', lat: 52.426, lng: -4.128 },
];

const CUSTOM_TILE_STORAGE_KEY = 'prawncast_custom_tile_url';
const CARTO_KEY_STORAGE_KEY = 'prawncast_carto_api_key';

/**
 * Generates an offline data-URI canvas raster of the 111x78 EMODnet bathymetry & coastline
 * grid so the coastline and sea contours render even if all external tile servers are blocked.
 */
function buildOfflineCoastBathyDataUrl(): string {
  const { width, height, elevations } = BATHY_GRID;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const elev = elevations[i]; // negative = underwater, positive = drying/land
    const p = i * 4;
    if (elev > 5.0) {
      // Ceredigion coastal land / cliffs
      const shade = Math.min(48, 20 + Math.round(elev * 0.16));
      img.data[p] = shade - 4;
      img.data[p + 1] = shade + 2;
      img.data[p + 2] = shade + 10;
      img.data[p + 3] = 255;
    } else if (elev > 0) {
      // Intertidal foreshore (0..5m above LAT)
      img.data[p] = 18;
      img.data[p + 1] = 44;
      img.data[p + 2] = 62;
      img.data[p + 3] = 255;
    } else {
      // Subtidal Cardigan Bay bathymetry shading (0 to -30m)
      const depth = -elev;
      const t = Math.min(1, depth / 28);
      img.data[p] = Math.round(10 - t * 6);
      img.data[p + 1] = Math.round(48 - t * 32);
      img.data[p + 2] = Math.round(78 - t * 36);
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function MarineMap({
  mode,
  unit,
  gridPoints,
  hourIdx,
  dynamicPeaks,
  activeEvaluation,
  selectedPeakId,
  customCoord,
  weeklyHeatmap,
  layers,
  onToggleLayer,
  onSelectPeak,
  onSelectCustomCoord,
  onClearCustomCoord,
  onGenerateHeatmap,
  onClearHeatmap,
}: MarineMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapGroupRef = useRef<L.LayerGroup | null>(null);
  const seamarkGroupRef = useRef<L.LayerGroup | null>(null);
  const bathyGroupRef = useRef<L.LayerGroup | null>(null);
  const heatmapGroupRef = useRef<L.LayerGroup | null>(null);
  const heatmapOverlayRef = useRef<L.ImageOverlay | null>(null);
  const habitatGroupRef = useRef<L.LayerGroup | null>(null);
  const vectorGroupRef = useRef<L.LayerGroup | null>(null);
  const hotspotGroupRef = useRef<L.LayerGroup | null>(null);
  const customPinGroupRef = useRef<L.LayerGroup | null>(null);

  const [basemap, setBasemap] = useState<BasemapId>('esri-dark');
  const [cartoApiKey, setCartoApiKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem(CARTO_KEY_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [customTileUrl, setCustomTileUrl] = useState<string>(() => {
    try {
      return window.localStorage.getItem(CUSTOM_TILE_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [showMobileLayers, setShowMobileLayers] = useState(false);
  const [showTileHelp, setShowTileHelp] = useState(false);
  const [tileErrorCount, setTileErrorCount] = useState(0);

  const onSelectCoordRef = useRef(onSelectCustomCoord);
  const onSelectPeakRef = useRef(onSelectPeak);

  useEffect(() => {
    onSelectCoordRef.current = onSelectCustomCoord;
    onSelectPeakRef.current = onSelectPeak;
  }, [onSelectCustomCoord, onSelectPeak]);

  const offlineCoastUrl = useMemo(() => buildOfflineCoastBathyDataUrl(), []);

  // Initialize Leaflet map strictly bounded to New Quay - Aberystwyth corridor
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const strictBounds = L.latLngBounds(
      [CORRIDOR_BOUNDS.minLat, CORRIDOR_BOUNDS.minLng],
      [CORRIDOR_BOUNDS.maxLat, CORRIDOR_BOUNDS.maxLng]
    );
    const maxPanBounds = L.latLngBounds(
      [CORRIDOR_BOUNDS.minLat - 0.015, CORRIDOR_BOUNDS.minLng - 0.025],
      [CORRIDOR_BOUNDS.maxLat + 0.015, CORRIDOR_BOUNDS.maxLng + 0.025]
    );

    const map = L.map(containerRef.current, {
      center: [52.318, -4.225],
      zoom: 11,
      minZoom: 10,
      maxZoom: 17,
      maxBounds: maxPanBounds,
      maxBoundsViscosity: 1.0,
      zoomControl: false,
      preferCanvas: true,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Offline bathymetric raster underlay (always renders Cardigan Bay coast/depth)
    const underlayPane = map.createPane('offlineUnderlayPane');
    underlayPane.style.zIndex = '150';
    underlayPane.style.pointerEvents = 'none';
    if (offlineCoastUrl) {
      L.imageOverlay(offlineCoastUrl, strictBounds, {
        pane: 'offlineUnderlayPane',
        opacity: 0.95,
      }).addTo(map);
    }

    const basemapGroup = L.layerGroup().addTo(map);

    // Custom pane for bathymetry WMS so it layers cleanly above dark basemap
    const bathyPane = map.createPane('bathyPane');
    bathyPane.style.zIndex = '250';
    bathyPane.style.pointerEvents = 'none';

    const heatmapPane = map.createPane('heatmapPane');
    heatmapPane.style.zIndex = '258';
    heatmapPane.style.pointerEvents = 'none';

    const seamarkPane = map.createPane('seamarkPane');
    seamarkPane.style.zIndex = '270';
    seamarkPane.style.pointerEvents = 'none';

    // Corridor boundary frame
    L.rectangle(strictBounds, {
      color: '#22d3ee',
      weight: 1,
      opacity: 0.35,
      dashArray: '6 6',
      fill: false,
      interactive: false,
    }).addTo(map);

    const bathyGroup = L.layerGroup().addTo(map);
    const heatmapGroup = L.layerGroup().addTo(map);
    const seamarkGroup = L.layerGroup().addTo(map);
    const habitatGroup = L.layerGroup().addTo(map);
    const vectorGroup = L.layerGroup().addTo(map);
    const hotspotGroup = L.layerGroup().addTo(map);
    const customPinGroup = L.layerGroup().addTo(map);

    // Wire EMODnet WMS bathymetry shading + contours (100% keyless)
    L.tileLayer
      .wms(EMODNET_WMS_URL, {
        layers: 'emodnet:mean_multicolour',
        format: 'image/png',
        transparent: true,
        opacity: 0.35,
        pane: 'bathyPane',
      })
      .addTo(bathyGroup);

    L.tileLayer
      .wms(EMODNET_WMS_URL, {
        layers: 'emodnet:contours',
        format: 'image/png',
        transparent: true,
        opacity: 0.8,
        pane: 'bathyPane',
      })
      .addTo(bathyGroup);

    // OpenSeaMap Seamarks (harbour buoys & coastal beacons, 100% keyless)
    L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      pane: 'seamarkPane',
      opacity: 0.9,
      maxZoom: 18,
    }).addTo(seamarkGroup);

    map.fitBounds(strictBounds, { padding: [14, 14] });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const [cLat, cLng] = clampToCorridor(e.latlng.lat, e.latlng.lng);
      onSelectCoordRef.current(
        Math.round(cLat * 10000) / 10000,
        Math.round(cLng * 10000) / 10000
      );
    });

    mapRef.current = map;
    basemapGroupRef.current = basemapGroup;
    seamarkGroupRef.current = seamarkGroup;
    bathyGroupRef.current = bathyGroup;
    heatmapGroupRef.current = heatmapGroup;
    habitatGroupRef.current = habitatGroup;
    vectorGroupRef.current = vectorGroup;
    hotspotGroupRef.current = hotspotGroup;
    customPinGroupRef.current = customPinGroup;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      heatmapOverlayRef.current = null;
    };
  }, [offlineCoastUrl]);

  // Switch Basemap Layer dynamically (zero CARTO watermark by default)
  useEffect(() => {
    const grp = basemapGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    setTileErrorCount(0);

    if (basemap === 'offline-bathy') return;

    const addLayer = (layer: L.TileLayer) => {
      layer.on('tileerror', () => setTileErrorCount((c) => c + 1));
      layer.addTo(grp);
    };

    if (basemap === 'esri-ocean') {
      addLayer(
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
          {
            attribution: '&copy; Esri Ocean | EMODnet Bathymetry | Open-Meteo',
            className: 'esri-ocean-dark',
            maxZoom: 16,
          }
        )
      );
      addLayer(
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}',
          {
            className: 'esri-ocean-dark',
            maxZoom: 16,
          }
        )
      );
      return;
    }

    if (basemap === 'osm-dark') {
      addLayer(
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap | EMODnet Bathymetry | Open-Meteo',
          className: 'osm-dark-tiles',
          maxZoom: 19,
        })
      );
      return;
    }

    if (basemap === 'carto-key' && cartoApiKey.trim().length > 4) {
      addLayer(
        L.tileLayer(
          `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?api_key=${encodeURIComponent(cartoApiKey.trim())}`,
          {
            attribution: '&copy; OSM &copy; CARTO | EMODnet Bathymetry | Open-Meteo',
            subdomains: 'abcd',
            maxZoom: 19,
          }
        )
      );
      return;
    }

    if (basemap === 'custom' && customTileUrl.trim().length > 10) {
      addLayer(
        L.tileLayer(customTileUrl.trim(), {
          attribution: 'Custom Tile Provider | EMODnet | Open-Meteo',
          maxZoom: 18,
        })
      );
      return;
    }

    // Default: Esri Dark Gray Canvas + Place Labels (100% free, no API key, no watermark)
    addLayer(
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: '&copy; Esri | EMODnet Bathymetry | Open-Meteo',
          maxZoom: 16,
        }
      )
    );
    addLayer(
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 16,
        }
      )
    );
  }, [basemap, cartoApiKey, customTileUrl]);

  // Toggle Bathymetry & Seamark layers
  useEffect(() => {
    const map = mapRef.current;
    const bathy = bathyGroupRef.current;
    const seamark = seamarkGroupRef.current;
    if (!map) return;

    if (bathy) {
      if (layers.bathymetry && !map.hasLayer(bathy)) bathy.addTo(map);
      if (!layers.bathymetry && map.hasLayer(bathy)) map.removeLayer(bathy);
    }
    if (seamark) {
      if (layers.seamarks && !map.hasLayer(seamark)) seamark.addTo(map);
      if (!layers.seamarks && map.hasLayer(seamark)) map.removeLayer(seamark);
    }
  }, [layers.bathymetry, layers.seamarks]);

  // Render Spatial Heatmap Overlay (updates image in place without flicker during Play)
  useEffect(() => {
    const grp = heatmapGroupRef.current;
    if (!grp) return;

    if (!weeklyHeatmap || !weeklyHeatmap.imageDataUrl) {
      if (heatmapOverlayRef.current) {
        grp.removeLayer(heatmapOverlayRef.current);
        heatmapOverlayRef.current = null;
      }
      return;
    }

    if (heatmapOverlayRef.current) {
      heatmapOverlayRef.current.setUrl(weeklyHeatmap.imageDataUrl);
      return;
    }

    const bounds = L.latLngBounds(
      [CORRIDOR_BOUNDS.minLat, CORRIDOR_BOUNDS.minLng],
      [CORRIDOR_BOUNDS.maxLat, CORRIDOR_BOUNDS.maxLng]
    );
    const overlay = L.imageOverlay(weeklyHeatmap.imageDataUrl, bounds, {
      pane: 'heatmapPane',
      opacity: 0.88,
    }).addTo(grp);
    heatmapOverlayRef.current = overlay;
  }, [weeklyHeatmap]);

  // Render Mode-Aware Rocky Reef / Potting Habitat Zones & River Plumes
  useEffect(() => {
    const map = mapRef.current;
    const grp = habitatGroupRef.current;
    if (!map || !grp) return;
    grp.clearLayers();
    if (!layers.habitats) return;

    for (const spot of HOTSPOTS) {
      const opSite = getHotspotOperationalSite(spot, mode);
      const zoneColor =
        mode === 'commercial'
          ? '#f59e0b'
          : mode === 'boat'
            ? '#22d3ee'
            : '#10b981';

      const poly = L.polygon(opSite.polygon, {
        color: zoneColor,
        weight: 1.5,
        opacity: 0.8,
        dashArray: '4 3',
        fillColor: zoneColor,
        fillOpacity: 0.18,
      });
      poly.bindTooltip(
        `<div class="text-xs"><strong>${opSite.label}</strong><br/><span style="font-family:monospace;color:#94a3b8;font-size:10px;">GPS: ${formatCoordPair(opSite.lat, opSite.lng)}</span><br/><span class="text-cyan-300">${formatMetricText(opSite.substrateLabel, unit)}</span><br/>Chart Datum: ${formatLength(opSite.depthCD, unit, 1, 1)}</div>`,
        { sticky: true }
      );
      poly.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectCoordRef.current(
          Math.round(opSite.lat * 10000) / 10000,
          Math.round(opSite.lng * 10000) / 10000
        );
      });
      poly.addTo(grp);

      // Draw tether line from shore headland out to offshore Boat/Industrial ground
      if (mode !== 'shore') {
        L.polyline(
          [
            [spot.lat, spot.lng],
            [opSite.lat, opSite.lng],
          ],
          {
            color: zoneColor,
            weight: 1,
            opacity: 0.45,
            dashArray: '3 4',
            interactive: false,
          }
        ).addTo(grp);
        L.circleMarker([spot.lat, spot.lng], {
          radius: 2.5,
          color: '#64748b',
          fillColor: '#94a3b8',
          fillOpacity: 0.7,
          interactive: false,
        }).addTo(grp);
      }
    }

    for (const river of RIVER_MOUTHS) {
      const w =
        gridPoints.length > 0
          ? interpolateWeatherAt(gridPoints, river.lat, river.lng, hourIdx)
          : null;
      const rain48 = w?.rain48hMm ?? 0;
      const plumeRadiusM =
        rain48 > 10 ? Math.min(1800, 350 + rain48 * 42) : 280;
      const plumeActive = rain48 > 10;

      L.circle([river.lat, river.lng], {
        radius: plumeRadiusM,
        color: plumeActive ? '#f59e0b' : '#38bdf8',
        weight: 1,
        opacity: plumeActive ? 0.65 : 0.3,
        dashArray: '3 4',
        fillColor: plumeActive ? '#f59e0b' : '#0284c7',
        fillOpacity: plumeActive ? 0.14 : 0.06,
        interactive: false,
      }).addTo(grp);

      L.circleMarker([river.lat, river.lng], {
        radius: 3.5,
        color: '#e0f2fe',
        weight: 1,
        fillColor: plumeActive ? '#fbbf24' : '#38bdf8',
        fillOpacity: 0.9,
      })
        .bindTooltip(
          `<div class="text-xs"><strong>${river.name} Outflow</strong><br/>48h Rain: ${rain48.toFixed(1)} mm ${plumeActive ? '(Freshwater Plume Active)' : '(Low Runoff)'}</div>`
        )
        .addTo(grp);
    }
  }, [layers.habitats, gridPoints, hourIdx, mode, unit]);

  // Render Live Wind & Swell Vectors
  useEffect(() => {
    const grp = vectorGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!layers.vectors || gridPoints.length === 0) return;

    for (const st of VECTOR_STATIONS) {
      const w = interpolateWeatherAt(gridPoints, st.lat, st.lng, hourIdx);
      const swellTravelDeg = (w.swellDirDeg + 180) % 360;
      const windTravelDeg = (w.windDirDeg + 180) % 360;

      const html = `
        <div style="position:relative;width:64px;height:64px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
          <svg width="52" height="52" viewBox="0 0 56 56" style="overflow:visible;">
            <g transform="rotate(${swellTravelDeg}, 28, 28)">
              <line x1="28" y1="44" x2="28" y2="12" stroke="#22d3ee" stroke-width="2.5" stroke-linecap="round" />
              <polygon points="28,5 23,15 33,15" fill="#22d3ee" />
            </g>
            <g transform="rotate(${windTravelDeg}, 28, 28)">
              <line x1="28" y1="41" x2="28" y2="14" stroke="#fbbf24" stroke-width="1.6" stroke-dasharray="3 2" />
              <polygon points="28,9 24.5,16 31.5,16" fill="#fbbf24" />
            </g>
          </svg>
          <div style="position:absolute;bottom:-10px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(5,11,20,0.88);border:1px solid #1e3250;border-radius:4px;padding:0 4px;font-size:9px;line-height:13px;color:#cbd5e1;font-weight:600;">
            <span style="color:#22d3ee;">${formatLengthCompact(w.waveHeightM, unit, 1, 1)}</span> · <span style="color:#fbbf24;">${Math.round(w.windSpeedKmh)}k</span>
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'prawn-vector-icon',
        html,
        iconSize: [64, 64],
        iconAnchor: [32, 32],
      });
      L.marker([st.lat, st.lng], { icon, interactive: false }).addTo(grp);
    }
  }, [layers.vectors, gridPoints, hourIdx, unit]);

  // Render 15-20 Dynamically Placed Peak Prawn Lines (#1..#18)
  useEffect(() => {
    const grp = hotspotGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!layers.hotspots) return;

    for (const peak of dynamicPeaks) {
      const ev = peak.evaluation;
      const score = ev.breakdown.total;
      const color = getScoreColor(score);
      const isSelected = selectedPeakId === peak.id && !customCoord;
      const isSheltered = ev.breakdown.swellWindShelter.isSheltered;
      const showTextPill = peak.rank <= 5 || isSelected;

      const shortName = peak.label.replace(/\s*\([^)]*\)/, '').trim();
      const depthSuffix =
        mode === 'shore'
          ? formatLengthCompact(peak.chartDatumDepthM, unit, 1, 1)
          : formatLengthCompact(peak.chartDatumDepthM, unit, 0, 0);

      let icon: L.DivIcon;
      if (showTextPill) {
        const labelHtml = `
          <div style="
            background:rgba(7,15,28,0.92);
            border:1px solid ${isSelected ? '#22d3ee' : '#1e3250'};
            border-radius:6px;
            padding:2px 6px;
            white-space:nowrap;
            box-shadow:0 4px 12px rgba(0,0,0,0.65);
          ">
            <div style="font-size:10px;font-weight:700;color:#f1f5f9;line-height:1.2;display:flex;align-items:center;gap:4px;">
              <span style="color:#fbbf24;">#${peak.rank}</span> ${shortName} <span style="color:#38bdf8;font-size:9px;">${depthSuffix}</span>
              ${isSheltered ? '<span style="color:#34d399;font-size:9px;">● LEE</span>' : ''}
            </div>
            <div style="font-size:8.5px;font-family:monospace;color:#94a3b8;line-height:1.15;margin-top:1px;">
              ${formatCoordPair(peak.lat, peak.lng)}
            </div>
          </div>
        `;

        const badgeHtml = `
          <div style="
            width:30px;height:30px;border-radius:9999px;flex-shrink:0;
            background:#07101f;
            border:2.5px solid ${color};
            box-shadow:${isSelected ? `0 0 0 4px rgba(34,211,238,0.35), 0 0 16px ${color}` : `0 4px 12px rgba(0,0,0,0.8)`};
            display:flex;align-items:center;justify-content:center;
          ">
            <span style="font-size:11px;font-weight:800;line-height:1;color:${color};">${score}</span>
          </div>
        `;

        const isLeft = peak.pinLabelDir === 'left';
        const html = isLeft
          ? `<div style="display:flex;align-items:center;justify-content:flex-end;gap:4px;width:205px;cursor:pointer;">${labelHtml}${badgeHtml}</div>`
          : `<div style="display:flex;align-items:center;justify-content:flex-start;gap:4px;width:205px;cursor:pointer;">${badgeHtml}${labelHtml}</div>`;

        icon = L.divIcon({
          className: 'prawn-pin-icon',
          html,
          iconSize: [205, 36],
          iconAnchor: isLeft ? [190, 18] : [15, 18],
        });
      } else {
        // Compact ranked creel-line marker for #6..#18 to keep all 18 lines crisp and legible
        const html = `
          <div style="position:relative;width:28px;height:28px;cursor:pointer;">
            <div style="
              width:26px;height:26px;border-radius:9999px;
              background:rgba(7,16,31,0.92);
              border:2px solid ${color};
              box-shadow:0 3px 10px rgba(0,0,0,0.75);
              display:flex;align-items:center;justify-content:center;
            ">
              <span style="font-size:10px;font-weight:800;line-height:1;color:${color};">${score}</span>
            </div>
            <div style="
              position:absolute;top:-5px;right:-6px;
              background:#0b1628;border:1px solid #334155;border-radius:4px;
              padding:0 3px;font-size:8px;font-weight:700;line-height:12px;color:#fbbf24;
            ">#${peak.rank}</div>
          </div>
        `;
        icon = L.divIcon({
          className: 'prawn-pin-icon',
          html,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
      }

      const marker = L.marker([peak.lat, peak.lng], {
        icon,
        zIndexOffset: isSelected ? 950 : 600 - peak.rank * 10,
      });

      marker.bindTooltip(
        `<div class="text-xs"><strong>Line #${peak.rank} · ${formatMetricText(peak.label, unit)}</strong><br/><span style="font-family:monospace;color:#94a3b8;font-size:10px;">GPS: ${formatCoordPair(peak.lat, peak.lng)}</span><br/>Score: <strong style="color:${color}">${score}/100</strong> · ${depthSuffix} CD${isSheltered ? ' · Sheltered Lee' : ''}</div>`,
        { direction: 'top', offset: [0, -14] }
      );

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectPeakRef.current(peak);
      });
      marker.addTo(grp);
    }
  }, [layers.hotspots, dynamicPeaks, selectedPeakId, customCoord, mode, unit]);

  // Render Click-Anywhere Crosshair Marker
  useEffect(() => {
    const grp = customPinGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!customCoord) return;

    const score = activeEvaluation?.breakdown.total ?? 0;
    const color = getScoreColor(score);
    const html = `
      <div style="position:relative;width:36px;height:36px;transform:translate(-18px,-18px);pointer-events:none;">
        <div style="position:absolute;inset:0;border-radius:9999px;border:2px solid #22d3ee;background:rgba(34,211,238,0.16);box-shadow:0 0 18px rgba(34,211,238,0.5);"></div>
        <div style="position:absolute;left:50%;top:50%;width:8px;height:8px;transform:translate(-50%,-50%);border-radius:9999px;background:${color};border:1.5px solid #050b14;"></div>
      </div>
    `;
    const icon = L.divIcon({
      className: 'prawn-custom-pin',
      html,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
    L.marker([customCoord.lat, customCoord.lng], {
      icon,
      zIndexOffset: 1000,
    }).addTo(grp);
  }, [customCoord, activeEvaluation]);

  const handleSaveCartoKey = (val: string) => {
    setCartoApiKey(val);
    try {
      window.localStorage.setItem(CARTO_KEY_STORAGE_KEY, val);
    } catch {
      // Ignore storage errors
    }
    if (val.trim().length > 4) {
      setBasemap('carto-key');
    }
  };

  const handleSaveCustomTileUrl = (val: string) => {
    setCustomTileUrl(val);
    try {
      window.localStorage.setItem(CUSTOM_TILE_STORAGE_KEY, val);
    } catch {
      // Ignore storage quota errors
    }
    if (val.trim().length > 10) {
      setBasemap('custom');
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#040913]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Mobile Compact Layer Toggle Button (avoids overlapping bottom inspector on narrow screens) */}
      <div className="pointer-events-auto absolute top-2.5 left-2.5 z-[460] flex items-center gap-1.5 md:hidden">
        <button
          type="button"
          onClick={() => setShowMobileLayers((s) => !s)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/90 bg-[#081222]/95 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 shadow-lg backdrop-blur-md"
        >
          <Layers className="h-3.5 w-3.5 text-cyan-400" />
          <span>Chart Layers</span>
        </button>
        <button
          type="button"
          onClick={() => setShowTileHelp((s) => !s)}
          title="Map Basemap & Keyless API Info"
          className="flex items-center gap-1 rounded-lg border border-slate-700/90 bg-[#081222]/95 px-2 py-1.5 text-[11px] text-slate-300 shadow-lg backdrop-blur-md"
        >
          <HelpCircle className="h-3.5 w-3.5 text-cyan-400" />
        </button>
      </div>

      {/* Desktop Always-Visible / Mobile Expandable Layer Control Panel */}
      <div
        className={`pointer-events-auto absolute top-12 left-2.5 z-[460] flex-col gap-1.5 rounded-xl border border-slate-800/90 bg-[#081222]/92 p-2.5 shadow-2xl backdrop-blur-md md:top-3 md:left-3 md:flex ${
          showMobileLayers ? 'flex' : 'hidden'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-cyan-300/90 uppercase">
            <Layers className="h-3.5 w-3.5 text-cyan-400" />
            Marine Chart Layers
          </span>
          <button
            type="button"
            onClick={() => setShowTileHelp((s) => !s)}
            className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/70 px-1.5 py-0.5 text-[9px] text-emerald-300 hover:border-cyan-500/40"
            title="Leaflet requires no API key — click for basemap options"
          >
            <SlidersHorizontal className="h-2.5 w-2.5" />
            <span>Keyless Map</span>
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <LayerToggleBtn
            active={layers.bathymetry}
            onClick={() => onToggleLayer('bathymetry')}
            icon={<Anchor className="h-3.5 w-3.5" />}
            label="Bathymetry Contours"
            accent="cyan"
          />
          <LayerToggleBtn
            active={layers.habitats}
            onClick={() => onToggleLayer('habitats')}
            icon={<Waves className="h-3.5 w-3.5" />}
            label="Rocky Reef / Kelp Zones"
            accent="emerald"
          />
          <LayerToggleBtn
            active={layers.vectors}
            onClick={() => onToggleLayer('vectors')}
            icon={<Wind className="h-3.5 w-3.5" />}
            label="Wind & Swell Vectors"
            accent="amber"
          />
          <LayerToggleBtn
            active={layers.hotspots}
            onClick={() => onToggleLayer('hotspots')}
            icon={<MapPin className="h-3.5 w-3.5" />}
            label="Optimal Prawn Pins"
            accent="cyan"
          />
          <LayerToggleBtn
            active={layers.seamarks}
            onClick={() => onToggleLayer('seamarks')}
            icon={<Navigation className="h-3.5 w-3.5" />}
            label="Nautical Seamarks"
            accent="cyan"
          />
          <div className="mt-0.5 flex items-center justify-between gap-1 rounded-lg border border-slate-800/90 bg-[#081222]/90 px-2 py-1 text-[11px] font-medium text-slate-300">
            <span className="flex items-center gap-1.5 text-amber-300">
              <Flame className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>Heatmap</span>
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  { horizon: 24 as HeatmapHorizonHours, label: '24h' },
                  { horizon: 48 as HeatmapHorizonHours, label: '48h' },
                  { horizon: 168 as HeatmapHorizonHours, label: '7d' },
                ] as const
              ).map(({ horizon, label }) => {
                const isActive = weeklyHeatmap?.horizonHours === horizon;
                return (
                  <button
                    key={horizon}
                    type="button"
                    onClick={() =>
                      isActive ? onClearHeatmap() : onGenerateHeatmap(horizon)
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                      isActive
                        ? 'border border-amber-400/60 bg-amber-500/25 text-amber-200'
                        : 'border border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-amber-500/40 hover:text-amber-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Basemap Selector & Optional CARTO API Key Drawer */}
      {showTileHelp && (
        <div className="pointer-events-auto absolute top-12 right-3 left-3 z-[480] max-w-sm rounded-xl border border-cyan-500/40 bg-[#07101f]/95 p-3 text-xs shadow-2xl backdrop-blur-md md:top-3 md:right-3 md:left-auto">
          <div className="flex items-start justify-between gap-2">
            <div className="font-bold text-cyan-200">
              Basemap Settings (Zero Key Needed by Default)
            </div>
            <button
              type="button"
              onClick={() => setShowTileHelp(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            Switched default tiles to <strong>Esri Dark Canvas</strong> — 100%
            free, keyless, and watermark-free. Only enter a key below if you
            specifically want to use CARTO or another custom provider.
          </p>

          <div className="mt-2.5 flex flex-col gap-1">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">
              Active Basemap Source
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['esri-dark', 'Esri Dark (Default)'],
                  ['esri-ocean', 'Esri Ocean'],
                  ['osm-dark', 'OSM Dark'],
                  ['offline-bathy', 'Offline Bathy Grid'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBasemap(id)}
                  className={`rounded border px-2 py-1 text-[10px] font-semibold transition ${
                    basemap === id
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2.5">
            <label className="block text-[10px] font-semibold text-slate-400 uppercase">
              Optional CARTO API Key (carto.com/basemaps/apikey)
            </label>
            <input
              type="text"
              value={cartoApiKey}
              onChange={(e) => handleSaveCartoKey(e.target.value)}
              placeholder="Optional — leave blank for keyless Esri Dark"
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#050b14] px-2 py-1 font-mono text-[10px] text-slate-200 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="mt-2">
            <label className="block text-[10px] font-semibold text-slate-400 uppercase">
              Or Custom Tile URL Template
            </label>
            <input
              type="text"
              value={customTileUrl}
              onChange={(e) => handleSaveCustomTileUrl(e.target.value)}
              placeholder="https://tiles.example.com/{z}/{x}/{y}.png?api_key=..."
              className="mt-1 w-full rounded-md border border-slate-700 bg-[#050b14] px-2 py-1 font-mono text-[10px] text-slate-200 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          {tileErrorCount > 2 && (
            <p className="mt-1.5 text-[10px] text-amber-300">
              External tile requests failed on your network; using built-in
              Cardigan Bay bathymetric vector coast.
            </p>
          )}
        </div>
      )}

      {/* Top-Right Vector Legend & Active Weekly Heatmap Scale */}
      <div className="pointer-events-none absolute top-3 right-3 z-[450] hidden flex-col items-end gap-1.5 sm:flex">
        <div className="rounded-lg border border-slate-800/90 bg-[#081222]/88 px-2.5 py-1.5 text-[11px] text-slate-300 shadow-lg backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-cyan-400" />
              Swell travel
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
              Wind travel
            </span>
            <span className="flex items-center gap-1 text-slate-400">
              <Crosshair className="h-3 w-3 text-cyan-400" />
              Click sea/coast to inspect
            </span>
          </div>
        </div>

        {weeklyHeatmap && (
          <div className="pointer-events-auto rounded-lg border border-amber-500/45 bg-[#081222]/92 px-2.5 py-2 text-[10px] text-slate-200 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 font-bold text-amber-300">
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                {weeklyHeatmap.horizonLabel} Prawn Heatmap
              </span>
              <div className="flex items-center gap-1">
                <span
                  className={`rounded px-1 py-0.5 text-[8px] font-bold tracking-wider uppercase ${
                    weeklyHeatmap.horizonHours !== 168
                      ? 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                      : 'border border-amber-500/35 bg-amber-500/15 text-amber-200'
                  }`}
                >
                  {weeklyHeatmap.horizonHours !== 168 ? 'Moving' : 'Fixed'}
                </span>
                <button
                  type="button"
                  onClick={onClearHeatmap}
                  className="rounded px-1 text-[9px] text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              {formatUkDayShort(weeklyHeatmap.startEpochMs)}{' '}
              {formatUkTime(weeklyHeatmap.startEpochMs)} →{' '}
              {formatUkDayShort(weeklyHeatmap.endEpochMs)}{' '}
              {formatUkTime(weeklyHeatmap.endEpochMs)}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="text-[9px] text-slate-400">Clear = Low</span>
              <div
                className="h-2 w-28 rounded-full border border-slate-700"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(14,145,215,0.2) 0%, #0ea5e9 30%, #10b981 58%, #f59e0b 82%, #fb7185 100%)',
                }}
              />
              <span className="text-[9px] font-bold text-amber-300">
                Peak {weeklyHeatmap.maxScore}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Left Click-Anywhere Live Inspector Card */}
      {activeEvaluation && (
        <div className="pointer-events-auto absolute bottom-2.5 left-2.5 z-[450] max-w-[300px] rounded-xl border border-slate-700/80 bg-[#07101f]/92 p-2.5 shadow-2xl backdrop-blur-md sm:bottom-3 sm:left-3 sm:max-w-[340px] sm:p-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-cyan-400 uppercase">
                <Crosshair className="h-3 w-3" />
                <span>
                  {customCoord ? 'Click-Anywhere Probe' : 'Active Coastal Mark'}
                </span>
                {customCoord && (
                  <button
                    type="button"
                    onClick={onClearCustomCoord}
                    title="Return to hotspot mark"
                    className="ml-1 rounded px-1 text-[9px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="truncate text-xs font-bold text-slate-100 sm:text-sm">
                {formatMetricText(activeEvaluation.label, unit)}
              </div>
              <div className="font-mono text-[10px] text-slate-400 sm:text-[11px]">
                {formatCoordPair(activeEvaluation.lat, activeEvaluation.lng)}
              </div>
            </div>
            <div
              className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg border bg-[#050b14] sm:h-11 sm:w-11"
              style={{
                borderColor: getScoreColor(activeEvaluation.breakdown.total),
              }}
            >
              <span
                className="text-sm font-extrabold leading-none sm:text-base"
                style={{ color: getScoreColor(activeEvaluation.breakdown.total) }}
              >
                {activeEvaluation.breakdown.total}
              </span>
              <span className="text-[8px] text-slate-400 sm:text-[9px]">/100</span>
            </div>
          </div>

          <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[10px] sm:mt-2 sm:text-[11px]">
            <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1">
              <div className="text-[9px] text-slate-400 sm:text-[10px]">
                Chart Datum (LAT)
              </div>
              <div className="font-semibold text-slate-100">
                {activeEvaluation.chartDatumDepthM >= 0
                  ? `${formatLength(activeEvaluation.chartDatumDepthM, unit, 1, 1)} depth`
                  : `Dries ${formatLength(Math.abs(activeEvaluation.chartDatumDepthM), unit, 1, 1)}`}
              </div>
            </div>
            <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1">
              <div className="text-[9px] text-slate-400 sm:text-[10px]">
                Live Water Depth
              </div>
              <div
                className={`font-semibold ${
                  activeEvaluation.isExposedIntertidal
                    ? 'text-amber-300'
                    : 'text-cyan-300'
                }`}
              >
                {activeEvaluation.isDryLandAboveHAT
                  ? 'Above HAT (Land)'
                  : activeEvaluation.isExposedIntertidal
                    ? `Exposed (${formatLength(Math.abs(activeEvaluation.dynamicWaterDepthM), unit, 1, 1)} dry)`
                    : `${formatLength(activeEvaluation.dynamicWaterDepthM, unit, 1, 1)} live`}
              </div>
            </div>
          </div>

          {weeklyHeatmap && (() => {
            const { minLat, maxLat, minLng, maxLng } = CORRIDOR_BOUNDS;
            const r = Math.max(
              0,
              Math.min(
                weeklyHeatmap.rows - 1,
                Math.floor(
                  ((maxLat - activeEvaluation.lat) / (maxLat - minLat)) *
                    weeklyHeatmap.rows
                )
              )
            );
            const c = Math.max(
              0,
              Math.min(
                weeklyHeatmap.cols - 1,
                Math.floor(
                  ((activeEvaluation.lng - minLng) / (maxLng - minLng)) *
                    weeklyHeatmap.cols
                )
              )
            );
            const wkScore = weeklyHeatmap.scores[r * weeklyHeatmap.cols + c];
            if (wkScore < 0) return null;
            return (
              <div className="mt-1.5 flex items-center justify-between rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px]">
                <span className="flex items-center gap-1 font-semibold text-amber-200">
                  <Flame className="h-3 w-3 text-amber-400" />
                  {weeklyHeatmap.horizonLabel} Heatmap Index
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {Math.round(wkScore)} / 100
                </span>
              </div>
            );
          })()}

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300 sm:mt-2 sm:text-[11px]">
            <span className="flex items-center gap-1">
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  activeEvaluation.breakdown.swellWindShelter.isSheltered
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              />
              {activeEvaluation.breakdown.swellWindShelter.isSheltered
                ? 'Sheltered Lee'
                : activeEvaluation.breakdown.swellWindShelter.exposureFactor >= 0.75
                  ? 'Exposed Onshore'
                  : 'Cross-Shore'}
            </span>
            <span className="flex items-center gap-1 text-slate-400">
              <Compass className="h-3 w-3 text-cyan-400" />
              Swell {formatCompassCard(activeEvaluation.weather.swellDirDeg)} ·{' '}
              {activeEvaluation.bathySource}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function LayerToggleBtn({
  active,
  onClick,
  icon,
  label,
  accent,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  accent: 'cyan' | 'emerald' | 'amber';
}) {
  const activeStyle =
    accent === 'emerald'
      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
      : accent === 'amber'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
        : 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
        active
          ? activeStyle
          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
