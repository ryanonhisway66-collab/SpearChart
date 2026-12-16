import L from 'leaflet';
import type { WaypointSpotType } from '@/types/marine';

export interface SpotTypeMeta {
  id: WaypointSpotType;
  label: string;
  shortLabel: string;
  color: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  svgPath: string;
}

export const WAYPOINT_SPOT_TYPES: SpotTypeMeta[] = [
  {
    id: 'reef',
    label: '岩礁潜点',
    shortLabel: '岩礁',
    color: '#10b981',
    bgClass: 'bg-emerald-500/20',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/50',
    // Mountain / reef ridge silhouette
    svgPath: 'M3 17l5-8 4 5 3-4 6 7H3z',
  },
  {
    id: 'dropoff',
    label: '断崖 / 陡坡',
    shortLabel: '断崖',
    color: '#06b6d4',
    bgClass: 'bg-cyan-500/20',
    textClass: 'text-cyan-300',
    borderClass: 'border-cyan-400/50',
    // Ledge / drop-off step
    svgPath: 'M3 7h8v5h4v6h6M3 17h6',
  },
  {
    id: 'wreck',
    label: '沉船 / 结构',
    shortLabel: '沉船',
    color: '#f59e0b',
    bgClass: 'bg-amber-500/20',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-400/50',
    // Anchor / wreck symbol
    svgPath: 'M12 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 4v10m-5-5c0 3 2.5 5 5 5s5-2 5-5M8 11h8',
  },
  {
    id: 'entry',
    label: '岸潜下水点',
    shortLabel: '下水点',
    color: '#38bdf8',
    bgClass: 'bg-sky-500/20',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/50',
    // Waves / shore entry
    svgPath: 'M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  },
  {
    id: 'pelagic',
    label: '外海 / 鱼群点',
    shortLabel: '外海',
    color: '#a855f7',
    bgClass: 'bg-purple-500/20',
    textClass: 'text-purple-300',
    borderClass: 'border-purple-400/50',
    // Fish silhouette
    svgPath: 'M3 12c3-4 8-5 12-1l4-3v8l-4-3c-4 4-9 3-12-1z',
  },
];

export function getSpotTypeMeta(spotType: WaypointSpotType): SpotTypeMeta {
  return WAYPOINT_SPOT_TYPES.find((t) => t.id === spotType) ?? WAYPOINT_SPOT_TYPES[0];
}

export function createWaypointDivIcon(spotType: WaypointSpotType): L.DivIcon {
  const meta = getSpotTypeMeta(spotType);
  return L.divIcon({
    className: 'spearchart-waypoint-icon',
    html: `
      <div style="
        position: relative;
        width: 32px;
        height: 32px;
        border-radius: 9999px;
        background: rgba(2, 6, 23, 0.92);
        border: 2.5px solid ${meta.color};
        box-shadow: 0 4px 14px rgba(0,0,0,0.65), 0 0 10px ${meta.color}66;
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${meta.color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="${meta.svgPath}" />
        </svg>
        <span style="
          position: absolute;
          bottom: -6px;
          left: 50%;
          transform: translateX(-50%) rotate(45deg);
          width: 8px;
          height: 8px;
          background: ${meta.color};
          border-radius: 1px;
        "></span>
      </div>
    `,
    iconSize: [32, 38],
    iconAnchor: [16, 36],
    popupAnchor: [0, -34],
  });
}
