'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixed, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  DEFAULT_VIEWPORT,
  geoBoundsIntersect,
  isPointInGeoBounds,
  MARINE_LAYERS,
  NSW_STATE_BOUNDS,
  QLD_STATE_BOUNDS,
  REGION_PRESETS,
  type MarineLayerConfig,
  type RegionPreset,
} from '@/config/layers';
import LayerControlPanel from '@/components/LayerControlPanel';
import PointInspectorCard from '@/components/PointInspectorCard';
import MapToolbar from '@/components/MapToolbar';
import WaypointModal from '@/components/WaypointModal';
import WaypointDrawer from '@/components/WaypointDrawer';
import OfflineCacheModal from '@/components/OfflineCacheModal';
import { fetchMarineForecast, inspectMarinePoint } from '@/lib/gisQuery';
import {
  generateNearshoreContours,
  isBoundsInNswLidarCoverage,
  NEARSHORE_CONTOUR_DEBOUNCE_MS,
  NEARSHORE_CONTOUR_MIN_ZOOM,
} from '@/lib/nearshoreContours';
import {
  bulkImportWaypoints,
  createWaypoint,
  deleteWaypoint,
  getOfflineCacheStats,
  listWaypoints,
  updateWaypoint,
} from '@/lib/db';
import {
  formatDistanceNM,
  formatDistanceShortMeters,
} from '@/lib/gpxUtils';
import { createOfflineAwareTileLayer } from '@/lib/offlineTiles';
import { createWaypointDivIcon, getSpotTypeMeta } from '@/lib/waypointIcons';
import type {
  LayerRuntimeState,
  MapInteractionMode,
  MarineForecastResult,
  MeasureSummary,
  NearshoreContourStatus,
  PlaceSearchResult,
  PointInspectionResult,
  Waypoint,
  WaypointInput,
} from '@/types/marine';

const GIS_PROXY_BASE = '/api/gis-proxy';

const NSW_MANAGED_OVERLAY_IDS = ['nsw_bathy_dem', 'nsw_bathy_slope', 'nsw_reef', 'nsw_mpa'];
const NSW_DEFAULT_OVERLAY_IDS = ['nsw_bathy_dem', 'nsw_reef', 'nsw_mpa'];
const QLD_MANAGED_OVERLAY_IDS = [
  'qld_bathy_30m',
  'qld_mpa',
  'qld_artificial_reefs',
  'qld_coastal_reefs',
];
const QLD_DEFAULT_OVERLAY_IDS = ['qld_bathy_30m', 'qld_mpa', 'qld_artificial_reefs'];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildWaypointPopupHtml(wp: Waypoint): string {
  const meta = getSpotTypeMeta(wp.spotType);
  const rows: string[] = [];
  if (wp.depthM !== null) {
    rows.push(
      `<div><span style="color:#94a3b8;">实测水深：</span><strong style="color:#67e8f9;">${wp.depthM} m</strong></div>`
    );
  }
  if (wp.habitat) {
    rows.push(`<div><span style="color:#94a3b8;">底质：</span>${escapeHtml(wp.habitat)}</div>`);
  }
  if (wp.targetSpecies) {
    rows.push(
      `<div><span style="color:#94a3b8;">目标鱼种：</span><span style="color:#6ee7b7;">${escapeHtml(wp.targetSpecies)}</span></div>`
    );
  }
  if (wp.bestConditions) {
    rows.push(
      `<div><span style="color:#94a3b8;">最佳潮汐/浪向：</span>${escapeHtml(wp.bestConditions)}</div>`
    );
  }
  if (wp.notes) {
    rows.push(
      `<div style="margin-top:4px;color:#cbd5e1;font-size:11px;">${escapeHtml(wp.notes)}</div>`
    );
  }

  return `
    <div style="min-width:200px;max-width:260px;font-size:12px;line-height:1.45;">
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
        <span style="display:inline-block;width:9px;height:9px;border-radius:9999px;background:${meta.color};"></span>
        <strong style="font-size:13px;color:#f8fafc;">${escapeHtml(wp.title)}</strong>
      </div>
      <div style="font-size:10px;color:#94a3b8;font-family:monospace;margin-bottom:6px;">
        ${meta.label} · ${wp.lat.toFixed(5)}, ${wp.lng.toFixed(5)}
      </div>
      <div style="display:flex;flex-direction:column;gap:3px;">
        ${rows.join('')}
      </div>
    </div>
  `;
}

function ensureLayerPane(map: L.Map, config: MarineLayerConfig): string {
  const paneName = `spearchart-pane-${config.id}`;
  let pane = map.getPane(paneName);
  if (!pane) {
    pane = map.createPane(paneName);
    pane.style.zIndex = String(200 + config.zIndex);
    pane.style.pointerEvents = 'none';
  }
  return paneName;
}

function createMarineLayer(
  map: L.Map,
  config: MarineLayerConfig,
  opacity: number,
  useProxy: boolean,
  hasOfflineCache: boolean
): { layer: L.Layer; tileLayers: L.TileLayer[] } {
  const pane = ensureLayerPane(map, config);

  // Composite reference overlay (e.g. Esri Transportation + Boundaries & Places)
  if (config.secondaryUrl) {
    const roadLayer = createOfflineAwareTileLayer(config, {
      opacity,
      pane,
      useProxy,
      hasOfflineCache: false,
      urlOverride: config.secondaryUrl,
    });
    const placeLayer = createOfflineAwareTileLayer(config, {
      opacity,
      pane,
      useProxy,
      hasOfflineCache,
    });
    const group = L.layerGroup([roadLayer, placeLayer]);
    return { layer: group, tileLayers: [roadLayer, placeLayer] };
  }

  // Unified high-speed TileLayer for all protocols:
  // - 256px direct CDN tiles for pre-tiled imagery/labels/navigation
  // - 512px tiled requests + updateWhenIdle + keepBuffer=1 + strict bounds for arcgis-dynamic & WMS
  const tileLayer = createOfflineAwareTileLayer(config, {
    opacity,
    pane,
    useProxy,
    hasOfflineCache,
  });
  return { layer: tileLayer, tileLayers: [tileLayer] };
}

/**
 * Navigates cleanly without stalling or requesting unnecessary intermediate zoom tiles.
 * - Cross-region jumps (>80 km, e.g. Sydney -> QLD): instant setView (zero intermediate Z5–Z10 tiles).
 * - Local moves (<=80 km): smooth animated setView.
 */
