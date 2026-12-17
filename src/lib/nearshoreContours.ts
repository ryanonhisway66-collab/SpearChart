import L from 'leaflet';
import { geoBoundsIntersect, NSW_STATE_BOUNDS } from '@/config/layers';
import { buildProxiedUrl } from '@/lib/gisQuery';

const NSW_BATHY_MAPSERVER =
  'https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Marine/NSW_Bathymetry/MapServer';

const EARTH_RADIUS_M = 6378137;

export interface ContourLevelSpec {
  depthM: number;
  label: string;
  color: string;
  weight: number;
}

export const NEARSHORE_CONTOUR_LEVELS: ContourLevelSpec[] = [
  { depthM: 5, label: '5m', color: '#22d3ee', weight: 1.9 },
  { depthM: 10, label: '10m', color: '#34d399', weight: 2.1 },
  { depthM: 15, label: '15m', color: '#fbbf24', weight: 2.0 },
  { depthM: 20, label: '20m', color: '#fb923c', weight: 2.2 },
  { depthM: 30, label: '30m', color: '#f472b6', weight: 2.2 },
];

export const NEARSHORE_CONTOUR_MIN_ZOOM = 13;
export const NEARSHORE_CONTOUR_DEBOUNCE_MS = 450;

export function isBoundsInNswLidarCoverage(bounds: L.LatLngBounds): boolean {
  return geoBoundsIntersect(
    {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    },
    NSW_STATE_BOUNDS
  );
}

/**
 * Calibrated 31-stop RGB -> Depth (m) lookup table extracted directly from the
 * official NSW_Bathymetry/MapServer Layer 0 legend (High: 0m to Low: -115.653m)
 * and cross-checked against live ArcGIS Identify LiDAR elevations.
 */
const NSW_BATHY_COLOR_LUT: ReadonlyArray<[number, number, number, number]> = [
  [186, 7, 0, 0.0],
  [193, 43, 0, 3.92],
  [201, 73, 0, 7.84],
  [207, 95, 0, 11.76],
  [214, 114, 0, 15.68],
  [220, 133, 0, 19.6],
  [225, 149, 0, 23.52],
  [230, 167, 7, 27.44],
  [233, 180, 7, 31.36],
  [235, 191, 0, 35.28],
  [237, 203, 7, 39.2],
  [239, 214, 7, 43.12],
  [240, 226, 7, 47.05],
  [241, 237, 7, 50.97],
  [241, 248, 18, 54.89],
  [237, 252, 31, 58.81],
  [217, 237, 77, 62.73],
  [194, 222, 100, 66.65],
  [172, 207, 121, 70.57],
  [147, 192, 136, 74.49],
  [118, 177, 154, 78.41],
  [86, 163, 167, 82.33],
  [18, 148, 181, 86.25],
  [25, 135, 176, 90.17],
  [18, 122, 168, 94.09],
  [25, 105, 162, 98.01],
  [25, 93, 156, 101.93],
  [31, 79, 148, 105.85],
  [18, 66, 140, 109.77],
  [25, 43, 135, 113.69],
  [18, 36, 132, 115.65],
];

function latLngTo3857(lat: number, lng: number): [number, number] {
  const x = (lng * Math.PI * EARTH_RADIUS_M) / 180;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const y = EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return [x, y];
}

function webMercatorToLatLng(x: number, y: number): [number, number] {
  const lng = (x / (Math.PI * EARTH_RADIUS_M)) * 180;
  const lat = ((2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2) * 180) / Math.PI;
  return [lat, lng];
}

/**
 * Maps an opaque NSW Bathymetry DEM pixel RGB to depth (positive meters)
 * by projecting onto the piecewise-linear 3D RGB polyline of the official color ramp.
 */
