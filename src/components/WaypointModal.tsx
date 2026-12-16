'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { MapPin, Save, X } from 'lucide-react';
import { WAYPOINT_SPOT_TYPES } from '@/lib/waypointIcons';
import type { Waypoint, WaypointInput, WaypointSpotType } from '@/types/marine';

interface WaypointModalProps {
  initialLat: number;
  initialLng: number;
  editingWaypoint?: Waypoint | null;
  suggestedDepthM?: number | null;
  suggestedHabitat?: string;
  onSave: (input: WaypointInput, editingId?: number) => Promise<void>;
  onCancel: () => void;
}

const HABITAT_PRESETS = ['岩礁 (Reef)', '沙礁结合', '海藻床 (Kelp)', '断崖陡坡', '沉船结构'];
const SPECIES_PRESETS = [
  'Kingfish',
  'Snapper',
  'Luderick',
  'Blue Groper',
  'Bream',
  'Flathead',
  'Crayfish',
];

export default function WaypointModal({
  initialLat,
  initialLng,
  editingWaypoint,
  suggestedDepthM,
  suggestedHabitat,
  onSave,
  onCancel,
}: WaypointModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);

  const [title, setTitle] = useState(editingWaypoint?.title ?? '');
  const [spotType, setSpotType] = useState<WaypointSpotType>(
    editingWaypoint?.spotType ?? 'reef'
  );
  const [lat, setLat] = useState(
    (editingWaypoint?.lat ?? initialLat).toFixed(5)
  );
  const [lng, setLng] = useState(
    (editingWaypoint?.lng ?? initialLng).toFixed(5)
  );
  const [depthM, setDepthM] = useState(
    editingWaypoint?.depthM !== null && editingWaypoint?.depthM !== undefined
      ? String(editingWaypoint.depthM)
      : suggestedDepthM !== null && suggestedDepthM !== undefined
        ? String(suggestedDepthM)
        : ''
  );
  const [habitat, setHabitat] = useState(
    editingWaypoint?.habitat ?? suggestedHabitat ?? ''
  );
  const [targetSpecies, setTargetSpecies] = useState(
    editingWaypoint?.targetSpecies ?? ''
  );
  const [bestConditions, setBestConditions] = useState(
    editingWaypoint?.bestConditions ?? ''
  );
  const [notes, setNotes] = useState(editingWaypoint?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  const appendSpecies = (species: string) => {
    const current = targetSpecies
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (current.some((s) => s.toLowerCase() === species.toLowerCase())) return;
    setTargetSpecies([...current, species].join(', '));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写潜点名称');
      return;
    }

    const parsedLat = Number.parseFloat(lat);
    const parsedLng = Number.parseFloat(lng);
    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
      setError('请输入有效的经纬度数值');
      return;
    }

    const parsedDepth =
      depthM.trim() === '' ? null : Number.parseFloat(depthM.trim());
    if (parsedDepth !== null && (Number.isNaN(parsedDepth) || parsedDepth < 0)) {
      setError('水深须为大于等于 0 的数字');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          title: trimmedTitle,
          spotType,
          lat: parsedLat,
          lng: parsedLng,
          depthM: parsedDepth,
          habitat,
          targetSpecies,
          bestConditions,
          notes,
        },
        editingWaypoint?.id
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={modalRef}
      data-testid="waypoint-modal"
      className="fixed inset-0 z-[1150] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/95 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <MapPin className="h-4 w-4" />
            </div>
            <h2 className="text-sm font-semibold text-slate-100">
              {editingWaypoint ? '编辑私人潜点' : '新增私人潜点'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900 text-slate-400 hover:text-slate-100"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="spearchart-scroll max-h-[78vh] overflow-y-auto p-4 space-y-3.5">
          {error && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Title */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              潜点名称 <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              data-testid="waypoint-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Malabar 外侧暗礁 / Kurnell 断崖"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {/* Spot Type selector */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              潜点类型（对应不同海图图标）
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {WAYPOINT_SPOT_TYPES.map((type) => {
                const active = spotType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    data-testid={`spot-type-${type.id}`}
                    onClick={() => setSpotType(type.id)}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-medium transition ${
                      active
                        ? `${type.bgClass} ${type.borderClass} ${type.textClass}`
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: type.color }}
                    />
                    <span>{type.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lat / Lng / Depth */}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                纬度 (Lat)
              </label>
              <input
                type="text"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                经度 (Lng)
              </label>
              <input
                type="text"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                实测水深 (m)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                data-testid="waypoint-depth-input"
                value={depthM}
                onChange={(e) => setDepthM(e.target.value)}
                placeholder="12.5"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Habitat */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              底质标签
            </label>
            <input
              type="text"
              data-testid="waypoint-habitat-input"
              value={habitat}
              onChange={(e) => setHabitat(e.target.value)}
              placeholder="例如：岩礁 + 海藻床 / 沙礁边缘"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {HABITAT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setHabitat(preset)}
                  className="rounded-md border border-slate-700/70 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Target Species */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              目标鱼种
            </label>
            <input
              type="text"
              data-testid="waypoint-species-input"
              value={targetSpecies}
              onChange={(e) => setTargetSpecies(e.target.value)}
              placeholder="逗号分隔，例如：Kingfish, Snapper, Luderick"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {SPECIES_PRESETS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => appendSpecies(sp)}
                  className="rounded-md border border-slate-700/70 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-emerald-400/60 hover:text-emerald-200"
                >
                  + {sp}
                </button>
              ))}
            </div>
          </div>

          {/* Best Conditions */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              最佳潮汐 / 浪向
            </label>
            <input
              type="text"
              data-testid="waypoint-conditions-input"
              value={bestConditions}
              onChange={(e) => setBestConditions(e.target.value)}
              placeholder="例如：涨潮中后段 · 东浪 <1.2m · 西风清流"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              实战备注
            </label>
            <textarea
              rows={2}
              data-testid="waypoint-notes-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="记录下水点、流向、洞穴位置或安全注意事项..."
              className="w-full resize-none rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="waypoint-save-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg transition hover:bg-emerald-400 disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{submitting ? '保存中...' : '保存潜点'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
