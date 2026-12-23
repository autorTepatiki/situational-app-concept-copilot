export const ARGENTINA = {
  code: 'ARG',
  bbox: [-73.6, -55.1, -53.6, -21.8] as const,
  center: [-63.6167, -38.4161] as const,
  timezone: 'America/Argentina/Buenos_Aires',
  language: 'es',
  temperatureUnit: 'celsius',
  windSpeedUnit: 'kmh',
  distanceUnit: 'km',
  firmsSources: ['VIIRS_NOAA21_NRT', 'VIIRS_NOAA20_NRT'] as const,
};

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const INCIDENT_RADIUS_KM = 50;
export const OFFLINE_TILE_LIMIT = 3000;
export const OFFLINE_SIZE_LIMIT_BYTES = 50 * 1024 * 1024;
export const WIND_QUERY_MAX_DEGREES = 1.5;
