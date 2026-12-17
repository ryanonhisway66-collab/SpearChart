'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Database,
  HardDrive,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  geoBoundsIntersect,
  MARINE_LAYERS,
  type MarineLayerConfig,
} from '@/config/layers';
import {
  clearOfflineTiles,
  formatBytes,
  getOfflineCacheStats,
  type OfflineCacheStats,
} from '@/lib/db';
import {
  downloadViewportOfflinePack,
  estimateTileCountForBounds,
  getLayerTileSize,
  MAX_OFFLINE_TILES_PER_PACK,
  type OfflineDownloadProgress,
} from '@/lib/offlineTiles';

interface OfflineCacheModalProps {
  open: boolean;
  isOffline: boolean;
  currentZoom: number;
  bounds: { north: number; south: number; east: number; west: number };
  activeLayers: MarineLayerConfig[];
  onClose: () => void;
  onCacheUpdated: () => Promise<void>;
}

const AVG_BYTES_PER_TILE_ESTIMATE = 22_000;

export default function OfflineCacheModal({
  open,
  isOffline,
  currentZoom,
  bounds,
  activeLayers,
  onClose,
  onCacheUpdated,
}: OfflineCacheModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [tab, setTab] = useState<'download' | 'manage'>('download');
  const clampedMinZoom = Math.max(10, Math.min(16, Math.round(currentZoom)));
  const [maxZoom, setMaxZoom] = useState<number>(() =>
    Math.min(16, Math.max(clampedMinZoom, clampedMinZoom + 1))
  );
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>(() =>
    activeLayers.map((l) => l.id)
  );
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<OfflineDownloadProgress | null>(null);
  const [resultMessage, setResultMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const [stats, setStats] = useState<OfflineCacheStats>({
    totalTiles: 0,
    totalBytes: 0,
    byLayer: [],
  });
  const [storageQuotaText, setStorageQuotaText] = useState<string>('');
  const [loadingStats, setLoadingStats] = useState(false);

  // Sync defaults when modal opens
  useEffect(() => {
    if (!open) return;
    setSelectedLayerIds(activeLayers.map((l) => l.id));
    setMaxZoom(Math.min(16, Math.max(clampedMinZoom, clampedMinZoom + 1)));
    setResultMessage('');
    setErrorMessage('');
  }, [open, activeLayers, clampedMinZoom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, [open]);

  const refreshStats = async () => {
    setLoadingStats(true);
    try {
      const next = await getOfflineCacheStats();
      setStats(next);
      if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est.usage !== undefined && est.quota !== undefined) {
          setStorageQuotaText(
            `${formatBytes(est.usage)} / ${formatBytes(est.quota)}`
          );
        }
      }
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    if (open) {
      void refreshStats();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const selectedLayers = useMemo(
    () => activeLayers.filter((l) => selectedLayerIds.includes(l.id)),
    [activeLayers, selectedLayerIds]
  );

  const layerTileCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const layer of activeLayers) {
      if (layer.bounds && !geoBoundsIntersect(bounds, layer.bounds)) {
        map.set(layer.id, 0);
      } else {
        map.set(
          layer.id,
          estimateTileCountForBounds(bounds, clampedMinZoom, maxZoom, getLayerTileSize(layer))
        );
      }
    }
    return map;
  }, [activeLayers, bounds, clampedMinZoom, maxZoom]);

  const perLayerTileCount = useMemo(
    () => estimateTileCountForBounds(bounds, clampedMinZoom, maxZoom, 256),
    [bounds, clampedMinZoom, maxZoom]
  );

  const totalEstimatedTiles = useMemo(
    () => selectedLayers.reduce((sum, l) => sum + (layerTileCounts.get(l.id) ?? 0), 0),
    [selectedLayers, layerTileCounts]
  );
  const totalEstimatedBytes = totalEstimatedTiles * AVG_BYTES_PER_TILE_ESTIMATE;
  const exceedsLimit = totalEstimatedTiles > MAX_OFFLINE_TILES_PER_PACK;

  if (!open) return null;

  const zoomOptions: number[] = [];
  for (let z = clampedMinZoom; z <= 16; z++) {
    zoomOptions.push(z);
  }

  const toggleLayerSelection = (id: string) => {
    setSelectedLayerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleStartDownload = async () => {
    if (selectedLayers.length === 0 || exceedsLimit || isOffline) return;

    setDownloading(true);
    setResultMessage('');
    setErrorMessage('');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const summary = await downloadViewportOfflinePack({
        bounds,
        minZoom: clampedMinZoom,
        maxZoom,
        layers: selectedLayers,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });

      await refreshStats();
      await onCacheUpdated();

      if (controller.signal.aborted) {
        setResultMessage(`已取消下载（已保存 ${summary.cachedNew} 张新瓦片）`);
      } else {
        setResultMessage(
          `离线包缓存完成：新增 ${summary.cachedNew} 张，复用 ${summary.skippedExisting} 张${
            summary.failed > 0 ? `，失败 ${summary.failed} 张` : ''
          }（+${formatBytes(summary.bytesAdded)}）`
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '离线缓存下载失败');
    } finally {
      setDownloading(false);
      abortRef.current = null;
    }
  };

  const handleCancelDownload = () => {
    abortRef.current?.abort();
  };

  const handleClearLayer = async (layerId: string) => {
    await clearOfflineTiles(layerId);
    await refreshStats();
    await onCacheUpdated();
  };

  const handleClearAll = async () => {
    await clearOfflineTiles();
    await refreshStats();
    await onCacheUpdated();
    setResultMessage('已清空全部离线海图缓存');
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <div
      ref={containerRef}
      data-testid="offline-cache-modal"
      className="fixed inset-0 z-[1150] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm md:items-center md:p-4"
    >
      <div className="flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/80 bg-slate-950/95 shadow-2xl md:max-w-lg md:rounded-2xl md:border">
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2 md:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400">
              <HardDrive className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                当前海域离线缓存 (IndexedDB)
              </h2>
              <p className="text-[11px] text-slate-400">
                已缓存 {stats.totalTiles} 张瓦片 · 占用 {formatBytes(stats.totalBytes)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900 text-slate-400 hover:text-slate-100"
            aria-label="关闭离线缓存弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-4 pt-2 gap-2">
          <button
            type="button"
            data-testid="offline-tab-download"
            onClick={() => setTab('download')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition ${
              tab === 'download'
                ? 'border-cyan-400 text-cyan-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <CloudDownload className="h-3.5 w-3.5" />
            <span>下载当前海域离线包</span>
          </button>
          <button
            type="button"
            data-testid="offline-tab-manage"
            onClick={() => setTab('manage')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition ${
              tab === 'manage'
                ? 'border-cyan-400 text-cyan-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>缓存空间管理 ({stats.totalTiles})</span>
          </button>
        </div>

        {/* Content */}
        <div className="spearchart-scroll flex-1 overflow-y-auto p-4 space-y-3.5">
          {isOffline && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
              <span>当前处于离线状态，已缓存瓦片可正常离线浏览；恢复信号后可下载新海域。</span>
            </div>
          )}

          {resultMessage && (
            <div
              data-testid="offline-download-result"
              className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{resultMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {tab === 'download' ? (
            <>
              {/* Zoom Range Selector */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/65 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">选择缩放级别范围</span>
                  <span className="font-mono text-cyan-300">
                    Z{clampedMinZoom} → Z{maxZoom}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {zoomOptions.map((z) => {
                    const active = maxZoom === z;
                    return (
                      <button
                        key={z}
                        type="button"
                        disabled={downloading}
                        data-testid={`offline-zoom-${z}`}
                        onClick={() => setMaxZoom(z)}
                        className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${
                          active
                            ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {z === clampedMinZoom ? `仅 Z${z}` : `Z${clampedMinZoom}–Z${z}`}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400">
                  单层瓦片数：{perLayerTileCount} 张 · 范围：{bounds.south.toFixed(3)}°~
                  {bounds.north.toFixed(3)}°, {bounds.west.toFixed(3)}°~{bounds.east.toFixed(3)}°
                </p>
              </div>

              {/* Layer checkboxes */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/65 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    包含当前开启图层 ({selectedLayers.length}/{activeLayers.length})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {activeLayers.map((layer) => {
                    const checked = selectedLayerIds.includes(layer.id);
                    return (
                      <label
                        key={layer.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-200"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={downloading}
                            checked={checked}
                            onChange={() => toggleLayerSelection(layer.id)}
                            className="h-3.5 w-3.5 accent-cyan-400"
                          />
                          <span className="truncate">{layer.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {layerTileCounts.get(layer.id) ?? 0} 张
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Estimate & Limit Guard */}
              <div
                data-testid="offline-tile-estimate"
                className={`rounded-xl border px-3 py-2.5 text-xs ${
                  exceedsLimit
                    ? 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                    : 'border-slate-800 bg-slate-900/75 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between font-medium">
                  <span>预估总瓦片数</span>
                  <span className="font-mono">
                    {totalEstimatedTiles} / {MAX_OFFLINE_TILES_PER_PACK} 张（约{' '}
                    {formatBytes(totalEstimatedBytes)}）
                  </span>
                </div>
                {exceedsLimit && (
                  <p className="mt-1 text-[11px] text-rose-300">
                    超出单次最大缓存限制（{MAX_OFFLINE_TILES_PER_PACK} 张），请缩小地图视野、减少勾选图层或降低最大缩放级别。
                  </p>
                )}
              </div>

              {/* Live progress bar */}
              {downloading && progress && (
                <div className="rounded-xl border border-cyan-500/30 bg-slate-900/85 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-cyan-200">
                    <span className="flex items-center gap-1.5">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      正在拉取并写入 IndexedDB...
                    </span>
                    <span className="font-mono">
                      {progress.completed} / {progress.total} ({progressPct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-cyan-400 transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Download / Cancel button */}
              <div className="flex items-center justify-end gap-2">
                {downloading ? (
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    className="rounded-xl border border-rose-500/50 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    取消下载
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="start-offline-download-btn"
                    disabled={
                      isOffline || selectedLayers.length === 0 || exceedsLimit
                    }
                    onClick={handleStartDownload}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <CloudDownload className="h-4 w-4" />
                    <span>开始缓存离线包</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            /* Manage Cache Tab */
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="text-[11px] text-slate-400">已缓存瓦片总数</div>
                  <div
                    data-testid="cache-total-tiles"
                    className="mt-1 font-mono text-lg font-bold text-cyan-300"
                  >
                    {loadingStats ? '...' : `${stats.totalTiles} 张`}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="text-[11px] text-slate-400">瓦片占用空间</div>
                  <div
                    data-testid="cache-total-bytes"
                    className="mt-1 font-mono text-lg font-bold text-slate-100"
                  >
                    {loadingStats ? '...' : formatBytes(stats.totalBytes)}
                  </div>
                  {storageQuotaText && (
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      浏览器总配额：{storageQuotaText}
                    </div>
                  )}
                </div>
              </div>

              {stats.byLayer.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-400">
                  暂无离线缓存瓦片，可在“下载当前海域离线包”标签中缓存目标潜区。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {stats.byLayer.map((item) => {
                    const layerMeta = MARINE_LAYERS.find((l) => l.id === item.layerId);
                    return (
                      <div
                        key={item.layerId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-100">
                            {layerMeta?.name ?? item.layerId}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {item.tileCount} 张 · {formatBytes(item.totalBytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleClearLayer(item.layerId)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/70 px-2 py-1 text-[10px] text-slate-300 hover:border-rose-500/60 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>清理</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  data-testid="clear-all-cache-btn"
                  disabled={stats.totalTiles === 0}
                  onClick={() => void handleClearAll()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>一键清理全部离线缓存</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
