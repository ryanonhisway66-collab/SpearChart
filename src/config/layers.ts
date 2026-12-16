export type LayerProtocol = 'arcgis-tiled' | 'arcgis-dynamic' | 'wms' | 'xyz';

export type MarineLayerCategory =
  | 'basemap'
  | 'bathymetry'
  | 'contours'
  | 'ocean_color'
  | 'habitat'
  | 'regulation'
  | 'navigation';

export interface MarineLayerConfig {
  id: string;
  name: string;
  category: MarineLayerCategory;
  protocol: LayerProtocol;
  url: string;
  layers?: number[] | string;
  defaultVisible: boolean;
  defaultOpacity: number;
  zIndex: number;
  queryable?: boolean;
  useProxy?: boolean;
  description?: string;
  attribution: string;
}

export const DEFAULT_VIEWPORT = {
  center: [-34.005, 151.245] as [number, number], // Sydney coastline (Botany Bay / Malabar / Cronulla)
  zoom: 13,
};

export const MARINE_LAYERS: MarineLayerConfig[] = [
  {
    id: 'nsw_imagery',
    name: 'NSW 高清航拍 (SIX Maps)',
    category: 'basemap',
    protocol: 'arcgis-tiled',
    url: 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer',
    defaultVisible: true,
    defaultOpacity: 1,
    zIndex: 1,
    attribution: '© NSW Spatial Services',
  },
  {
    id: 'esri_world',
    name: 'Esri 全球高清卫星',
    category: 'basemap',
    protocol: 'arcgis-tiled',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
    defaultVisible: false,
    defaultOpacity: 1,
    zIndex: 1,
    attribution: '© Esri World Imagery',
  },
  {
    id: 'nsw_bathy_dem',
    name: 'NSW 5m 水深地形 (LiDAR DEM)',
    category: 'bathymetry',
    protocol: 'arcgis-dynamic',
    url: 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_Bathymetry/MapServer',
    layers: [0],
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
    defaultVisible: false,
    defaultOpacity: 0.6,
    zIndex: 25,
    queryable: false,
    attribution: '© NSW DPE Marine Bathymetry',
  },
  {
    id: 'esri_ocean_reference',
    name: 'Esri 外海等深线与海图注记 (Ocean Reference)',
    category: 'contours',
    protocol: 'arcgis-tiled',
    url: 'https://services.arcgisonline.com/arcgis/rest/services/Ocean/World_Ocean_Reference/MapServer',
    defaultVisible: true,
    defaultOpacity: 0.85,
    zIndex: 28,
    description: '官方外海带标注等深线与海底地貌参考层',
    attribution: '© Esri World Ocean Reference',
  },
  {
    id: 'aodn_viirs_k490',
    name: 'NOAA-20 VIIRS 漫衰减系数 K490（清澈度）',
    category: 'ocean_color',
    protocol: 'wms',
    url: '/api/aodn-wms',
    layers: 'noaa20_k490',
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
    defaultVisible: false,
    defaultOpacity: 0.6,
    zIndex: 24,
    description: '卫星水色/清水团参考（含 NOAA-20/VIIRS 锋面海温），多云时局部空白',
    attribution: '© IMOS / AODN (GHRSST L3S 1d)',
  },
  {
    id: 'nsw_reef',
    name: 'NSW 岩礁边界 (Reef Extent)',
    category: 'habitat',
    protocol: 'arcgis-dynamic',
    url: 'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_seabed_reef_extent/MapServer',
    layers: [1],
    defaultVisible: true,
    defaultOpacity: 0.45,
    zIndex: 30,
    queryable: true,
    attribution: '© NSW Seabed Reef Extent 2023',
  },
  {
    id: 'seamap_nbhl',
    name: '澳洲海底底质分类 (Seamap NBHL)',
    category: 'habitat',
    protocol: 'wms',
    url: 'https://geoserver.imas.utas.edu.au/geoserver/seamap/wms',
    layers: 'seamap:SeamapAus_National_Benthic_Habitat_Layer',
    defaultVisible: false,
    defaultOpacity: 0.55,
    zIndex: 35,
    queryable: true,
    attribution: '© Seamap Australia (IMAS/UTAS)',
  },
  {
    id: 'nsw_mpa',
    name: 'NSW 海洋保护区与禁渔区',
    category: 'regulation',
    protocol: 'arcgis-dynamic',
    url: 'https://spatial.industry.nsw.gov.au/arcgis/rest/services/Fisheries_Portal/NSW_Marine_Protected_Areas/MapServer',
    layers: [0],
    defaultVisible: true,
    defaultOpacity: 0.55,
    zIndex: 40,
    queryable: true,
    useProxy: true, // spatial.industry.nsw.gov.au omits Access-Control-Allow-Origin header
    attribution: '© NSW DPIRD Fisheries',
  },
  {
    id: 'ausseabed_sediment',
    name: 'AusSeabed 底质采样 (MARS)',
    category: 'habitat',
    protocol: 'wms',
    url: 'https://warehouse.ausseabed.gov.au/geoserver/wms',
    layers: 'ausseabed:Seabed_Sediments_Collection',
    defaultVisible: false,
    defaultOpacity: 0.7,
    zIndex: 38,
    queryable: true,
    attribution: '© Geoscience Australia / AusSeabed',
  },
  {
    id: 'openseamap',
    name: 'OpenSeaMap 航标与沉船',
    category: 'navigation',
    protocol: 'xyz',
    url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
    defaultVisible: true,
    defaultOpacity: 0.9,
    zIndex: 50,
    attribution: '© OpenSeaMap',
  },
];
