# SpearChart 项目规格说明书（SPEC.md）

## 1. 项目概览与技术栈
- **项目名称**：SpearChart（自用高精度近岸渔猎海图 Web App / PWA）
- **框架**：Next.js 15 (App Router) + TypeScript + Tailwind CSS + Lucide Icons
- **地图引擎**：Leaflet + `esri-leaflet`（因 Leaflet 依赖 `window`，地图组件必须使用 `"use client"` 并通过 `next/dynamic(..., { ssr: false })` 加载）
- **本地存储**：Dexie.js (IndexedDB)，用于存储私人标点（Waypoints）和离线瓦片缓存
- **导入导出**：`togpx` / `@tmcw/togeojson`

## 2. CORS 代理接口规范（`/api/gis-proxy`）
- 仅允许转发以下白名单域名的 GET 请求，防止 SSRF：
  - `maps.six.nsw.gov.au`
  - `mapprod3.environment.nsw.gov.au`
  - `geoserver.imas.utas.edu.au`
  - `spatial.industry.nsw.gov.au`
  - `warehouse.ausseabed.gov.au`
  - `services.arcgisonline.com`
  - `tiles.openseamap.org`
- 接收 `?url=<encodedTargetUrl>` 参数，完整透传上游的 `Content-Type`（兼容 `image/png`、`image/jpeg`、`application/json`、`text/xml` 等二进制流与文本）。
- 对图片响应添加 `Cache-Control: public, max-age=86400`，并附带 `Access-Control-Allow-Origin: *`。

## 3. 官方图层注册表（`src/config/layers.ts`）

```ts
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
```

## 4. 目录结构规划
```text
spearchart/
├── SPEC.md
├── public/manifest.json
└── src/
    ├── app/
    │   ├── layout.tsx
    │   ├── page.tsx
    │   └── api/gis-proxy/route.ts
    ├── config/layers.ts
    ├── components/
    │   ├── MapCanvas.tsx
    │   ├── LayerControlPanel.tsx
    │   ├── PointInspectorCard.tsx
    │   ├── WaypointDrawer.tsx
    │   └── MapToolbar.tsx
    ├── lib/
    │   ├── db.ts
    │   ├── gisQuery.ts
    │   └── gpxUtils.ts
    └── types/marine.ts
```

## 5. 功能模块总览（供后续 Phase 2–4 参考）
- **Point Inspector（点击探查）**：并发查询 `NSW_Bathymetry/identify`（水深）、`NSW_seabed_reef_extent/identify`（岩礁）、`Seamap NBHL` WMS `GetFeatureInfo`（底质分类）和 `NSW_Marine_Protected_Areas/identify`（若命中 Sanctuary Zone 或 Aquatic Reserve 弹出红色禁渔警告）。
- **私人潜点（Waypoints）**：本地 IndexedDB 持久化，字段包含 `id, title, lat, lng, depthM, habitat, targetSpecies, bestConditions, notes, createdAt`，支持 GPX/KML 导入导出。
- **测距工具**：折线测量岸潜游动距离（同时显示米与海里）。
- **离线缓存与 PWA**：支持移动端底部抽屉、实时 GPS 定位、当前视野瓦片写入 IndexedDB 并在断网时回退读取。
- **免责声明**：页面底部常驻提示“水深与保护区图层仅供渔猎规划参考，不可用于船只导航；下水前请以 NSW FishSmart 最新法规为准。”
