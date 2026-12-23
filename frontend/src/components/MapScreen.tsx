import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Camera, GeoJSONSource, Layer, Map, UserLocation as MapUserLocation } from '@maplibre/maplibre-react-native';
import type { AuthToken, IncidentRegion, WindReportsResponse } from '../types/api';
import { config } from '../config/env';
import { ARGENTINA, MAP_STYLE_URL } from '../config/region';
import { filterToIncidentRegion, haversineKm } from '../utils/geo';
import { compassLabel } from '../utils/windDirection';
import { loadFires } from '../services/FIRMSService';
import { getWindReports } from '../services/WindReportService';
import { getCurrentLocation, hasLocationPermission, requestLocationPermission, stopWatchingLocation, watchLocation, type UserLocation } from '../services/LocationService';
import { getValue, putValue } from '../services/Database';
import { setIncidentRegion, saveLastLocation } from '../services/IncidentRegionService';
import { downloadOfflineArea } from '../services/OfflineMapService';
import { startBackgroundLocation } from '../services/BackgroundLocationService';

type Props = {
  token: AuthToken;
  region: IncidentRegion | null;
  storageWarning: string;
  mapCenter: [number, number];
  onRegionChange: (region: IncidentRegion | null, center: [number, number]) => void;
  onOpenWind: () => void;
  onOpenQueue: () => void;
  onOpenSettings: () => void;
  onOpenOffline: () => void;
  onLocationChange: (location: UserLocation | null) => void;
};

type LayerVisibility = { fires: boolean; userWind: boolean; apiWind: boolean; gps: boolean; boundary: boolean };
const DEFAULT_LAYERS: LayerVisibility = { fires: true, userWind: true, apiWind: true, gps: true, boundary: true };

function circleFeature(region: IncidentRegion): GeoJSON.Feature<GeoJSON.Polygon> {
  const points: number[][] = [];
  for (let index = 0; index <= 64; index += 1) {
    const angle = (index / 64) * 2 * Math.PI;
    const lat = region.centerLat + (region.radiusKm / 111.195) * Math.sin(angle);
    const lon =
      region.centerLon +
      (region.radiusKm / (111.195 * Math.max(Math.abs(Math.cos((region.centerLat * Math.PI) / 180)), 0.01))) *
        Math.cos(angle);
    points.push([lon, lat]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } };
}

function featureCollection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features };
}

