import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { deleteOfflineArea, listOfflineAreas, type OfflineMapPack } from '../services/OfflineMapService';

export function OfflineAreasScreen({ onBack }: { onBack: () => void }): React.JSX.Element {
  const [areas, setAreas] = useState<OfflineMapPack[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setAreas(await listOfflineAreas());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudieron leer las zonas offline.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = (area: OfflineMapPack) => {
    Alert.alert('Eliminar zona descargada', 'La zona dejará de estar disponible sin conexión.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteOfflineArea(area.id);
            await refresh();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'No se pudo eliminar la zona.');
          }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Pressable onPress={onBack}><Text style={styles.back}>‹  Volver al mapa</Text></Pressable>
      <Text style={styles.title}>Zonas sin conexión</Text>
      <Text style={styles.subtitle}>Límite por descarga: 3000 teselas y 50 MB.</Text>
      {loading ? <Text style={styles.body}>Cargando zonas…</Text> : null}
      {!loading && areas.length === 0 && !error ? <Text style={styles.body}>No hay zonas descargadas.</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {areas.map((area, index) => (
        <View key={area.id} style={styles.card}>
          <Text style={styles.name}>{String(area.metadata.name ?? `Zona ${index + 1}`)}</Text>
          <Text style={styles.body}>{(area.sizeBytes / 1024 / 1024).toFixed(1)} MB · {area.state}</Text>
          <Text style={styles.body}>Teselas estimadas: {String(area.metadata.plannedTiles ?? 'sin dato')}</Text>
          <Pressable onPress={() => remove(area)}><Text style={styles.remove}>Eliminar zona</Text></Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingTop: 32, backgroundColor: '#f4f6f2', flexGrow: 1 },
  back: { color: '#176a47', fontSize: 16, fontWeight: '700' },
  title: { color: '#14291f', fontSize: 28, fontWeight: '800', marginTop: 20 },
  subtitle: { color: '#647168', marginTop: 5, marginBottom: 20 },
  body: { color: '#536159', marginTop: 5 },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 15, marginBottom: 10 },
  name: { color: '#176a47', fontSize: 16, fontWeight: '700' },
  remove: { color: '#a62525', fontWeight: '700', marginTop: 14 },
  error: { color: '#a62525', marginBottom: 12 },
});
