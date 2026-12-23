import React, { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthToken, IncidentRegion } from './src/types/api';
import { LoginScreen } from './src/components/LoginScreen';
import { MapScreen } from './src/components/MapScreen';
import { WindReportScreen } from './src/components/WindReportScreen';
import { QueueScreen } from './src/components/QueueScreen';
import { SettingsScreen } from './src/components/SettingsScreen';
import { OfflineAreasScreen } from './src/components/OfflineAreasScreen';
import { initializeIncidentRegion } from './src/services/IncidentRegionService';
import { startSyncMonitoring } from './src/services/OfflineSyncService';
import { getStoredToken, logout } from './src/services/AuthService';
import { assertSecureConfig } from './src/config/env';
import type { UserLocation } from './src/services/LocationService';
import { stopBackgroundLocation } from './src/services/BackgroundLocationService';
import { ARGENTINA } from './src/config/region';

type Screen = 'map' | 'wind' | 'queue' | 'settings' | 'offline';

function AppContent(): React.JSX.Element {
  const [token, setToken] = useState<AuthToken | null>(null);
  const [region, setRegion] = useState<IncidentRegion | null>(null);
  const [mapCenter, setMapCenter] = useState<[number, number]>([-63.6167, -38.4161]);
  const [screen, setScreen] = useState<Screen>('map');
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [storageWarning, setStorageWarning] = useState('');

  const initializeSession = useCallback(async (current: AuthToken) => {
    let initialized: Awaited<ReturnType<typeof initializeIncidentRegion>>;
    try {
      initialized = await initializeIncidentRegion(current.userId);
      setStorageWarning('');
    } catch (error) {
      initialized = { region: null, center: [...ARGENTINA.center], source: 'default' };
      setStorageWarning(error instanceof Error ? error.message : 'No se pudo cargar la región local.');
    }
    setToken(current);
    setScreen('map');
    setRegion(initialized.region);
    setMapCenter(initialized.center);
  }, []);
  const handleRegionChange = useCallback((next: IncidentRegion | null, center: [number, number]) => {
    setRegion(next);
    setMapCenter(center);
  }, []);

  useEffect(() => {
    let active = true;
    try {
      assertSecureConfig();
    } catch (error) {
      Alert.alert('Configuración incompleta', error instanceof Error ? error.message : 'Revisa la configuración.');
      setLoading(false);
      return;
    }
    void getStoredToken()
      .then(async stored => {
        if (active && stored) await initializeSession(stored);
      })
      .catch(error => {
        Alert.alert('Error de sesión', error instanceof Error ? error.message : 'No se pudo restaurar la sesión.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const stopMonitoring = startSyncMonitoring();
    return () => {
      active = false;
      stopMonitoring();
    };
  }, [initializeSession]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'map') return false;
      setScreen('map');
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  const signOut = async () => {
    try {
      await stopBackgroundLocation();
      await logout();
      setToken(null);
      setRegion(null);
      setLocation(null);
      setScreen('map');
    } catch (error) {
      Alert.alert('No se pudo cerrar sesión', error instanceof Error ? error.message : 'Error al cerrar la sesión.');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      {loading ? null : token ? (
        screen === 'wind' ? (
          <WindReportScreen
            token={token}
            location={location}
            region={region}
            onBack={() => setScreen('map')}
          />
        ) : screen === 'queue' ? (
          <QueueScreen token={token} onBack={() => setScreen('map')} />
        ) : screen === 'settings' ? (
          <SettingsScreen
            token={token}
            region={region}
            location={location}
            onBack={() => setScreen('map')}
            onLogout={() => void signOut()}
            onRegionChange={(next, center) => {
              handleRegionChange(next, center);
              setScreen('map');
            }}
          />
        ) : screen === 'offline' ? (
          <OfflineAreasScreen onBack={() => setScreen('map')} />
        ) : (
          <MapScreen
            token={token}
            region={region}
            storageWarning={storageWarning}
            mapCenter={mapCenter}
            onRegionChange={handleRegionChange}
            onOpenWind={() => setScreen('wind')}
            onOpenQueue={() => setScreen('queue')}
            onOpenSettings={() => setScreen('settings')}
            onOpenOffline={() => setScreen('offline')}
            onLocationChange={setLocation}
          />
        )
      ) : (
        <LoginScreen
          onLogin={current => {
            void initializeSession(current).catch(error => {
              Alert.alert('No se pudo iniciar', error instanceof Error ? error.message : 'Error al preparar la sesión.');
            });
          }}
        />
      )}
    </View>
  );
}

function App(): React.JSX.Element {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <AppContent />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });

export default App;
