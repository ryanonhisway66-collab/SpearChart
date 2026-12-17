export type LayerProtocol = 'arcgis-tiled' | 'arcgis-dynamic' | 'wms' | 'xyz';

export type MarineLayerCategory =
  | 'basemap'
  | 'bathymetry'
  | 'contours'
  | 'ocean_color'
  | 'habitat'
  | 'regulation'
  | 'navigation'
  | 'labels';

export type GeoBoundsTuple = [[number, number], [number, number]]; // [[south, west], [north, east]]

export type MarineRegionScope = 'nsw' | 'qld' | 'au' | 'global';

export interface MarineLayerConfig {
  id: string;
  name: string;
  category: MarineLayerCategory;
  protocol: LayerProtocol;
  url: string;
  /** Optional secondary pre-tiled URL rendered together in the same layer group (e.g. Esri Places + Transportation). */
  secondaryUrl?: string;
  layers?: number[] | string;
  defaultVisible: boolean;
  defaultOpacity: number;
  zIndex: number;
  /** Geographic coverage [[south, west], [north, east]] enforced by Leaflet TileLayer bounds. */
  bounds?: GeoBoundsTuple;
  region?: MarineRegionScope;
  /** Prefer direct official CDN tile URLs when online (skip /api/gis-proxy). */
  directTilePreferred?: boolean;
  /** Tile pixel size: 256 for pre-tiled pyramids, 512 for dynamic/WMS layers (-75% requests). */
  tileSize?: number;
  /** Optional subdomains for {s} templates (e.g. CARTO a/b/c/d). */
  subdomains?: string[];
  queryable?: boolean;
  useProxy?: boolean;
  description?: string;
  attribution: string;
}

export interface RegionPreset {
  id: string;
  label: string;
  shortLabel: string;
  state: 'nsw' | 'qld';
  center: [number, number];
  zoom: number;
}

// Accurate regional bounding boxes to prevent cross-state wasted tile requests
export const NSW_STATE_BOUNDS: GeoBoundsTuple = [
  [-37.6, 149.4],
  [-28.16, 154.2],
];

export const QLD_BATHY_BOUNDS: GeoBoundsTuple = [
  [-29.0, 142.0],
  [-10.0, 156.0],
];

export const QLD_STATE_BOUNDS: GeoBoundsTuple = [
  [-29.2, 138.0],
  [-9.0, 155.5],
];

export const AUS_BATHY_BOUNDS: GeoBoundsTuple = [
  [-55.0, 108.0],
  [-8.0, 165.0],
];

export const REGION_PRESETS: RegionPreset[] = [
  {
    id: 'sydney_nsw',
    label: 'Sydney / NSW',
    shortLabel: 'Sydney',
    state: 'nsw',
    center: [-34.005, 151.245],
    zoom: 13,
  },
  {
    id: 'gold_coast',
    label: 'Gold Coast',
    shortLabel: 'Gold Coast',
    state: 'qld',
    center: [-27.955, 153.455],
    zoom: 12,
  },
  {
    id: 'sunshine_coast',
    label: 'Sunshine Coast',
    shortLabel: 'Sunshine',
    state: 'qld',
    center: [-26.665, 153.145],
    zoom: 12,
  },
  {
    id: 'moreton_bay',
    label: 'Moreton Bay',
    shortLabel: 'Moreton Bay',
    state: 'qld',
    center: [-27.245, 153.365],
    zoom: 11,
  },
  {
    id: 'whitsundays_gbr',
    label: 'Whitsundays / GBR',
    shortLabel: 'Whitsundays',
    state: 'qld',
    center: [-20.235, 148.945],
    zoom: 11,
  },
];

export const DEFAULT_VIEWPORT = {
  center: REGION_PRESETS[0].center,
  zoom: REGION_PRESETS[0].zoom,
};