function navigateMap(map: L.Map, lat: number, lng: number, zoom: number) {
  map.stop();
  const distMeters = map.distance(map.getCenter(), L.latLng(lat, lng));
  if (distMeters > 20_000 || map.getZoom() !== zoom) {
    const resetOpts: L.ZoomPanOptions & { reset?: boolean } = {
      animate: false,
      reset: true,
    };
    map.setView([lat, lng], zoom, resetOpts);
  } else {
    map.panTo([lat, lng], { animate: true, duration: 0.4 });
  }
}

function createProbeIcon(): L.DivIcon {
  return L.divIcon({
    className: 'spearchart-probe-marker',
    html: `<div class="spearchart-probe-ring"><span class="spearchart-probe-pulse"></span><span class="spearchart-probe-core"></span></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function createSearchHighlightIcon(): L.DivIcon {
  return L.divIcon({
    className: 'spearchart-search-marker',
    html: `<div class="spearchart-search-ring"><span class="spearchart-search-pulse"></span><span class="spearchart-search-core"></span></div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function createGpsBlueDotIcon(): L.DivIcon {
  return L.divIcon({
    className: 'spearchart-gps-marker',
    html: `<div class="spearchart-gps-dot-wrap"><span class="spearchart-gps-pulse"></span><span class="spearchart-gps-core"></span></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function buildInitialLayerStates(): Record<string, LayerRuntimeState> {
  const initial: Record<string, LayerRuntimeState> = {};
  for (const layer of MARINE_LAYERS) {
    initial[layer.id] = {
      visible: layer.defaultVisible,
      opacity: layer.defaultOpacity,
      status: layer.defaultVisible ? 'loading' : 'idle',
      viaProxy: Boolean(layer.useProxy) && !layer.directTilePreferred,
    };
  }
  return initial;
}

function isLayerInMapBounds(config: MarineLayerConfig, map: L.Map): boolean {
  if (!config.bounds) return true;
  const b = map.getBounds();
  return geoBoundsIntersect(
    {
      south: b.getSouth(),
      west: b.getWest(),
      north: b.getNorth(),
      east: b.getEast(),
    },
    config.bounds
  );
}

const EMPTY_MEASURE: MeasureSummary = {
  pointCount: 0,
  segmentMeters: [],
  totalMeters: 0,
  finished: false,
};

export default function MapCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const mountedLayersRef = useRef<Map<string, L.Layer>>(new Map());
  const proxiedIdsRef = useRef<Set<string>>(new Set());
  const cachedLayerIdsRef = useRef<Set<string>>(new Set());
  const desiredVisibleRef = useRef<Set<string>>(
    new Set(MARINE_LAYERS.filter((l) => l.defaultVisible).map((l) => l.id))
  );
  const opacityMapRef = useRef<Map<string, number>>(
    new Map(MARINE_LAYERS.map((l) => [l.id, l.defaultOpacity]))
  );
  const activeBasemapIdRef = useRef<string>(
    MARINE_LAYERS.find((l) => l.category === 'basemap' && l.defaultVisible)?.id ?? 'nsw_imagery'
  );
  const probeMarkerRef = useRef<L.Marker | null>(null);
  const searchMarkerRef = useRef<L.Marker | null>(null);
  const searchMarkerTimerRef = useRef<number | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const disposedRef = useRef<boolean>(false);

  // Phase 3 refs
  const modeRef = useRef<MapInteractionMode>('inspect');
  const waypointLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const waypointMarkersRef = useRef<Map<number, L.Marker>>(new Map());
  const measureLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const measurePointsRef = useRef<L.LatLng[]>([]);
  const measureFinishedRef = useRef<boolean>(false);

  // Phase 4 GPS & Offline refs
  const gpsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const gpsHasCenteredRef = useRef<boolean>(false);
  const gpsControlRef = useRef<HTMLDivElement | null>(null);
  const isOfflineRef = useRef<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Phase 5 & 6 Nearshore Contours refs
  const contourLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const contourAbortRef = useRef<AbortController | null>(null);
  const contourDebounceRef = useRef<number | null>(null);
  const nearshoreContoursEnabledRef = useRef<boolean>(true);

  const [viewport, setViewport] = useState({
    lat: DEFAULT_VIEWPORT.center[0],
    lng: DEFAULT_VIEWPORT.center[1],
    zoom: DEFAULT_VIEWPORT.zoom,
  });

  const [mapBounds, setMapBounds] = useState({
    north: -33.95,
    south: -34.06,
    east: 151.31,
    west: 151.18,
  });

  const [activeRegionId, setActiveRegionId] = useState<string>(REGION_PRESETS[0].id);

  const [activeBasemapId, setActiveBasemapId] = useState<string>(
    () => activeBasemapIdRef.current
  );

  const [layerStates, setLayerStates] = useState<Record<string, LayerRuntimeState>>(
    buildInitialLayerStates
  );

  // Phase 2 & 5 inspector + marine forecast state
  const [inspectTarget, setInspectTarget] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectResult, setInspectResult] = useState<PointInspectionResult | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastResult, setForecastResult] = useState<MarineForecastResult | null>(null);
  const [forecastError, setForecastError] = useState<string | null>(null);

  // Phase 5 Nearshore Contours state (enabled by default at Z13+ in NSW)
  const [nearshoreContoursEnabled, setNearshoreContoursEnabled] = useState<boolean>(true);
  const [nearshoreContourStatus, setNearshoreContourStatus] =
    useState<NearshoreContourStatus>('idle');

  // Phase 3 state
  const [mode, setMode] = useState<MapInteractionMode>('inspect');
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [measure, setMeasure] = useState<MeasureSummary>(EMPTY_MEASURE);
  const [waypointModalState, setWaypointModalState] = useState<{
    lat: number;
    lng: number;
    editing?: Waypoint | null;
    suggestedDepthM?: number | null;
    suggestedHabitat?: string;
  } | null>(null);

  // Phase 4 state: Offline Cache + GPS
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [cachedTileCount, setCachedTileCount] = useState(0);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'tracking' | 'error'>(
    'idle'
  );
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string>('');

  useEffect(() => {
    const el = gpsControlRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  const patchLayerState = useCallback(
    (id: string, patch: Partial<LayerRuntimeState>) => {
      if (disposedRef.current) return;
      setLayerStates((prev) => {
        const current = prev[id];
        if (!current) return prev;
        return { ...prev, [id]: { ...current, ...patch } };
      });
    },
    []
  );

  const unmountLayerById = useCallback((id: string) => {
    const map = mapRef.current;
    const existing = mountedLayersRef.current.get(id);
    if (existing) {
      if (map) {
        map.removeLayer(existing);
      }
      existing.off();
      if (existing instanceof L.LayerGroup) {
        existing.eachLayer((child) => child.off());
      }
      mountedLayersRef.current.delete(id);
    }
  }, []);

  const mountLayerByConfig = useCallback(
    (config: MarineLayerConfig, forceProxy?: boolean) => {
      const map = mapRef.current;
      if (!map || disposedRef.current || !desiredVisibleRef.current.has(config.id)) return;

      unmountLayerById(config.id);

      const allowProxyFallback =
        !config.directTilePreferred || config.category === 'basemap';
      const useProxy =
        forceProxy ??
        (config.directTilePreferred
          ? proxiedIdsRef.current.has(config.id)
          : Boolean(config.useProxy) || proxiedIdsRef.current.has(config.id));

      if (useProxy) {
        proxiedIdsRef.current.add(config.id);
      }

      const hasOfflineCache = cachedLayerIdsRef.current.has(config.id);
      const opacity = opacityMapRef.current.get(config.id) ?? config.defaultOpacity;
      const inCurrentBounds = isLayerInMapBounds(config, map);

      patchLayerState(config.id, {
        visible: true,
        status: inCurrentBounds ? 'loading' : 'idle',
        viaProxy: useProxy,
      });

      const { layer, tileLayers } = createMarineLayer(
        map,
        config,
        opacity,
        useProxy,
        hasOfflineCache
      );

      let loadedCount = 0;
      let tileErrorCount = 0;
      let hasFallenBack = false;

      const triggerFallbackOrError = (reason: string) => {
        if (
          disposedRef.current ||
          !desiredVisibleRef.current.has(config.id) ||
          mountedLayersRef.current.get(config.id) !== layer
        ) {
          return;
        }

        // When offline, do not loop network proxy retries
        if (isOfflineRef.current) {
          if (loadedCount === 0) {
            patchLayerState(config.id, { status: 'loaded', viaProxy: useProxy });
          }
          return;
        }

        // Pre-tiled CDN layers always start direct online; only fall back to proxy if direct fails completely
        if (
          allowProxyFallback &&
          !useProxy &&
          !proxiedIdsRef.current.has(config.id) &&
          !hasFallenBack
        ) {
          hasFallenBack = true;
          proxiedIdsRef.current.add(config.id);
          console.warn(
            `[SpearChart] Direct load failed for "${config.id}" (${reason}), switching to ${GIS_PROXY_BASE}`
          );
          mountLayerByConfig(config, true);
          return;
        }

        if (loadedCount === 0 && allowProxyFallback) {
          patchLayerState(config.id, { status: 'error', viaProxy: useProxy });
        }
      };

      const handleTileLoaded = () => {
        if (disposedRef.current || mountedLayersRef.current.get(config.id) !== layer) {
          return;
        }
        loadedCount += 1;
        patchLayerState(config.id, {
          status: useProxy ? 'proxied' : 'loaded',
          viaProxy: useProxy,
        });
      };

      const handleLayerLoadDone = () => {
        if (disposedRef.current || mountedLayersRef.current.get(config.id) !== layer) {
          return;
        }
        // Only mark loaded on 'load' if at least one tile actually loaded (or for sparse direct overlays like OpenSeaMap)
        if (loadedCount > 0 || (!allowProxyFallback && tileErrorCount === 0)) {
          patchLayerState(config.id, {
            status: useProxy ? 'proxied' : 'loaded',
            viaProxy: useProxy,
          });
        }
      };

      const handleTileError = () => {
        if (disposedRef.current || mountedLayersRef.current.get(config.id) !== layer) {
          return;
        }
        tileErrorCount += 1;
        if (loadedCount === 0 && tileErrorCount >= 4) {
          triggerFallbackOrError('tileerror');
        }
      };

      for (const tl of tileLayers) {
        tl.on('tileload', handleTileLoaded);
        tl.on('load', handleLayerLoadDone);
        tl.on('tileerror', handleTileError);
      }

      mountedLayersRef.current.set(config.id, layer);
      layer.addTo(map);
    },
    [patchLayerState, unmountLayerById]
  );

  // Sync offline cache metadata from IndexedDB and refresh layers whose cache presence changed
  const refreshOfflineCacheStats = useCallback(async () => {
    try {
      const stats = await getOfflineCacheStats();
      if (disposedRef.current) return;
      setCachedTileCount(stats.totalTiles);

      const prevSet = new Set(cachedLayerIdsRef.current);
      const nextSet = new Set(stats.byLayer.map((item) => item.layerId));
      cachedLayerIdsRef.current = nextSet;

      if (mapRef.current) {
        for (const config of MARINE_LAYERS) {
          if (!desiredVisibleRef.current.has(config.id)) continue;
          const hadCache = prevSet.has(config.id);
          const hasCache = nextSet.has(config.id);
          if (hadCache !== hasCache) {
            mountLayerByConfig(config);
          }
        }
      }
    } catch (err) {
      console.warn('[SpearChart] Failed to read offline cache stats:', err);
    }
  }, [mountLayerByConfig]);

  // Listen to browser online / offline events
  useEffect(() => {
    const syncNetworkState = () => {
      const offlineNow = typeof navigator !== 'undefined' ? !navigator.onLine : false;
      isOfflineRef.current = offlineNow;
      setIsOffline(offlineNow);

      if (mapRef.current && offlineNow) {
        for (const config of MARINE_LAYERS) {
          if (desiredVisibleRef.current.has(config.id)) {
            mountLayerByConfig(config);
          }
        }
      }
    };

    window.addEventListener('online', syncNetworkState);
    window.addEventListener('offline', syncNetworkState);
    return () => {
      window.removeEventListener('online', syncNetworkState);
      window.removeEventListener('offline', syncNetworkState);
    };
  }, [mountLayerByConfig]);

  // GPS real-time location tracking (watchPosition)
  const stopGpsTracking = useCallback(() => {
    if (
      gpsWatchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    gpsHasCenteredRef.current = false;
    gpsLayerGroupRef.current?.clearLayers();
    setGpsStatus('idle');
    setGpsAccuracyM(null);
    setGpsErrorMsg('');
  }, []);

  const handleToggleGps = useCallback(() => {
    if (gpsStatus === 'locating' || gpsStatus === 'tracking') {
      stopGpsTracking();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      setGpsErrorMsg('当前浏览器不支持地理定位');
      return;
    }

    setGpsStatus('locating');
    setGpsErrorMsg('');
    gpsHasCenteredRef.current = false;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (disposedRef.current) return;
        const { latitude, longitude, accuracy } = position.coords;
        const map = mapRef.current;
        const group = gpsLayerGroupRef.current;
        if (!map || !group) return;

        group.clearLayers();
        const safeAccuracy = Math.max(5, Math.min(accuracy || 20, 2000));

        L.circle([latitude, longitude], {
          radius: safeAccuracy,
          color: '#38bdf8',
          weight: 1.5,
          fillColor: '#38bdf8',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(group);

        L.marker([latitude, longitude], {
          icon: createGpsBlueDotIcon(),
          interactive: false,
          zIndexOffset: 650,
        }).addTo(group);

        setGpsAccuracyM(Math.round(accuracy || 0));
        setGpsStatus('tracking');

        if (!gpsHasCenteredRef.current) {
          gpsHasCenteredRef.current = true;
          map.flyTo([latitude, longitude], Math.max(map.getZoom(), 15), {
            duration: 0.9,
          });
        }
      },
      (err) => {
        if (disposedRef.current) return;
        setGpsStatus('error');
        const msg =
          err.code === 1
            ? '定位权限被拒绝'
            : err.code === 2
              ? '无法获取 GPS 信号'
              : '定位超时';
        setGpsErrorMsg(msg);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    gpsWatchIdRef.current = watchId;
  }, [gpsStatus, stopGpsTracking]);

  // Measure rendering helper
  const renderMeasureGraphics = useCallback(() => {
    const map = mapRef.current;
    const group = measureLayerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const pts = measurePointsRef.current;
    const finished = measureFinishedRef.current;

    const segmentMeters: number[] = [];
    let totalMeters = 0;

    for (let i = 1; i < pts.length; i++) {
      const dist = map.distance(pts[i - 1], pts[i]);
      segmentMeters.push(dist);
      totalMeters += dist;
    }

    if (pts.length >= 2) {
      L.polyline(pts, {
        color: '#f59e0b',
        weight: 3,
        opacity: 0.95,
        dashArray: finished ? undefined : '8, 6',
      }).addTo(group);

      for (let i = 1; i < pts.length; i++) {
        const midLat = (pts[i - 1].lat + pts[i].lat) / 2;
        const midLng = (pts[i - 1].lng + pts[i].lng) / 2;
        const dist = segmentMeters[i - 1];
        L.tooltip({
          permanent: true,
          direction: 'center',
          className: 'spearchart-measure-tooltip',
          interactive: false,
        })
          .setLatLng([midLat, midLng])
          .setContent(`${formatDistanceShortMeters(dist)} · ${formatDistanceNM(dist)}`)
          .addTo(group);
      }
    }

    pts.forEach((pt, idx) => {
      const isLast = idx === pts.length - 1;
      const circle = L.circleMarker(pt, {
        radius: isLast ? 6 : 4.5,
        color: '#fef3c7',
        weight: 2,
        fillColor: isLast ? '#f59e0b' : '#020617',
        fillOpacity: 1,
      }).addTo(group);

      if (isLast && pts.length >= 2) {
        circle
          .bindTooltip(
            `总计 ${formatDistanceShortMeters(totalMeters)} (${formatDistanceNM(totalMeters)})`,
            {
              permanent: true,
              direction: 'top',
              offset: [0, -10],
              className: 'spearchart-measure-total-tooltip',
            }
          )
          .openTooltip();
      }
    });

    setMeasure({
      pointCount: pts.length,
      segmentMeters,
      totalMeters,
      finished,
    });
  }, []);

  const handleClearMeasure = useCallback(() => {
    measurePointsRef.current = [];
    measureFinishedRef.current = false;
    measureLayerGroupRef.current?.clearLayers();
    setMeasure(EMPTY_MEASURE);
  }, []);

  const handleUndoMeasurePoint = useCallback(() => {
    if (measurePointsRef.current.length === 0) return;
    measurePointsRef.current = measurePointsRef.current.slice(0, -1);
    measureFinishedRef.current = false;
    renderMeasureGraphics();
  }, [renderMeasureGraphics]);

  const handleFinishMeasure = useCallback(() => {
    if (measurePointsRef.current.length < 2) return;
    measureFinishedRef.current = true;
    renderMeasureGraphics();
  }, [renderMeasureGraphics]);

  const scheduleNearshoreContourRefresh = useCallback((immediate = false) => {
    if (contourDebounceRef.current !== null) {
      window.clearTimeout(contourDebounceRef.current);
      contourDebounceRef.current = null;
    }

    const map = mapRef.current;
    const group = contourLayerGroupRef.current;
    if (!map || !group || disposedRef.current) return;

    if (!nearshoreContoursEnabledRef.current) {
      contourAbortRef.current?.abort();
      contourAbortRef.current = null;
      group.clearLayers();
      setNearshoreContourStatus('idle');
      return;
    }

    // Phase 6: Skip sampling completely when viewport is outside NSW LiDAR coverage (e.g. QLD)
    if (!isBoundsInNswLidarCoverage(map.getBounds())) {
      contourAbortRef.current?.abort();
      contourAbortRef.current = null;
      group.clearLayers();
      setNearshoreContourStatus('out-of-bounds');
      return;
    }

    if (map.getZoom() < NEARSHORE_CONTOUR_MIN_ZOOM) {
      contourAbortRef.current?.abort();
      contourAbortRef.current = null;
      group.clearLayers();
      setNearshoreContourStatus('zoom-low');
      return;
    }

    const run = () => {
      contourDebounceRef.current = null;
      const activeMap = mapRef.current;
      const activeGroup = contourLayerGroupRef.current;
      if (
        !activeMap ||
        !activeGroup ||
        disposedRef.current ||
        !nearshoreContoursEnabledRef.current
      ) {
        return;
      }

      if (!isBoundsInNswLidarCoverage(activeMap.getBounds())) {
        contourAbortRef.current?.abort();
        contourAbortRef.current = null;
        activeGroup.clearLayers();
        setNearshoreContourStatus('out-of-bounds');
        return;
      }

      if (activeMap.getZoom() < NEARSHORE_CONTOUR_MIN_ZOOM) {
        activeGroup.clearLayers();
        setNearshoreContourStatus('zoom-low');
        return;
      }

      contourAbortRef.current?.abort();
      const controller = new AbortController();
      contourAbortRef.current = controller;
      setNearshoreContourStatus('loading');

      generateNearshoreContours(activeMap.getBounds(), activeMap.getSize(), controller.signal)
        .then((bands) => {
          if (controller.signal.aborted || disposedRef.current) return;
          activeGroup.clearLayers();

          const paneName = 'spearchart-pane-nearshore-contours';
          for (const band of bands) {
            for (const latlngs of band.polylines) {
              L.polyline(latlngs, {
                color: '#020617',
                weight: band.spec.weight + 2.2,
                opacity: 0.72,
                interactive: false,
                pane: paneName,
              }).addTo(activeGroup);

              L.polyline(latlngs, {
                color: band.spec.color,
                weight: band.spec.weight,
                opacity: 0.95,
                interactive: false,
                pane: paneName,
              }).addTo(activeGroup);
            }

            for (const pos of band.labels) {
              L.marker([pos.lat, pos.lng], {
                icon: L.divIcon({
                  className: 'spearchart-contour-label',
                  html: `<span class="spearchart-contour-pill" style="color:${band.spec.color}">${band.spec.label}</span>`,
                  iconSize: [0, 0],
                  iconAnchor: [0, 0],
                }),
                interactive: false,
                pane: paneName,
              }).addTo(activeGroup);
            }
          }

          setNearshoreContourStatus('ready');
        })
        .catch((err) => {
          if (controller.signal.aborted || disposedRef.current) return;
          console.warn('[SpearChart] Nearshore contours generation failed:', err);
          setNearshoreContourStatus('error');
        });
    };

    if (immediate) {
      run();
    } else {
      contourDebounceRef.current = window.setTimeout(run, NEARSHORE_CONTOUR_DEBOUNCE_MS);
    }
  }, []);

  const handleToggleNearshoreContours = useCallback(
    (enabled: boolean) => {
      nearshoreContoursEnabledRef.current = enabled;
      setNearshoreContoursEnabled(enabled);
      scheduleNearshoreContourRefresh(true);
    },
    [scheduleNearshoreContourRefresh]
  );

  const handlePointInspect = useCallback((lat: number, lng: number) => {
    const map = mapRef.current;
    if (!map) return;

    setDrawerOpen(false);

    if (probeMarkerRef.current) {
      probeMarkerRef.current.setLatLng([lat, lng]);
    } else {
      probeMarkerRef.current = L.marker([lat, lng], {
        icon: createProbeIcon(),
        interactive: false,
        zIndexOffset: 500,
      }).addTo(map);
    }

    inspectAbortRef.current?.abort();
    const controller = new AbortController();
    inspectAbortRef.current = controller;

    setInspectTarget({ lat, lng });
    setInspectLoading(true);
    setInspectResult(null);
    setForecastLoading(true);
    setForecastResult(null);
    setForecastError(null);

    inspectMarinePoint(lat, lng, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || disposedRef.current) return;
        setInspectResult(res);
        setInspectLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || disposedRef.current) return;
        console.error('[SpearChart] Point inspection failed:', err);
        setInspectLoading(false);
      });

    fetchMarineForecast(lat, lng, controller.signal)
      .then((fc) => {
        if (controller.signal.aborted || disposedRef.current) return;
        setForecastResult(fc);
        setForecastLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || disposedRef.current) return;
        console.error('[SpearChart] Marine forecast failed:', err);
        setForecastError(err instanceof Error ? err.message : '海况查询失败');
        setForecastLoading(false);
      });
  }, []);

  const handleCloseInspector = useCallback(() => {
    inspectAbortRef.current?.abort();
    inspectAbortRef.current = null;
    if (probeMarkerRef.current && mapRef.current) {
      mapRef.current.removeLayer(probeMarkerRef.current);
      probeMarkerRef.current = null;
    }
    setInspectTarget(null);
    setInspectResult(null);
    setInspectLoading(false);
    setForecastResult(null);
    setForecastLoading(false);
    setForecastError(null);
  }, []);

  const handleChangeMode = useCallback((nextMode: MapInteractionMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
    const map = mapRef.current;
    if (map) {
      if (nextMode === 'measure') {
        map.doubleClickZoom.disable();
      } else {
        map.doubleClickZoom.enable();
      }
    }
  }, []);

  // Load persisted waypoints from IndexedDB
  const refreshWaypoints = useCallback(async () => {
    try {
      const items = await listWaypoints();
      if (!disposedRef.current) {
        setWaypoints(items);
      }
    } catch (err) {
      console.error('[SpearChart] Failed to load waypoints from IndexedDB:', err);
    }
  }, []);

  useEffect(() => {
    void refreshWaypoints();
  }, [refreshWaypoints]);

  // Sync waypoint markers on map whenever waypoints change
  useEffect(() => {
    const group = waypointLayerGroupRef.current;
    if (!group) return;

    group.clearLayers();
    waypointMarkersRef.current.clear();

    for (const wp of waypoints) {
      const marker = L.marker([wp.lat, wp.lng], {
        icon: createWaypointDivIcon(wp.spotType),
        title: wp.title,
        zIndexOffset: 400,
      })
        .bindPopup(buildWaypointPopupHtml(wp), {
          className: 'spearchart-dark-popup',
          maxWidth: 280,
        })
        .addTo(group);

      if (wp.id !== undefined) {
        waypointMarkersRef.current.set(wp.id, marker);
      }
    }
  }, [waypoints]);

  const handleSaveWaypoint = useCallback(
    async (input: WaypointInput, editingId?: number) => {
      if (editingId !== undefined) {
        await updateWaypoint(editingId, input);
      } else {
        await createWaypoint(input);
      }
      await refreshWaypoints();
      setWaypointModalState(null);
    },
    [refreshWaypoints]
  );

  const handleDeleteWaypoint = useCallback(
    async (id: number) => {
      await deleteWaypoint(id);
      await refreshWaypoints();
    },
    [refreshWaypoints]
  );

  const handleImportWaypoints = useCallback(
    async (inputs: WaypointInput[]) => {
      const count = await bulkImportWaypoints(inputs);
      await refreshWaypoints();
      return count;
    },
    [refreshWaypoints]
  );

  const handleFlyToWaypoint = useCallback((wp: Waypoint) => {
    const map = mapRef.current;
    if (!map) return;

    const targetZoom = Math.max(map.getZoom(), 15);
    map.flyTo([wp.lat, wp.lng], targetZoom, { duration: 1.0 });

    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setDrawerOpen(false);
    }

    if (wp.id !== undefined) {
      const marker = waypointMarkersRef.current.get(wp.id);
      if (marker) {
        window.setTimeout(() => {
          marker.openPopup();
        }, 500);
      }
    }
  }, []);

  const handleSelectBasemap = useCallback(
    (nextBasemapId: string) => {
      if (nextBasemapId === activeBasemapIdRef.current) return;
      const basemaps = MARINE_LAYERS.filter((l) => l.category === 'basemap');
      for (const bm of basemaps) {
        if (bm.id !== nextBasemapId) {
          desiredVisibleRef.current.delete(bm.id);
          unmountLayerById(bm.id);
          patchLayerState(bm.id, { visible: false, status: 'idle' });
        }
      }
      const target = basemaps.find((b) => b.id === nextBasemapId);
      if (target) {
        desiredVisibleRef.current.add(nextBasemapId);
        activeBasemapIdRef.current = nextBasemapId;
        setActiveBasemapId(nextBasemapId);
        mountLayerByConfig(target);
      }
    },
    [mountLayerByConfig, patchLayerState, unmountLayerById]
  );

  const handleToggleLayer = useCallback(
    (layerId: string, visible: boolean) => {
      const config = MARINE_LAYERS.find((l) => l.id === layerId);
      if (!config) return;
      if (visible) {
        desiredVisibleRef.current.add(layerId);
        mountLayerByConfig(config);
      } else {
        desiredVisibleRef.current.delete(layerId);
        unmountLayerById(layerId);
        patchLayerState(layerId, { visible: false, status: 'idle' });
      }
    },
    [mountLayerByConfig, patchLayerState, unmountLayerById]
  );

  // Smart state layer switcher (used by Quick Region buttons & Place Search cross-state jumps)
  const activateStateLayers = useCallback(
    (state: 'nsw' | 'qld') => {
      const targetBasemap = state === 'qld' ? 'qld_imagery' : 'nsw_imagery';
      handleSelectBasemap(targetBasemap);

      const idsToDisable = state === 'qld' ? NSW_MANAGED_OVERLAY_IDS : QLD_MANAGED_OVERLAY_IDS;
      const idsToEnable = state === 'qld' ? QLD_DEFAULT_OVERLAY_IDS : NSW_DEFAULT_OVERLAY_IDS;

      for (const id of idsToDisable) {
        if (desiredVisibleRef.current.has(id)) {
          handleToggleLayer(id, false);
        }
      }
      for (const id of idsToEnable) {
        const config = MARINE_LAYERS.find((l) => l.id === id);
        if (!config) continue;
        desiredVisibleRef.current.add(id);
        mountLayerByConfig(config);
      }
    },
    [handleSelectBasemap, handleToggleLayer, mountLayerByConfig]
  );

  const handleSelectRegion = useCallback(
    (preset: RegionPreset) => {
      const map = mapRef.current;
      setActiveRegionId(preset.id);
      handleCloseInspector();
      if (map) {
        navigateMap(map, preset.center[0], preset.center[1], preset.zoom);
      }
      activateStateLayers(preset.state);
    },
    [activateStateLayers, handleCloseInspector]
  );

  const handleSelectSearchResult = useCallback(
    (result: PlaceSearchResult) => {
      const map = mapRef.current;
      if (!map) return;

      // Compute appropriate zoom based on Nominatim bounding box span
      let targetZoom = 13;
      if (result.boundingBox) {
        const [south, north, west, east] = result.boundingBox;
        const span = Math.max(Math.abs(north - south), Math.abs(east - west));
        if (span > 0.4) targetZoom = 10;
        else if (span > 0.15) targetZoom = 11;
        else if (span > 0.05) targetZoom = 12;
        else if (span > 0.015) targetZoom = 13;
        else targetZoom = 14;
      }

      navigateMap(map, result.lat, result.lng, targetZoom);
      setActiveRegionId('');

      // Smart-switch state basemap & overlays if searching across NSW <-> QLD
      const inQld =
        isPointInGeoBounds(result.lat, result.lng, QLD_STATE_BOUNDS) &&
        !isPointInGeoBounds(result.lat, result.lng, NSW_STATE_BOUNDS);
      const inNsw =
        isPointInGeoBounds(result.lat, result.lng, NSW_STATE_BOUNDS) &&
        !isPointInGeoBounds(result.lat, result.lng, QLD_STATE_BOUNDS);

      if (inQld && activeBasemapIdRef.current === 'nsw_imagery') {
        activateStateLayers('qld');
      } else if (inNsw && activeBasemapIdRef.current === 'qld_imagery') {
        activateStateLayers('nsw');
      }

      // Render temporary pulsing highlight marker + tooltip
      if (searchMarkerTimerRef.current !== null) {
        window.clearTimeout(searchMarkerTimerRef.current);
        searchMarkerTimerRef.current = null;
      }
      if (searchMarkerRef.current) {
        map.removeLayer(searchMarkerRef.current);
        searchMarkerRef.current = null;
      }

      const marker = L.marker([result.lat, result.lng], {
        icon: createSearchHighlightIcon(),
        interactive: false,
        zIndexOffset: 620,
      })
        .bindTooltip(escapeHtml(result.shortName), {
          permanent: true,
          direction: 'top',
          offset: [0, -16],
          className: 'spearchart-search-tooltip',
        })
        .addTo(map);

      searchMarkerRef.current = marker;
      searchMarkerTimerRef.current = window.setTimeout(() => {
        if (searchMarkerRef.current && mapRef.current) {
          mapRef.current.removeLayer(searchMarkerRef.current);
          searchMarkerRef.current = null;
        }
        searchMarkerTimerRef.current = null;
      }, 15000);
    },
    [activateStateLayers]
  );

  const handleChangeOpacity = useCallback(
    (layerId: string, opacity: number) => {
      const clamped = Math.max(0, Math.min(1, opacity));
      opacityMapRef.current.set(layerId, clamped);
      patchLayerState(layerId, { opacity: clamped });

      const mounted = mountedLayersRef.current.get(layerId);
      if (!mounted) return;

      if (mounted instanceof L.LayerGroup) {
        mounted.eachLayer((child) => {
          if (
            'setOpacity' in child &&
            typeof (child as L.TileLayer).setOpacity === 'function'
          ) {
            (child as L.TileLayer).setOpacity(clamped);
          }
        });
      } else if (
        'setOpacity' in mounted &&
        typeof (mounted as L.TileLayer).setOpacity === 'function'
      ) {
        (mounted as L.TileLayer).setOpacity(clamped);
      }
    },
    [patchLayerState]
  );

  const activeLayersList = useMemo(
    () => MARINE_LAYERS.filter((l) => layerStates[l.id]?.visible),
    [layerStates]
  );

  const handleOpenOfflineModal = useCallback(() => {
    const map = mapRef.current;
    if (map) {
      const b = map.getBounds();
      setMapBounds({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    }
    setOfflineModalOpen(true);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const waypointMarkers = waypointMarkersRef.current;
    const mountedLayers = mountedLayersRef.current;
    const proxiedIds = proxiedIdsRef.current;

    disposedRef.current = false;
    proxiedIds.clear();

    const map = L.map(container, {
      center: DEFAULT_VIEWPORT.center,
      zoom: DEFAULT_VIEWPORT.zoom,
      zoomControl: false,
      preferCanvas: true,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

    mapRef.current = map;
    waypointLayerGroupRef.current = L.layerGroup().addTo(map);
    measureLayerGroupRef.current = L.layerGroup().addTo(map);
    gpsLayerGroupRef.current = L.layerGroup().addTo(map);

    // Phase 5: Dedicated pane for nearshore Marching Squares bathymetric contours
    let contourPane = map.getPane('spearchart-pane-nearshore-contours');
    if (!contourPane) {
      contourPane = map.createPane('spearchart-pane-nearshore-contours');
      contourPane.style.zIndex = '229';
      contourPane.style.pointerEvents = 'none';
    }
    contourLayerGroupRef.current = L.layerGroup().addTo(map);

    const syncViewport = () => {
      if (disposedRef.current) return;
      const center = map.getCenter();
      const b = map.getBounds();
      setViewport({
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom(),
      });
      setMapBounds({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
      // Update out-of-bounds layers cleanly to idle instead of stale loading indicators
      for (const config of MARINE_LAYERS) {
        if (!desiredVisibleRef.current.has(config.id) || !config.bounds) continue;
        if (!isLayerInMapBounds(config, map)) {
          patchLayerState(config.id, { status: 'idle' });
        }
      }
      scheduleNearshoreContourRefresh(false);
    };

    // Load offline cache stats FIRST so cached layers bind IndexedDB tiles on mount
    getOfflineCacheStats()
      .then((stats) => {
        if (disposedRef.current) return;
        setCachedTileCount(stats.totalTiles);
        cachedLayerIdsRef.current = new Set(stats.byLayer.map((item) => item.layerId));
      })
      .catch(() => {})
      .finally(() => {
        if (disposedRef.current || mapRef.current !== map) return;
        const defaultLayers = MARINE_LAYERS.filter((layer) => layer.defaultVisible).sort(
          (a, b) => a.zIndex - b.zIndex
        );
        for (const config of defaultLayers) {
          mountLayerByConfig(config);
        }
        syncViewport();
      });

    void refreshWaypoints();

    const onMapClick = (e: L.LeafletMouseEvent) => {
      const activeMode = modeRef.current;
      if (activeMode === 'inspect') {
        handlePointInspect(e.latlng.lat, e.latlng.lng);
        return;
      }

      if (activeMode === 'waypoint') {
        setWaypointModalState({
          lat: e.latlng.lat,
          lng: e.latlng.lng,
          editing: null,
        });
        return;
      }

      if (activeMode === 'measure') {
        if (measureFinishedRef.current) {
          measurePointsRef.current = [];
          measureFinishedRef.current = false;
        }
        measurePointsRef.current = [...measurePointsRef.current, e.latlng];
        renderMeasureGraphics();
      }
    };

    const onMapDblClick = () => {
      if (modeRef.current !== 'measure') return;
      const pts = measurePointsRef.current;
      if (pts.length >= 2) {
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        if (map.distance(last, prev) < 5 && pts.length > 2) {
          measurePointsRef.current = pts.slice(0, -1);
        }
        measureFinishedRef.current = true;
        renderMeasureGraphics();
      }
    };

    const onMapContextMenu = (e: L.LeafletMouseEvent) => {
      L.DomEvent.preventDefault(e.originalEvent);
      setWaypointModalState({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
        editing: null,
      });
    };

    map.on('moveend zoomend', syncViewport);
    map.on('click', onMapClick);
    map.on('dblclick', onMapDblClick);
    map.on('contextmenu', onMapContextMenu);

    return () => {
      disposedRef.current = true;
      inspectAbortRef.current?.abort();
      contourAbortRef.current?.abort();
      if (contourDebounceRef.current !== null) {
        window.clearTimeout(contourDebounceRef.current);
        contourDebounceRef.current = null;
      }
      if (searchMarkerTimerRef.current !== null) {
        window.clearTimeout(searchMarkerTimerRef.current);
        searchMarkerTimerRef.current = null;
      }
      if (
        gpsWatchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      map.off('moveend zoomend', syncViewport);
      map.off('click', onMapClick);
      map.off('dblclick', onMapDblClick);
      map.off('contextmenu', onMapContextMenu);
      if (probeMarkerRef.current) {
        map.removeLayer(probeMarkerRef.current);
        probeMarkerRef.current = null;
      }
      if (searchMarkerRef.current) {
        map.removeLayer(searchMarkerRef.current);
        searchMarkerRef.current = null;
      }
      contourLayerGroupRef.current?.clearLayers();
      contourLayerGroupRef.current = null;
      waypointLayerGroupRef.current?.clearLayers();
      waypointLayerGroupRef.current = null;
      waypointMarkers.clear();
      measureLayerGroupRef.current?.clearLayers();
      measureLayerGroupRef.current = null;
      gpsLayerGroupRef.current?.clearLayers();
      gpsLayerGroupRef.current = null;
      mountedLayers.forEach((layer) => {
        layer.off();
        if (layer instanceof L.LayerGroup) {
          layer.eachLayer((child) => child.off());
        }
        map.removeLayer(layer);
      });
      mountedLayers.clear();
      proxiedIds.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [
    handlePointInspect,
    mountLayerByConfig,
    patchLayerState,
    refreshWaypoints,
    renderMeasureGraphics,
    scheduleNearshoreContourRefresh,
  ]);

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        id="spearchart-map"
        className={`h-full w-full ${
          mode === 'waypoint' ? 'cursor-copy' : 'cursor-crosshair'
        }`}
        aria-label="SpearChart 海洋渔猎地图"
      />

      {/* Phase 3, 4 & 6: Floating Mode, Place Search & Offline Pack Toolbar */}
      <MapToolbar
        mode={mode}
        waypointCount={waypoints.length}
        cachedTileCount={cachedTileCount}
        isOffline={isOffline}
        drawerOpen={drawerOpen}
        measure={measure}
        onChangeMode={handleChangeMode}
        onToggleDrawer={() => {
          setDrawerOpen((prev) => {
            const next = !prev;
            if (next) handleCloseInspector();
            return next;
          });
        }}
        onOpenOfflineCache={handleOpenOfflineModal}
        onUndoMeasurePoint={handleUndoMeasurePoint}
        onFinishMeasure={handleFinishMeasure}
        onClearMeasure={handleClearMeasure}
        onSelectSearchResult={handleSelectSearchResult}
      />

      {/* Phase 2, 4, 5 & 6: Collapsible Layer Control Panel + Quick Region Switcher */}
      <LayerControlPanel
        viewport={viewport}
        activeRegionId={activeRegionId}
        activeBasemapId={activeBasemapId}
        layerStates={layerStates}
        nearshoreContoursEnabled={nearshoreContoursEnabled}
        nearshoreContourStatus={nearshoreContourStatus}
        onSelectRegion={handleSelectRegion}
        onToggleNearshoreContours={handleToggleNearshoreContours}
        onSelectBasemap={handleSelectBasemap}
        onToggleLayer={handleToggleLayer}
        onChangeOpacity={handleChangeOpacity}
      />

      {/* Phase 4: Real-time GPS Locate Floating Button */}
      <div
        ref={gpsControlRef}
        className="fixed bottom-12 right-3 z-[840] flex flex-col items-end gap-1.5"
      >
        {gpsStatus === 'tracking' && gpsAccuracyM !== null && (
          <span
            data-testid="gps-accuracy-pill"
            className="rounded-lg border border-sky-400/40 bg-slate-950/90 px-2 py-0.5 font-mono text-[10px] text-sky-300 shadow-lg backdrop-blur-md"
          >
            GPS ±{gpsAccuracyM}m
          </span>
        )}
        {gpsStatus === 'error' && gpsErrorMsg && (
          <span
            data-testid="gps-error-pill"
            className="rounded-lg border border-rose-500/40 bg-rose-950/90 px-2 py-0.5 text-[10px] text-rose-200 shadow-lg backdrop-blur-md"
          >
            {gpsErrorMsg}
          </span>
        )}
        <button
          type="button"
          data-testid="gps-locate-btn"
          onClick={handleToggleGps}
          aria-pressed={gpsStatus === 'locating' || gpsStatus === 'tracking'}
          title={
            gpsStatus === 'tracking'
              ? '停止实时 GPS 定位'
              : '开启实时 GPS 定位（显示当前位置蓝点与精度圈）'
          }
          className={`flex h-11 w-11 items-center justify-center rounded-xl border shadow-2xl backdrop-blur-xl transition ${
            gpsStatus === 'tracking'
              ? 'border-sky-400/70 bg-sky-500/25 text-sky-200 ring-2 ring-sky-400/30'
              : gpsStatus === 'locating'
                ? 'border-cyan-400/60 bg-slate-950/90 text-cyan-300'
                : 'border-slate-700/80 bg-slate-950/90 text-slate-200 hover:border-sky-400/60 hover:text-sky-300'
          }`}
        >
          {gpsStatus === 'locating' ? (
            <RefreshCw className="h-5 w-5 animate-spin" />
          ) : (
            <LocateFixed className="h-5 w-5" />
          )}
        </button>
      </div>

      {/* Phase 2, 5 & 6: Floating Point Inspector Card (Bottom Sheet on mobile) */}
      {inspectTarget && !drawerOpen && (
        <PointInspectorCard
          target={inspectTarget}
          loading={inspectLoading}
          result={inspectResult}
          forecastLoading={forecastLoading}
          forecast={forecastResult}
          forecastError={forecastError}
          onSaveAsWaypoint={() => {
            setWaypointModalState({
              lat: inspectTarget.lat,
              lng: inspectTarget.lng,
              editing: null,
              suggestedDepthM: inspectResult?.bathymetry.depthM ?? null,
              suggestedHabitat:
                inspectResult?.habitat.habitatLabel ??
                (inspectResult?.reef.isReef ? inspectResult.reef.reefClass || '岩礁 (Reef)' : ''),
            });
          }}
          onClose={handleCloseInspector}
        />
      )}

      {/* Phase 3 & 4: Private Waypoints Drawer (Bottom Sheet on mobile) */}
      <WaypointDrawer
        open={drawerOpen}
        waypoints={waypoints}
        onClose={() => setDrawerOpen(false)}
        onFlyTo={handleFlyToWaypoint}
        onEdit={(wp) =>
          setWaypointModalState({
            lat: wp.lat,
            lng: wp.lng,
            editing: wp,
          })
        }
        onDelete={handleDeleteWaypoint}
        onImport={handleImportWaypoints}
      />

      {/* Phase 3: Create / Edit Waypoint Modal */}
      {waypointModalState && (
        <WaypointModal
          initialLat={waypointModalState.lat}
          initialLng={waypointModalState.lng}
          editingWaypoint={waypointModalState.editing}
          suggestedDepthM={waypointModalState.suggestedDepthM}
          suggestedHabitat={waypointModalState.suggestedHabitat}
          onSave={handleSaveWaypoint}
          onCancel={() => setWaypointModalState(null)}
        />
      )}

      {/* Phase 4: Offline Viewport Cache Pack & Manager Modal */}
      <OfflineCacheModal
        open={offlineModalOpen}
        isOffline={isOffline}
        currentZoom={viewport.zoom}
        bounds={mapBounds}
        activeLayers={activeLayersList}
        onClose={() => setOfflineModalOpen(false)}
        onCacheUpdated={refreshOfflineCacheStats}
      />

      {/* Bottom disclaimer bar */}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[800] w-full max-w-2xl -translate-x-1/2 px-2 md:bottom-2 md:px-3">
        <div className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/30 bg-slate-950/85 px-2.5 py-1 text-[10px] text-amber-200/90 shadow-lg backdrop-blur-md md:px-3 md:py-1.5 md:text-[11px]">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate">
            水深与保护区图层仅供渔猎规划参考，不可用于船只导航；下水前请以 NSW FishSmart / QLD Fishing 2.0 最新法规为准。
          </span>
        </div>
      </div>
    </div>
  );
}
