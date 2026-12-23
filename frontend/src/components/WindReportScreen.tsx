import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { AuthToken, IncidentRegion, WindCalibration, WindReportRequest } from '../types/api';
import type { UserLocation } from '../services/LocationService';
import { getCurrentLocation, requestLocationPermission } from '../services/LocationService';
import { SensorService, type SensorReading } from '../services/SensorService';
import { enqueue, submitWindReport } from '../services/WindReportService';
import { circularMean, compassLabel, lowPassHeading, normalizeHeading } from '../utils/windDirection';

type Props = { token: AuthToken; location: UserLocation | null; region: IncidentRegion | null; onBack: () => void };

export function WindReportScreen({ token, location: initialLocation, region, onBack }: Props): React.JSX.Element {
  const [location, setLocation] = useState(initialLocation);
  const [speed, setSpeed] = useState('');
  const [direction, setDirection] = useState('');
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [sensorAvailable, setSensorAvailable] = useState(false);
  const [sensorActive, setSensorActive] = useState(false);
  const [calibration, setCalibration] = useState<WindCalibration | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const readings = useRef<SensorReading[]>([]);
  const latestReading = useRef<SensorReading | null>(null);
  const stopSensors = useRef<(() => void) | null>(null);

  useEffect(() => {
    void SensorService.isAvailable().then(setSensorAvailable).catch(() => setSensorAvailable(false));
    if (!initialLocation) {
      void (async () => {
        if (!(await requestLocationPermission())) return;
        try {
          setLocation(await getCurrentLocation());
        } catch {
          setError('No se pudo obtener GPS. No se puede enviar un reporte sin ubicación.');
        }
      })();
    }
    return () => stopSensors.current?.();
  }, [initialLocation]);

  const startSensors = async () => {
    setBusy(true);
    setError('');
    try {
      if (!location) throw new Error('Esperando una ubicación GPS válida.');
      stopSensors.current = await SensorService.start(next => {
        latestReading.current = next;
        readings.current = [...readings.current.filter(value => next.receivedAt - value.receivedAt <= 4000), next];
        setReading(next);
      }, location.latitude, location.longitude);
      setSensorActive(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo leer el sensor.');
    } finally {
      setBusy(false);
    }
  };

  const calibrate = () => {
    const current = latestReading.current;
    if (!current) {
      setError('Inicia los sensores y espera una lectura antes de calibrar.');
      return;
    }
    if (current.accuracy < 2) {
      Alert.alert('Calibración requerida', 'Mueve el dispositivo en forma de ocho hasta que mejore la precisión del magnetómetro.');
      return;
    }
    if (Math.abs(current.tiltDegrees) > 15) {
      Alert.alert('Dispositivo inclinado', 'Sostén el dispositivo horizontal (inclinación máxima 15°) para confirmar la calibración.');
      return;
    }
    setCalibration({
      referenceHeading: Math.round(normalizeHeading(current.trueHeading)),
      timestamp: Math.floor(current.receivedAt / 1000),
    });
    setDirection('');
    setError('');
  };

  const measureDirection = async () => {
    if (!calibration || !sensorActive) {
      setError('Inicia los sensores y confirma la calibración antes de medir.');
      return;
    }
    readings.current = [];
    const started = Date.now();
    setBusy(true);
    setError('');
    await new Promise<void>(resolve => setTimeout(resolve, 3000));
    const samples = readings.current.filter(sample => sample.receivedAt >= started);
    setBusy(false);
    if (samples.length < 2) {
      setError('No se recibieron suficientes lecturas. Repite la medición manteniendo el dispositivo horizontal.');
      return;
    }
    if (samples.some(sample => sample.accuracy < 2)) {
      setError('La precisión del magnetómetro es baja. Mueve el teléfono en forma de ocho y calibra nuevamente.');
      return;
    }
    if (samples.some(sample => Math.abs(sample.tiltDegrees) > 15)) {
      setError('El dispositivo se inclinó más de 15°. Sosténlo horizontal y repite la medición.');
      return;
    }
    let filtered = normalizeHeading(samples[0].trueHeading);
    const headings = [filtered];
    for (const sample of samples.slice(1)) {
      filtered = lowPassHeading(filtered, sample.trueHeading);
      headings.push(filtered);
    }
    setDirection(String(circularMean(headings)));
  };

  const createReport = (): WindReportRequest => {
    const windSpeed = Number(speed.replace(',', '.'));
    const windDirection = Number(direction);
    if (!location) throw new Error('El GPS debe estar disponible para reportar.');
    if (!region) throw new Error('Primero define una región de incidente en el mapa.');
    if (!Number.isFinite(windSpeed) || windSpeed < 0 || windSpeed > 250) throw new Error('Ingresa una velocidad válida entre 0 y 250 km/h.');
    if (!Number.isFinite(windDirection) || windDirection < 0 || windDirection >= 360) throw new Error('Ingresa una dirección entre 0° y 359°.');
    if (!calibration || !direction) throw new Error('Confirma la calibración y mide la dirección antes de enviar el reporte.');
    return {
      latitude: location.latitude,
      longitude: location.longitude,
      direction: windDirection,
      speed: windSpeed,
      timestamp: Math.floor(Date.now() / 1000),
      calibration,
      clientReportId: `wa_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`,
    };
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const report = createReport();
      try {
        const result = await submitWindReport(report) as { confirmationCode?: string };
        Alert.alert('Reporte recibido', `Confirmación: ${result.confirmationCode ?? 'recibido'}`, [{ text: 'Aceptar', onPress: onBack }]);
      } catch (networkError) {
        const status = (networkError as { status?: number }).status;
        if (status !== 0) throw networkError;
        await enqueue(report, token.userId);
        Alert.alert('Reporte guardado', 'Se enviará automáticamente cuando vuelva la conexión.', [{ text: 'Aceptar', onPress: onBack }]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo enviar el reporte.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Pressable onPress={onBack}><Text style={styles.back}>‹  Volver al mapa</Text></Pressable>
      <Text style={styles.title}>Reporte de viento</Text>
      <Text style={styles.subtitle}>Ubicación del dispositivo · {location ? `±${Math.round(location.accuracy)} m` : 'buscando GPS'}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>1. Sostén el teléfono horizontal, con la pantalla hacia arriba, y apunta el borde superior hacia donde viene el viento.</Text>
        <Text style={styles.small}>La dirección se mide respecto del norte verdadero; no se resta un rumbo de referencia.</Text>
      </View>
      {sensorAvailable ? (
        <View style={styles.card}>
          <Text style={styles.label}>2. Calibración del sensor</Text>
          <Text style={styles.readout}>{reading ? `${Math.round(reading.trueHeading)}° ${compassLabel(reading.trueHeading)}` : 'Sin calibrar'}</Text>
          {reading ? <Text style={styles.small}>Precisión magnética: {reading.accuracy} · inclinación: {reading.tiltDegrees.toFixed(1)}°</Text> : null}
          <Pressable disabled={busy || sensorActive} onPress={() => void startSensors()} style={styles.secondary}>
            <Text style={styles.secondaryText}>{busy ? 'Leyendo…' : sensorActive ? 'Sensores activos' : 'Iniciar brújula'}</Text>
          </Pressable>
          <Pressable disabled={!sensorActive || busy} onPress={calibrate} style={styles.secondary}>
            <Text style={styles.secondaryText}>{calibration ? 'Calibración confirmada' : 'Confirmar calibración'}</Text>
          </Pressable>
          <Pressable disabled={!sensorActive || !calibration || busy} onPress={() => void measureDirection()} style={styles.secondary}>
            <Text style={styles.secondaryText}>{busy ? 'Midiendo 3 segundos…' : 'Medir dirección (3 s)'}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.warning}>
          <Text style={styles.label}>Brújula no disponible</Text>
          <Text style={styles.small}>El dispositivo no informa rumbo calibrado; el reporte requiere sensor de orientación.</Text>
        </View>
      )}
      <Text style={styles.label}>Dirección verdadera del viento (°)</Text>
      <View style={styles.result}><Text style={styles.resultText}>{direction ? `${direction}° ${compassLabel(Number(direction))}` : 'Pendiente de medir'}</Text></View>
      <Text style={styles.label}>Velocidad (km/h)</Text>
      <TextInput keyboardType="decimal-pad" onChangeText={setSpeed} placeholder="Ej. 18,5" style={styles.input} value={speed} />
      <Text style={styles.small}>La dirección se obtiene del rumbo verdadero promediado durante 3 segundos. La flecha del mapa apunta hacia donde se desplaza el viento.</Text>
      {!region ? <Text style={styles.warningText}>Define una región de incidente antes de reportar.</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable disabled={busy || !sensorAvailable || !location || !region || !calibration || !direction} onPress={() => void send()} style={styles.primary}>
        {busy ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Enviar reporte</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingTop: 32, backgroundColor: '#f4f6f2', flexGrow: 1 },
  back: { color: '#176a47', fontSize: 16, fontWeight: '700' },
  title: { color: '#14291f', fontSize: 28, fontWeight: '800', marginTop: 20 },
  subtitle: { color: '#647168', marginTop: 5, marginBottom: 22 },
  label: { color: '#35483d', fontWeight: '700', marginBottom: 7 },
  card: { backgroundColor: 'white', borderRadius: 14, padding: 16, marginBottom: 22 },
  readout: { color: '#176a47', fontSize: 30, fontWeight: '800' },
  small: { color: '#68756d', fontSize: 12, marginBottom: 12, lineHeight: 18 },
  secondary: { borderWidth: 1, borderColor: '#176a47', borderRadius: 10, padding: 12, alignItems: 'center', marginTop: 10 },
  secondaryText: { color: '#176a47', fontWeight: '700' },
  warning: { backgroundColor: '#fff2d6', padding: 14, borderRadius: 12, marginBottom: 20 },
  warningText: { color: '#a62525', marginTop: 12 },
  result: { borderWidth: 1, borderColor: '#ced7d0', backgroundColor: 'white', borderRadius: 10, padding: 13, marginBottom: 18 },
  resultText: { color: '#176a47', fontSize: 18, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: '#ced7d0', backgroundColor: 'white', borderRadius: 10, padding: 13, marginBottom: 18, color: '#14291f' },
  primary: { backgroundColor: '#176a47', borderRadius: 12, minHeight: 52, justifyContent: 'center', alignItems: 'center', marginTop: 18 },
  primaryText: { color: 'white', fontWeight: '700', fontSize: 16 },
  error: { color: '#a62525', marginTop: 8 },
});