export function isPointInGeoBounds(
  lat: number,
  lng: number,
  bounds: GeoBoundsTuple
): boolean {
  const [[south, west], [north, east]] = bounds;
  return lat >= south && lat <= north && lng >= west && lng <= east;
}

export function geoBoundsIntersect(
  a: { south: number; west: number; north: number; east: number },
  b: GeoBoundsTuple
): boolean {
  const [[bSouth, bWest], [bNorth, bEast]] = b;
  return !(a.north < bSouth || a.south > bNorth || a.east < bWest || a.west > bEast);
}

export const MARINE_LAYERS: MarineLayerConfig[] = [
  // ---- Basemaps ----
  {
    id: 'nsw_imagery',
    name: 'NSW 高清航拍 (SIX Maps)',
    category: 'basemap',
    protocol: 'arcgis-tiled',
    url: 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer',
    bounds: NSW_STATE_BOUNDS,
    region: 'nsw',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: true,
    defaultOpacity: 1,
    zIndex: 1,
    attribution: '© NSW Spatial Services',
  },
  {
    id: 'qld_imagery',
    name: 'QLD 官方高清航拍 (Qld Spatial)',
    category: 'basemap',
    protocol: 'arcgis-tiled',
    url: 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Basemaps/LatestStateProgram_AllUsers/ImageServer',
    bounds: QLD_STATE_BOUNDS,
    region: 'qld',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: false,
    defaultOpacity: 1,
    zIndex: 1,
    attribution: '© State of Queensland (Department of Resources)',
  },
  {
    id: 'esri_world',
    name: 'Esri 全球高清卫星',
    category: 'basemap',
    protocol: 'arcgis-tiled',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
    region: 'global',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: false,
    defaultOpacity: 1,
    zIndex: 1,
    attribution: '© Esri World Imagery',
  },

  // ---- Bathymetry ----
  {
    id: 'nsw_bathy_dem',
    name: 'NSW 5m 水深地形 (LiDAR DEM)',
    category: 'bathymetry',
    protocol: 'arcgis-dynamic',
    url: 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_Bathymetry/MapServer',
    layers: [0],
    bounds: NSW_STATE_BOUNDS,
    region: 'nsw',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.65,
    zIndex: 20,
    queryable: true,
    attribution: '© NSW DPE Marine Bathymetry',
  },
  {
    id: 'nsw_bathy_slope',
    name: 'NSW 海底坡度 / 断崖 (Slope)',
    category: 'bathymetry',
    protocol: 'arcgis-dynamic',
    url: 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_Bathymetry/MapServer',
    layers: [1],
    bounds: NSW_STATE_BOUNDS,
    region: 'nsw',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.6,
    zIndex: 25,
    queryable: false,
    attribution: '© NSW DPE Marine Bathymetry',
  },
  {
    id: 'qld_bathy_30m',
    name: 'QLD / 大堡礁 30m 水深地形 (AusSeabed)',
    category: 'bathymetry',
    protocol: 'wms',
    url: 'https://warehouse.ausseabed.gov.au/geoserver/wms',
    layers: 'ausseabed:AusBathyTopo__Great_Barrier_Reef__Bathymetry__30m_2017',
    bounds: QLD_BATHY_BOUNDS,
    region: 'qld',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.65,
    zIndex: 21,
    queryable: true,
    description: 'AusBathyTopo 30m 昆州与大堡礁水深（覆盖 10°S–29°S，支持点击查深度）',
    attribution: '© Geoscience Australia / AusSeabed (GBR 30m)',
  },
  {
    id: 'aus_bathy_250m',
    name: '全澳 250m 水深地形 (AusSeabed 兜底)',
    category: 'bathymetry',
    protocol: 'wms',
    url: 'https://warehouse.ausseabed.gov.au/geoserver/wms',
    layers: 'ausseabed:AusBathyTopo__Australia__Bathymetry__250m_2026',
    bounds: AUS_BATHY_BOUNDS,
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.55,
    zIndex: 18,
    queryable: true,
    description: 'AusBathyTopo Australia 250m 全澳深水与外海地形兜底层',
    attribution: '© Geoscience Australia / AusSeabed (250m 2026)',
  },

  // ---- Contours ----
  {
    id: 'esri_ocean_reference',
    name: 'Esri 外海等深线与海图注记 (Ocean Reference)',
    category: 'contours',
    protocol: 'arcgis-tiled',
    url: 'https://services.arcgisonline.com/arcgis/rest/services/Ocean/World_Ocean_Reference/MapServer',
    region: 'global',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: true,
    defaultOpacity: 0.85,
    zIndex: 28,
    description: '官方外海带标注等深线与海底地貌参考层',
    attribution: '© Esri World Ocean Reference',
  },

  // ---- Ocean Color / SST ----
  {
    id: 'aodn_viirs_k490',
    name: 'NOAA-20 VIIRS 漫衰减系数 K490（清澈度）',
    category: 'ocean_color',
    protocol: 'wms',
    url: '/api/aodn-wms',
    layers: 'noaa20_k490',
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.65,
    zIndex: 22,
    description: '卫星水色/清水团参考（值越低透光越好），多云时局部空白',
    attribution: '© IMOS / AODN (NOAA-20 VIIRS 1d)',
  },
  {
    id: 'aodn_viirs_chla',
    name: 'NOAA-20 VIIRS 叶绿素 Chl-a（水色）',
    category: 'ocean_color',
    protocol: 'wms',
    url: '/api/aodn-wms',
    layers: 'noaa20_chl_oci',
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.65,
    zIndex: 23,
    description: '卫星水色/清水团参考（低叶绿素偏向蓝清水团），多云时局部空白',
    attribution: '© IMOS / AODN (NOAA-20 VIIRS 1d)',
  },
  {
    id: 'aodn_ghrsst_sst',
    name: 'IMOS 多星融合海表温度 (1日 SST)',
    category: 'ocean_color',
    protocol: 'wms',
    url: '/api/aodn-wms',
    layers: 'ghrsst_l3s_sst',
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.6,
    zIndex: 24,
    description: '卫星水色/清水团参考（含 NOAA-20/VIIRS 锋面海温），多云时局部空白',
    attribution: '© IMOS / AODN (GHRSST L3S 1d)',
  },

  // ---- Habitat / Reefs ----
  {
    id: 'nsw_reef',
    name: 'NSW 岩礁边界 (Reef Extent)',
    category: 'habitat',
    protocol: 'arcgis-dynamic',
    url: 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_seabed_reef_extent/MapServer',
    layers: [1],
    bounds: NSW_STATE_BOUNDS,
    region: 'nsw',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.45,
    zIndex: 30,
    queryable: true,
    attribution: '© NSW Seabed Reef Extent 2023',
  },
  {
    id: 'qld_artificial_reefs',
    name: 'QLD 人工鱼礁与底质栖息地',
    category: 'habitat',
    protocol: 'arcgis-dynamic',
    url: 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/ParksMarineProtectedAreas/MapServer',
    layers: [4, 30, 35],
    bounds: QLD_STATE_BOUNDS,
    region: 'qld',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.7,
    zIndex: 32,
    queryable: true,
    description: 'QLD 官方人工鱼礁点位 (Layer 4) 及 Moreton Bay / Great Sandy 底质栖息地',
    attribution: '© State of Queensland (DESI)',
  },
  {
    id: 'qld_coastal_reefs',
    name: 'QLD 暗礁浅滩与航道 (Reef & Passage)',
    category: 'habitat',
    protocol: 'arcgis-dynamic',
    url: 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Oceans/CoastalWaters/MapServer',
    layers: [14, 15],
    bounds: QLD_STATE_BOUNDS,
    region: 'qld',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.75,
    zIndex: 33,
    queryable: true,
    description: 'QLD 沿岸暗礁浅滩 (Reef & Shoal) 与水道航道标注',
    attribution: '© State of Queensland (Department of Resources)',
  },
  {
    id: 'seamap_nbhl',
    name: '澳洲海底底质分类 (Seamap NBHL)',
    category: 'habitat',
    protocol: 'wms',
    url: 'https://geoserver.imas.utas.edu.au/geoserver/seamap/wms',
    layers: 'seamap:SeamapAus_National_Benthic_Habitat_Layer',
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.55,
    zIndex: 35,
    queryable: true,
    attribution: '© Seamap Australia (IMAS/UTAS)',
  },
  {
    id: 'ausseabed_sediment',
    name: 'AusSeabed 底质采样 (MARS)',
    category: 'habitat',
    protocol: 'wms',
    url: 'https://warehouse.ausseabed.gov.au/geoserver/wms',
    layers: 'ausseabed:Seabed_Sediments_Collection',
    region: 'au',
    tileSize: 512,
    defaultVisible: false,
    defaultOpacity: 0.7,
    zIndex: 38,
    queryable: true,
    attribution: '© Geoscience Australia / AusSeabed',
  },

  // ---- Regulations / Marine Protected Areas ----
  {
    id: 'nsw_mpa',
    name: 'NSW 海洋保护区与禁渔区',
    category: 'regulation',
    protocol: 'arcgis-dynamic',
    url: 'https://spatial.industry.nsw.gov.au/arcgis/rest/services/Fisheries_Portal/NSW_Marine_Protected_Areas/MapServer',
    layers: [0],
    bounds: NSW_STATE_BOUNDS,
    region: 'nsw',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.55,
    zIndex: 40,
    queryable: true,
    attribution: '© NSW DPIRD Fisheries',
  },
  {
    id: 'qld_mpa',
    name: 'QLD 海洋保护区与绿区禁渔区',
    category: 'regulation',
    protocol: 'arcgis-dynamic',
    url: 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/ParksMarineProtectedAreas/MapServer',
    layers: [1, 2, 3, 10, 15],
    bounds: QLD_STATE_BOUNDS,
    region: 'qld',
    tileSize: 512,
    defaultVisible: true,
    defaultOpacity: 0.55,
    zIndex: 42,
    queryable: true,
    description: 'Moreton Bay、Great Sandy 与 GBR Coast 海洋公园分区（含 Green Zone 禁渔区）',
    attribution: '© State of Queensland (DESI)',
  },

  // ---- Navigation ----
  {
    id: 'openseamap',
    name: 'OpenSeaMap 航标与沉船',
    category: 'navigation',
    protocol: 'xyz',
    url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
    region: 'global',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: true,
    defaultOpacity: 0.9,
    zIndex: 50,
    attribution: '© OpenSeaMap',
  },

  // ---- Place / Street Labels (top overlay, pointer-events: none) ----
  {
    id: 'place_labels_esri',
    name: '城市 / 街道与海滩地名标注 (Esri)',
    category: 'labels',
    protocol: 'arcgis-tiled',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer',
    secondaryUrl:
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer',
    region: 'global',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: true,
    defaultOpacity: 0.95,
    zIndex: 65,
    description: '高对比深色描边地名、海滩及街道标注层（Places + Roads），置顶显示且不拦截点击',
    attribution: '© Esri Reference',
  },
  {
    id: 'place_labels_carto',
    name: 'CARTO Dark 地名标注 (备用)',
    category: 'labels',
    protocol: 'xyz',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/dark_only_labels/{z}/{x}/{y}{r}.png',
    subdomains: ['a', 'b', 'c', 'd'],
    region: 'global',
    directTilePreferred: true,
    tileSize: 256,
    defaultVisible: false,
    defaultOpacity: 0.95,
    zIndex: 65,
    description: 'CARTO 深色透明地名叠加层（部分网络可能提示 API Key 水印，建议优先使用 Esri 标注）',
    attribution: '© OpenStreetMap contributors © CARTO',
  },
];
