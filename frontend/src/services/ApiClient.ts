import { config } from '../config/env';
import type { ApiError } from '../types/api';
import { getStoredToken, logout } from './AuthService';

export type ServiceName = 'auth' | 'users' | 'wind' | 'weather';

const urls = {
  auth: config.authUrl,
  users: config.usersUrl,
  wind: config.windUrl,
  weather: config.weatherUrl,
};

export async function apiRequest<T>(
  service: ServiceName,
  path: string,
  options: RequestInit = {},
  auth = true,
): Promise<T> {
  const token = auth ? await getStoredToken() : null;
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token.token}`);
  let response: Response;
  try {
    response = await fetch(`${urls[service].replace(/\/+$/, '')}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw Object.assign(new Error('No se pudo conectar. El reporte quedará pendiente.'), {
      status: 0,
      code: 'network_error',
    }) as ApiError;
  }
  if (response.status === 401 && auth) await logout();
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      retry_after?: number;
    };
    throw Object.assign(new Error(payload.message || `Error HTTP ${response.status}`), {
      status: response.status,
      code: payload.error || 'request_failed',
      retryAfter:
        Number(response.headers.get('Retry-After')) ||
        (payload.retry_after ? Number(payload.retry_after) : undefined),
    }) as ApiError;
  }
  return (await response.json()) as T;
}
