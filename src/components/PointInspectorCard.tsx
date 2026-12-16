'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Layers,
  MapPinPlus,
  Mountain,
  RefreshCw,
  ShieldCheck,
  Waves,
  X,
} from 'lucide-react';
import type { PointInspectionResult } from '@/types/marine';

interface PointInspectorCardProps {
  target: { lat: number; lng: number };
  loading: boolean;
  result: PointInspectionResult | null;
  onSaveAsWaypoint?: () => void;
  onClose: () => void;
}

export default function PointInspectorCard({
  target,
  loading,
  result,
  onSaveAsWaypoint,
  onClose,
}: PointInspectorCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  useEffect(() => {
    setCopied(false);
  }, [target.lat, target.lng]);

  const coordText = `${target.lat.toFixed(5)}, ${target.lng.toFixed(5)}`;

  const handleCopyCoords = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(coordText);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = coordText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const mpa = result?.mpa;
  const isRestricted = !loading && mpa?.severity === 'restricted';
  const isCaution = !loading && mpa?.severity === 'caution';

  return (
    <section
      ref={cardRef}
      aria-label="点位探查卡片"
      data-testid="point-inspector-card"
      className="fixed inset-x-0 bottom-0 z-[880] max-h-[70vh] w-full overflow-y-auto rounded-t-2xl border-t border-slate-700/80 bg-slate-950/94 shadow-2xl backdrop-blur-xl md:inset-x-auto md:bottom-12 md:right-3 md:z-[850] md:max-h-none md:w-[390px] md:overflow-hidden md:rounded-2xl md:border"
    >
      {/* High-contrast RED compliance warning banner for Sanctuary Zone / Aquatic Reserve */}
      {isRestricted && mpa && (
        <div
          role="alert"
          data-testid="mpa-restricted-banner"
          className="flex items-start gap-2.5 border-b border-red-400/50 bg-red-600 px-3.5 py-2.5 text-white shadow-md"
        >
          <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-white" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold tracking-wide uppercase">
              禁渔警示 · 命中保护区 / 禁捕区
            </div>
            <p className="mt-0.5 text-xs font-semibold leading-snug text-red-50">
              {mpa.matches.map((m) => `${m.name} (${m.zoneType})`).join(' / ')}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-red-100/95">
              Sanctuary Zone / Aquatic Reserve 通常严禁渔猎或采捕，请务必核对 NSW FishSmart 最新法规。
            </p>
          </div>
        </div>
      )}

      {/* Amber caution banner for Habitat Protection / General MPA */}
      {isCaution && mpa && (
        <div
          role="status"
          className="flex items-start gap-2.5 border-b border-amber-500/40 bg-amber-500/20 px-3.5 py-2 text-amber-100"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-amber-200">
              保护区限制提示：{mpa.matches.map((m) => `${m.name} (${m.zoneType})`).join(' / ')}
            </div>
            <p className="text-[11px] text-amber-200/85">
              该海域位于海洋保护区内，可能存在特定鱼种或渔具限制，下水前请以 FishSmart 为准。
            </p>
          </div>
        </div>
      )}

      {/* Header with coordinates + one-click copy + save waypoint */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400">
            <Crosshair className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">点位海域探查</div>
            <div className="flex items-center gap-1.5">
              <span
                data-testid="inspector-coords"
                className="font-mono text-[11px] text-cyan-300"
              >
                {coordText}
              </span>
              <button
                type="button"
                onClick={handleCopyCoords}
                className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                title="复制经纬度"
              >
                {copied ? (
                  <>
                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                    <span className="text-emerald-300">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-2.5 w-2.5" />
                    <span>复制</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onSaveAsWaypoint && (
            <button
              type="button"
              onClick={onSaveAsWaypoint}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-500/25"
              title="将当前探查点保存为私人潜点"
            >
              <MapPinPlus className="h-3 w-3" />
              <span>存为潜点</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/70 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
            aria-label="关闭点位探查"
            title="关闭点位探查"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="px-3.5 py-3 space-y-2.5">
        {loading ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-4 text-xs text-slate-300">
            <RefreshCw className="h-4 w-4 animate-spin text-cyan-400 shrink-0" />
            <span>正在并发查询水深、岩礁、Seamap 底质与海洋保护区...</span>
          </div>
        ) : result ? (
          <>
            {/* Top 2 compact metrics: Depth & Reef */}
            <div className="grid grid-cols-2 gap-2">
              {/* Bathymetry */}
              <div
                data-testid="inspector-depth"
                className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                  <Waves className="h-3.5 w-3.5 text-cyan-400" />
                  <span>水深 (5m LiDAR)</span>
                </div>
                <div className="mt-1">
                  {result.bathymetry.status === 'ok' && result.bathymetry.depthM !== null ? (
                    <>
                      <div className="font-mono text-lg font-bold leading-tight text-slate-100">
                        {result.bathymetry.rawElevationM !== null &&
                        result.bathymetry.rawElevationM >= 0
                          ? '0.0 m'
                          : `${result.bathymetry.depthM.toFixed(1)} m`}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {result.bathymetry.rawElevationM !== null &&
                        result.bathymetry.rawElevationM >= 0
                          ? `高程 +${result.bathymetry.rawElevationM.toFixed(1)} m (陆地/潮间带)`
                          : `高程 ${result.bathymetry.rawElevationM?.toFixed(2)} m AHD`}
                      </div>
                    </>
                  ) : result.bathymetry.status === 'error' ? (
                    <div className="text-xs text-rose-300">查询异常</div>
                  ) : (
                    <div className="text-xs font-medium text-slate-400">无水深覆盖 (NoData)</div>
                  )}
                </div>
              </div>

              {/* Reef Extent */}
              <div
                data-testid="inspector-reef"
                className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                  <Mountain className="h-3.5 w-3.5 text-emerald-400" />
                  <span>岩礁判定 (Reef)</span>
                </div>
                <div className="mt-1">
                  {result.reef.status === 'ok' ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                            result.reef.isReef
                              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {result.reef.isReef ? '位于岩礁区' : '非岩礁底质'}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[10px] text-slate-400" title={result.reef.reefClass}>
                        分类：{result.reef.reefClass}
                      </div>
                    </>
                  ) : result.reef.status === 'error' ? (
                    <div className="text-xs text-rose-300">查询异常</div>
                  ) : (
                    <div className="text-xs font-medium text-slate-400">非岩礁区 / 无图斑</div>
                  )}
                </div>
              </div>
            </div>

            {/* Seamap NBHL Habitat */}
            <div
              data-testid="inspector-habitat"
              className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-sky-400" />
                  <span>底质类型 (Seamap NBHL)</span>
                </span>
                {result.habitat.classification && (
                  <span className="truncate max-w-[170px] text-slate-500" title={result.habitat.classification}>
                    {result.habitat.classification}
                  </span>
                )}
              </div>
              <div className="mt-1">
                {result.habitat.status === 'ok' && result.habitat.habitatLabel ? (
                  <>
                    <div className="text-sm font-semibold text-slate-100">
                      {result.habitat.habitatLabel}
                    </div>
                    {result.habitat.detailLabel && (
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {result.habitat.detailLabel}
                      </div>
                    )}
                  </>
                ) : result.habitat.status === 'error' ? (
                  <div className="text-xs text-rose-300">
                    底质查询异常：{result.habitat.error}
                  </div>
                ) : (
                  <div className="text-xs text-slate-400">该点位暂无 Seamap 底质记录</div>
                )}
              </div>
            </div>

            {/* MPA Compliance Status */}
            <div
              data-testid="inspector-mpa"
              className={`rounded-xl border p-2.5 ${
                result.mpa.severity === 'restricted'
                  ? 'border-red-500/60 bg-red-950/40'
                  : result.mpa.severity === 'caution'
                    ? 'border-amber-500/40 bg-amber-950/30'
                    : 'border-emerald-500/30 bg-emerald-950/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-medium">
                <span className="flex items-center gap-1.5 text-slate-300">
                  {result.mpa.severity === 'restricted' ? (
                    <AlertOctagon className="h-3.5 w-3.5 text-red-400" />
                  ) : result.mpa.severity === 'caution' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span>保护区合规状态 (NSW MPA)</span>
                </span>
                {result.mpa.severity === 'none' && result.mpa.status !== 'error' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    非保护区
                  </span>
                )}
              </div>

              <div className="mt-1.5">
                {result.mpa.status === 'error' ? (
                  <div className="text-xs text-rose-300">
                    保护区查询失败：{result.mpa.error}
                  </div>
                ) : result.mpa.matches.length > 0 ? (
                  <ul className="space-y-1">
                    {result.mpa.matches.map((m, idx) => (
                      <li
                        key={`${m.name}-${idx}`}
                        className="flex flex-col text-xs"
                      >
                        <span
                          className={`font-semibold ${
                            m.severity === 'restricted'
                              ? 'text-red-200'
                              : 'text-amber-200'
                          }`}
                        >
                          {m.name} · {m.zoneType}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {[m.parkName, m.legislation].filter(Boolean).join(' · ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-emerald-200/90">
                    未命中 NSW 海洋保护区或禁捕区边界（下水前请仍确认 FishSmart 实时规定）。
                  </p>
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
