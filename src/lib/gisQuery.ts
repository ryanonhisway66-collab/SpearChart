import {
  AUS_BATHY_BOUNDS,
  isPointInGeoBounds,
  MARINE_LAYERS,
  NSW_STATE_BOUNDS,
  QLD_BATHY_BOUNDS,
  QLD_STATE_BOUNDS,
  type MarineLayerConfig,
} from '@/config/layers';
import type {
  ArcGisLegendSwatch,
  BathymetryQueryResult,
  HabitatQueryResult,
  LayerLegendData,
  MarineForecastResult,
  MpaMatch,
  MpaQueryResult,
  MpaSeverity,
  PlaceSearchResult,
  PointInspectionResult,
  ReefQueryResult,
} from '@/types/marine';

const GIS_PROXY_BASE = '/api/gis-proxy';

export function buildProxiedUrl(targetUrl: string): string {
  return `${GIS_PROXY_BASE}?url=${encodeURIComponent(targetUrl)}`;
}

async function fetchJsonViaProxy<T>(
  targetUrl: string,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(buildProxiedUrl(targetUrl), {
    method: 'GET',
    headers: { Accept: 'application/json, text/plain, */*' },
    signal,
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const text = await res.text();
  return JSON.parse(text) as T;
}

function getLayerById(id: string): MarineLayerConfig {
  const found = MARINE_LAYERS.find((l) => l.id === id);
  if (!found) {
    throw new Error(`Layer config "${id}" not found`);
  }
  return found;
}

function buildExtentAroundPoint(lat: number, lng: number, delta = 0.015): string {
  return `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`;
}

interface ArcGisIdentifyItem {
  layerId?: number;
  layerName?: string;
  displayFieldName?: string;
  value?: string;
  attributes?: Record<string, string | number | null | undefined>;
}

interface ArcGisIdentifyResponse {
  results?: ArcGisIdentifyItem[];
  error?: { code?: number; message?: string };
}

interface GeoJsonFeatureCollection {
  features?: Array<{
    id?: string;
    properties?: Record<string, unknown>;
  }>;
}

function cleanString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const s = String(value).trim();
  if (!s || s.toUpperCase() === 'NA' || s.toUpperCase() === 'NULL' || s === 'NoData') {
    return undefined;
  }
  return s;
}

function pickAttr(
  attrs: Record<string, string | number | null | undefined>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = cleanString(attrs[key]);
    if (val) return val;
  }
  return undefined;
}

async function queryNswBathymetry(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<BathymetryQueryResult> {
  try {
    const layer = getLayerById('nsw_bathy_dem');
    const params = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      sr: '4326',
      layers: 'all:0',
      tolerance: '3',
      mapExtent: buildExtentAroundPoint(lat, lng, 0.01),
      imageDisplay: '800,600,96',
      returnGeometry: 'false',
      f: 'json',
    });

    const data = await fetchJsonViaProxy<ArcGisIdentifyResponse>(
      `${layer.url}/identify?${params.toString()}`,
      signal
    );

    if (data.error) {
      return {
        status: 'error',
        depthM: null,
        rawElevationM: null,
        error: data.error.message || 'Bathymetry service error',
      };
    }

    const first = data.results?.[0];
    const attrs = first?.attributes ?? {};
    const rawPixel =
      attrs['Pixel Value'] ??
      attrs['Service Pixel Value'] ??
      attrs['VALUE'] ??
      first?.value;

    const cleaned = cleanString(rawPixel);
    if (!cleaned) {
      return { status: 'empty', depthM: null, rawElevationM: null };
    }

    const numeric = Number.parseFloat(cleaned);
    if (Number.isNaN(numeric)) {
      return { status: 'empty', depthM: null, rawElevationM: null };
    }

    // NSW Marine LiDAR DEM values are elevation relative to AHD (negative = underwater depth).
    const depthM = numeric < 0 ? Math.abs(numeric) : 0;

    return {
      status: 'ok',
      depthM: Number(depthM.toFixed(1)),
      rawElevationM: Number(numeric.toFixed(2)),
      sourceLabel: 'NSW 5m LiDAR DEM',
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      depthM: null,
      rawElevationM: null,
      error: err instanceof Error ? err.message : 'NSW 水深查询失败',
    };
  }
}

