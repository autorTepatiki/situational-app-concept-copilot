import type { IncidentRegion } from '../types/api';

const EARTH_RADIUS_KM = 6371.0088;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function incidentBounds(region: IncidentRegion): [number, number, number, number] {
  const latOffset = region.radiusKm / 111.195;
  const cosLatitude = Math.cos((region.centerLat * Math.PI) / 180);
  const lonOffset = cosLatitude <= 1e-12 ? 180 : region.radiusKm / (111.195 * cosLatitude);
  return [
    Math.max(-180, region.centerLon - lonOffset),
    Math.max(-90, region.centerLat - latOffset),
    Math.min(180, region.centerLon + lonOffset),
    Math.min(90, region.centerLat + latOffset),
  ];
}

export function withinIncidentRegion(
  latitude: number,
  longitude: number,
  region: IncidentRegion,
): boolean {
  return haversineKm(latitude, longitude, region.centerLat, region.centerLon) <= region.radiusKm;
}

export function filterToIncidentRegion<T extends { latitude: number; longitude: number }>(
  points: T[],
  region: IncidentRegion,
): T[] {
  return points.filter(point => withinIncidentRegion(point.latitude, point.longitude, region));
}

export function makeIncidentRegion(
  centerLat: number,
  centerLon: number,
  userId: string,
  source: IncidentRegion['source'],
): IncidentRegion {
  return {
    centerLat,
    centerLon,
    radiusKm: 50,
    establishedAt: Math.floor(Date.now() / 1000),
    establishedBy: userId,
    source,
  };
}
