import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

const RESOLVE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour cache for latest satellite pass discovery
const UPSTREAM_TIMEOUT_MS = 18_000;

interface ResolvedLayerMeta {
  resolvedAt: number;
  baseWmsUrl: string;
  wmsLayer: string;
  serviceParam: string;
  styles: string;
  colorScaleRange: string;
  logScale?: boolean;
  timeParam?: string;
}

const resolvedCache = new Map<string, ResolvedLayerMeta>();

async function fetchTextWithTimeout(url: string, timeoutMs = 12_000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SpearChart-AODN-Proxy/1.0' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discovers the most recent NOAA-20 / VIIRS 1-day (P1D) gridded NetCDF file
 * on IMOS / AODN THREDDS (replacing discontinued MODIS Aqua & SNPP).
 */
async function resolveLatestNoaa20File(
  productSuffix: 'K_490' | 'chl_oci',
  wmsLayer: 'K_490' | 'chl_oci'
): Promise<ResolvedLayerMeta> {
  const now = new Date();
  // Check current month first, then previous month (handles 1st of month cleanly)
  const candidates: Array<{ year: number; month: string }> = [];
  for (let offset = 0; offset <= 2; offset++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    candidates.push({
      year: d.getUTCFullYear(),
      month: String(d.getUTCMonth() + 1).padStart(2, '0'),
    });
  }

  const fileRegex = new RegExp(
    `J\\.P1D\\.(\\d{8}T\\d{6}Z)\\.aust\\.${productSuffix}\\.nc`,
    'g'
  );

  for (const { year, month } of candidates) {
    const catalogUrl = `https://thredds.aodn.org.au/thredds/catalog/IMOS/SRS/OC/gridded/noaa20/P1D/${year}/${month}/catalog.html`;
    try {
      const html = await fetchTextWithTimeout(catalogUrl, 10_000);
      const matches = Array.from(html.matchAll(fileRegex)).map((m) => m[0]);
      if (matches.length > 0) {
        matches.sort();
        const latestFilename = matches[matches.length - 1];
        const baseWmsUrl = `https://thredds.aodn.org.au/thredds/wms/IMOS/SRS/OC/gridded/noaa20/P1D/${year}/${month}/${latestFilename}`;
        return {
          resolvedAt: Date.now(),
          baseWmsUrl,
          wmsLayer,
          serviceParam: 'WMS',
          styles:
            productSuffix === 'K_490'
              ? 'default-scalar/psu-viridis'
              : 'default-scalar/x-Rainbow',
          colorScaleRange: productSuffix === 'K_490' ? '0.02,0.5' : '0.05,5',
          logScale: true,
        };
      }
    } catch {
      // Try previous month
    }
  }

  throw new Error(`Could not locate recent NOAA-20 VIIRS ${productSuffix} file on IMOS THREDDS`);
}

/**
 * Discovers the latest timestamp for IMOS GHRSST Multi-Sensor 1-day L3S SST
 * (includes NOAA-20 / JPSS VIIRS & AVHRR) hosted on geoserver-123.aodn.org.au/geoserver/ncwms.
 */
async function resolveLatestGhrsstSst(): Promise<ResolvedLayerMeta> {
  const layerName = 'srs_ghrsst_l3s_M_1d_dn_url/sea_surface_temperature';
  const metaUrl = `https://geoserver-123.aodn.org.au/geoserver/ncwms?SERVICE=ncwms&REQUEST=GetMetadata&item=layerDetails&layerName=${encodeURIComponent(layerName)}`;
  const raw = await fetchTextWithTimeout(metaUrl, 12_000);
  const parsed = JSON.parse(raw) as { nearestTimeIso?: string };
  const timeParam = parsed.nearestTimeIso;

  return {
    resolvedAt: Date.now(),
    baseWmsUrl: 'https://geoserver-123.aodn.org.au/geoserver/ncwms',
    wmsLayer: layerName,
    serviceParam: 'ncwms',
    styles: 'default-scalar/x-Sst',
    colorScaleRange: '288,300', // 15°C – 27°C in Kelvin (optimal for NSW coastal waters)
    logScale: false,
    timeParam,
  };
}

async function getResolvedLayer(layerKey: string): Promise<ResolvedLayerMeta | null> {
  const cached = resolvedCache.get(layerKey);
  if (cached && Date.now() - cached.resolvedAt < RESOLVE_CACHE_TTL_MS) {
    return cached;
  }

  let resolved: ResolvedLayerMeta;
  if (layerKey === 'noaa20_k490') {
    resolved = await resolveLatestNoaa20File('K_490', 'K_490');
  } else if (layerKey === 'noaa20_chl_oci') {
    resolved = await resolveLatestNoaa20File('chl_oci', 'chl_oci');
  } else if (layerKey === 'ghrsst_l3s_sst') {
    resolved = await resolveLatestGhrsstSst();
  } else {
    return null;
  }

  resolvedCache.set(layerKey, resolved);
  return resolved;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const reqType = (sp.get('request') ?? sp.get('REQUEST') ?? 'GetMap').toLowerCase();
  const layerKey = sp.get('layers') ?? sp.get('LAYERS') ?? sp.get('layer') ?? sp.get('LAYER') ?? '';

  if (!layerKey) {
    return NextResponse.json(
      { error: 'Missing layer key' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    const meta = await getResolvedLayer(layerKey);
    if (!meta) {
      return NextResponse.json(
        { error: `Unknown AODN satellite layer "${layerKey}"` },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const upstreamParams = new URLSearchParams();
    upstreamParams.set('SERVICE', meta.serviceParam);
    upstreamParams.set('VERSION', '1.1.1');

    if (reqType === 'getlegendgraphic') {
      upstreamParams.set('REQUEST', 'GetLegendGraphic');
      upstreamParams.set('LAYER', meta.wmsLayer);
      upstreamParams.set('STYLES', meta.styles);
      upstreamParams.set('COLORSCALERANGE', meta.colorScaleRange);
      if (meta.logScale) upstreamParams.set('LOGSCALE', 'true');
      upstreamParams.set('FORMAT', 'image/png');
    } else {
      upstreamParams.set('REQUEST', 'GetMap');
      upstreamParams.set('LAYERS', meta.wmsLayer);
      upstreamParams.set('STYLES', meta.styles);
      upstreamParams.set('COLORSCALERANGE', meta.colorScaleRange);
      if (meta.logScale) upstreamParams.set('LOGSCALE', 'true');
      if (meta.timeParam) upstreamParams.set('TIME', meta.timeParam);
      upstreamParams.set('FORMAT', 'image/png');
      upstreamParams.set('TRANSPARENT', 'true');
      upstreamParams.set('WIDTH', sp.get('width') ?? sp.get('WIDTH') ?? '256');
      upstreamParams.set('HEIGHT', sp.get('height') ?? sp.get('HEIGHT') ?? '256');
      upstreamParams.set('SRS', sp.get('srs') ?? sp.get('SRS') ?? 'EPSG:3857');
      const bbox = sp.get('bbox') ?? sp.get('BBOX');
      if (!bbox) {
        return NextResponse.json(
          { error: 'Missing bbox parameter' },
          { status: 400, headers: CORS_HEADERS }
        );
      }
      upstreamParams.set('BBOX', bbox);
    }

    const upstreamUrl = `${meta.baseWmsUrl}?${upstreamParams.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: {
          Accept: 'image/png, image/*, */*',
          'User-Agent': 'SpearChart-AODN-Proxy/1.0',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      const contentType = upstream.headers.get('content-type') || 'image/png';
      const body = await upstream.arrayBuffer();

      const headers = new Headers(CORS_HEADERS);
      headers.set('Content-Type', contentType);
      headers.set(
        'Cache-Control',
        upstream.ok && contentType.startsWith('image/')
          ? 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=7200'
          : 'no-store'
      );

      return new NextResponse(body, {
        status: upstream.status,
        headers,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AODN satellite WMS fetch failed';
    return NextResponse.json({ error: message }, { status: 502, headers: CORS_HEADERS });
  }
}
