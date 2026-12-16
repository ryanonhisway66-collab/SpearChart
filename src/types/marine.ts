export interface LayerRuntimeState {
  visible: boolean;
  opacity: number;
  status: 'idle' | 'loading' | 'loaded' | 'proxied' | 'error';
  viaProxy: boolean;
}

export interface ArcGisLegendSwatch {
  label: string;
  imageData: string;
  contentType: string;
  width?: number;
  height?: number;
}

export interface LayerLegendData {
  kind: 'arcgis' | 'wms';
  layerName?: string;
  swatches?: ArcGisLegendSwatch[];
  wmsImageUrl?: string;
}

export interface BathymetryQueryResult {
  status: 'ok' | 'empty' | 'error';
  depthM: number | null;
  rawElevationM: number | null;
  sourceLabel?: string;
  error?: string;
}

export interface ReefQueryResult {
  status: 'ok' | 'empty' | 'error';
  isReef: boolean;
  reefClass?: string;
  source?: string;
  attributes?: Record<string, string>;
  error?: string;
}

export interface HabitatQueryResult {
  status: 'ok' | 'empty' | 'error';
  habitatLabel: string | null;
  detailLabel?: string | null;
  classification?: string | null;
  rawProperties?: Record<string, unknown>;
  error?: string;
}

export type MpaSeverity = 'none' | 'caution' | 'restricted';

export interface MpaMatch {
  name: string;
  zoneType: string;
  parkName?: string;
  legislation?: string;
  severity: MpaSeverity;
  attributes: Record<string, string>;
}

export interface MpaQueryResult {
  status: 'ok' | 'empty' | 'error';
  severity: MpaSeverity;
  matches: MpaMatch[];
  error?: string;
}

export interface PointInspectionResult {
  lat: number;
  lng: number;
  queriedAt: number;
  bathymetry: BathymetryQueryResult;
  reef: ReefQueryResult;
  habitat: HabitatQueryResult;
  mpa: MpaQueryResult;
}

export type MapInteractionMode = 'inspect' | 'waypoint' | 'measure';

export type WaypointSpotType = 'reef' | 'dropoff' | 'wreck' | 'entry' | 'pelagic';

export interface Waypoint {
  id?: number;
  title: string;
  spotType: WaypointSpotType;
  lat: number;
  lng: number;
  depthM: number | null;
  habitat: string;
  targetSpecies: string;
  bestConditions: string;
  notes: string;
  createdAt: number;
}

export type WaypointInput = Omit<Waypoint, 'id' | 'createdAt'> & {
  createdAt?: number;
};

export interface MeasureSummary {
  pointCount: number;
  segmentMeters: number[];
  totalMeters: number;
  finished: boolean;
}

