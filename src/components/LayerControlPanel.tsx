'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  Anchor,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Layers,
  Map as MapIcon,
  MapPin,
  Mountain,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Type,
  Waves,
  AlertTriangle,
  CheckCircle2,
  ListFilter,
} from 'lucide-react';
import {
  MARINE_LAYERS,
  REGION_PRESETS,
  type MarineLayerConfig,
  type RegionPreset,
} from '@/config/layers';
import { fetchLayerLegend, layerSupportsLegend } from '@/lib/gisQuery';
import {
  NEARSHORE_CONTOUR_LEVELS,
  NEARSHORE_CONTOUR_MIN_ZOOM,
} from '@/lib/nearshoreContours';
import type {
  LayerLegendData,
  LayerRuntimeState,
  NearshoreContourStatus,
} from '@/types/marine';

interface LayerControlPanelProps {
  viewport: { lat: number; lng: number; zoom: number };
  activeRegionId: string;
  activeBasemapId: string;
  layerStates: Record<string, LayerRuntimeState>;
  nearshoreContoursEnabled: boolean;
  nearshoreContourStatus: NearshoreContourStatus;
  onSelectRegion: (preset: RegionPreset) => void;
  onToggleNearshoreContours: (enabled: boolean) => void;
  onSelectBasemap: (basemapId: string) => void;
  onToggleLayer: (layerId: string, visible: boolean) => void;
  onChangeOpacity: (layerId: string, opacity: number) => void;
}

const OVERLAY_GROUPS: Array<{
  category: Exclude<MarineLayerConfig['category'], 'basemap'>;
  title: string;
  icon: typeof Waves;
  accent: string;
}> = [
  {
    category: 'labels',
    title: '地名与街道标注',
    icon: Type,
    accent: 'text-sky-300',
  },
  {
    category: 'bathymetry',
    title: '海底地形',
    icon: Waves,
    accent: 'text-cyan-400',
  },
  {
    category: 'contours',
    title: '等深线参考',
    icon: Activity,
    accent: 'text-teal-300',
  },
  {
    category: 'ocean_color',
    title: '卫星水色 / 海温',
    icon: Eye,
    accent: 'text-indigo-300',
  },
  {
    category: 'habitat',
    title: '海底底质 / 礁区',
    icon: Mountain,
    accent: 'text-emerald-400',
  },
  {
    category: 'regulation',
    title: '法规保护区',
    icon: ShieldAlert,
    accent: 'text-rose-400',
  },
  {
    category: 'navigation',
    title: '航海标识',
    icon: Navigation,
    accent: 'text-amber-400',
  },
];

