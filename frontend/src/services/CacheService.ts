import type { WindReportsResponse } from '../types/api';
import { getDatabase } from './Database';

export async function cacheFires(region: string, geojson: GeoJSON.FeatureCollection): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    'INSERT OR REPLACE INTO fires_cache (region, geojson, downloaded_at) VALUES (?, ?, ?)',
    [region, JSON.stringify(geojson), Math.floor(Date.now() / 1000)],
  );
}

export async function getCachedFires(
  region: string,
): Promise<{ data: GeoJSON.FeatureCollection; downloadedAt: number } | null> {
  const db = await getDatabase();
  const result = await db.execute(
    'SELECT geojson, downloaded_at FROM fires_cache WHERE region = ?',
    [region],
  );
  const row = result.rows?.[0];
  if (!row) return null;
  return {
    data: JSON.parse(String(row.geojson)) as GeoJSON.FeatureCollection,
    downloadedAt: Number(row.downloaded_at),
  };
}

export async function cacheWind(key: string, response: WindReportsResponse): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    'INSERT OR REPLACE INTO wind_cache (bbox_key, response, updated_at) VALUES (?, ?, ?)',
    [key, JSON.stringify(response), Math.floor(Date.now() / 1000)],
  );
  await db.execute(
    'DELETE FROM wind_cache WHERE bbox_key NOT IN (SELECT bbox_key FROM wind_cache ORDER BY updated_at DESC LIMIT 30)',
  );
}

export async function getCachedWind(
  key: string,
): Promise<{ data: WindReportsResponse; updatedAt: number } | null> {
  const db = await getDatabase();
  const result = await db.execute(
    'SELECT response, updated_at FROM wind_cache WHERE bbox_key = ?',
    [key],
  );
  const row = result.rows?.[0];
  if (!row) return null;
  return {
    data: JSON.parse(String(row.response)) as WindReportsResponse,
    updatedAt: Number(row.updated_at),
  };
}
