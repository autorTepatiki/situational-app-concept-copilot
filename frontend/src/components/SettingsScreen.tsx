import React, { useEffect, useState } from 'react';
import { Alert, PermissionsAndroid, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { AuthToken, IncidentRegion } from '../types/api';
import type { UserLocation } from '../services/LocationService';
import { getCurrentLocation, requestLocationPermission } from '../services/LocationService';
import { setIncidentRegion } from '../services/IncidentRegionService';
import { listOfflineAreas, deleteOfflineArea } from '../services/OfflineMapService';
import { getValue, putValue } from '../services/Database';
import { startBackgroundLocation, stopBackgroundLocation } from '../services/BackgroundLocationService';

type Props = {
  token: AuthToken;
  region: IncidentRegion | null;
  location: UserLocation | null;
  onBack: () => void;
  onLogout: () => void;
  onRegionChange: (region: IncidentRegion, center: [number, number]) => void;
};

export function SettingsScreen({ token, region, location, onBack, onLogout, onRegionChange }: Props): React.JSX.Element {
  const [offlineCount, setOfflineCount] = useState(0);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  useEffect(() => {
    void listOfflineAreas()
      .then(areas => setOfflineCount(areas.length))
      .catch(error => Alert.alert('Zonas sin conexión', error instanceof Error ? error.message : 'No se pudieron leer las zonas.'));
    void getValue('background-location-enabled')
      .then(value => setBackgroundEnabled(value === 'yes'))
      .catch(error => Alert.alert('Seguimiento en segundo plano', error instanceof Error ? error.message : 'No se pudo leer el ajuste.'));
  }, []);

  const toggleBackgroundLocation = async (enabled: boolean) => {
    try {
      if (!enabled) {
        await stopBackgroundLocation();
        await putValue('background-location-enabled', 'no');
        setBackgroundEnabled(false);
        return;
      }
      if (!region) throw new Error('Define una región de incidente antes de activar el seguimiento.');
      const granted = await requestLocationPermission();
      if (!granted) throw new Error('Se necesita permiso de ubicación para iniciar el servicio.');
      if (Number(Platform.Version) >= 33) {
        const notification = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (notification !== PermissionsAndroid.RESULTS.GRANTED) {
          throw new Error('Se necesita permiso de notificaciones para mostrar el servicio en primer plano.');
        }
      }
      await startBackgroundLocation(region);
      await putValue('background-location-enabled', 'yes');
      setBackgroundEnabled(true);
    } catch (error) {
      Alert.alert('No se pudo cambiar el seguimiento', error instanceof Error ? error.message : 'Error del servicio de ubicación');
    }
  };

  const moveRegion = async () => {
    try {
      const granted = await requestLocationPermission();
      if (!granted) throw new Error('Permiso de ubicación denegado.');
      const current = location ?? await getCurrentLocation();
      const next = await setIncidentRegion(current.latitude, current.longitude, token.userId, 'manual');
      onRegionChange(next, [next.centerLon, next.centerLat]);
    } catch (error) {
      Alert.alert('No se pudo actualizar la región', error instanceof Error ? error.message : 'Error al obtener ubicación');
    }
  };

  const clearOffline = () => {
    Alert.alert('Eliminar zonas sin conexión', 'Se borrarán todas las zonas de mapa descargadas.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          try {
            const packs = await listOfflineAreas();
            for (const pack of packs) await deleteOfflineArea(pack.id);
            setOfflineCount(0);
          } catch (error) {
            Alert.alert('No se pudieron eliminar las zonas', error instanceof Error ? error.message : 'Error del almacenamiento offline.');
          }
        },
      },
    ]);
  };

  const signOut = () => {
    Alert.alert('Cerrar sesión', 'Los reportes pendientes permanecerán en este dispositivo y pertenecerán a esta cuenta.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', onPress: onLogout },
    ]);
  };

  return (
    <View style={styles.page}>
      <Pressable onPress={onBack}><Text style={styles.back}>‹  Volver al mapa</Text></Pressable>
      <Text style={styles.title}>Ajustes</Text>
      <Text style={styles.subtitle}>Sesión: {token.userId}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Región de incidente</Text>
        {region ? (
          <Text style={styles.body}>Centro {region.centerLat.toFixed(4)}, {region.centerLon.toFixed(4)} · radio 50 km</Text>
        ) : <Text style={styles.body}>No hay región definida.</Text>}
        <Pressable onPress={() => void moveRegion()} style={styles.button}><Text style={styles.buttonText}>Centrar en mi ubicación</Text></Pressable>
        <Text style={styles.note}>Para fijar un punto manualmente, mantén pulsado el mapa y confirma el centro.</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Zonas sin conexión</Text>
        <Text style={styles.body}>{offlineCount} zona(s) guardadas en el dispositivo.</Text>
        {offlineCount ? <Pressable onPress={clearOffline}><Text style={styles.danger}>Eliminar todas las zonas</Text></Pressable> : null}
      </View>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.label}>Ubicación en segundo plano</Text>
            <Text style={styles.note}>Opcional. Servicio visible con notificación; solo comprueba localmente si sales de la región y no envía coordenadas.</Text>
          </View>
          <Switch
            accessibilityLabel="Ubicación en segundo plano"
            onValueChange={value => void toggleBackgroundLocation(value)}
            value={backgroundEnabled}
          />
        </View>
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Privacidad de teselas</Text>
        <Text style={styles.note}>OpenFreeMap procesa solicitudes del área visible del mapa. FireAware solo envía coordenadas exactas al backend cuando se crea un reporte de viento.</Text>
      </View>
      <Pressable onPress={signOut} style={styles.logout}><Text style={styles.logoutText}>Cerrar sesión</Text></Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 20, paddingTop: 32, backgroundColor: '#f4f6f2' },
  back: { color: '#176a47', fontSize: 16, fontWeight: '700' },
  title: { color: '#14291f', fontSize: 28, fontWeight: '800', marginTop: 20 },
  subtitle: { color: '#647168', marginTop: 5, marginBottom: 20 },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 15, marginBottom: 12 },
  label: { color: '#35483d', fontWeight: '800', fontSize: 16 },
  body: { color: '#536159', marginTop: 7, lineHeight: 19 },
  note: { color: '#68756d', marginTop: 9, lineHeight: 18, fontSize: 12 },
  button: { backgroundColor: '#eaf2ed', padding: 11, borderRadius: 9, alignItems: 'center', marginTop: 12 },
  buttonText: { color: '#176a47', fontWeight: '700' },
  danger: { color: '#a62525', fontWeight: '700', marginTop: 12 },
  logout: { borderWidth: 1, borderColor: '#a62525', borderRadius: 10, padding: 13, alignItems: 'center', marginTop: 8 },
  logoutText: { color: '#a62525', fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchCopy: { flex: 1 },
});
