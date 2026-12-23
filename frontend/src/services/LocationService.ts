import Geolocation from 'react-native-geolocation-service';
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';

export type UserLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
};

export async function hasLocationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
}

export async function requestLocationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
    title: 'Permiso de ubicación',
    message: 'FireAware usa tu ubicación para centrar el mapa y registrar reportes de viento.',
    buttonPositive: 'Permitir',
    buttonNegative: 'Ahora no',
  });
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    Alert.alert(
      'Permiso de ubicación desactivado',
      'FireAware no puede solicitar el permiso nuevamente. Puedes habilitarlo en los ajustes de la aplicación.',
      [
        { text: 'Ahora no', style: 'cancel' },
        { text: 'Abrir ajustes', onPress: () => void Linking.openSettings() },
      ],
    );
  }
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export function getCurrentLocation(timeout = 10000): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    Geolocation.getCurrentPosition(
      position =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: Math.floor(position.timestamp / 1000),
        }),
      reject,
      { enableHighAccuracy: true, timeout, maximumAge: 0, forceRequestLocation: true },
    );
  });
}

export function watchLocation(
  onLocation: (location: UserLocation) => void,
  onError: (message: string) => void,
): number {
  return Geolocation.watchPosition(
    position =>
      onLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: Math.floor(position.timestamp / 1000),
      }),
    error => onError(error.message),
    {
      enableHighAccuracy: true,
      interval: 5000,
      fastestInterval: 5000,
      distanceFilter: 10,
      showLocationDialog: true,
    },
  );
}

export function stopWatchingLocation(watchId: number): void {
  Geolocation.clearWatch(watchId);
}
