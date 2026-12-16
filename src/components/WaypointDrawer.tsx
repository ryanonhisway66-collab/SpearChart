'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Bookmark,
  Compass,
  Download,
  Fish,
  MapPin,
  Pencil,
  Search,
  Trash2,
  Upload,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { getSpotTypeMeta } from '@/lib/waypointIcons';
import { downloadGpxFile, parseGpxOrKmlToWaypoints } from '@/lib/gpxUtils';
import type { Waypoint, WaypointInput } from '@/types/marine';

interface WaypointDrawerProps {
  open: boolean;
  waypoints: Waypoint[];
  onClose: () => void;
  onFlyTo: (waypoint: Waypoint) => void;
  onEdit: (waypoint: Waypoint) => void;
  onDelete: (id: number) => Promise<void>;
  onImport: (inputs: WaypointInput[]) => Promise<number>;
}

export default function WaypointDrawer({
  open,
  waypoints,
  onClose,
  onFlyTo,
  onEdit,
  onDelete,
  onImport,
}: WaypointDrawerProps) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, [open]);

  const speciesTags = useMemo(() => {
    const set = new Set<string>();
    for (const wp of waypoints) {
      for (const raw of wp.targetSpecies.split(/[,，]/)) {
        const cleaned = raw.trim();
        if (cleaned) set.add(cleaned);
      }
    }
    return Array.from(set).slice(0, 8);
  }, [waypoints]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return waypoints;
    return waypoints.filter((wp) => {
      const haystack = [
        wp.title,
        wp.habitat,
        wp.targetSpecies,
        wp.bestConditions,
        wp.notes,
        getSpotTypeMeta(wp.spotType).label,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, waypoints]);

  if (!open) return null;

  const showFeedback = (kind: 'ok' | 'error', message: string) => {
    setFeedback({ kind, message });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.message === message ? null : curr));
    }, 3500);
  };

  const handleExportGpx = () => {
    if (waypoints.length === 0) {
      showFeedback('error', '暂无私人潜点可导出');
      return;
    }
    try {
      const targetList = filtered.length > 0 && query.trim() ? filtered : waypoints;
      downloadGpxFile(targetList);
      showFeedback('ok', `已导出 ${targetList.length} 个潜点至 GPX 文件`);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'GPX 导出失败');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseGpxOrKmlToWaypoints(text, file.name);
      if (parsed.length === 0) {
        showFeedback('error', '文件中未解析到有效的点位 (Point/Waypoint)');
        return;
      }
      const added = await onImport(parsed);
      showFeedback('ok', `已成功导入 ${added} 个潜点`);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : '导入失败');
    }
  };

  return (
    <aside
      ref={drawerRef}
      data-testid="waypoint-drawer"
      aria-label="私人潜点库"
      className="fixed inset-x-0 bottom-0 z-[880] flex max-h-[75vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/80 bg-slate-950/94 shadow-2xl backdrop-blur-xl md:inset-x-auto md:bottom-12 md:right-3 md:top-16 md:z-[860] md:max-h-none md:w-[360px] md:rounded-2xl md:border"
    >
      {/* Mobile Bottom Sheet drag handle */}
      <div className="flex justify-center pt-2 md:hidden">
        <span className="h-1 w-10 rounded-full bg-slate-700" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <Bookmark className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">私人潜点库</h2>
            <p className="text-[10px] text-slate-400">
              本地 IndexedDB 持久存储 · 共 {waypoints.length} 个
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900 text-slate-400 hover:text-slate-100"
          aria-label="关闭潜点库"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Actions: Export GPX + Import GPX/KML */}
      <div className="flex items-center gap-2 border-b border-slate-800/80 px-3.5 py-2">
        <button
          type="button"
          data-testid="export-gpx-btn"
          onClick={handleExportGpx}
          disabled={waypoints.length === 0}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>导出 GPX</span>
        </button>

        <button
          type="button"
          data-testid="import-gpx-btn"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
        >
          <Upload className="h-3.5 w-3.5 text-emerald-400" />
          <span>导入 GPX/KML</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".gpx,.kml,application/gpx+xml,application/vnd.google-earth.kml+xml,text/xml"
          onChange={handleFileChange}
          className="hidden"
          aria-label="导入 GPX 或 KML 文件"
        />
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          data-testid="drawer-feedback"
          className={`mx-3.5 mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Search + Species quick filter */}
      <div className="px-3.5 pt-2.5 pb-2 space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            data-testid="waypoint-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索潜点名、鱼种、底质或潮汐..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              aria-label="清空搜索"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {speciesTags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {speciesTags.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setQuery(query.toLowerCase() === sp.toLowerCase() ? '' : sp)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition ${
                  query.toLowerCase() === sp.toLowerCase()
                    ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700/70 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Fish className="h-2.5 w-2.5" />
                <span>{sp}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Waypoint list */}
      <div className="spearchart-scroll flex-1 overflow-y-auto px-3.5 pb-3 space-y-2">
        {filtered.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center">
            <Compass className="h-7 w-7 text-slate-600" />
            <p className="mt-2 text-xs font-medium text-slate-300">
              {waypoints.length === 0 ? '尚未保存私人潜点' : '没有匹配的潜点'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {waypoints.length === 0
                ? '切换顶部“打点模式”或右键地图任意位置新增标点，也可直接导入 GPX/KML。'
                : '尝试更换关键词或清除鱼种筛选条件。'}
            </p>
          </div>
        ) : (
          filtered.map((wp) => {
            const meta = getSpotTypeMeta(wp.spotType);
            return (
              <div
                key={wp.id}
                data-testid={`waypoint-item-${wp.id}`}
                onClick={() => onFlyTo(wp)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onFlyTo(wp);
                  }
                }}
                className="group cursor-pointer rounded-xl border border-slate-800/90 bg-slate-900/70 p-3 transition hover:border-cyan-400/50 hover:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.color }}
                      />
                      <h3 className="truncate text-xs font-semibold text-slate-100 group-hover:text-cyan-200">
                        {wp.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.bgClass} ${meta.textClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-2.5 w-2.5 text-slate-500" />
                        {wp.lat.toFixed(4)}, {wp.lng.toFixed(4)}
                      </span>
                      {wp.depthM !== null && (
                        <span className="inline-flex items-center gap-0.5 text-cyan-300">
                          <Waves className="h-2.5 w-2.5" />
                          {wp.depthM} m
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Edit / Delete actions */}
                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onEdit(wp)}
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-950/70 text-slate-400 transition hover:border-cyan-400/60 hover:text-cyan-200"
                      title="编辑潜点"
                      aria-label={`编辑 ${wp.title}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (wp.id !== undefined) {
                          void onDelete(wp.id);
                        }
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-950/70 text-slate-400 transition hover:border-rose-500/60 hover:text-rose-300"
                      title="删除潜点"
                      aria-label={`删除 ${wp.title}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Metadata badges */}
                <div className="mt-2 space-y-1 text-[11px]">
                  {wp.habitat && (
                    <div className="text-slate-300">
                      <span className="text-slate-500">底质：</span>
                      {wp.habitat}
                    </div>
                  )}
                  {wp.targetSpecies && (
                    <div className="flex flex-wrap items-center gap-1">
                      <Fish className="h-3 w-3 text-emerald-400 shrink-0" />
                      {wp.targetSpecies
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((sp) => (
                          <span
                            key={sp}
                            className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-200"
                          >
                            {sp}
                          </span>
                        ))}
                    </div>
                  )}
                  {wp.bestConditions && (
                    <div className="flex items-center gap-1 text-slate-400">
                      <Wind className="h-3 w-3 text-sky-400 shrink-0" />
                      <span className="truncate">{wp.bestConditions}</span>
                    </div>
                  )}
                  {wp.notes && (
                    <p className="line-clamp-2 text-[10px] text-slate-400">{wp.notes}</p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
