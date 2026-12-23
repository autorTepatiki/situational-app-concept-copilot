import { config } from '../config/env';
import { ARGENTINA } from '../config/region';
import { cacheFires, getCachedFires } from './CacheService';

export async function loadFires(): Promise<{
  data: GeoJSON.FeatureCollection;
  downloadedAt: number;
  stale: boolean;
}> {
  try {
    const response = await fetch(`${config.firmsUrl.replace(/\/+$/, '')}/fires/${ARGENTINA.code}/latest.geojson`);
    if (!response.ok) throw new Error(`FIRMS respondió ${response.status}`);
    const data = (await response.json()) as GeoJSON.FeatureCollection;
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
      throw new Error('La respuesta de focos no es GeoJSON FeatureCollection');
    }
    await cacheFires(ARGENTINA.code, data);
    return { data, downloadedAt: Math.floor(Date.now() / 1000), stale: false };
  } catch (error) {
    const cached = await getCachedFires(ARGENTINA.code);
    if (!cached) throw error;
    return { ...cached, stale: true };
  }
}