export function MapScreen(props: Props): React.JSX.Element {
  const { token, region, onLocationChange, onRegionChange } = props;
  const mapRef = useRef<React.ElementRef<typeof Map>>(null);
  const cameraRef = useRef<React.ElementRef<typeof Camera>>(null);
  const viewportTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fires, setFires] = useState<GeoJSON.Feature[]>([]);
  const [wind, setWind] = useState<WindReportsResponse>({ userReports: [], apiData: [], count: 0, apiDataCount: 0, timeRange: { from: 0, to: 0, hoursRequested: 6 } });
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [staleFires, setStaleFires] = useState<number | null>(null);
  const [staleWind, setStaleWind] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [windViewport, setWindViewport] = useState<[number, number, number, number] | undefined>();
  const [busy, setBusy] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<number | null>(null);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [localWarning, setLocalWarning] = useState('');
  const regionPromptOpen = useRef(false);
  const watchId = useRef<number | null>(null);

  const updateLocation = useCallback((next: UserLocation) => {
    setLocation(next);
    onLocationChange(next);
    void saveLastLocation(token.userId, next).catch(error => {
      setGpsError(error instanceof Error ? error.message : 'No se pudo guardar la última ubicación.');
    });
  }, [onLocationChange, token.userId]);

  const startWatching = useCallback(() => {
    if (watchId.current !== null) return;
    watchId.current = watchLocation(updateLocation, setGpsError);
  }, [updateLocation]);

  useEffect(() => {
    void (async () => {
      const saved = await getValue(`map-layers:${token.userId}`);
      if (saved) setLayers({ ...DEFAULT_LAYERS, ...(JSON.parse(saved) as Partial<LayerVisibility>) });
      setPrivacyAccepted((await getValue('tile-privacy-accepted')) === 'yes');
    })().catch(error => {
      Alert.alert('Almacenamiento local', error instanceof Error ? error.message : 'No se pudo leer la base de datos local.');
    });
  }, [token.userId]);

  useEffect(() => {
    if (!privacyAccepted) {
      Alert.alert(
        'Privacidad del mapa',
        'El proveedor de teselas OpenFreeMap recibe las solicitudes necesarias para mostrar el área del mapa. La ubicación exacta no se envía a FireAware salvo en un reporte de viento.',
        [
          { text: 'No aceptar', style: 'cancel' },
          {
            text: 'Entendido',
            onPress: () => {
              setPrivacyAccepted(true);
              void putValue('tile-privacy-accepted', 'yes').catch(error => {
                setLocalWarning(error instanceof Error ? error.message : 'No se pudo guardar la preferencia de privacidad.');
              });
            },
          },
        ],
        { cancelable: false },
      );
    }
  }, [privacyAccepted]);

  const refreshFires = useCallback(async () => {
    try {
      const result = await loadFires();
      const currentRegion = region;
      const regionFeatures = currentRegion
        ? result.data.features.filter(feature => {
            const coords = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
            return coords ? filterToIncidentRegion([{ latitude: coords[1], longitude: coords[0] }], currentRegion).length > 0 : false;
          })
        : result.data.features;
      setFires(regionFeatures);
      setStaleFires(result.stale ? result.downloadedAt : null);
    } catch {
      setStaleFires(0);
    }
  }, [region]);

  const refreshWind = useCallback(async () => {
    if (!region) {
      setWind({ userReports: [], apiData: [], count: 0, apiDataCount: 0, timeRange: { from: 0, to: 0, hoursRequested: 6 } });
      return;
    }
    try {
      const result = await getWindReports(region, windViewport);
      setWind(result.reports);
      setStaleWind(result.stale ? result.cachedAt : null);
    } catch {
      setStaleWind(0);
    }
  }, [region, windViewport]);

  const onViewportChange = useCallback(async () => {
    const bounds = await mapRef.current?.getBounds();
    if (bounds) setWindViewport(bounds);
  }, []);

  useEffect(() => () => {
    if (viewportTimer.current) clearTimeout(viewportTimer.current);
  }, []);
  useEffect(() => {
    void refreshFires();
    void refreshWind();
    const timer = setInterval(() => {
      if (mapReady) {
        void refreshFires();
        void refreshWind();
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [mapReady, refreshFires, refreshWind]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setOnline(state.isConnected === true && state.isInternetReachable !== false);
    });
    void NetInfo.fetch().then(state => setOnline(state.isConnected === true && state.isInternetReachable !== false));
    return unsubscribe;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const granted = await hasLocationPermission();
      if (!granted || cancelled) {
        if (!granted) setGpsError('Permiso de ubicación desactivado. Toca “Usar mi ubicación” para solicitarlo o actívalo en Ajustes.');
        return;
      }
      try {
        const first = await getCurrentLocation(10000);
        if (cancelled) return;
        setGpsError('');
        updateLocation(first);
        startWatching();
      } catch (error) {
        setGpsError(error instanceof Error ? error.message : 'No se pudo obtener ubicación GPS.');
      }
    })();
    return () => {
      cancelled = true;
      if (watchId.current !== null) {
        stopWatchingLocation(watchId.current);
        watchId.current = null;
      }
    };
  }, [token.userId, updateLocation, startWatching]);

  useEffect(() => {
    if (!location || !region) return;
    if (haversineKm(location.latitude, location.longitude, region.centerLat, region.centerLon) <= 55) {
      regionPromptOpen.current = false;
      return;
    }
    if (regionPromptOpen.current) return;
    regionPromptOpen.current = true;
    Alert.alert('Fuera de la región', 'Estás a más de 5 km del límite de tu región de incidente.', [
      { text: 'Mantener región', style: 'cancel', onPress: () => { regionPromptOpen.current = false; } },
      {
        text: 'Mover centro',
        onPress: async () => {
          const next = await setIncidentRegion(location.latitude, location.longitude, token.userId, 'gps-prompt');
          onRegionChange(next, [next.centerLon, next.centerLat]);
          regionPromptOpen.current = false;
        },
      },
    ]);
  }, [location, region, token.userId, onRegionChange]);

  useEffect(() => {
    if (!region) return;
    void (async () => {
      if ((await getValue('background-location-enabled')) !== 'yes') return;
      await startBackgroundLocation(region);
    })().catch(error => {
      Alert.alert('Seguimiento en segundo plano', error instanceof Error ? error.message : 'No se pudo actualizar la región.');
    });
  }, [region, token.userId]);

  useEffect(() => {
    if (!region) return;
    cameraRef.current?.flyTo({ center: [region.centerLon, region.centerLat], zoom: 8, duration: 600 });
  }, [region]);

  const fireData = useMemo(() => featureCollection(fires), [fires]);
  const userWindData = useMemo(
    () =>
      featureCollection(
        wind.userReports.map(item => ({
          type: 'Feature',
          properties: { ...item, rotation: (item.direction + 180) % 360, label: `${compassLabel(item.direction)} ${item.direction}°` },
          geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
        }) as GeoJSON.Feature),
      ),
    [wind.userReports],
  );
  const apiWindData = useMemo(
    () =>
      featureCollection(
        wind.apiData.map(item => ({
          type: 'Feature',
          properties: { ...item, rotation: (item.direction + 180) % 360, label: item.source },
          geometry: { type: 'Point', coordinates: [item.longitude, item.latitude] },
        }) as GeoJSON.Feature),
      ),
    [wind.apiData],
  );
  const boundaryData = useMemo(
    () => featureCollection(region ? [circleFeature(region)] : []),
    [region],
  );

  const toggleLayer = async (name: keyof LayerVisibility) => {
    const next = { ...layers, [name]: !layers[name] };
    setLayers(next);
    try {
      await putValue(`map-layers:${token.userId}`, JSON.stringify(next));
    } catch (error) {
      setLayers(layers);
      setLocalWarning(error instanceof Error ? error.message : 'No se pudo guardar la preferencia de capas.');
      Alert.alert('Almacenamiento local', 'No se pudo guardar el cambio de capa.');
    }
  };

  const centerOnUser = async () => {
    try {
      if (!location) {
        const granted = await requestLocationPermission();
        if (!granted) {
          Alert.alert('Ubicación desactivada', 'Activa el permiso de ubicación en los ajustes de Android para centrar el mapa.');
          return;
        }
        const next = await getCurrentLocation(10000);
        updateLocation(next);
        startWatching();
        cameraRef.current?.flyTo({ center: [next.longitude, next.latitude], zoom: 11, duration: 600 });
        return;
      }
      cameraRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 11, duration: 600 });
    } catch (error) {
      Alert.alert('Ubicación no disponible', error instanceof Error ? error.message : 'No se pudo obtener ubicación.');
    }
  };

  const chooseRegionAt = (coordinates?: number[]) => {
    if (!coordinates || coordinates.length < 2) return;
    const [longitude, latitude] = coordinates;
    Alert.alert('Elegir región', `¿Fijar el centro en ${latitude.toFixed(4)}, ${longitude.toFixed(4)}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Confirmar',
        onPress: async () => {
          try {
            const next = await setIncidentRegion(latitude, longitude, token.userId, 'manual');
            onRegionChange(next, [longitude, latitude]);
          } catch (error) {
            setLocalWarning(error instanceof Error ? error.message : 'No se pudo guardar la región de incidente.');
            Alert.alert('Región no guardada', 'La base de datos local no pudo guardar la región.');
          }
        },
      },
    ]);
  };

  const showFeature = (feature?: GeoJSON.Feature) => {
    if (!feature) return;
    const properties = feature.properties ?? {};
    const detected = String(properties.acq_utc ?? 'hora desconocida');
    const confidence = String(properties.confidence ?? 'sin dato');
    const brightness = properties.brightness_k == null ? 'sin dato' : `${properties.brightness_k} K`;
    if (properties.acq_utc != null || properties.brightness_k != null) {
      Alert.alert('Foco de calor', `Detección: ${detected}\nConfianza: ${confidence}\nBrillo: ${brightness}`);
    } else {
      Alert.alert(
        'Viento',
        `${properties.reporter ? `Reportante: ${properties.reporter}\n` : `Fuente: ${properties.source ?? 'sin dato'}\n`}Hora: ${new Date(Number(properties.timestamp) * 1000).toLocaleString('es-AR', { timeZone: ARGENTINA.timezone })}\nVelocidad: ${properties.speed} km/h\nDirección: del ${compassLabel(Number(properties.direction))}, ${properties.direction}°`,
      );
    }
  };

  const downloadArea = async () => {
    setBusy(true);
    try {
      const bounds = await mapRef.current?.getBounds();
      if (!bounds) throw new Error('El mapa todavía no tiene límites visibles.');
      setOfflineProgress(0);
      await downloadOfflineArea(
        bounds,
        config.mapStyleUrl || MAP_STYLE_URL,
        `Zona ${new Date().toLocaleDateString('es-AR')}`,
        setOfflineProgress,
      );
      Alert.alert('Descarga lista', 'La zona quedó guardada para uso sin conexión.');
    } catch (error) {
      Alert.alert('No se pudo descargar', error instanceof Error ? error.message : 'Error de descarga');
    } finally {
      setBusy(false);
      setOfflineProgress(null);
    }
  };

  const mapStyle = config.mapStyleUrl || MAP_STYLE_URL;

  return (
    <View style={styles.root}>
      <Map
        ref={mapRef}
        mapStyle={mapStyle}
        style={StyleSheet.absoluteFill}
        onDidFinishLoadingMap={() => setMapReady(true)}
        onRegionDidChange={() => {
          if (viewportTimer.current) clearTimeout(viewportTimer.current);
          viewportTimer.current = setTimeout(() => {
            void onViewportChange();
          }, 800);
        }}
        onLongPress={event => {
          const point = event.nativeEvent.lngLat;
          const coordinates = [point[0], point[1]];
          chooseRegionAt(coordinates);
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{ center: props.mapCenter ?? ARGENTINA.center, zoom: region ? 8 : 4 }}
        />
        {layers.fires && (
          <GeoJSONSource id="fire-source" data={fireData} cluster={fires.length > 1000} clusterRadius={50} onPress={event => showFeature(event.nativeEvent.features[0])}>
            <Layer
              id="fire-points"
              type="circle"
              filter={['!', ['has', 'point_count']]}
              paint={{ 'circle-color': '#da3f28', 'circle-radius': 7, 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' }}
            />
            <Layer
              id="fire-clusters"
              type="circle"
              filter={['has', 'point_count']}
              paint={{ 'circle-color': '#ef7d32', 'circle-radius': ['step', ['get', 'point_count'], 14, 50, 20, 200, 28] }}
            />
            <Layer
              id="fire-cluster-count"
              type="symbol"
              filter={['has', 'point_count']}
              layout={{ 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12 }}
              paint={{ 'text-color': '#fff' }}
            />
          </GeoJSONSource>
        )}
        {layers.userWind && (
          <GeoJSONSource id="wind-user-source" data={userWindData} onPress={event => showFeature(event.nativeEvent.features[0])}>
            <Layer id="wind-user" type="symbol" layout={{ 'text-field': '↑', 'text-size': 25, 'text-rotate': ['get', 'rotation'], 'text-allow-overlap': true }} paint={{ 'text-color': '#137c52' }} />
          </GeoJSONSource>
        )}
        {layers.apiWind && (
          <GeoJSONSource id="wind-api-source" data={apiWindData} onPress={event => showFeature(event.nativeEvent.features[0])}>
            <Layer id="wind-api" type="symbol" layout={{ 'text-field': '➤', 'text-size': 23, 'text-rotate': ['get', 'rotation'], 'text-allow-overlap': true }} paint={{ 'text-color': '#2878b8' }} />
          </GeoJSONSource>
        )}
        {layers.boundary && region && (
          <GeoJSONSource id="incident-boundary-source" data={boundaryData}>
            <Layer id="incident-boundary" type="line" paint={{ 'line-color': '#f0a31b', 'line-width': 2, 'line-dasharray': [2, 1] }} />
          </GeoJSONSource>
        )}
        {layers.gps ? <MapUserLocation accuracy heading /> : null}
      </Map>
      <View style={styles.top}>
        <View style={styles.status}>
          <Text style={styles.brand}>FIREAWARE</Text>
          <Text style={styles.statusText}>{online ? '● Conectado' : '● Sin conexión'}</Text>
        </View>
        {props.storageWarning ? <Text style={styles.stale}>Advertencia local: {props.storageWarning}</Text> : null}
        {!region ? (
          <View style={styles.warning}>
            <Text style={styles.warningText}>Sin región de incidente · se muestran focos del país</Text>
            <Pressable onPress={centerOnUser}><Text style={styles.link}>Usar mi ubicación</Text></Pressable>
            <Text style={styles.mini}>Mantén pulsado el mapa para elegir el centro.</Text>
          </View>
        ) : null}
        {staleFires !== null ? <Text style={styles.stale}>Focos guardados · {staleFires ? new Date(staleFires * 1000).toLocaleString('es-AR') : 'sin datos recientes'}</Text> : null}
        {staleWind !== null ? <Text style={styles.stale}>Viento guardado · {staleWind ? new Date(staleWind * 1000).toLocaleString('es-AR') : 'sin datos recientes'}</Text> : null}
        {gpsError ? <Text style={styles.stale}>{gpsError}</Text> : null}
        {localWarning ? <Text style={styles.stale}>Almacenamiento: {localWarning}</Text> : null}
      </View>
      <View style={styles.layers}>
        {([
          ['fires', 'Focos'],
          ['userWind', 'Brigada'],
          ['apiWind', 'Clima'],
          ['gps', 'Mi ubicación'],
          ['boundary', 'Región'],
        ] as const).map(([key, title]) => (
          <Pressable key={key} onPress={() => void toggleLayer(key)} style={[styles.chip, layers[key] && styles.chipSelected]}>
            <Text style={[styles.chipText, layers[key] && styles.chipTextSelected]}>{title}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.fabColumn}>
        <Pressable onPress={() => void centerOnUser()} style={styles.fab}><Text style={styles.fabText}>◎</Text></Pressable>
        <Pressable disabled={busy} onPress={() => void downloadArea()} style={styles.fab}><Text style={styles.fabText}>{busy ? `${Math.round(offlineProgress ?? 0)}%` : '↓'}</Text></Pressable>
        <Pressable onPress={props.onOpenOffline} style={styles.fab}><Text style={styles.fabText}>▣</Text></Pressable>
      </View>
      <View style={styles.nav}>
        <Pressable onPress={props.onOpenWind}><Text style={styles.navItem}>＋ Viento</Text></Pressable>
        <Pressable onPress={props.onOpenQueue}><Text style={styles.navItem}>Cola</Text></Pressable>
        <Pressable onPress={props.onOpenSettings}><Text style={styles.navItem}>Ajustes</Text></Pressable>
      </View>
      {location ? <Text style={styles.accuracy}>GPS ±{Math.round(location.accuracy)} m</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#e8ede8' },
  top: { position: 'absolute', top: 8, left: 10, right: 10 },
  status: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: 'white', borderRadius: 14, padding: 12, elevation: 3 },
  brand: { color: '#1b402d', fontWeight: '800', letterSpacing: 1 },
  statusText: { color: '#2c6548', fontWeight: '600' },
  warning: { backgroundColor: '#fff2d6', padding: 10, borderRadius: 10, marginTop: 8 },
  warningText: { color: '#704400', fontWeight: '700' },
  link: { color: '#155eaa', fontWeight: '700', marginTop: 4 },
  mini: { color: '#6f5a36', fontSize: 11 },
  stale: { backgroundColor: '#fff', color: '#695a39', padding: 7, borderRadius: 8, marginTop: 4, fontSize: 11 },
  layers: { position: 'absolute', top: 70, left: 10, right: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: { backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 18, paddingVertical: 7, paddingHorizontal: 10, elevation: 2 },
  chipSelected: { backgroundColor: '#176a47' },
  chipText: { fontSize: 11, color: '#324139', fontWeight: '600' },
  chipTextSelected: { color: 'white' },
  fabColumn: { position: 'absolute', right: 12, bottom: 94, gap: 8 },
  fab: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', backgroundColor: 'white', elevation: 4 },
  fabText: { color: '#176a47', fontWeight: '800', fontSize: 22 },
  nav: { position: 'absolute', left: 12, right: 12, bottom: 10, borderRadius: 16, backgroundColor: 'white', padding: 14, flexDirection: 'row', justifyContent: 'space-around', elevation: 4 },
  navItem: { color: '#1b402d', fontWeight: '700' },
  accuracy: { position: 'absolute', left: 12, bottom: 72, backgroundColor: 'white', color: '#2a4535', padding: 7, borderRadius: 8, fontSize: 11 },
});
