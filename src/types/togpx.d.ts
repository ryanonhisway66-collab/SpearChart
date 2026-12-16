declare module 'togpx' {
  import type { GeoJSON } from 'geojson';

  interface ToGpxOptions {
    creator?: string;
    metadata?: Record<string, unknown>;
    featureTitle?: (properties: Record<string, unknown>) => string;
    featureDescription?: (properties: Record<string, unknown>) => string;
    featureLink?: (properties: Record<string, unknown>) => string;
    featureCoordTimes?: (feature: unknown) => string | string[];
  }

  export default function togpx(geojson: GeoJSON, options?: ToGpxOptions): string;
}
