export type LayerProtocol = 'arcgis-tiled' | 'arcgis-dynamic' | 'wms' | 'xyz';

export interface MarineLayerConfig {
  id: string;
  name: string;
  category: 'basemap' | 'bathymetry' | 'habitat' | 'regulation' | 'navigation';
  protocol: LayerProtocol;
  url: string;
  layers?: number[] | string;
  defaultVisible: boolean;
  defaultOpacity: number;
  zIndex: number;
  queryable?: boolean;
  useProxy?: boolean;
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
