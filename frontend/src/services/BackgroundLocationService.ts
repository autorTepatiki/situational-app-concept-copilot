import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { IncidentRegion } from '../types/api';

type NativeBackgroundLocation = {
  start(latitude: number, longitude: number, radiusKm: number): Promise<void>;
  stop(): Promise<void>;
};

const native = NativeModules.BackgroundLocation as NativeBackgroundLocation | undefined;

export async function startBackgroundLocation(region: IncidentRegion): Promise<void> {
  if (Platform.OS !== 'android' || !native) throw new Error('El seguimiento en segundo plano no está disponible.');
  const locationGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  if (!locationGranted) throw new Error('El permiso de ubicación fue revocado. Actívalo en Ajustes de Android.');
  await native.start(region.centerLat, region.centerLon, region.radiusKm);
}

export async function stopBackgroundLocation(): Promise<void> {
  if (Platform.OS !== 'android' || !native) return;
  await native.stop();
}
