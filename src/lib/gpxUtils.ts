import togpx from 'togpx';
import { gpx as parseGpxDom, kml as parseKmlDom } from '@tmcw/togeojson';
import type { Feature, FeatureCollection, Point } from 'geojson';
import type { Waypoint, WaypointInput, WaypointSpotType } from '@/types/marine';

const METERS_PER_NAUTICAL_MILE = 1852;

export function metersToNauticalMiles(meters: number): number {
  return meters / METERS_PER_NAUTICAL_MILE;
}

export function formatDistanceMeters(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km (${Math.round(meters)} m)`;
  }
  return `${Math.round(meters)} m`;
}

export function formatDistanceShortMeters(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatDistanceNM(meters: number): string {
  const nm = metersToNauticalMiles(meters);
  return `${nm.toFixed(2)} NM`;
}

export function inferSpotType(rawType?: string, habitat?: string, title?: string): WaypointSpotType {
  const valid: WaypointSpotType[] = ['reef', 'dropoff', 'wreck', 'entry', 'pelagic'];
  if (rawType && valid.includes(rawType.toLowerCase() as WaypointSpotType)) {
    return rawType.toLowerCase() as WaypointSpotType;
  }

  const combined = `${rawType ?? ''} ${habitat ?? ''} ${title ?? ''}`.toLowerCase();
  if (combined.includes('wreck') || combined.includes('沉船')) return 'wreck';
  if (
    combined.includes('drop') ||
    combined.includes('ledge') ||
    combined.includes('wall') ||
    combined.includes('断崖') ||
    combined.includes('陡坡')
  ) {
    return 'dropoff';
  }
  if (
    combined.includes('entry') ||
    combined.includes('exit') ||
    combined.includes('launch') ||
    combined.includes('下水') ||
    combined.includes('入水')
  ) {
    return 'entry';
  }
  if (
    combined.includes('pelagic') ||
    combined.includes('fad') ||
    combined.includes('bluewater') ||
    combined.includes('远海') ||
    combined.includes('外海')
  ) {
    return 'pelagic';
  }
  return 'reef';
}

function serializeWaypointDescription(wp: Waypoint): string {
  const lines: string[] = [];
  lines.push(`Type: ${wp.spotType}`);
  if (wp.depthM !== null) lines.push(`Depth: ${wp.depthM}m`);
  if (wp.habitat) lines.push(`Habitat: ${wp.habitat}`);
  if (wp.targetSpecies) lines.push(`Species: ${wp.targetSpecies}`);
  if (wp.bestConditions) lines.push(`Conditions: ${wp.bestConditions}`);
  if (wp.notes) lines.push(`Notes: ${wp.notes}`);
  return lines.join('\n');
}

function parseStructuredDescription(desc: string): Partial<WaypointInput> {
  const result: Partial<WaypointInput> = {};
  const extraNotes: string[] = [];

  for (const rawLine of desc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const match = line.match(/^(Type|Depth|Habitat|Species|Conditions|Notes)\s*:\s*(.+)$/i);
    if (!match) {
      extraNotes.push(line);
      continue;
    }

    const key = match[1].toLowerCase();
    const val = match[2].trim();
    if (key === 'type') {
      result.spotType = inferSpotType(val);
    } else if (key === 'depth') {
      const num = Number.parseFloat(val.replace(/m$/i, ''));
      if (!Number.isNaN(num)) result.depthM = Math.abs(num);
    } else if (key === 'habitat') {
      result.habitat = val;
    } else if (key === 'species') {
      result.targetSpecies = val;
    } else if (key === 'conditions') {
      result.bestConditions = val;
    } else if (key === 'notes') {
      extraNotes.push(val);
    }
  }

  if (extraNotes.length > 0) {
    result.notes = extraNotes.join('\n');
  }
  return result;
}

export function exportWaypointsToGpx(waypoints: Waypoint[]): string {
  const features: Array<Feature<Point>> = waypoints.map((wp) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates:
        wp.depthM !== null ? [wp.lng, wp.lat, -Math.abs(wp.depthM)] : [wp.lng, wp.lat],
    },
    properties: {
      name: wp.title,
      desc: serializeWaypointDescription(wp),
      sym: wp.spotType,
    },
  }));

  const collection: FeatureCollection<Point> = {
    type: 'FeatureCollection',
    features,
  };

  return togpx(collection, {
    creator: 'SpearChart',
    metadata: {
      name: 'SpearChart Private Waypoints',
      desc: 'Exported from SpearChart NSW Marine Spearfishing Chart',
      time: new Date().toISOString(),
    },
  });
}

export function downloadGpxFile(waypoints: Waypoint[], filename?: string): string {
  const gpxXml = exportWaypointsToGpx(waypoints);
  const blob = new Blob([gpxXml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const safeName = filename || `spearchart-waypoints-${dateStamp}.gpx`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return gpxXml;
}

export function parseGpxOrKmlToWaypoints(
  xmlText: string,
  fileName: string
): WaypointInput[] {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = xmlDoc.querySelector('parsererror');
  if (parseError) {
    throw new Error('XML 解析失败，请确认上传的是有效的 GPX 或 KML 文件');
  }

  const rootName = xmlDoc.documentElement?.nodeName.toLowerCase() ?? '';
  const isKml = rootName.includes('kml') || fileName.toLowerCase().endsWith('.kml');
  const geojson = isKml ? parseKmlDom(xmlDoc) : parseGpxDom(xmlDoc);

  const parsed: WaypointInput[] = [];
  for (const feature of geojson.features ?? []) {
    if (!feature.geometry) continue;

    let coords: number[] | null = null;
    if (feature.geometry.type === 'Point') {
      coords = feature.geometry.coordinates;
    } else if (
      feature.geometry.type === 'MultiPoint' &&
      feature.geometry.coordinates.length > 0
    ) {
      coords = feature.geometry.coordinates[0];
    }

    if (!coords || coords.length < 2) continue;
    const [lng, lat, ele] = coords;
    if (Number.isNaN(lat) || Number.isNaN(lng)) continue;

    const props = (feature.properties ?? {}) as Record<string, unknown>;
    const rawTitle = String(props.name ?? props.title ?? '').trim();
    const rawDesc = String(props.desc ?? props.description ?? props.cmt ?? '').trim();
    const rawSym = String(props.sym ?? props.type ?? '').trim();

    const structured = rawDesc ? parseStructuredDescription(rawDesc) : {};
    const inferredDepth =
      structured.depthM !== undefined
        ? structured.depthM
        : typeof ele === 'number' && !Number.isNaN(ele) && ele < 0
          ? Number(Math.abs(ele).toFixed(1))
          : null;

    const title = rawTitle || `导入潜点 ${parsed.length + 1}`;
    const habitat = structured.habitat ?? '';
    const spotType = structured.spotType ?? inferSpotType(rawSym, habitat, title);

    parsed.push({
      title,
      spotType,
      lat,
      lng,
      depthM: inferredDepth,
      habitat,
      targetSpecies: structured.targetSpecies ?? '',
      bestConditions: structured.bestConditions ?? '',
      notes: structured.notes ?? '',
    });
  }

  return parsed;
}
