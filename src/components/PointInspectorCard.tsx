'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Crosshair,
  Droplets,
  Eye,
  Layers,
  MapPinPlus,
  Mountain,
  Navigation2,
  RefreshCw,
  ShieldCheck,
  Thermometer,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type {
  MarineForecastResult,
  PointInspectionResult,
  TideForecastSummary,
  VisibilityEstimate,
  WaveComponent,
} from '@/types/marine';

interface PointInspectorCardProps {
  target: { lat: number; lng: number };
  loading: boolean;
  result: PointInspectionResult | null;
  forecastLoading: boolean;
  forecast: MarineForecastResult | null;
  forecastError?: string | null;
  onSaveAsWaypoint?: () => void;
  onClose: () => void;
}

/**
 * Compact rotated compass arrow icon.
 * - mode="from": meteorological wind/wave origin (deg=90° East means coming FROM East, so arrow points West = 270°)
 * - mode="to": oceanographic current travel direction (deg=90° means flowing TOWARD East = 90°)
 */
function DirectionArrow({
  deg,
  mode,
  accentClass = 'text-cyan-300',
}: {
  deg: number | null;
  mode: 'from' | 'to';
  accentClass?: string;
}) {
  if (deg === null) {
    return (
      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/90 text-[10px] text-slate-500">
        —
      </span>
    );
  }

  const rotation = mode === 'from' ? (deg + 180) % 360 : deg % 360;

  return (
    <span
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/90 ${accentClass}`}
      title={mode === 'from' ? `来向 ${deg}°` : `流向 ${deg}°`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-3.5 w-3.5"
        style={{ transform: `rotate(${rotation}deg)` }}
        aria-hidden="true"
      >
        <path
          d="M12 3l5.2 14.5-5.2-3.2-5.2 3.2L12 3z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

function formatTideTimestamp(isoLocal: string, referenceIso: string): string {
  const datePart = isoLocal.slice(0, 10);
  const timePart = isoLocal.slice(11, 16);
  const refDate = referenceIso.slice(0, 10);

  if (datePart === refDate) {
    return `今日 ${timePart}`;
  }

  // Compare YYYY-MM-DD by UTC midnight difference
  const t1 = Date.parse(`${datePart}T00:00:00Z`);
  const t0 = Date.parse(`${refDate}T00:00:00Z`);
  const diffDays = Number.isFinite(t1) && Number.isFinite(t0) ? Math.round((t1 - t0) / 86_400_000) : 0;

  if (diffDays === 1) return `明日 ${timePart}`;
  if (diffDays === 2) return `后日 ${timePart}`;
  return `${datePart.slice(5)} ${timePart}`;
}

function TideSparklineSvg({
  tide,
  currentTime,
}: {
  tide: TideForecastSummary;
  currentTime: string;
}) {
  const pts = tide.sparkline;
  if (pts.length < 2) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-4 text-center text-[11px] text-slate-400">
        暂无 48 小时潮位序列
      </div>
    );
  }

  const width = 340;
  const height = 94;
  const padLeft = 32;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minH = Math.min(tide.minHeightM, -0.2);
  const maxH = Math.max(tide.maxHeightM, 0.2);
  const spanH = Math.max(0.25, maxH - minH);

  const xAt = (idx: number) => padLeft + (idx / (pts.length - 1)) * plotW;
  const yAt = (h: number) => padTop + (1 - (h - minH) / spanH) * plotH;

  const linePoints = pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.heightM).toFixed(1)}`).join(' ');
  const areaPath = `M ${xAt(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${pts
    .map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.heightM).toFixed(1)}`)
    .join(' L ')} L ${xAt(pts.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  const zeroY = yAt(0);
  const showZeroLine = zeroY >= padTop && zeroY <= padTop + plotH;

  // Map nextExtrema times onto the sparkline X coordinate
  const startMs = Date.parse(`${pts[0].time}:00Z`);
  const endMs = Date.parse(`${pts[pts.length - 1].time}:00Z`);
  const spanMs = Math.max(1, endMs - startMs);

  const extremumDots = tide.nextExtrema
    .map((ex) => {
      const exMs = Date.parse(`${ex.time}:00Z`);
      if (!Number.isFinite(exMs) || exMs < startMs || exMs > endMs) return null;
      const x = padLeft + ((exMs - startMs) / spanMs) * plotW;
      const y = yAt(ex.heightM);
      return { ...ex, x, y };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  return (
    <div
      data-testid="tide-sparkline"
      className="rounded-lg border border-slate-800/90 bg-slate-950/75 p-2"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[94px] w-full overflow-visible"
        role="img"
        aria-label={`未来48小时潮汐曲线，当前时间 ${currentTime}`}
      >
        <defs>
          <linearGradient id="spearchartTideFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#0284c7" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal 0m MSL reference line */}
        {showZeroLine && (
          <line
            x1={padLeft}
            y1={zeroY}
            x2={width - padRight}
            y2={zeroY}
            stroke="#475569"
            strokeDasharray="3 3"
            strokeWidth="0.9"
          />
        )}

        {/* Vertical 12h/24h/36h grid lines */}
        {[12, 24, 36].map((hr) => {
          if (hr >= pts.length) return null;
          const gx = xAt(hr);
          return (
            <g key={hr}>
              <line
                x1={gx}
                y1={padTop}
                x2={gx}
                y2={padTop + plotH}
                stroke="#1e293b"
                strokeWidth="1"
              />
              <text
                x={gx}
                y={height - 4}
                textAnchor="middle"
                fill="#64748b"
                fontSize="8.5"
                fontFamily="monospace"
              >
                +{hr}h
              </text>
            </g>
          );
        })}

        {/* Y-axis min/max labels */}
        <text
          x={padLeft - 4}
          y={padTop + 4}
          textAnchor="end"
          fill="#94a3b8"
          fontSize="8"
          fontFamily="monospace"
        >
          {maxH >= 0 ? `+${maxH.toFixed(1)}` : maxH.toFixed(1)}m
        </text>
        <text
          x={padLeft - 4}
          y={padTop + plotH}
          textAnchor="end"
          fill="#94a3b8"
          fontSize="8"
          fontFamily="monospace"
        >
          {minH >= 0 ? `+${minH.toFixed(1)}` : minH.toFixed(1)}m
        </text>

        {/* Area + curve */}
        <path d={areaPath} fill="url(#spearchartTideFill)" />
        <polyline
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />

        {/* Now marker */}
        <line
          x1={xAt(0)}
          y1={padTop}
          x2={xAt(0)}
          y2={padTop + plotH}
          stroke="#38bdf8"
          strokeDasharray="2 2"
          strokeWidth="1"
        />
        <circle
          cx={xAt(0)}
          cy={yAt(pts[0].heightM)}
          r="3.2"
          fill="#38bdf8"
          stroke="#020617"
          strokeWidth="1.5"
        />
        <text
          x={xAt(0) + 3}
          y={height - 4}
          textAnchor="start"
          fill="#38bdf8"
          fontSize="8.5"
          fontWeight="600"
        >
          现在
        </text>

        {/* Upcoming High / Low markers */}
        {extremumDots.map((dot, idx) => (
          <g key={`${dot.type}-${idx}`}>
            <circle
              cx={dot.x}
              cy={dot.y}
              r="3"
              fill={dot.type === 'high' ? '#34d399' : '#fbbf24'}
              stroke="#020617"
              strokeWidth="1.2"
            />
            <text
              x={dot.x}
              y={dot.type === 'high' ? Math.max(9, dot.y - 5) : Math.min(padTop + plotH + 10, dot.y + 10)}
              textAnchor="middle"
              fill={dot.type === 'high' ? '#6ee7b7' : '#fde68a'}
              fontSize="8"
              fontWeight="700"
              fontFamily="monospace"
            >
              {dot.type === 'high' ? 'H' : 'L'}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function VisibilityBadgeBanner({
  loading,
  visibility,
  error,
}: {
  loading: boolean;
  visibility: VisibilityEstimate | null;
  error?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);

  if (loading) {
    return (
      <div
        data-testid="inspector-visibility-banner"
        className="flex items-center gap-2 border-b border-slate-800/80 bg-slate-900/70 px-3.5 py-2 text-[11px] text-slate-300"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-400 shrink-0" />
        <span>正在评估预估水下能见度与实时海况...</span>
      </div>
    );
  }

  if (error || !visibility) {
    return (
      <div
        data-testid="inspector-visibility-banner"
        className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/60 px-3.5 py-2 text-[11px] text-slate-400"
      >
        <span className="flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5 text-slate-500" />
          <span>水下能见度评估暂不可用</span>
        </span>
        {error && <span className="truncate max-w-[160px] text-[10px] text-rose-300">{error}</span>}
      </div>
    );
  }

  const gradeStyles: Record<
    VisibilityEstimate['grade'],
    { bg: string; border: string; text: string; pill: string }
  > = {
    清澈: {
      bg: 'bg-cyan-950/50',
      border: 'border-cyan-500/35',
      text: 'text-cyan-200',
      pill: 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40',
    },
    良好: {
      bg: 'bg-emerald-950/45',
      border: 'border-emerald-500/35',
      text: 'text-emerald-200',
      pill: 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40',
    },
    中等: {
      bg: 'bg-amber-950/35',
      border: 'border-amber-500/35',
      text: 'text-amber-200',
      pill: 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40',
    },
    较差: {
      bg: 'bg-orange-950/45',
      border: 'border-orange-500/40',
      text: 'text-orange-200',
      pill: 'bg-orange-500/20 text-orange-200 ring-1 ring-orange-400/40',
    },
    极差: {
      bg: 'bg-rose-950/50',
      border: 'border-rose-500/40',
      text: 'text-rose-200',
      pill: 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40',
    },
  };

  const style = gradeStyles[visibility.grade];

  return (
    <div
      data-testid="inspector-visibility-banner"
      className={`border-b ${style.border} ${style.bg} px-3.5 py-2.5`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-950/70 text-cyan-300 ring-1 ring-slate-700/80">
            <Eye className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-200">预估水下能见度</span>
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${style.pill}`}>
                {visibility.grade} · {visibility.rangeMeters}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
              <span className="font-mono font-semibold text-slate-200">
                综合评分 {visibility.score}/100
              </span>
              <span>·</span>
              <span>仅供经验参考</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-700/70 bg-slate-950/60 px-2 py-1 text-[10px] font-medium text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
          aria-expanded={expanded}
        >
          <span>{expanded ? '收起因子' : '影响拆解'}</span>
          <ChevronDown
            className={`h-3 w-3 transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Compact reason tags always visible */}
      <div className="mt-2 flex flex-wrap gap-1">
        {visibility.factors.map((f) => {
          const chipClass =
            f.impact === 'positive'
              ? 'border-emerald-500/35 bg-emerald-950/60 text-emerald-200'
              : f.impact === 'negative'
                ? 'border-rose-500/35 bg-rose-950/60 text-rose-200'
                : 'border-slate-700/80 bg-slate-900/80 text-slate-300';
          return (
            <span
              key={f.id}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] leading-tight ${chipClass}`}
              title={`${f.label}（权重 ${f.weightPct}%）：${f.reasonTag}`}
            >
              <span className="font-semibold">{f.label}</span>
              <span className="opacity-90">{f.valueText}</span>
            </span>
          );
        })}
      </div>

      {/* Detailed factor breakdown */}
      {expanded && (
        <div className="mt-2 space-y-1.5 rounded-lg border border-slate-800/90 bg-slate-950/75 p-2 text-[10px]">
          <p className="text-slate-300 leading-snug">{visibility.summary}</p>
          <div className="space-y-1 pt-0.5">
            {visibility.factors.map((f) => (
              <div
                key={f.id}
                className="flex items-start justify-between gap-2 border-t border-slate-800/70 pt-1"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-200">
                    {f.label} ({f.weightPct}%)
                  </span>
                  <div className="text-slate-400">{f.reasonTag}</div>
                </div>
                <span
                  className={`shrink-0 font-mono font-semibold ${
                    f.impact === 'positive'
                      ? 'text-emerald-300'
                      : f.impact === 'negative'
                        ? 'text-rose-300'
                        : 'text-slate-300'
                  }`}
                >
                  {f.score}分
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function WaveRow({
  label,
  data,
  accentClass,
}: {
  label: string;
  data: WaveComponent;
  accentClass: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5">
      <div className="min-w-0">
        <div className="text-[10px] font-medium text-slate-400">{label}</div>
        <div className="mt-0.5 flex items-baseline gap-2">
          <span className="font-mono text-sm font-bold text-slate-100">
            {data.heightM !== null ? `${data.heightM.toFixed(2)} m` : '—'}
          </span>
          <span className="font-mono text-[11px] text-slate-300">
            {data.periodS !== null ? `${data.periodS.toFixed(1)} s` : '—'}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="text-right">
          <div className="text-[9px] text-slate-500">来向</div>
          <div className="font-mono text-[11px] font-semibold text-slate-200">
            {data.directionCompass ?? '—'}{' '}
            {data.directionDeg !== null ? `${data.directionDeg}°` : ''}
          </div>
        </div>
        <DirectionArrow deg={data.directionDeg} mode="from" accentClass={accentClass} />
      </div>
    </div>
  );
}

export default function PointInspectorCard({
  target,
  loading,
  result,
  forecastLoading,
  forecast,
  forecastError,
  onSaveAsWaypoint,
  onClose,
}: PointInspectorCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'chart' | 'marine'>('chart');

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
      className="fixed inset-x-0 bottom-0 z-[880] flex max-h-[76vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/80 bg-slate-950/94 shadow-2xl backdrop-blur-xl md:inset-x-auto md:bottom-12 md:right-3 md:z-[850] md:max-h-[calc(100vh-5.5rem)] md:w-[415px] md:rounded-2xl md:border"
    >
      {/* High-contrast RED compliance warning banner for Sanctuary Zone / Aquatic Reserve */}
      {isRestricted && mpa && (
        <div
          role="alert"
          data-testid="mpa-restricted-banner"
          className="flex items-start gap-2.5 border-b border-red-400/50 bg-red-600 px-3.5 py-2.5 text-white shadow-md shrink-0"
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
              命中 Sanctuary Zone / Aquatic Reserve / QLD Marine National Park (Green Zone) 或 Conservation Park 限渔区，通常严禁或严格限制鱼枪捕捞，请务必核对 NSW FishSmart / QLD Fishing 2.0 最新法规。
            </p>
          </div>
        </div>
      )}

      {/* Amber caution banner for Habitat Protection / General MPA */}
      {isCaution && mpa && (
        <div
          role="status"
          data-testid="mpa-caution-banner"
          className="flex items-start gap-2.5 border-b border-amber-500/40 bg-amber-500/20 px-3.5 py-2 text-amber-100 shrink-0"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-amber-200">
              保护区限制提示：{mpa.matches.map((m) => `${m.name} (${m.zoneType})`).join(' / ')}
            </div>
            <p className="text-[11px] text-amber-200/85">
              该海域位于海洋公园/保护区范围内，可能存在特定鱼种、渔具或禁锚限制，下水前请以官方渔业法规为准。
            </p>
          </div>
        </div>
      )}

      {/* Header with coordinates + one-click copy + save waypoint */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-3.5 py-2.5 shrink-0">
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

      {/* Prominent Top Underwater Visibility Estimate Banner */}
      <div className="shrink-0">
        <VisibilityBadgeBanner
          loading={forecastLoading}
          visibility={forecast?.visibilityEstimate ?? null}
          error={forecastError}
        />
      </div>

      {/* Tab switcher: 海图底质 vs 海况与潮汐 */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-slate-800/80 bg-slate-950/80 px-3.5 py-2 shrink-0">
        <button
          type="button"
          data-testid="tab-chart"
          onClick={() => setActiveTab('chart')}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
            activeTab === 'chart'
              ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50'
              : 'bg-slate-900/60 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>海图底质与法规</span>
        </button>
        <button
          type="button"
          data-testid="tab-marine"
          onClick={() => setActiveTab('marine')}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
            activeTab === 'marine'
              ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50'
              : 'bg-slate-900/60 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
          }`}
        >
          <Waves className="h-3.5 w-3.5" />
          <span>海况与潮汐</span>
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="spearchart-scroll flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
        {activeTab === 'chart' ? (
          loading ? (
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
                    <Waves className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">
                      {result.bathymetry.sourceLabel
                        ? `水深 (${result.bathymetry.sourceLabel})`
                        : '水深 (DEM)'}
                    </span>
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
                            : `高程 ${result.bathymetry.rawElevationM?.toFixed(2)} m`}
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
                        <div
                          className="mt-1 truncate text-[10px] text-slate-400"
                          title={result.reef.reefClass}
                        >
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
                    <span
                      className="truncate max-w-[170px] text-slate-500"
                      title={result.habitat.classification}
                    >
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
                    <span>保护区合规状态 (NSW / QLD MPA)</span>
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
                        <li key={`${m.name}-${idx}`} className="flex flex-col text-xs">
                          <span
                            className={`font-semibold ${
                              m.severity === 'restricted' ? 'text-red-200' : 'text-amber-200'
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
                      未命中 NSW / QLD 海洋保护区或禁捕区边界（下水前请仍确认官方实时渔业规定）。
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : null
        ) : (
          /* Marine Forecast & Tide Tab */
          <div data-testid="marine-forecast-panel" className="space-y-2.5">
            {forecastLoading ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-5 text-xs text-slate-300">
                <RefreshCw className="h-4 w-4 animate-spin text-cyan-400 shrink-0" />
                <span>正在拉取 Open-Meteo 实时海浪、涌浪、洋流、风况与 48h 潮汐...</span>
              </div>
            ) : forecastError || !forecast ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 px-3 py-4 text-xs text-rose-200">
                海况预报获取失败：{forecastError || '上游气象海况服务无响应'}
              </div>
            ) : (
              <>
                {/* Row 1: Wind + Ocean Current & SST */}
                <div className="grid grid-cols-2 gap-2">
                  {/* Wind Card */}
                  <div
                    data-testid="marine-wind-card"
                    className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5"
                  >
                    <div className="flex items-center justify-between text-[10px] font-medium text-slate-400">
                      <span className="flex items-center gap-1">
                        <Wind className="h-3.5 w-3.5 text-sky-400" />
                        <span>风速 / 阵风</span>
                      </span>
                      <span className="text-[9px] text-slate-500">箭头指来向</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1.5">
                      <div>
                        <div className="font-mono text-base font-bold leading-tight text-slate-100">
                          {forecast.current.windSpeedKn !== null
                            ? `${forecast.current.windSpeedKn.toFixed(1)} kt`
                            : '—'}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {forecast.current.windSpeedKmh !== null
                            ? `${forecast.current.windSpeedKmh.toFixed(0)} km/h`
                            : '—'}
                        </div>
                      </div>
                      <DirectionArrow
                        deg={forecast.current.windDirectionDeg}
                        mode="from"
                        accentClass="text-sky-300"
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/70 pt-1 text-[10px]">
                      <span className="text-slate-400">
                        阵风{' '}
                        <strong className="font-mono text-slate-200">
                          {forecast.current.windGustsKn !== null
                            ? `${forecast.current.windGustsKn.toFixed(0)}kt`
                            : '—'}
                        </strong>
                        {forecast.current.windGustsKmh !== null && (
                          <span className="text-slate-500">
                            {' '}
                            ({forecast.current.windGustsKmh.toFixed(0)}km/h)
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-sky-300/90">
                      来向 {forecast.current.windDirectionCompass ?? '—'}{' '}
                      {forecast.current.windDirectionDeg !== null
                        ? `${forecast.current.windDirectionDeg}°`
                        : ''}
                    </div>
                  </div>

                  {/* Ocean Current + SST Card */}
                  <div
                    data-testid="marine-current-card"
                    className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-medium text-slate-400">
                        <span className="flex items-center gap-1">
                          <Navigation2 className="h-3.5 w-3.5 text-teal-400" />
                          <span>洋流流速</span>
                        </span>
                        <span className="rounded bg-teal-500/15 px-1 py-0.2 text-[9px] font-semibold text-teal-300">
                          流向
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-1.5">
                        <div>
                          <div className="font-mono text-base font-bold leading-tight text-slate-100">
                            {forecast.current.currentVelocityKn !== null
                              ? `${forecast.current.currentVelocityKn.toFixed(2)} kt`
                              : '—'}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {forecast.current.currentVelocityMs !== null
                              ? `${forecast.current.currentVelocityMs.toFixed(2)} m/s`
                              : '—'}
                          </div>
                        </div>
                        <DirectionArrow
                          deg={forecast.current.currentDirectionDeg}
                          mode="to"
                          accentClass="text-teal-300"
                        />
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-teal-300/90">
                        流向 {forecast.current.currentDirectionCompass ?? '—'}{' '}
                        {forecast.current.currentDirectionDeg !== null
                          ? `${forecast.current.currentDirectionDeg}°`
                          : ''}
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/70 pt-1 text-[10px]">
                      <span className="flex items-center gap-1 text-slate-400">
                        <Thermometer className="h-3 w-3 text-amber-400" />
                        <span>海表温度</span>
                      </span>
                      <span className="font-mono text-xs font-bold text-amber-200">
                        {forecast.current.seaSurfaceTempC !== null
                          ? `${forecast.current.seaSurfaceTempC.toFixed(1)} °C`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2: Wave & Primary / Secondary Swell */}
                <div
                  data-testid="marine-wave-card"
                  className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[10px] font-medium text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Waves className="h-3.5 w-3.5 text-cyan-400" />
                      <span>综合浪与主 / 次涌浪 (Wave & Swell)</span>
                    </span>
                    <span className="text-[10px] text-slate-500">
                      近72h雨量 {forecast.history.rainPast72hMm}mm
                    </span>
                  </div>
                  <WaveRow
                    label="综合浪 (Combined Wave)"
                    data={forecast.current.wave}
                    accentClass="text-cyan-300"
                  />
                  <WaveRow
                    label="主涌浪 (Primary Swell)"
                    data={forecast.current.primarySwell}
                    accentClass="text-emerald-300"
                  />
                  <WaveRow
                    label="次涌浪 (Secondary Swell)"
                    data={forecast.current.secondarySwell}
                    accentClass="text-amber-300"
                  />
                </div>

                {/* Row 3: 48h Tide Sparkline & Next 4 High/Low Tides */}
                <div
                  data-testid="marine-tide-card"
                  className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-300">
                      <Droplets className="h-3.5 w-3.5 text-cyan-400" />
                      <span>未来 48 小时潮汐曲线 (MSL)</span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        forecast.tide.state === 'incoming'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : forecast.tide.state === 'outgoing'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {forecast.tide.state === 'incoming' ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : forecast.tide.state === 'outgoing' ? (
                        <ArrowDownRight className="h-3 w-3" />
                      ) : (
                        <Compass className="h-3 w-3" />
                      )}
                      {forecast.tide.stateLabel}
                    </span>
                  </div>

                  <TideSparklineSvg
                    tide={forecast.tide}
                    currentTime={forecast.current.time}
                  />

                  {/* Next 4 High / Low Tide Events */}
                  {forecast.tide.nextExtrema.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {forecast.tide.nextExtrema.map((ex, idx) => (
                        <div
                          key={`${ex.type}-${ex.time}-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/65 px-2 py-1.5"
                        >
                          <div>
                            <span
                              className={`inline-block rounded px-1 py-0.2 text-[9px] font-bold ${
                                ex.type === 'high'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {ex.type === 'high' ? '高潮 HIGH' : '低潮 LOW'}
                            </span>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-200">
                              {formatTideTimestamp(ex.time, forecast.current.time)}
                            </div>
                          </div>
                          <span className="font-mono text-xs font-semibold text-slate-100">
                            {ex.heightM >= 0 ? `+${ex.heightM.toFixed(2)}` : ex.heightM.toFixed(2)}m
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-950/25 px-2 py-1.5 text-[10px] leading-snug text-amber-200/90">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                    <span>模型推算潮汐，封闭内湾请结合 BOM 潮汐表核对</span>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