function rgbToDepthMeters(r: number, g: number, b: number): number {
  let bestDistSq = Infinity;
  let bestDepth = NaN;

  for (let i = 0; i < NSW_BATHY_COLOR_LUT.length - 1; i++) {
    const [r0, g0, b0, d0] = NSW_BATHY_COLOR_LUT[i];
    const [r1, g1, b1, d1] = NSW_BATHY_COLOR_LUT[i + 1];

    const dr = r1 - r0;
    const dg = g1 - g0;
    const db = b1 - b0;
    const segLenSq = dr * dr + dg * dg + db * db;

    let t = 0;
    if (segLenSq > 0) {
      t = ((r - r0) * dr + (g - g0) * dg + (b - b0) * db) / segLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const pr = r0 + t * dr;
    const pg = g0 + t * dg;
    const pb = b0 + t * db;
    const distSq = (r - pr) * (r - pr) + (g - pg) * (g - pg) + (b - pb) * (b - pb);

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestDepth = d0 + t * (d1 - d0);
    }
  }

  // Reject pixels that are far off the bathymetry color ramp (artifacts/anti-aliasing)
  if (bestDistSq > 1600) {
    return NaN;
  }

  return bestDepth;
}

function smoothDepthGrid(raw: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(raw.length);
  out.fill(NaN);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const center = raw[idx];
      if (Number.isNaN(center)) continue;

      let sum = center * 2;
      let weight = 2;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const v = raw[ny * width + nx];
          if (!Number.isNaN(v)) {
            const w = dx === 0 || dy === 0 ? 1 : 0.5;
            sum += v * w;
            weight += w;
          }
        }
      }
      out[idx] = sum / weight;
    }
  }
  return out;
}

type GridPoint = [number, number]; // [gx, gy] in pixel space
type Segment = [GridPoint, GridPoint];

function interp(v0: number, v1: number, level: number): number {
  const denom = v1 - v0;
  if (Math.abs(denom) < 1e-6) return 0.5;
  const t = (level - v0) / denom;
  return Math.max(0.001, Math.min(0.999, t));
}

/**
 * Standard 16-case Marching Squares contour extractor over a 2D depth grid.
 * Skips any cell containing NaN (land / NoData) so coastline boundaries never form false contours.
 */
function marchingSquaresSegments(
  grid: Float32Array,
  width: number,
  height: number,
  level: number
): Segment[] {
  const segments: Segment[] = [];

  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const tl = grid[y * width + x];
      const tr = grid[y * width + (x + 1)];
      const br = grid[(y + 1) * width + (x + 1)];
      const bl = grid[(y + 1) * width + x];

      if (
        Number.isNaN(tl) ||
        Number.isNaN(tr) ||
        Number.isNaN(br) ||
        Number.isNaN(bl)
      ) {
        continue;
      }

      let mask = 0;
      if (tl >= level) mask |= 8;
      if (tr >= level) mask |= 4;
      if (br >= level) mask |= 2;
      if (bl >= level) mask |= 1;

      if (mask === 0 || mask === 15) continue;

      const top: GridPoint = [x + interp(tl, tr, level), y];
      const right: GridPoint = [x + 1, y + interp(tr, br, level)];
      const bottom: GridPoint = [x + interp(bl, br, level), y + 1];
      const left: GridPoint = [x, y + interp(tl, bl, level)];

      const avg = (tl + tr + br + bl) * 0.25;

      switch (mask) {
        case 1:
        case 14:
          segments.push([left, bottom]);
          break;
        case 2:
        case 13:
          segments.push([bottom, right]);
          break;
        case 3:
        case 12:
          segments.push([left, right]);
          break;
        case 4:
        case 11:
          segments.push([top, right]);
          break;
        case 5:
          if (avg >= level) {
            segments.push([left, top]);
            segments.push([bottom, right]);
          } else {
            segments.push([left, bottom]);
            segments.push([top, right]);
          }
          break;
        case 6:
        case 9:
          segments.push([top, bottom]);
          break;
        case 7:
        case 8:
          segments.push([left, top]);
          break;
        case 10:
          if (avg >= level) {
            segments.push([left, bottom]);
            segments.push([top, right]);
          } else {
            segments.push([left, top]);
            segments.push([bottom, right]);
          }
          break;
      }
    }
  }

  return segments;
}

