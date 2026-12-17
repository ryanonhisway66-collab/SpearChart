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

export type NearshoreContourStatus =
  | 'idle'
  | 'zoom-low'
  | 'out-of-bounds'
  | 'loading'
  | 'ready'
  | 'error';

export interface PlaceSearchResult {
  placeId: string;
  displayName: string;
  shortName: string;
  subtitle: string;
  lat: number;
  lng: number;
  type: string;
  boundingBox?: [number, number, number, number]; // [south, north, west, east]
}

export type TideState = 'incoming' | 'outgoing' | 'slack';

export interface TideExtremum {
  type: 'high' | 'low';
  time: string;
  heightM: number;
}

export interface TidePoint {
  time: string;
  heightM: number;
}

export interface TideForecastSummary {
  state: TideState;
  stateLabel: string;
  currentHeightM: number | null;
  phaseProgress: number; // 0..1 within current rising/falling leg
  nextExtrema: TideExtremum[];
  sparkline: TidePoint[];
  minHeightM: number;
  maxHeightM: number;
}

export type VisibilityGrade = '极差' | '较差' | '中等' | '良好' | '清澈';

export interface VisibilityFactor {
  id: 'rain72h' | 'wave48h' | 'tidePhase' | 'wind';
  label: string;
  weightPct: number;
  score: number;
  valueText: string;
  reasonTag: string;
  impact: 'positive' | 'neutral' | 'negative';
}

export interface VisibilityEstimate {
  score: number; // 0-100
  grade: VisibilityGrade;
  rangeMeters: string;
  summary: string;
  factors: VisibilityFactor[];
}

export interface WaveComponent {
  heightM: number | null;
  periodS: number | null;
  directionDeg: number | null;
  directionCompass: string | null;
}

export interface MarineForecastResult {
  lat: number;
  lng: number;
  timezone: string;
  updatedAt: string;
  cached?: boolean;
  current: {
    time: string;
    windSpeedKn: number | null;
    windSpeedKmh: number | null;
    windGustsKn: number | null;
    windGustsKmh: number | null;
    windDirectionDeg: number | null;
    windDirectionCompass: string | null;
    precipitationMm: number | null;
    wave: WaveComponent;
    primarySwell: WaveComponent;
    secondarySwell: WaveComponent;
    currentVelocityKn: number | null;
    currentVelocityMs: number | null;
    currentDirectionDeg: number | null;
    currentDirectionCompass: string | null;
    seaSurfaceTempC: number | null;
    seaLevelMslM: number | null;
  };
  history: {
    rainPast72hMm: number;
    maxWavePast48hM: number | null;
    peakSwellPeriodPast48hS: number | null;
  };
  tide: TideForecastSummary;
  visibilityEstimate: VisibilityEstimate;
}