async function queryAusSeabedWmsDepth(
  layerId: 'qld_bathy_30m' | 'aus_bathy_250m',
  sourceLabel: string,
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<BathymetryQueryResult> {
  try {
    const layer = getLayerById(layerId);
    const layerName = typeof layer.layers === 'string' ? layer.layers : '';
    const params = new URLSearchParams({
      service: 'WMS',
      version: '1.1.1',
      request: 'GetFeatureInfo',
      layers: layerName,
      query_layers: layerName,
      styles: '',
      bbox: buildExtentAroundPoint(lat, lng, 0.01),
      width: '101',
      height: '101',
      srs: 'EPSG:4326',
      format: 'image/png',
      info_format: 'application/json',
      x: '50',
      y: '50',
      feature_count: '10',
    });

    const data = await fetchJsonViaProxy<GeoJsonFeatureCollection>(
      `${layer.url}?${params.toString()}`,
      signal
    );

    const features = data.features ?? [];
    let elevationVal: number | null = null;
    for (const f of features) {
      const props = f.properties ?? {};
      const candidate =
        props.Elevation ??
        props.ELEVATION ??
        props.GRAY_INDEX ??
        props.depth ??
        props.Depth;
      if (candidate !== undefined && candidate !== null) {
        const parsed = Number.parseFloat(String(candidate));
        if (Number.isFinite(parsed) && parsed > -12000 && parsed < 9000) {
          elevationVal = parsed;
          break;
        }
      }
    }

    if (elevationVal === null) {
      return { status: 'empty', depthM: null, rawElevationM: null };
    }

    const depthM = elevationVal < 0 ? Math.abs(elevationVal) : 0;

    return {
      status: 'ok',
      depthM: Number(depthM.toFixed(1)),
      rawElevationM: Number(elevationVal.toFixed(2)),
      sourceLabel,
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      depthM: null,
      rawElevationM: null,
      error: err instanceof Error ? err.message : `${sourceLabel} 水深查询失败`,
    };
  }
}

async function queryBathymetry(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<BathymetryQueryResult> {
  const inNsw = isPointInGeoBounds(lat, lng, NSW_STATE_BOUNDS);
  const inQld30m = isPointInGeoBounds(lat, lng, QLD_BATHY_BOUNDS);

  // 1. In NSW coverage, prefer 5m LiDAR DEM first (highest resolution nearshore)
  if (inNsw) {
    const nswRes = await queryNswBathymetry(lat, lng, signal);
    if (nswRes.status === 'ok') {
      return nswRes;
    }
  }

  // 2. In QLD / GBR 30m coverage (10°S–29°S), query AusBathyTopo GBR 30m WMS GetFeatureInfo
  if (inQld30m) {
    const qldRes = await queryAusSeabedWmsDepth(
      'qld_bathy_30m',
      'AusSeabed QLD/GBR 30m',
      lat,
      lng,
      signal
    );
    if (qldRes.status === 'ok') {
      return qldRes;
    }
  }

  // 3. Fallback nationwide 250m AusBathyTopo for offshore/deep water or other states
  if (isPointInGeoBounds(lat, lng, AUS_BATHY_BOUNDS)) {
    return queryAusSeabedWmsDepth(
      'aus_bathy_250m',
      'AusSeabed 全澳 250m',
      lat,
      lng,
      signal
    );
  }

  return { status: 'empty', depthM: null, rawElevationM: null };
}

async function queryNswReefExtent(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReefQueryResult> {
  try {
    const layer = getLayerById('nsw_reef');
    const params = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      sr: '4326',
      layers: 'all:1',
      tolerance: '4',
      mapExtent: buildExtentAroundPoint(lat, lng, 0.015),
      imageDisplay: '800,600,96',
      returnGeometry: 'false',
      f: 'json',
    });

    const data = await fetchJsonViaProxy<ArcGisIdentifyResponse>(
      `${layer.url}/identify?${params.toString()}`,
      signal
    );

    if (data.error) {
      return {
        status: 'error',
        isReef: false,
        error: data.error.message || 'Reef service error',
      };
    }

    const results = data.results ?? [];
    if (results.length === 0) {
      return { status: 'empty', isReef: false };
    }

    const reefHit =
      results.find((r) => {
        const val = cleanString(r.attributes?.REEF ?? r.value) ?? '';
        return val.toLowerCase().includes('reef');
      }) ?? results[0];

    const attrs = reefHit.attributes ?? {};
    const reefClass = cleanString(attrs.REEF ?? reefHit.value) ?? 'Unknown';
    const isReef = reefClass.toLowerCase().includes('reef');

    const normalizedAttrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(attrs)) {
      const sv = cleanString(v);
      if (sv && !k.startsWith('Shape')) {
        normalizedAttrs[k] = sv;
      }
    }

    return {
      status: 'ok',
      isReef,
      reefClass,
      source: cleanString(attrs.Source) ?? cleanString(attrs.Description) ?? 'NSW Reef Extent',
      attributes: normalizedAttrs,
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      isReef: false,
      error: err instanceof Error ? err.message : '岩礁查询失败',
    };
  }
}