function pointKey(p: GridPoint): string {
  return `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
}

/**
 * Stitches individual Marching Squares cell segments into continuous polylines
 * and drops tiny noise loops (< 4 vertices).
 */
function chainSegmentsToPolylines(segments: Segment[]): GridPoint[][] {
  if (segments.length === 0) return [];

  const adjacency = new Map<string, number[]>();
  const addAdj = (key: string, idx: number) => {
    const list = adjacency.get(key);
    if (list) list.push(idx);
    else adjacency.set(key, [idx]);
  };

  for (let i = 0; i < segments.length; i++) {
    addAdj(pointKey(segments[i][0]), i);
    addAdj(pointKey(segments[i][1]), i);
  }

  const visited = new Uint8Array(segments.length);
  const polylines: GridPoint[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;

    const chain: GridPoint[] = [segments[i][0], segments[i][1]];

    // Extend forward
    while (true) {
      const tail = chain[chain.length - 1];
      const key = pointKey(tail);
      const candidates = adjacency.get(key);
      if (!candidates) break;
      let extended = false;
      for (const segIdx of candidates) {
        if (visited[segIdx]) continue;
        visited[segIdx] = 1;
        const [a, b] = segments[segIdx];
        chain.push(pointKey(a) === key ? b : a);
        extended = true;
        break;
      }
      if (!extended) break;
    }

    // Extend backward
    while (true) {
      const head = chain[0];
      const key = pointKey(head);
      const candidates = adjacency.get(key);
      if (!candidates) break;
      let extended = false;
      for (const segIdx of candidates) {
        if (visited[segIdx]) continue;
        visited[segIdx] = 1;
        const [a, b] = segments[segIdx];
        chain.unshift(pointKey(a) === key ? b : a);
        extended = true;
        break;
      }
      if (!extended) break;
    }

    if (chain.length >= 5) {
      polylines.push(chain);
    }
  }

  return polylines;
}

/**
 * Single pass Chaikin corner-cutting for visually smooth contours while preserving endpoints.
 */
function smoothPolyline(pts: GridPoint[]): GridPoint[] {
  if (pts.length < 4) return pts;
  const out: GridPoint[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
    out.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
  }
  out.push(pts[pts.length - 1]);
  // Decimate slightly so Leaflet canvas stays super lightweight
  if (out.length <= 24) return out;
  const decimated: GridPoint[] = [out[0]];
  for (let i = 2; i < out.length - 1; i += 2) {
    decimated.push(out[i]);
  }
  decimated.push(out[out.length - 1]);
  return decimated;
}

export interface ComputedContourBand {
  spec: ContourLevelSpec;
  polylines: Array<[number, number][]>; // Array of [lat, lng] paths
  labels: Array<{ lat: number; lng: number }>;
}

/**
 * Samples the current viewport from NSW 5m Bathymetry DEM (single lightweight PNG export),
 * decodes depth via calibrated LUT, and generates Marching Squares contours + depth label positions.
 */
export async function generateNearshoreContours(
  bounds: L.LatLngBounds,
  mapSize: L.Point,
  signal?: AbortSignal
): Promise<ComputedContourBand[]> {
  if (!isBoundsInNswLidarCoverage(bounds)) {
    return NEARSHORE_CONTOUR_LEVELS.map((spec) => ({
      spec,
      polylines: [],
      labels: [],
    }));
  }

  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();

  const [minX, minY] = latLngTo3857(sw.lat, sw.lng);
  const [maxX, maxY] = latLngTo3857(ne.lat, ne.lng);

  // Match viewport aspect ratio so ArcGIS export does NOT pad the bbox
  const aspect = Math.max(0.5, Math.min(2.2, mapSize.x / Math.max(1, mapSize.y)));
  const gridW = Math.round(Math.min(180, Math.max(110, 140 * Math.sqrt(aspect))));
  const gridH = Math.round(gridW / aspect);

  const exportParams = new URLSearchParams({
    bbox: `${minX.toFixed(2)},${minY.toFixed(2)},${maxX.toFixed(2)},${maxY.toFixed(2)}`,
    bboxSR: '3857',
    imageSR: '3857',
    layers: 'show:0',
    size: `${gridW},${gridH}`,
    format: 'png32',
    transparent: 'true',
    f: 'image',
  });

  const exportUrl = `${NSW_BATHY_MAPSERVER}/export?${exportParams.toString()}`;
  const res = await fetch(buildProxiedUrl(exportUrl), { signal });
  if (!res.ok) {
    throw new Error(`Bathymetry contour grid fetch failed (HTTP ${res.status})`);
  }

  const blob = await res.blob();
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = gridW;
  canvas.height = gridH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error('2D Canvas context unavailable');
  }
  ctx.drawImage(bitmap, 0, 0, gridW, gridH);
  bitmap.close();

  const imageData = ctx.getImageData(0, 0, gridW, gridH).data;
  const rawDepth = new Float32Array(gridW * gridH);

  let validCount = 0;
  for (let i = 0; i < gridW * gridH; i++) {
    const a = imageData[i * 4 + 3];
    if (a < 200) {
      rawDepth[i] = NaN;
      continue;
    }
    const r = imageData[i * 4];
    const g = imageData[i * 4 + 1];
    const b = imageData[i * 4 + 2];
    const d = rgbToDepthMeters(r, g, b);
    rawDepth[i] = d;
    if (!Number.isNaN(d)) validCount += 1;
  }

  if (validCount < 25) {
    return NEARSHORE_CONTOUR_LEVELS.map((spec) => ({
      spec,
      polylines: [],
      labels: [],
    }));
  }

  const smoothed = smoothDepthGrid(rawDepth, gridW, gridH);
  const spanX = maxX - minX;
  const spanY = maxY - minY;

  const gridPtToLatLng = ([gx, gy]: GridPoint): [number, number] => {
    const mx = minX + ((gx + 0.5) / gridW) * spanX;
    const my = maxY - ((gy + 0.5) / gridH) * spanY;
    return webMercatorToLatLng(mx, my);
  };

  // Track placed label coordinates in grid space to prevent visual collisions
  const placedLabelGridPts: GridPoint[] = [];
  const minLabelDistSq = 18 * 18; // ~18 grid cells minimum spacing between labels

  return NEARSHORE_CONTOUR_LEVELS.map((spec) => {
    const segments = marchingSquaresSegments(smoothed, gridW, gridH, spec.depthM);
    const chained = chainSegmentsToPolylines(segments);

    const polylines: Array<[number, number][]> = [];
    const labels: Array<{ lat: number; lng: number }> = [];

    // Sort longest chains first so primary contour lines get priority for labels
    chained.sort((a, b) => b.length - a.length);

    for (const chain of chained) {
      const smoothChain = smoothPolyline(chain);
      polylines.push(smoothChain.map(gridPtToLatLng));

      // Place up to 2 labels on long contour lines, 1 on medium lines
      if (chain.length >= 10 && labels.length < 5) {
        const candidateIndices =
          chain.length >= 36
            ? [Math.floor(chain.length * 0.33), Math.floor(chain.length * 0.67)]
            : [Math.floor(chain.length * 0.5)];

        for (const cIdx of candidateIndices) {
          if (labels.length >= 5) break;
          const pt = chain[cIdx];
          // Keep labels slightly inset from viewport edges
          if (pt[0] < 8 || pt[0] > gridW - 8 || pt[1] < 8 || pt[1] > gridH - 8) {
            continue;
          }
          const collides = placedLabelGridPts.some((existing) => {
            const dx = existing[0] - pt[0];
            const dy = existing[1] - pt[1];
            return dx * dx + dy * dy < minLabelDistSq;
          });
          if (!collides) {
            placedLabelGridPts.push(pt);
            const [lat, lng] = gridPtToLatLng(pt);
            labels.push({ lat, lng });
          }
        }
      }
    }

    return { spec, polylines, labels };
  });
}
