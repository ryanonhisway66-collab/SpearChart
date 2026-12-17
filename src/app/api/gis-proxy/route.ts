import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ALLOWED_DOMAINS = new Set<string>([
  'maps.six.nsw.gov.au',
  'mapprod3.environment.nsw.gov.au',
  'geoserver.imas.utas.edu.au',
  'spatial.industry.nsw.gov.au',
  'spatial-gis.information.qld.gov.au',
  'spatial-img.information.qld.gov.au',
  'warehouse.ausseabed.gov.au',
  'services.arcgisonline.com',
  'tiles.openseamap.org',
  'a.basemaps.cartocdn.com',
  'b.basemaps.cartocdn.com',
  'c.basemaps.cartocdn.com',
  'd.basemaps.cartocdn.com',
  'geoserver-123.aodn.org.au',
  'thredds.aodn.org.au',
]);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

const MAX_REDIRECTS = 3;
const UPSTREAM_TIMEOUT_MS = 20_000;

function validateTargetUrl(rawUrl: string): { url?: URL; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { error: 'Invalid target URL' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { error: 'Only HTTP/HTTPS protocols are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { error: 'Credentials in URL are not allowed' };
  }

  if (parsed.port && parsed.port !== '443' && parsed.port !== '80') {
    return { error: 'Non-standard ports are not allowed' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_DOMAINS.has(hostname)) {
    return { error: `Domain "${hostname}" is not in the GIS proxy whitelist` };
  }

  return { url: parsed };
}

function extractTargetUrl(request: NextRequest): { url?: URL; error?: string } {
  const { searchParams } = request.nextUrl;
  const rawUrlParam = searchParams.get('url');

  if (rawUrlParam) {
    const validated = validateTargetUrl(rawUrlParam);
    if (!validated.url) return validated;

    // Forward any additional query parameters appended by tile/WMS clients (e.g. L.tileLayer.wms)
    for (const [key, value] of searchParams.entries()) {
      if (key === 'url') continue;
      if (!validated.url.searchParams.has(key)) {
        validated.url.searchParams.append(key, value);
      }
    }
    return { url: validated.url };
  }

  // Fallback for esri-leaflet's built-in proxy convention: `/api/gis-proxy?https://...`
  // Next.js normalizes query strings through URLSearchParams, which appends a trailing '='
  // to parameterless URLs (e.g. .../MapServer/tile/13/4921/7539=). Strip it when no inner '?' exists.
  const queryStart = request.url.indexOf('?');
  const rawQuery = queryStart !== -1 ? request.url.slice(queryStart + 1) : '';
  const normalizeRawTarget = (candidate: string) =>
    !candidate.includes('?') && candidate.endsWith('=')
      ? candidate.slice(0, -1)
      : candidate;

  if (rawQuery.startsWith('http://') || rawQuery.startsWith('https://')) {
    const validated = validateTargetUrl(normalizeRawTarget(rawQuery));
    if (validated.url) {
      validated.url.searchParams.delete('proxy');
    }
    return validated;
  }
  if (rawQuery.startsWith('http%3A') || rawQuery.startsWith('https%3A')) {
    try {
      const decoded = decodeURIComponent(rawQuery);
      const validated = validateTargetUrl(normalizeRawTarget(decoded));
      if (validated.url) {
        validated.url.searchParams.delete('proxy');
      }
      return validated;
    } catch {
      return { error: 'Malformed encoded URL' };
    }
  }

  return { error: 'Missing required "url" query parameter' };
}

async function fetchWithSafeRedirects(initialUrl: URL, acceptHeader: string): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        headers: {
          Accept: acceptHeader || '*/*',
          'User-Agent': 'SpearChart-GIS-Proxy/1.0',
        },
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal,
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.has('location')
      ) {
        const location = response.headers.get('location')!;
        const resolved = new URL(location, currentUrl).toString();
        const validated = validateTargetUrl(resolved);
        if (!validated.url) {
          throw new Error(`Blocked redirect to disallowed host: ${validated.error}`);
        }
        currentUrl = validated.url;
        continue;
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects from upstream GIS service');
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET(request: NextRequest) {
  const { url: targetUrl, error } = extractTargetUrl(request);

  if (!targetUrl) {
    const status = error?.includes('whitelist') ? 403 : 400;
    return NextResponse.json({ error }, { status, headers: CORS_HEADERS });
  }

  try {
    const acceptHeader = request.headers.get('accept') ?? '*/*';
    const upstream = await fetchWithSafeRedirects(targetUrl, acceptHeader);

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const isImage = contentType.toLowerCase().startsWith('image/');

    const responseHeaders = new Headers(CORS_HEADERS);
    responseHeaders.set('Content-Type', contentType);
    responseHeaders.set(
      'Cache-Control',
      isImage
        ? 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000'
        : 'public, max-age=300, s-maxage=300'
    );

    const body = await upstream.arrayBuffer();

    return new NextResponse(body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream fetch failed';
    const isBlocked = message.startsWith('Blocked redirect');
    return NextResponse.json(
      { error: message },
      { status: isBlocked ? 403 : 502, headers: CORS_HEADERS }
    );
  }
}