async function queryQldReefsAndHabitat(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReefQueryResult> {
  try {
    const artLayer = getLayerById('qld_artificial_reefs');
    const coastalLayer = getLayerById('qld_coastal_reefs');

    const artParams = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      sr: '4326',
      layers: 'all:4,30,35',
      tolerance: '6',
      mapExtent: buildExtentAroundPoint(lat, lng, 0.02),
      imageDisplay: '800,600,96',
      returnGeometry: 'false',
      f: 'json',
    });

    const coastalParams = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      sr: '4326',
      layers: 'all:14,15',
      tolerance: '6',
      mapExtent: buildExtentAroundPoint(lat, lng, 0.02),
      imageDisplay: '800,600,96',
      returnGeometry: 'false',
      f: 'json',
    });

    const [artRes, coastalRes] = await Promise.allSettled([
      fetchJsonViaProxy<ArcGisIdentifyResponse>(
        `${artLayer.url}/identify?${artParams.toString()}`,
        signal
      ),
      fetchJsonViaProxy<ArcGisIdentifyResponse>(
        `${coastalLayer.url}/identify?${coastalParams.toString()}`,
        signal
      ),
    ]);

    const artItems =
      artRes.status === 'fulfilled' && !artRes.value.error ? artRes.value.results ?? [] : [];
    const coastalItems =
      coastalRes.status === 'fulfilled' && !coastalRes.value.error
        ? coastalRes.value.results ?? []
        : [];

    // 1. Artificial reef site (Layer 4)
    const artReef = artItems.find((item) => item.layerId === 4);
    if (artReef) {
      const attrs = artReef.attributes ?? {};
      const reefName =
        pickAttr(attrs, ['REEF_NAME', 'reef_name', 'LOCATION', 'location']) ??
        cleanString(artReef.value) ??
        'Artificial Reef';
      return {
        status: 'ok',
        isReef: true,
        reefClass: `人工鱼礁 · ${reefName}`,
        source: 'QLD Artificial Reefs',
      };
    }

    // 2. CoastalWaters Reef and Shoal (Layer 14)
    const coastalReef = coastalItems.find((item) => item.layerId === 14);
    if (coastalReef) {
      const attrs = coastalReef.attributes ?? {};
      const name =
        pickAttr(attrs, ['name', 'NAME', 'feature_type', 'FEATURE_TYPE']) ??
        cleanString(coastalReef.value) ??
        'Reef / Shoal';
      return {
        status: 'ok',
        isReef: true,
        reefClass: `暗礁/浅滩 · ${name}`,
        source: 'QLD Coastal Waters',
      };
    }

    // 3. Moreton Bay / Great Sandy benthic habitat (Layers 30, 35)
    const benthic = artItems.find((item) => item.layerId === 30 || item.layerId === 35);
    if (benthic) {
      const attrs = benthic.attributes ?? {};
      const habitatType =
        pickAttr(attrs, ['Marine park habitat type', 'HABITAT_TYPE', 'habitat_type']) ??
        cleanString(benthic.value) ??
        'Benthic Habitat';
      const lower = habitatType.toLowerCase();
      const isReef =
        lower.includes('reef') ||
        lower.includes('coral') ||
        lower.includes('rock') ||
        lower.includes('rubble');
      return {
        status: 'ok',
        isReef,
        reefClass: habitatType,
        source: benthic.layerName || 'QLD Marine Park Habitat',
      };
    }

    // 4. CoastalWaters Passage (Layer 15)
    const passage = coastalItems.find((item) => item.layerId === 15);
    if (passage) {
      const attrs = passage.attributes ?? {};
      const name =
        pickAttr(attrs, ['name', 'NAME']) ?? cleanString(passage.value) ?? 'Passage';
      return {
        status: 'ok',
        isReef: false,
        reefClass: `水道/航道 · ${name}`,
        source: 'QLD Coastal Waters',
      };
    }

    return { status: 'empty', isReef: false };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      isReef: false,
      error: err instanceof Error ? err.message : 'QLD 礁区查询失败',
    };
  }
}

