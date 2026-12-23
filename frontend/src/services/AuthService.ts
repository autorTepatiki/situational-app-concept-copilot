import * as Keychain from 'react-native-keychain';
import type { AuthToken } from '../types/api';
import { apiRequest } from './ApiClient';

const SERVICE = 'org.fireaware.session';

export async function login(username: string, password: string): Promise<AuthToken> {
  const token = await apiRequest<AuthToken>(
    'auth',
    '/login',
    { method: 'POST', body: JSON.stringify({ username, password }) },
    false,
  );
  await Keychain.setGenericPassword('session', JSON.stringify(token), { service: SERVICE });
  return token;
}

export async function getStoredToken(): Promise<AuthToken | null> {
  const stored = await Keychain.getGenericPassword({ service: SERVICE });
  if (!stored) return null;
  try {
    const token = JSON.parse(stored.password) as AuthToken;
    if (token.expiresAt <= Math.floor(Date.now() / 1000)) {
      await logout();
      return null;
    }
    return token;
  } catch {
    await logout();
    return null;
  }
}

export async function logout(): Promise<void> {
  await Keychain.resetGenericPassword({ service: SERVICE });
}
