import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AuthToken, QueuedReport } from '../types/api';
import { discardQueueItem, retryQueueItem, subscribeQueue } from '../services/OfflineSyncService';

export function QueueScreen({ token, onBack }: { token: AuthToken; onBack: () => void }): React.JSX.Element {
  const [items, setItems] = useState<QueuedReport[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [storageError, setStorageError] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => subscribeQueue((queue, currentProgress, error) => {
    if (error) {
      setStorageError(error);
      setItems([]);
      return;
    }
    setStorageError('');
    setItems(queue.filter(item => item.userId === token.userId));
    setProgress(currentProgress);
  }), [token.userId]);

  const discard = (item: QueuedReport) => {
    Alert.alert('Descartar reporte', 'El reporte se eliminará permanentemente de este dispositivo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          try {
            await discardQueueItem(item);
            setActionError('');
          } catch (error) {
            setActionError(error instanceof Error ? error.message : 'No se pudo descartar el reporte.');
          }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Pressable onPress={onBack}><Text style={styles.back}>‹  Volver al mapa</Text></Pressable>
      <Text style={styles.title}>Cola de reportes</Text>
      <Text style={styles.subtitle}>{progress ? `Sincronizando ${progress}` : `${items.length} reporte(s) pendientes`}</Text>
      {storageError ? <Text style={styles.error}>No se puede sincronizar ni modificar la cola: {storageError}</Text> : null}
      {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
      {items.length === 0 ? <Text style={styles.empty}>No hay reportes guardados.</Text> : null}
      {items.map(item => (
        <View key={item.clientReportId} style={styles.card}>
          <Text style={styles.cardTitle}>{item.status === 'expired' ? 'Vencido' : item.status === 'failed' ? 'Fallido' : item.status === 'sending' ? 'Enviando' : 'Pendiente'}</Text>
          <Text style={styles.body}>{new Date(item.capturedAt * 1000).toLocaleString('es-AR')}</Text>
          <Text style={styles.body}>{item.report.speed} km/h · {item.report.direction}° · {item.retryCount} reintento(s)</Text>
          {item.lastError ? <Text style={styles.error}>{item.lastError}</Text> : null}
          <View style={styles.actions}>
            {item.status === 'failed' ? (
              <Pressable onPress={() => {
                void retryQueueItem(item).then(() => setActionError('')).catch(error => {
                  setActionError(error instanceof Error ? error.message : 'No se pudo reintentar el reporte.');
                });
              }}><Text style={styles.action}>Reintentar</Text></Pressable>
            ) : null}
            <Pressable onPress={() => discard(item)}><Text style={styles.danger}>Descartar</Text></Pressable>
          </View>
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
  empty: { color: '#68756d', marginTop: 28, textAlign: 'center' },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 15, marginBottom: 10 },
  cardTitle: { color: '#176a47', fontSize: 16, fontWeight: '700' },
  body: { color: '#536159', marginTop: 5 },
  error: { color: '#a62525', marginTop: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, marginTop: 14 },
  action: { color: '#176a47', fontWeight: '700' },
  danger: { color: '#a62525', fontWeight: '700' },
});