async function queryReefExtent(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReefQueryResult> {
  if (isPointInGeoBounds(lat, lng, NSW_STATE_BOUNDS)) {
    const nswRes = await queryNswReefExtent(lat, lng, signal);
    if (nswRes.status === 'ok') return nswRes;
  }
  if (isPointInGeoBounds(lat, lng, QLD_STATE_BOUNDS)) {
    return queryQldReefsAndHabitat(lat, lng, signal);
  }
  return { status: 'empty', isReef: false };
}

async function querySeamapHabitat(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<HabitatQueryResult> {
  try {
    const layer = getLayerById('seamap_nbhl');
    const layerName = typeof layer.layers === 'string' ? layer.layers : '';
    const params = new URLSearchParams({
      service: 'WMS',
      version: '1.1.1',
      request: 'GetFeatureInfo',
      layers: layerName,
      query_layers: layerName,
      styles: '',
      bbox: buildExtentAroundPoint(lat, lng, 0.01),
      width: '101',
      height: '101',
      srs: 'EPSG:4326',
      format: 'image/png',
      info_format: 'application/json',
      x: '50',
      y: '50',
      feature_count: '5',
    });

    const data = await fetchJsonViaProxy<GeoJsonFeatureCollection>(
      `${layer.url}?${params.toString()}`,
      signal
    );

    const features = data.features ?? [];
    if (features.length === 0) {
      return { status: 'empty', habitatLabel: null };
    }

    // Pick the most informative feature (preferring explicit NAT_HAB_CL / BC_Level1)
    const bestProps =
      features.find((f) => cleanString(f.properties?.NAT_HAB_CL))?.properties ??
      features[0]?.properties ??
      {};

    const natHab = cleanString(bestProps.NAT_HAB_CL);
    const sc1 = cleanString(bestProps.SC_Level1);
    const sc2 = cleanString(bestProps.SC_Level2);
    const bc1 = cleanString(bestProps.BC_Level1);
    const bc2 = cleanString(bestProps.BC_Level2);
    const habOrig = cleanString(bestProps.Hab_ORIG);
    const tidal = cleanString(bestProps.AS_TidalZ);

    const primary = natHab ?? sc2 ?? sc1 ?? habOrig ?? null;
    const details = [
      bc2 && bc2 !== primary ? bc2 : bc1 && bc1 !== primary ? bc1 : undefined,
      sc1 && sc1 !== primary ? sc1 : undefined,
      habOrig && habOrig.toLowerCase() !== primary?.toLowerCase() ? habOrig : undefined,
      tidal,
    ].filter(Boolean);

    return {
      status: primary ? 'ok' : 'empty',
      habitatLabel: primary,
      detailLabel: details.length > 0 ? details.join(' · ') : null,
      classification: cleanString(bestProps.Data_SC) ?? cleanString(bestProps.Data_BC) ?? null,
      rawProperties: bestProps,
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      habitatLabel: null,
      error: err instanceof Error ? err.message : '底质查询失败',
    };
  }
}

function classifyMpaSeverity(zoneType: string, typeText: string, name: string): MpaSeverity {
  const combined = `${zoneType} ${typeText} ${name}`.toLowerCase();
  // High-contrast RED warning for NSW no-take zones & QLD Green/Yellow/Pink/Orange zones
  if (
    combined.includes('sanctuary') ||
    combined.includes('aquatic reserve') ||
    combined.includes('no-take') ||
    combined.includes('no take') ||
    combined.includes('marine national park') ||
    combined.includes('green zone') ||
    combined.includes('conservation park') ||
    combined.includes('yellow zone') ||
    combined.includes('preservation') ||
    combined.includes('pink zone') ||
    combined.includes('scientific research') ||
    combined.includes('orange zone') ||
    combined.includes('buffer zone')
  ) {
    return 'restricted';
  }
  if (
    combined.includes('habitat protection') ||
    combined.includes('general use') ||
    combined.includes('restriction') ||
    combined.includes('special purpose') ||
    combined.includes('marine park') ||
    combined.includes('reserve') ||
    combined.includes('go slow') ||
    combined.includes('no anchoring') ||
    combined.includes('designated area')
  ) {
    return 'caution';
  }
  return 'caution';
}

async function queryNswMpa(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<MpaMatch[]> {
  const layer = getLayerById('nsw_mpa');
  const params = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    sr: '4326',
    layers: 'all:0',
    tolerance: '4',
    mapExtent: buildExtentAroundPoint(lat, lng, 0.015),
    imageDisplay: '800,600,96',
    returnGeometry: 'false',
    f: 'json',
  });

  const data = await fetchJsonViaProxy<ArcGisIdentifyResponse>(
    `${layer.url}/identify?${params.toString()}`,
    signal
  );

  if (data.error) {
    throw new Error(data.error.message || 'NSW 保护区查询失败');
  }

  const seen = new Set<string>();
  const matches: MpaMatch[] = [];

  for (const item of data.results ?? []) {
    const attrs = item.attributes ?? {};
    const name =
      cleanString(attrs.NAME) ??
      cleanString(attrs.COMMENTS) ??
      cleanString(item.value) ??
      'NSW Marine Protected Area';
    const zoneType =
      cleanString(attrs.ZONE_TYPE) ??
      cleanString(attrs.TYPE) ??
      'Marine Protected Area';
    const typeText = cleanString(attrs.TYPE) ?? '';
    const dedupeKey = `nsw|${name}|${zoneType}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const severity = classifyMpaSeverity(zoneType, typeText, name);
    const normalizedAttrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(attrs)) {
      const sv = cleanString(v);
      if (sv && !k.startsWith('Shape')) {
        normalizedAttrs[k] = sv;
      }
    }

    matches.push({
      name,
      zoneType,
      parkName: cleanString(attrs.COMMENTS),
      legislation: cleanString(attrs.AUTHORITY) ?? cleanString(attrs.EPBC),
      severity,
      attributes: normalizedAttrs,
    });
  }

  return matches;
}

async function queryQldMpa(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<MpaMatch[]> {
  const layer = getLayerById('qld_mpa');
  const layerIds = Array.isArray(layer.layers) ? layer.layers.join(',') : '1,2,3,10,15';
  const params = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    sr: '4326',
    layers: `all:${layerIds}`,
    tolerance: '4',
    mapExtent: buildExtentAroundPoint(lat, lng, 0.015),
    imageDisplay: '800,600,96',
    returnGeometry: 'false',
    f: 'json',
  });

  const data = await fetchJsonViaProxy<ArcGisIdentifyResponse>(
    `${layer.url}/identify?${params.toString()}`,
    signal
  );

  if (data.error) {
    throw new Error(data.error.message || 'QLD 保护区查询失败');
  }

  const seen = new Set<string>();
  const matches: MpaMatch[] = [];

  for (const item of data.results ?? []) {
    const attrs = item.attributes ?? {};
    const name =
      pickAttr(attrs, [
        'Zone name',
        'zone_name',
        'Location',
        'location',
        'Designated area name',
        'da_name',
        'Marine park',
        'marinepark',
      ]) ??
      cleanString(item.value) ??
      item.layerName ??
      'QLD Marine Park';

    const rawZoneType =
      pickAttr(attrs, [
        'Zone type',
        'zone_type',
        'Zone',
        'zone',
        'Designated area type',
        'da_type',
      ]) ?? 'Marine Park Zone';

    // Annotate QLD Green / Yellow zones explicitly for diver clarity
    const lowerZone = rawZoneType.toLowerCase();
    const zoneType =
      lowerZone.includes('marine national park') && !lowerZone.includes('green')
        ? `${rawZoneType} (Green Zone)`
        : lowerZone.includes('conservation park') && !lowerZone.includes('yellow')
          ? `${rawZoneType} (Yellow Zone)`
          : rawZoneType;

    const parkName =
      pickAttr(attrs, ['Marine park', 'marinepark']) ??
      cleanString(item.layerName?.replace(/\s+(zones|designated areas)$/i, ''));

    const zoneId = pickAttr(attrs, [
      'Zone identification',
      'zone_id',
      'Designated area identification',
      'da_id',
    ]);
    const mgmt = pickAttr(attrs, ['Management', 'management', 'IUCN code', 'iucn_code']);
    const legislation = [zoneId, mgmt].filter(Boolean).join(' · ') || 'QLD DESI Marine Park';

    const dedupeKey = `qld|${name}|${zoneType}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const severity = classifyMpaSeverity(zoneType, parkName ?? '', name);
    const normalizedAttrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(attrs)) {
      const sv = cleanString(v);
      if (sv && !k.toUpperCase().startsWith('SHAPE') && k.toUpperCase() !== 'OBJECTID') {
        normalizedAttrs[k] = sv;
      }
    }

    matches.push({
      name,
      zoneType,
      parkName,
      legislation,
      severity,
      attributes: normalizedAttrs,
    });
  }

  return matches;
}

