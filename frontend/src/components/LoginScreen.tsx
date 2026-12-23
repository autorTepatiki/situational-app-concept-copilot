import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { login } from '../services/AuthService';
import { resumeQueueAfterLogin } from '../services/OfflineSyncService';
import type { AuthToken } from '../types/api';

export function LoginScreen({ onLogin }: { onLogin: (token: AuthToken) => void }): React.JSX.Element {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!username.trim() || !password) {
      setError('Ingresa tu usuario y contraseña.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const token = await login(username.trim(), password);
      setPassword('');
      resumeQueueAfterLogin();
      onLogin(token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <Text style={styles.eyebrow}>BRIGADAS · ALERTA EN CAMPO</Text>
      <Text style={styles.title}>FireAware</Text>
      <Text style={styles.subtitle}>Monitoreo de focos y condiciones de viento</Text>
      <TextInput
        accessibilityLabel="Usuario"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setUsername}
        placeholder="Usuario"
        style={styles.input}
        value={username}
      />
      <TextInput
        accessibilityLabel="Contraseña"
        onChangeText={setPassword}
        onSubmitEditing={submit}
        placeholder="Contraseña"
        secureTextEntry
        style={styles.input}
        value={password}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable disabled={busy} onPress={submit} style={styles.button}>
        {busy ? <ActivityIndicator color="white" /> : <Text style={styles.buttonText}>Ingresar</Text>}
      </Pressable>
      <Text style={styles.footnote}>Las credenciales no se guardan en este dispositivo.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, backgroundColor: '#f4f6f2' },
  eyebrow: { color: '#426553', letterSpacing: 1.4, fontSize: 11, fontWeight: '700' },
  title: { color: '#14291f', fontSize: 40, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#59685e', fontSize: 16, marginTop: 4, marginBottom: 32 },
  input: { borderWidth: 1, borderColor: '#ced7d0', borderRadius: 12, padding: 14, marginBottom: 12, backgroundColor: 'white', color: '#14291f' },
  button: { minHeight: 52, borderRadius: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: '#176a47', marginTop: 6 },
  buttonText: { color: 'white', fontWeight: '700', fontSize: 16 },
  error: { color: '#a62525', marginBottom: 8 },
  footnote: { textAlign: 'center', marginTop: 24, color: '#68756d', fontSize: 12 },
});
