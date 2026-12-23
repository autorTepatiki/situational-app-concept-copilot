import { ARGENTINA, INCIDENT_RADIUS_KM } from '../config/region';
import type { IncidentRegion } from '../types/api';
import { getCurrentLocation, requestLocationPermission, type UserLocation } from './LocationService';
import { getValue, putValue } from './Database';
import { makeIncidentRegion } from '../utils/geo';

const regionKey = (userId: string) => `incident-region:${userId}`;
const lastLocationKey = (userId: string) => `last-location:${userId}`;

function isUserLocation(value: unknown): value is UserLocation {
  if (!value || typeof value !== 'object') return false;
  const location = value as Record<string, unknown>;
  return (
    typeof location.latitude === 'number' &&
    Number.isFinite(location.latitude) &&
    location.latitude >= -90 &&
    location.latitude <= 90 &&
    typeof location.longitude === 'number' &&
    Number.isFinite(location.longitude) &&
    location.longitude >= -180 &&
    location.longitude <= 180 &&
    typeof location.accuracy === 'number' &&
    Number.isFinite(location.accuracy) &&
    typeof location.timestamp === 'number' &&
    Number.isFinite(location.timestamp)
  );
}

function isIncidentRegion(value: unknown): value is IncidentRegion {
  if (!value || typeof value !== 'object') return false;
  const region = value as Record<string, unknown>;
  return (
    typeof region.centerLat === 'number' &&
    Number.isFinite(region.centerLat) &&
    region.centerLat >= -90 &&
    region.centerLat <= 90 &&
    typeof region.centerLon === 'number' &&
    Number.isFinite(region.centerLon) &&
    region.centerLon >= -180 &&
    region.centerLon <= 180 &&
    region.radiusKm === INCIDENT_RADIUS_KM &&
    typeof region.establishedAt === 'number' &&
    typeof region.establishedBy === 'string' &&
    (region.source === 'login' || region.source === 'gps-prompt' || region.source === 'manual')
  );
}

export async function initializeIncidentRegion(userId: string): Promise<{
  region: IncidentRegion | null;
  center: [number, number];
  source: 'current' | 'recent' | 'saved' | 'default';
}> {
  let latest: UserLocation | null = null;
  try {
    if (await requestLocationPermission()) latest = await getCurrentLocation(10000);
  } catch {
    latest = null;
  }
  if (latest) {
    await putValue(lastLocationKey(userId), JSON.stringify(latest));
    const region = makeIncidentRegion(latest.latitude, latest.longitude, userId, 'login');
    await putValue(regionKey(userId), JSON.stringify(region));
    return { region, center: [latest.longitude, latest.latitude], source: 'current' };
  }

  const last = await getValue(lastLocationKey(userId));
  if (last) {
    const parsed: unknown = JSON.parse(last);
    if (!isUserLocation(parsed)) throw new Error('La última ubicación guardada tiene datos inválidos.');
    const location = parsed;
    const age = Math.floor(Date.now() / 1000) - location.timestamp;
    if (age >= 0 && age < 1800) {
      const region = makeIncidentRegion(location.latitude, location.longitude, userId, 'login');
      await putValue(regionKey(userId), JSON.stringify(region));
      return { region, center: [location.longitude, location.latitude], source: 'recent' };
    }
  }
  const saved = await getValue(regionKey(userId));
  if (saved) {
    const parsed: unknown = JSON.parse(saved);
    if (!isIncidentRegion(parsed)) throw new Error('La región de incidente guardada tiene datos inválidos.');
    return { region: parsed, center: [parsed.centerLon, parsed.centerLat], source: 'saved' };
  }
  return { region: null, center: [...ARGENTINA.center], source: 'default' };
}

export async function setIncidentRegion(
  latitude: number,
  longitude: number,
  userId: string,
  source: IncidentRegion['source'],
): Promise<IncidentRegion> {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Las coordenadas de la región de incidente no son válidas.');
  }
  const region = makeIncidentRegion(latitude, longitude, userId, source);
  await putValue(regionKey(userId), JSON.stringify(region));
  return region;
}

export async function getSavedIncidentRegion(userId: string): Promise<IncidentRegion | null> {
  const saved = await getValue(regionKey(userId));
  return saved ? (JSON.parse(saved) as IncidentRegion) : null;
}

export async function saveLastLocation(userId: string, location: UserLocation): Promise<void> {
  await putValue(lastLocationKey(userId), JSON.stringify(location));
}