function RegionBadge({ region }: { region?: MarineLayerConfig['region'] }) {
  if (!region || region === 'global') return null;
  if (region === 'qld') {
    return (
      <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.2 text-[9px] font-semibold text-emerald-300">
        QLD
      </span>
    );
  }
  if (region === 'nsw') {
    return (
      <span className="shrink-0 rounded bg-sky-500/15 px-1 py-0.2 text-[9px] font-semibold text-sky-300">
        NSW
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded bg-slate-700/80 px-1 py-0.2 text-[9px] font-medium text-slate-300">
      全澳
    </span>
  );
}

function LegendDrawer({ layer }: { layer: MarineLayerConfig }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [legend, setLegend] = useState<LayerLegendData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [wmsImgFailed, setWmsImgFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setErrorMsg('');
    setWmsImgFailed(false);

    fetchLayerLegend(layer, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setLegend(data);
        setStatus('ready');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : '图例加载失败');
        setStatus('error');
      });

    return () => controller.abort();
  }, [layer]);

  if (status === 'loading') {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-900/70 px-2.5 py-2 text-[11px] text-slate-400">
        <RefreshCw className="h-3 w-3 animate-spin text-cyan-400" />
        <span>正在获取官方实时图例...</span>
      </div>
    );
  }

  if (status === 'error' || !legend) {
    return (
      <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-2 text-[11px] text-rose-300">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>图例获取失败：{errorMsg || '服务无响应'}</span>
      </div>
    );
  }

  if (legend.kind === 'wms' && legend.wmsImageUrl) {
    return (
      <div className="mt-2 rounded-lg border border-slate-700/70 bg-slate-900/80 p-2">
        <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
          <span>WMS GetLegendGraphic</span>
          <span className="truncate max-w-[140px]">{layer.attribution}</span>
        </div>
        {wmsImgFailed ? (
          <div className="flex items-center gap-1.5 py-1 text-[11px] text-rose-300">
            <AlertTriangle className="h-3 w-3" />
            <span>WMS 图例图像加载失败</span>
          </div>
        ) : (
          <div className="max-h-52 overflow-auto rounded-md bg-slate-100/95 p-2 shadow-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={legend.wmsImageUrl}
              alt={`${layer.name} 图例`}
              className="max-w-full h-auto block"
              onError={() => setWmsImgFailed(true)}
            />
          </div>
        )}
      </div>
    );
  }

  const swatches = legend.swatches ?? [];
  const isContinuousRamp =
    swatches.length === 3 &&
    swatches[1]?.label.trim() === '' &&
    (swatches[0]?.label.toLowerCase().includes('high') ||
      swatches[2]?.label.toLowerCase().includes('low'));

  return (
    <div className="mt-2 rounded-lg border border-slate-700/70 bg-slate-900/80 p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
        <span>ArcGIS 官方图例</span>
        <span>{swatches.length} 项</span>
      </div>
      {swatches.length === 0 ? (
        <p className="text-[11px] text-slate-400">上游服务未返回图例条目</p>
      ) : (
        <ul className={isContinuousRamp ? 'space-y-0' : 'space-y-1.5'}>
          {swatches.map((swatch, idx) => (
            <li
              key={`${layer.id}-swatch-${idx}`}
              className="flex items-center gap-2 text-[11px] leading-tight text-slate-200"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:${swatch.contentType};base64,${swatch.imageData}`}
                alt={swatch.label || '图例色标'}
                className="h-4 w-5 shrink-0 object-contain rounded-[2px] bg-slate-950/60"
              />
              <span className="truncate text-slate-300">
                {swatch.label || (isContinuousRamp ? '— 渐变过渡 —' : '默认图斑')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusPill({ state }: { state?: LayerRuntimeState }) {
  if (!state || !state.visible) return null;

  if (state.status === 'loading') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
        <RefreshCw className="h-2.5 w-2.5 animate-spin" />
        加载中
      </span>
    );
  }
  if (state.status === 'loaded') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
        <CheckCircle2 className="h-2.5 w-2.5" />
        直连
      </span>
    );
  }
  if (state.status === 'proxied') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
        <CheckCircle2 className="h-2.5 w-2.5" />
        代理
      </span>
    );
  }
  if (state.status === 'error') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
        <AlertTriangle className="h-2.5 w-2.5" />
        异常
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
      范围外
    </span>
  );
}

export default function LayerControlPanel({
  viewport,
  activeRegionId,
  activeBasemapId,
  layerStates,
  nearshoreContoursEnabled,
  nearshoreContourStatus,
  onSelectRegion,
  onToggleNearshoreContours,
  onSelectBasemap,
  onToggleLayer,
  onChangeOpacity,
}: LayerControlPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [openLegends, setOpenLegends] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, [collapsed]);

  const basemaps = MARINE_LAYERS.filter((l) => l.category === 'basemap');
  const activeOverlayCount =
    MARINE_LAYERS.filter((l) => l.category !== 'basemap' && layerStates[l.id]?.visible).length +
    (nearshoreContoursEnabled ? 1 : 0);

  const toggleLegend = (layerId: string) => {
    setOpenLegends((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  };

  if (collapsed) {
    return (
      <div
        ref={panelRef}
        className="fixed bottom-12 left-3 z-[850] flex items-center gap-2 md:bottom-auto md:top-3"
      >
        <button
          type="button"
          data-testid="expand-layer-panel-btn"
          onClick={() => setCollapsed(false)}
          className="group flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-950/90 px-3 py-2 text-left shadow-2xl backdrop-blur-xl transition hover:border-cyan-400/60 hover:bg-slate-900/95"
          aria-label="展开图层控制面板"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400 md:h-8 md:w-8">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold tracking-tight text-slate-100 md:text-sm">
                图层与区域
              </span>
              <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
                {activeOverlayCount} 叠加层
              </span>
            </div>
            <p className="hidden font-mono text-[11px] text-slate-400 md:block">
              {viewport.lat.toFixed(4)}, {viewport.lng.toFixed(4)} · Z{viewport.zoom}
            </p>
          </div>
          <ChevronRight className="ml-0.5 h-4 w-4 text-slate-400 transition group-hover:text-cyan-300" />
        </button>
      </div>
    );
  }

  return (
    <aside
      ref={panelRef}
      data-testid="layer-control-panel"
      aria-label="图层控制面板"
      className="fixed inset-x-0 bottom-0 z-[880] flex max-h-[72vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/80 bg-slate-950/92 shadow-2xl backdrop-blur-xl md:inset-x-auto md:bottom-auto md:left-3 md:top-3 md:z-[850] md:max-h-[calc(100vh-5.5rem)] md:w-[330px] md:rounded-2xl md:border"
    >
      {/* Mobile Bottom Sheet drag handle */}
      <div className="flex justify-center pt-2 md:hidden">
        <span className="h-1 w-10 rounded-full bg-slate-700" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400 ring-1 ring-cyan-400/30">
            <Anchor className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-semibold tracking-tight text-slate-100">
                SpearChart
              </h1>
              <span className="rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
                NSW · QLD
              </span>
            </div>
            <p className="truncate font-mono text-[11px] text-slate-400">
              {viewport.lat.toFixed(4)}, {viewport.lng.toFixed(4)} · Z{viewport.zoom}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="collapse-layer-panel-btn"
          onClick={() => setCollapsed(true)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/70 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
          title="折叠图层面板"
          aria-label="折叠图层面板"
        >
          <ChevronLeft className="h-4 w-4 -rotate-90 md:rotate-0" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="spearchart-scroll flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
        {/* Phase 6: Quick Region Switcher */}
        <section data-testid="region-switcher">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <MapPin className="h-3.5 w-3.5 text-amber-400" />
              <span>快速定位区域</span>
            </div>
            <span className="text-[10px] text-slate-500">自动切州图层</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REGION_PRESETS.map((preset) => {
              const active = activeRegionId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`region-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => onSelectRegion(preset)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? preset.state === 'qld'
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 shadow-sm'
                        : 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200 shadow-sm'
                      : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-600 hover:bg-slate-800/80 hover:text-slate-100'
                  }`}
                >
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Basemap Radio Group */}
        <section className="border-t border-slate-800/80 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <MapIcon className="h-3.5 w-3.5 text-cyan-400" />
              <span>底图切换</span>
            </div>
            <span className="text-[10px] text-slate-500">直连高速瓦片</span>
          </div>
          <div className="grid grid-cols-1 gap-1.5" role="radiogroup" aria-label="底图选择">
            {basemaps.map((basemap) => {
              const selected = activeBasemapId === basemap.id;
              const state = layerStates[basemap.id];
              return (
                <label
                  key={basemap.id}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                    selected
                      ? 'border-cyan-400/60 bg-cyan-500/12 text-slate-100 shadow-sm'
                      : 'border-slate-800/80 bg-slate-900/50 text-slate-300 hover:border-slate-700 hover:bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="radio"
                      name="spearchart-basemap"
                      value={basemap.id}
                      checked={selected}
                      onChange={() => onSelectBasemap(basemap.id)}
                      className="h-3.5 w-3.5 accent-cyan-400 cursor-pointer"
                    />
                    <span className="truncate text-xs font-medium">{basemap.name}</span>
                    <RegionBadge region={basemap.region} />
                  </div>
                  {selected && <StatusPill state={state} />}
                </label>
              );
            })}
          </div>
        </section>

        {/* Grouped Overlays */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between border-t border-slate-800/80 pt-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Layers className="h-3.5 w-3.5 text-cyan-400" />
              <span>专业叠加层</span>
            </div>
            <span className="text-[10px] text-slate-500">
              已启用 {activeOverlayCount} 项
            </span>
          </div>

          {OVERLAY_GROUPS.map((group) => {
            const GroupIcon = group.icon;
            const layers = MARINE_LAYERS.filter((l) => l.category === group.category);
            if (layers.length === 0) return null;

            return (
              <section key={group.category} className="space-y-2">
                <h2 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-300">
                  <GroupIcon className={`h-3.5 w-3.5 ${group.accent}`} />
                  <span>{group.title}</span>
                </h2>

                <div className="space-y-2">
                  {layers.map((layer) => {
                    const state = layerStates[layer.id];
                    const isVisible = state?.visible ?? layer.defaultVisible;
                    const opacity = state?.opacity ?? layer.defaultOpacity;
                    const opacityPct = Math.round(opacity * 100);
                    const hasLegend = layerSupportsLegend(layer);
                    const legendOpen = Boolean(openLegends[layer.id]);

                    return (
                      <div
                        key={layer.id}
                        className={`rounded-xl border px-3 py-2.5 transition ${
                          isVisible
                            ? 'border-slate-700/80 bg-slate-900/75'
                            : 'border-slate-800/70 bg-slate-900/35'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <label className="flex cursor-pointer items-center gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              data-testid={`layer-toggle-${layer.id}`}
                              checked={isVisible}
                              onChange={(e) => onToggleLayer(layer.id, e.target.checked)}
                              className="h-3.5 w-3.5 shrink-0 rounded accent-cyan-400 cursor-pointer"
                            />
                            <span
                              className={`truncate text-xs font-medium ${
                                isVisible ? 'text-slate-100' : 'text-slate-400'
                              }`}
                              title={layer.name}
                            >
                              {layer.name}
                            </span>
                            <RegionBadge region={layer.region} />
                          </label>
                          <StatusPill state={state} />
                        </div>

                        {layer.description && (
                          <p className="mt-1 pl-5 text-[10px] leading-snug text-slate-400">
                            {layer.description}
                          </p>
                        )}

                        {/* Opacity slider + Legend button */}
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-[10px] text-slate-400 shrink-0">透明度</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={opacityPct}
                            disabled={!isVisible}
                            aria-label={`${layer.name} 透明度`}
                            onChange={(e) =>
                              onChangeOpacity(layer.id, Number(e.target.value) / 100)
                            }
                            className="spearchart-range h-1.5 flex-1 cursor-pointer accent-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
                          />
                          <span className="w-8 text-right font-mono text-[10px] tabular-nums text-slate-300">
                            {opacityPct}%
                          </span>
                          {hasLegend && (
                            <button
                              type="button"
                              onClick={() => toggleLegend(layer.id)}
                              aria-expanded={legendOpen}
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                legendOpen
                                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                                  : 'border-slate-700/70 bg-slate-800/70 text-slate-300 hover:border-slate-500 hover:text-slate-100'
                              }`}
                            >
                              <ListFilter className="h-2.5 w-2.5" />
                              <span>图例</span>
                              <ChevronDown
                                className={`h-2.5 w-2.5 transition-transform ${
                                  legendOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>

                        {hasLegend && legendOpen && <LegendDrawer layer={layer} />}
                      </div>
                    );
                  })}

                  {/* Nearshore Bathymetric Contours Enhancement Switch (Z13+ Marching Squares, NSW only) */}
                  {group.category === 'contours' && (
                    <div
                      data-testid="nearshore-contours-card"
                      className={`rounded-xl border px-3 py-2.5 transition ${
                        nearshoreContoursEnabled
                          ? 'border-teal-500/50 bg-teal-950/25'
                          : 'border-slate-800/70 bg-slate-900/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex cursor-pointer items-center gap-2 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            data-testid="nearshore-contours-toggle"
                            checked={nearshoreContoursEnabled}
                            onChange={(e) => onToggleNearshoreContours(e.target.checked)}
                            className="h-3.5 w-3.5 shrink-0 rounded accent-teal-400 cursor-pointer"
                          />
                          <span
                            className={`truncate text-xs font-medium ${
                              nearshoreContoursEnabled ? 'text-slate-100' : 'text-slate-400'
                            }`}
                          >
                            近岸等深线增强 (5m/10m/15m/20m/30m)
                          </span>
                        </label>
                        {nearshoreContoursEnabled && (
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                              nearshoreContourStatus === 'loading'
                                ? 'bg-amber-500/15 text-amber-300'
                                : nearshoreContourStatus === 'ready'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : nearshoreContourStatus === 'out-of-bounds'
                                    ? 'bg-slate-800 text-slate-400'
                                    : nearshoreContourStatus === 'zoom-low'
                                      ? 'bg-slate-700/70 text-slate-300'
                                      : nearshoreContourStatus === 'error'
                                        ? 'bg-rose-500/15 text-rose-300'
                                        : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {nearshoreContourStatus === 'loading' && (
                              <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                            )}
                            {nearshoreContourStatus === 'loading'
                              ? '采样中'
                              : nearshoreContourStatus === 'ready'
                                ? '已生成'
                                : nearshoreContourStatus === 'out-of-bounds'
                                  ? '仅限 NSW'
                                  : nearshoreContourStatus === 'zoom-low'
                                    ? `需 Z${NEARSHORE_CONTOUR_MIN_ZOOM}+`
                                    : nearshoreContourStatus === 'error'
                                      ? '异常'
                                      : '待命'}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 pl-5 text-[10px] leading-snug text-slate-400">
                        NSW 近岸缩放 ≥ Z{NEARSHORE_CONTOUR_MIN_ZOOM} 时实时采样 5m LiDAR 绘制等深线（QLD 自动跳过）
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1 pl-5">
                        {NEARSHORE_CONTOUR_LEVELS.map((lv) => (
                          <span
                            key={lv.depthM}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                            style={{ color: lv.color }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: lv.color }}
                            />
                            {lv.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {/* Click hint footer inside panel */}
        <div className="flex items-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-950/25 px-3 py-2 text-[11px] text-cyan-200/90">
          <Compass className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span>单击 NSW / QLD 任意海域即可探查实时水深、能见度、海况潮汐与禁渔区状态</span>
        </div>
      </div>
    </aside>
  );
}
