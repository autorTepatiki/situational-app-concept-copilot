import {
  AUTH_FUNCTION_URL,
  FIRMS_CLOUDFRONT_URL,
  MAP_STYLE_URL as MAP_STYLE_ENV_URL,
  USERS_FUNCTION_URL,
  WEATHER_FUNCTION_URL,
  WIND_FUNCTION_URL,
} from '@env';
import { MAP_STYLE_URL } from './region';

const local = __DEV__ ? 'http://localhost:8000' : '';

export const config = {
  authUrl: AUTH_FUNCTION_URL || local,
  usersUrl: USERS_FUNCTION_URL || local,
  windUrl: WIND_FUNCTION_URL || local,
  weatherUrl: WEATHER_FUNCTION_URL || local,
  firmsUrl: FIRMS_CLOUDFRONT_URL || '',
  mapStyleUrl: MAP_STYLE_ENV_URL || MAP_STYLE_URL,
};

export function assertSecureConfig(): void {
  if (__DEV__) return;
  const entries = Object.entries(config);
  const invalid = entries.filter(([, value]) => !value || !value.startsWith('https://') || value.includes('replace-with'));
  if (invalid.length) {
    throw new Error(`Configuración segura inválida: ${invalid.map(([key]) => key).join(', ')}`);
  }
}
