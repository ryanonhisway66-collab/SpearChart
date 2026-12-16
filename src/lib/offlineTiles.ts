import L from 'leaflet';
import type { MarineLayerConfig } from '@/config/layers';
import {
  getOfflineTile,
  makeOfflineTileKey,
  putOfflineTile,
} from '@/lib/db';
import { buildProxiedUrl } from '@/lib/gisQuery';

const EARTH_RADIUS_METERS = 6378137;
const ORIGIN_SHIFT = Math.PI * EARTH_RADIUS_METERS; // 20037508.342789244
const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export const MAX_OFFLINE_TILES_PER_PACK = 800;

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export function latLngToTile(lat: number, lng: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function tileToBbox3857(z: number, x: number, y: number): string {
  const n = 2 ** z;
  const tileSpan = (2 * ORIGIN_SHIFT) / n;
  const minX = -ORIGIN_SHIFT + x * tileSpan;
  const maxX = -ORIGIN_SHIFT + (x + 1) * tileSpan;
  const maxY = ORIGIN_SHIFT - y * tileSpan;
  const minY = ORIGIN_SHIFT - (y + 1) * tileSpan;
  return `${minX.toFixed(3)},${minY.toFixed(3)},${maxX.toFixed(3)},${maxY.toFixed(3)}`;
}

export function enumerateTilesForBounds(
  bounds: { north: number; south: number; east: number; west: number },
  minZoom: number,
  maxZoom: number
): TileCoord[] {
  const coords: TileCoord[] = [];
  const startZ = Math.max(1, Math.min(minZoom, maxZoom));
  const endZ = Math.min(18, Math.max(minZoom, maxZoom));

  for (let z = startZ; z <= endZ; z++) {
    const nw = latLngToTile(bounds.north, bounds.west, z);
    const se = latLngToTile(bounds.south, bounds.east, z);
    const minX = Math.min(nw.x, se.x);
    const maxX = Math.max(nw.x, se.x);
    const minY = Math.min(nw.y, se.y);
    const maxY = Math.max(nw.y, se.y);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        coords.push({ z, x, y });
      }
    }
  }

  return coords;
}

export function estimateTileCountForBounds(
  bounds: { north: number; south: number; east: number; west: number },
  minZoom: number,
  maxZoom: number
): number {
  let count = 0;
  const startZ = Math.max(1, Math.min(minZoom, maxZoom));
  const endZ = Math.min(18, Math.max(minZoom, maxZoom));

  for (let z = startZ; z <= endZ; z++) {
    const nw = latLngToTile(bounds.north, bounds.west, z);
    const se = latLngToTile(bounds.south, bounds.east, z);
    const width = Math.abs(se.x - nw.x) + 1;
    const height = Math.abs(se.y - nw.y) + 1;
    count += width * height;
  }

  return count;
}

export function buildTileUpstreamUrl(
  config: MarineLayerConfig,
  z: number,
  x: number,
  y: number
): string {
  switch (config.protocol) {
    case 'arcgis-tiled': {
      const base = config.url.endsWith('/') ? config.url : `${config.url}/`;
      return `${base}tile/${z}/${y}/${x}`;
    }

    case 'arcgis-dynamic': {
      const base = config.url.endsWith('/') ? config.url : `${config.url}/`;
      const layerIds = Array.isArray(config.layers) ? config.layers.join(',') : '';
      const params = new URLSearchParams({
        bbox: tileToBbox3857(z, x, y),
        size: '256,256',
        dpi: '96',
        format: 'png32',
        transparent: 'true',
        bboxSR: '3857',
        imageSR: '3857',
        f: 'image',
      });
      if (layerIds) {
        params.set('layers', `show:${layerIds}`);
      }
      return `${base}export?${params.toString()}`;
    }

    case 'wms': {
      const params = new URLSearchParams({
        service: 'WMS',
        version: '1.1.1',
        request: 'GetMap',
        layers: typeof config.layers === 'string' ? config.layers : '',
        styles: '',
        format: 'image/png',
        transparent: 'true',
        width: '256',
        height: '256',
        srs: 'EPSG:3857',
        bbox: tileToBbox3857(z, x, y),
      });
      return `${config.url}?${params.toString()}`;
    }

    case 'xyz': {
      return config.url
        .replace('{z}', String(z))
        .replace('{x}', String(x))
        .replace('{y}', String(y));
    }
  }
}

export interface OfflineDownloadProgress {
  completed: number;
  cachedNew: number;
  skippedExisting: number;
  failed: number;
  total: number;
  bytesAdded: number;
}