async function queryMarineProtectedAreas(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<MpaQueryResult> {
  const inNsw = isPointInGeoBounds(lat, lng, NSW_STATE_BOUNDS);
  const inQld = isPointInGeoBounds(lat, lng, QLD_STATE_BOUNDS);

  const tasks: Array<Promise<MpaMatch[]>> = [];
  if (inNsw) tasks.push(queryNswMpa(lat, lng, signal));
  if (inQld) tasks.push(queryQldMpa(lat, lng, signal));

  if (tasks.length === 0) {
    return { status: 'empty', severity: 'none', matches: [] };
  }

  try {
    const settled = await Promise.allSettled(tasks);
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const matches: MpaMatch[] = [];
    const errors: string[] = [];

    for (const res of settled) {
      if (res.status === 'fulfilled') {
        matches.push(...res.value);
      } else {
        errors.push(res.reason instanceof Error ? res.reason.message : '保护区查询失败');
      }
    }

    if (matches.length === 0 && errors.length > 0) {
      return {
        status: 'error',
        severity: 'none',
        matches: [],
        error: errors[0],
      };
    }

    if (matches.length === 0) {
      return { status: 'empty', severity: 'none', matches: [] };
    }

    // Sort restricted zones first so Green Zones appear at the top of the alert
    matches.sort((a, b) => {
      if (a.severity === b.severity) return 0;
      return a.severity === 'restricted' ? -1 : 1;
    });

    const severity: MpaSeverity = matches.some((m) => m.severity === 'restricted')
      ? 'restricted'
      : 'caution';

    return {
      status: 'ok',
      severity,
      matches,
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return {
      status: 'error',
      severity: 'none',
      matches: [],
      error: err instanceof Error ? err.message : '保护区查询失败',
    };
  }
}

export async function inspectMarinePoint(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<PointInspectionResult> {
  const [bathymetry, reef, habitat, mpa] = await Promise.all([
    queryBathymetry(lat, lng, signal),
    queryReefExtent(lat, lng, signal),
    querySeamapHabitat(lat, lng, signal),
    queryMarineProtectedAreas(lat, lng, signal),
  ]);

  return {
    lat,
    lng,
    queriedAt: Date.now(),
    bathymetry,
    reef,
    habitat,
    mpa,
  };
}

interface NominatimItem {
  place_id: number | string;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  type?: string;
  boundingbox?: [string, string, string, string];
  address?: {
    suburb?: string;
    town?: string;
    city?: string;
    state?: string;
  };
}

export async function searchAustralianPlaces(
  query: string,
  signal?: AbortSignal
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const params = new URLSearchParams({
    q: trimmed,
    format: 'jsonv2',
    countrycodes: 'au',
    limit: '6',
    addressdetails: '1',
  });

  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    }
  );

  if (!res.ok) {
    throw new Error(`地名搜索失败 (HTTP ${res.status})`);
  }

  const raw = (await res.json()) as NominatimItem[];
  const results: PlaceSearchResult[] = [];

  for (const item of raw) {
    const lat = Number.parseFloat(item.lat);
    const lng = Number.parseFloat(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const parts = item.display_name.split(',').map((p) => p.trim());
    const shortName = item.name?.trim() || parts[0] || trimmed;
    const subtitleParts = parts.slice(1).filter((p) => p !== 'Australia');
    const subtitle = subtitleParts.slice(0, 3).join(', ');

    let boundingBox: [number, number, number, number] | undefined;
    if (Array.isArray(item.boundingbox) && item.boundingbox.length === 4) {
      const nums = item.boundingbox.map((v) => Number.parseFloat(v));
      if (nums.every((n) => Number.isFinite(n))) {
        boundingBox = [nums[0], nums[1], nums[2], nums[3]];
      }
    }

    results.push({
      placeId: String(item.place_id),
      displayName: item.display_name,
      shortName,
      subtitle,
      lat,
      lng,
      type: item.type || 'place',
      boundingBox,
    });
  }

  return results;
}

interface ArcGisLegendResponse {
  layers?: Array<{
    layerId: number;
    layerName: string;
    legend: ArcGisLegendSwatch[];
  }>;
}

const legendCache = new Map<string, LayerLegendData>();

export function layerSupportsLegend(layer: MarineLayerConfig): boolean {
  return layer.protocol === 'arcgis-dynamic' || layer.protocol === 'wms';
}

export async function fetchLayerLegend(
  layer: MarineLayerConfig,
  signal?: AbortSignal
): Promise<LayerLegendData> {
  const cached = legendCache.get(layer.id);
  if (cached) return cached;

  if (layer.protocol === 'wms') {
    const wmsLayerName = typeof layer.layers === 'string' ? layer.layers : '';
    const params = new URLSearchParams({
      service: 'WMS',
      version: '1.1.1',
      request: 'GetLegendGraphic',
      format: 'image/png',
      transparent: 'true',
      layer: wmsLayerName,
    });
    const rawLegendUrl = `${layer.url}?${params.toString()}`;
    const legend: LayerLegendData = {
      kind: 'wms',
      layerName: layer.name,
      wmsImageUrl: layer.url.startsWith('/') ? rawLegendUrl : buildProxiedUrl(rawLegendUrl),
    };
    legendCache.set(layer.id, legend);
    return legend;
  }

  if (layer.protocol === 'arcgis-dynamic') {
    const data = await fetchJsonViaProxy<ArcGisLegendResponse>(
      `${layer.url}/legend?f=pjson`,
      signal
    );

    const targetIds = Array.isArray(layer.layers) ? layer.layers : [];
    const matchedLayers = (data.layers ?? []).filter((entry) =>
      targetIds.length > 0 ? targetIds.includes(entry.layerId) : true
    );

    const swatches: ArcGisLegendSwatch[] = [];
    for (const entry of matchedLayers) {
      for (const item of entry.legend ?? []) {
        swatches.push({
          label: item.label ?? '',
          imageData: item.imageData,
          contentType: item.contentType || 'image/png',
          width: item.width,
          height: item.height,
        });
      }
    }

    const legend: LayerLegendData = {
      kind: 'arcgis',
      layerName: matchedLayers[0]?.layerName || layer.name,
      swatches,
    };
    legendCache.set(layer.id, legend);
    return legend;
  }

  throw new Error(`Legend not supported for protocol "${layer.protocol}"`);
}

export async function fetchMarineForecast(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<MarineForecastResult> {
  const params = new URLSearchParams({
    lat: lat.toFixed(5),
    lng: lng.toFixed(5),
  });
  const res = await fetch(`/api/marine-forecast?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) detail = errBody.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }

  return (await res.json()) as MarineForecastResult;
}
