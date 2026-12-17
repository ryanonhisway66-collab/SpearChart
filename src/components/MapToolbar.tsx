'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Bookmark,
  Check,
  CloudDownload,
  Crosshair,
  Loader2,
  MapPin,
  MapPinPlus,
  Ruler,
  Search,
  Trash2,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  formatDistanceNM,
  formatDistanceShortMeters,
} from '@/lib/gpxUtils';
import { searchAustralianPlaces } from '@/lib/gisQuery';
import type {
  MapInteractionMode,
  MeasureSummary,
  PlaceSearchResult,
} from '@/types/marine';

interface MapToolbarProps {
  mode: MapInteractionMode;
  waypointCount: number;
  cachedTileCount: number;
  isOffline: boolean;
  drawerOpen: boolean;
  measure: MeasureSummary;
  onChangeMode: (mode: MapInteractionMode) => void;
  onToggleDrawer: () => void;
  onOpenOfflineCache: () => void;
  onUndoMeasurePoint: () => void;
  onFinishMeasure: () => void;
  onClearMeasure: () => void;
  onSelectSearchResult: (result: PlaceSearchResult) => void;
}

export default function MapToolbar({
  mode,
  waypointCount,
  cachedTileCount,
  isOffline,
  drawerOpen,
  measure,
  onChangeMode,
  onToggleDrawer,
  onOpenOfflineCache,
  onUndoMeasurePoint,
  onFinishMeasure,
  onClearMeasure,
  onSelectSearchResult,
}: MapToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // 400ms debounced Nominatim search (Australia prioritized)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearchResults([]);
      setSearchError('');
      setSearchLoading(false);
      return;
    }

    if (isOffline) {
      setSearchResults([]);
      setSearchError('离线模式暂不可用在线地名搜索');
      setSearchLoading(false);
      setDropdownOpen(true);
      return;
    }

    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchLoading(true);
      setSearchError('');
      setDropdownOpen(true);

      searchAustralianPlaces(trimmed, controller.signal)
        .then((items) => {
          if (controller.signal.aborted) return;
          setSearchResults(items);
          setSearchLoading(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setSearchError(err instanceof Error ? err.message : '搜索服务暂不可用');
          setSearchResults([]);
          setSearchLoading(false);
        });
    }, 400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, isOffline]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const handlePickResult = (item: PlaceSearchResult) => {
    setSearchQuery(item.shortName);
    setDropdownOpen(false);
    onSelectSearchResult(item);
  };

  const handleClearSearch = () => {
    searchAbortRef.current?.abort();
    setSearchQuery('');
    setSearchResults([]);
    setSearchError('');
    setDropdownOpen(false);
  };

  const lastSegment =
    measure.segmentMeters.length > 0
      ? measure.segmentMeters[measure.segmentMeters.length - 1]
      : 0;

  return (
    <div
      ref={toolbarRef}
      data-testid="map-toolbar"
      className="fixed inset-x-2 top-2 z-[860] flex flex-col items-center gap-1.5 md:inset-x-auto md:left-1/2 md:top-3 md:-translate-x-1/2 md:gap-2"
    >
      {/* Main mode pill (responsive compact layout for <768px) */}
      <div className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-700/75 bg-slate-950/90 p-1 shadow-2xl backdrop-blur-xl md:flex-nowrap md:p-1.5">
        <button
          type="button"
          data-testid="mode-inspect"
          aria-pressed={mode === 'inspect'}
          onClick={() => onChangeMode('inspect')}
          className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition md:gap-1.5 md:px-3 md:text-xs ${
            mode === 'inspect'
              ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/60 shadow-sm'
              : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5 shrink-0" />
          <span className="md:hidden">探查</span>
          <span className="hidden md:inline">探查模式</span>
        </button>

        <button
          type="button"
          data-testid="mode-waypoint"
          aria-pressed={mode === 'waypoint'}
          onClick={() => onChangeMode('waypoint')}
          className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition md:gap-1.5 md:px-3 md:text-xs ${
            mode === 'waypoint'
              ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/60 shadow-sm'
              : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          <MapPinPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="md:hidden">打点</span>
          <span className="hidden md:inline">打点模式</span>
        </button>

        <button
          type="button"
          data-testid="mode-measure"
          aria-pressed={mode === 'measure'}
          onClick={() => onChangeMode('measure')}
          className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition md:gap-1.5 md:px-3 md:text-xs ${
            mode === 'measure'
              ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60 shadow-sm'
              : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          <Ruler className="h-3.5 w-3.5 shrink-0" />
          <span className="md:hidden">测距</span>
          <span className="hidden md:inline">测距模式</span>
        </button>

        <div className="mx-0.5 hidden h-5 w-px bg-slate-700/80 md:block" />

        <button
          type="button"
          data-testid="toggle-waypoint-drawer"
          aria-expanded={drawerOpen}
          onClick={onToggleDrawer}
          className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition md:gap-1.5 md:px-3 md:text-xs ${
            drawerOpen
              ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60'
              : 'text-slate-200 hover:bg-slate-800/80 hover:text-white'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className="md:hidden">潜点</span>
          <span className="hidden md:inline">潜点库</span>
          <span
            data-testid="waypoint-count-badge"
            className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300"
          >
            {waypointCount}
          </span>
        </button>

        <button
          type="button"
          data-testid="open-offline-cache-btn"
          onClick={onOpenOfflineCache}
          className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition md:gap-1.5 md:px-3 md:text-xs ${
            isOffline
              ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
              : 'text-slate-200 hover:bg-slate-800/80 hover:text-white'
          }`}
          title="下载当前海域离线包 / 管理缓存"
        >
          {isOffline ? (
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          ) : (
            <CloudDownload className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          )}
          <span className="md:hidden">离线</span>
          <span className="hidden md:inline">离线包</span>
          {cachedTileCount > 0 && (
            <span
              data-testid="offline-cache-badge"
              className="rounded-full bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
            >
              {cachedTileCount}
            </span>
          )}
        </button>
      </div>

      {/* Phase 6: Lightweight Australian Place / Beach Search Bar (Nominatim, 400ms debounce) */}
      <div
        ref={searchBoxRef}
        className="relative w-full max-w-[330px] md:w-[340px]"
      >
        <div className="flex items-center gap-2 rounded-xl border border-slate-700/75 bg-slate-950/90 px-2.5 py-1.5 shadow-xl backdrop-blur-xl focus-within:border-cyan-400/70 focus-within:ring-1 focus-within:ring-cyan-400/35">
          {searchLoading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
          ) : (
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <input
            type="text"
            data-testid="place-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => {
              if (searchResults.length > 0 || searchError) {
                setDropdownOpen(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDropdownOpen(false);
              } else if (e.key === 'Enter' && searchResults.length > 0) {
                e.preventDefault();
                handlePickResult(searchResults[0]);
              }
            }}
            placeholder="搜索澳洲地名 / 海滩（如 Mooloolaba, Noosa Heads）"
            aria-label="搜索澳洲地名或海滩"
            className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="清除搜索"
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Search Results Dropdown */}
        {dropdownOpen && (searchLoading || searchError || searchResults.length > 0 || searchQuery.trim().length >= 2) && (
          <div
            data-testid="place-search-results"
            className="spearchart-scroll absolute left-0 right-0 top-full mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-slate-700/80 bg-slate-950/96 p-1 shadow-2xl backdrop-blur-xl"
          >
            {searchLoading ? (
              <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                <span>正在搜索澳洲地名与海滩...</span>
              </div>
            ) : searchError ? (
              <div className="px-3 py-2 text-xs text-rose-300">{searchError}</div>
            ) : searchResults.length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-400">
                未找到匹配的澳洲地点，请尝试英文拼写（如 Noosa Heads）
              </div>
            ) : (
              <ul className="space-y-0.5">
                {searchResults.map((item) => {
                  const isQld = item.displayName.toLowerCase().includes('queensland');
                  const isNsw = item.displayName.toLowerCase().includes('new south wales');
                  return (
                    <li key={item.placeId}>
                      <button
                        type="button"
                        data-testid="place-search-result-item"
                        onClick={() => handlePickResult(item)}
                        className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-cyan-500/15"
                      >
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-slate-100">
                              {item.shortName}
                            </span>
                            {isQld && (
                              <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.2 text-[9px] font-semibold text-emerald-300">
                                QLD
                              </span>
                            )}
                            {isNsw && (
                              <span className="shrink-0 rounded bg-sky-500/20 px-1 py-0.2 text-[9px] font-semibold text-sky-300">
                                NSW
                              </span>
                            )}
                          </div>
                          {item.subtitle && (
                            <p className="truncate text-[10px] text-slate-400">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Offline Status Pill */}
      {isOffline && (
        <div
          data-testid="offline-status-banner"
          className="flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-950/90 px-3 py-1 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-md"
        >
          <WifiOff className="h-3 w-3 text-amber-400" />
          <span>离线模式 · 正在使用本地 IndexedDB 海图与潜点缓存</span>
        </div>
      )}

      {/* Contextual sub-bar for Waypoint mode */}
      {mode === 'waypoint' && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] text-emerald-200 shadow-lg backdrop-blur-md">
          <MapPinPlus className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>单击或右键地图海域即可新增私人潜点</span>
        </div>
      )}

      {/* Contextual sub-bar for Measure mode */}
      {mode === 'measure' && (
        <div
          data-testid="measure-readout"
          className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-slate-950/92 px-3 py-1.5 text-xs text-slate-100 shadow-xl backdrop-blur-xl md:px-3.5 md:py-2"
        >
          {measure.pointCount === 0 ? (
            <span className="text-[11px] text-amber-200">
              连续单击地图绘制岸潜游动折线（双击或点“结束测距”完成）
            </span>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-center gap-2 font-mono">
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                  {measure.pointCount} 点
                  {measure.finished ? ' · 已完成' : ''}
                </span>
                {measure.segmentMeters.length > 0 && (
                  <span className="text-[11px] text-slate-300">
                    末段:{' '}
                    <strong className="text-slate-100">
                      {formatDistanceShortMeters(lastSegment)}
                    </strong>{' '}
                    ({formatDistanceNM(lastSegment)})
                  </span>
                )}
                <span className="text-[11px] text-amber-300">
                  总计:{' '}
                  <strong data-testid="measure-total-distance" className="text-amber-200">
                    {formatDistanceShortMeters(measure.totalMeters)} ·{' '}
                    {formatDistanceNM(measure.totalMeters)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {!measure.finished && measure.pointCount > 0 && (
                  <button
                    type="button"
                    onClick={onUndoMeasurePoint}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-white"
                  >
                    <Undo2 className="h-3 w-3" />
                    <span>撤销</span>
                  </button>
                )}

                {!measure.finished && measure.pointCount >= 2 && (
                  <button
                    type="button"
                    data-testid="measure-finish-btn"
                    onClick={onFinishMeasure}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/30"
                  >
                    <Check className="h-3 w-3" />
                    <span>结束测距</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="measure-clear-btn"
                  onClick={onClearMeasure}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>清除</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