export async function downloadViewportOfflinePack(params: {
  bounds: { north: number; south: number; east: number; west: number };
  minZoom: number;
  maxZoom: number;
  layers: MarineLayerConfig[];
  onProgress?: (progress: OfflineDownloadProgress) => void;
  signal?: AbortSignal;
}): Promise<OfflineDownloadProgress> {
  const { bounds, minZoom, maxZoom, layers, onProgress, signal } = params;
  const coords = enumerateTilesForBounds(bounds, minZoom, maxZoom);

  const jobs: Array<{ layer: MarineLayerConfig; coord: TileCoord }> = [];
  for (const layer of layers) {
    for (const coord of coords) {
      jobs.push({ layer, coord });
    }
  }

  if (jobs.length > MAX_OFFLINE_TILES_PER_PACK) {
    throw new Error(
      `预估瓦片数 (${jobs.length}) 超出单次上限 (${MAX_OFFLINE_TILES_PER_PACK})，请缩小视野或降低最大缩放级别`
    );
  }

  const progress: OfflineDownloadProgress = {
    completed: 0,
    cachedNew: 0,
    skippedExisting: 0,
    failed: 0,
    total: jobs.length,
    bytesAdded: 0,
  };

  onProgress?.({ ...progress });

  let cursor = 0;
  const concurrency = 6;

  async function worker() {
    while (cursor < jobs.length) {
      if (signal?.aborted) return;
      const job = jobs[cursor++];
      const { layer, coord } = job;
      const key = makeOfflineTileKey(layer.id, coord.z, coord.x, coord.y);

      try {
        const existing = await getOfflineTile(key);
        if (existing) {
          progress.skippedExisting += 1;
          progress.completed += 1;
          onProgress?.({ ...progress });
          continue;
        }

        const upstream = buildTileUpstreamUrl(layer, coord.z, coord.x, coord.y);
        // Always route external URLs through /api/gis-proxy when downloading blobs into IndexedDB
        // so CORS headers are guaranteed and binaries are safely readable.
        const fetchTarget = upstream.startsWith('/') ? upstream : buildProxiedUrl(upstream);
        const res = await fetch(fetchTarget, { signal });
        if (!res.ok) {
          progress.failed += 1;
        } else {
          const contentType = res.headers.get('content-type') || '';
          if (!contentType.toLowerCase().startsWith('image/')) {
            progress.failed += 1;
          } else {
            const blob = await res.blob();
            if (blob.size > 0) {
              await putOfflineTile({
                key,
                layerId: layer.id,
                z: coord.z,
                x: coord.x,
                y: coord.y,
                blob,
                sizeBytes: blob.size,
                cachedAt: Date.now(),
              });
              progress.cachedNew += 1;
              progress.bytesAdded += blob.size;
            } else {
              progress.failed += 1;
            }
          }
        }
      } catch (err) {
        if (signal?.aborted) return;
        console.warn(`[SpearChart] Failed caching tile ${key}:`, err);
        progress.failed += 1;
      }

      progress.completed += 1;
      onProgress?.({ ...progress });
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker());
  await Promise.all(workers);

  return progress;
}

/**
 * Custom Leaflet TileLayer that reads cached blobs from IndexedDB first (instant
 * offline & zero-latency cached rendering), falling back to live network requests
 * with automatic timeout handling when online.
 */
export function createOfflineAwareTileLayer(
  config: MarineLayerConfig,
  options: {
    opacity: number;
    pane: string;
    useProxy: boolean;
    onCacheHit?: () => void;
  }
): L.TileLayer {
  const OfflineTileLayerClass = L.TileLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback) {
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');

      const z = this._getZoomForUrl();
      const key = makeOfflineTileKey(config.id, z, coords.x, coords.y);
      let settled = false;
      let objectUrl: string | null = null;
      let timeoutId: number | null = null;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (objectUrl) {
          const toRevoke = objectUrl;
          objectUrl = null;
          window.setTimeout(() => URL.revokeObjectURL(toRevoke), 1500);
        }
        done(err, tile);
      };

      const loadFromBlob = (blob: Blob) => {
        objectUrl = URL.createObjectURL(blob);
        tile.onload = () => {
          options.onCacheHit?.();
          finish(undefined);
        };
        tile.onerror = () => {
          tile.src = TRANSPARENT_PIXEL;
          finish(undefined);
        };
        tile.src = objectUrl;
      };

      const loadFromNetwork = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          tile.src = TRANSPARENT_PIXEL;
          finish(undefined);
          return;
        }

        const upstream = buildTileUpstreamUrl(config, z, coords.x, coords.y);
        const isLocalApi = upstream.startsWith('/');
        const targetUrl =
          isLocalApi || !options.useProxy ? upstream : buildProxiedUrl(upstream);

        tile.onload = () => finish(undefined);
        tile.onerror = () => {
          if (settled) return;
          // On network error, emit Leaflet tileerror so automatic proxy fallback still works
          finish(new Error(`Tile load failed: ${targetUrl}`));
        };

        // Timeout fallback (14s for satellite WMS proxies, 7s for standard tiles)
        timeoutId = window.setTimeout(
          () => {
            if (settled) return;
            tile.src = TRANSPARENT_PIXEL;
            finish(new Error(`Tile timeout: ${targetUrl}`));
          },
          isLocalApi ? 14000 : 7000
        );

        tile.src = targetUrl;
      };

      // Check IndexedDB first — guarantees instant offline rendering with zero network errors
      getOfflineTile(key)
        .then((record) => {
          if (settled) return;
          if (record?.blob) {
            loadFromBlob(record.blob);
          } else {
            loadFromNetwork();
          }
        })
        .catch(() => {
          if (!settled) loadFromNetwork();
        });

      return tile;
    },
  });

  return new (OfflineTileLayerClass as unknown as new (
    urlTemplate: string,
    opts?: L.TileLayerOptions
  ) => L.TileLayer)('', {
    opacity: options.opacity,
    zIndex: config.zIndex,
    attribution: config.attribution,
    pane: options.pane,
    maxNativeZoom: config.protocol === 'xyz' ? 18 : 19,
    maxZoom: 20,
  });
}
