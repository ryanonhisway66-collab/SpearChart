import Dexie, { type EntityTable } from 'dexie';
import type { Waypoint, WaypointInput } from '@/types/marine';

export interface OfflineTileRecord {
  key: string; // `${layerId}:${z}:${x}:${y}`
  layerId: string;
  z: number;
  x: number;
  y: number;
  blob: Blob;
  sizeBytes: number;
  cachedAt: number;
}

export interface OfflineLayerCacheStat {
  layerId: string;
  tileCount: number;
  totalBytes: number;
}

export interface OfflineCacheStats {
  totalTiles: number;
  totalBytes: number;
  byLayer: OfflineLayerCacheStat[];
}

class SpearChartDatabase extends Dexie {
  waypoints!: EntityTable<Waypoint, 'id'>;
  offlineTiles!: EntityTable<OfflineTileRecord, 'key'>;

  constructor() {
    super('SpearChartDB');
    this.version(1).stores({
      waypoints: '++id, title, spotType, habitat, targetSpecies, createdAt',
    });
    this.version(2).stores({
      waypoints: '++id, title, spotType, habitat, targetSpecies, createdAt',
      offlineTiles: 'key, layerId, z, cachedAt',
    });
  }
}

export const db = new SpearChartDatabase();

// ---- Waypoints CRUD ----

export async function listWaypoints(): Promise<Waypoint[]> {
  return db.waypoints.orderBy('createdAt').reverse().toArray();
}

export async function createWaypoint(input: WaypointInput): Promise<Waypoint> {
  const record: Omit<Waypoint, 'id'> = {
    title: input.title.trim(),
    spotType: input.spotType,
    lat: Number(input.lat.toFixed(6)),
    lng: Number(input.lng.toFixed(6)),
    depthM:
      input.depthM !== null && !Number.isNaN(input.depthM)
        ? Number(input.depthM.toFixed(1))
        : null,
    habitat: input.habitat.trim(),
    targetSpecies: input.targetSpecies.trim(),
    bestConditions: input.bestConditions.trim(),
    notes: input.notes.trim(),
    createdAt: input.createdAt ?? Date.now(),
  };

  const id = await db.waypoints.add(record as Waypoint);
  return { ...record, id };
}

export async function updateWaypoint(
  id: number,
  patch: Partial<WaypointInput>
): Promise<Waypoint | undefined> {
  const updates: Partial<Waypoint> = {};
  if (patch.title !== undefined) updates.title = patch.title.trim();
  if (patch.spotType !== undefined) updates.spotType = patch.spotType;
  if (patch.lat !== undefined) updates.lat = Number(patch.lat.toFixed(6));
  if (patch.lng !== undefined) updates.lng = Number(patch.lng.toFixed(6));
  if (patch.depthM !== undefined) {
    updates.depthM =
      patch.depthM !== null && !Number.isNaN(patch.depthM)
        ? Number(patch.depthM.toFixed(1))
        : null;
  }
  if (patch.habitat !== undefined) updates.habitat = patch.habitat.trim();
  if (patch.targetSpecies !== undefined) updates.targetSpecies = patch.targetSpecies.trim();
  if (patch.bestConditions !== undefined) updates.bestConditions = patch.bestConditions.trim();
  if (patch.notes !== undefined) updates.notes = patch.notes.trim();

  await db.waypoints.update(id, updates);
  return db.waypoints.get(id);
}

export async function deleteWaypoint(id: number): Promise<void> {
  await db.waypoints.delete(id);
}

export async function bulkImportWaypoints(inputs: WaypointInput[]): Promise<number> {
  if (inputs.length === 0) return 0;
  const now = Date.now();
  const records: Array<Omit<Waypoint, 'id'>> = inputs.map((input, idx) => ({
    title: input.title.trim() || `导入潜点 ${idx + 1}`,
    spotType: input.spotType,
    lat: Number(input.lat.toFixed(6)),
    lng: Number(input.lng.toFixed(6)),
    depthM:
      input.depthM !== null && !Number.isNaN(input.depthM)
        ? Number(input.depthM.toFixed(1))
        : null,
    habitat: input.habitat.trim(),
    targetSpecies: input.targetSpecies.trim(),
    bestConditions: input.bestConditions.trim(),
    notes: input.notes.trim(),
    createdAt: input.createdAt ?? now + idx,
  }));

  await db.waypoints.bulkAdd(records as Waypoint[]);
  return records.length;
}

// ---- Offline Tiles Cache CRUD ----

export function makeOfflineTileKey(
  layerId: string,
  z: number,
  x: number,
  y: number
): string {
  return `${layerId}:${z}:${x}:${y}`;
}

export async function getOfflineTile(
  key: string
): Promise<OfflineTileRecord | undefined> {
  return db.offlineTiles.get(key);
}

export async function putOfflineTile(record: OfflineTileRecord): Promise<void> {
  await db.offlineTiles.put(record);
}

export async function getOfflineCacheStats(): Promise<OfflineCacheStats> {
  const map = new Map<string, OfflineLayerCacheStat>();
  let totalTiles = 0;
  let totalBytes = 0;

  await db.offlineTiles.each((tile) => {
    totalTiles += 1;
    const bytes = tile.sizeBytes || tile.blob?.size || 0;
    totalBytes += bytes;

    const existing = map.get(tile.layerId);
    if (existing) {
      existing.tileCount += 1;
      existing.totalBytes += bytes;
    } else {
      map.set(tile.layerId, {
        layerId: tile.layerId,
        tileCount: 1,
        totalBytes: bytes,
      });
    }
  });

  return {
    totalTiles,
    totalBytes,
    byLayer: Array.from(map.values()).sort((a, b) => b.totalBytes - a.totalBytes),
  };
}

export async function clearOfflineTiles(layerId?: string): Promise<void> {
  if (layerId) {
    await db.offlineTiles.where('layerId').equals(layerId).delete();
  } else {
    await db.offlineTiles.clear();
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
