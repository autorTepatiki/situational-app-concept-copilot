import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { getStoredToken } from './AuthService';
import { listQueue, removeQueueItem, submitWindReport, updateQueueItem } from './WindReportService';
import type { QueuedReport } from '../types/api';

const MAX_BACKOFF_SECONDS = 300;
const EXPIRE_SECONDS = 7 * 86400;
let syncing = false;
let pausedForLogin = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const subscribers = new Set<(items: QueuedReport[], progress: string | null, error?: string) => void>();
let progress: string | null = null;

async function publish(): Promise<void> {
  try {
    const items = await listQueue();
    for (const listener of subscribers) listener(items, progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo leer la cola local.';
    for (const listener of subscribers) listener([], progress, message);
  }
}

export function subscribeQueue(
  listener: (items: QueuedReport[], progress: string | null, error?: string) => void,
): () => void {
  subscribers.add(listener);
  void publish();
  return () => subscribers.delete(listener);
}

export async function syncQueue(): Promise<void> {
  if (syncing || pausedForLogin) return;
  syncing = true;
  let nextRetryAt: number | null = null;
  try {
    const network = await NetInfo.fetch();
    if (!network.isConnected || network.isInternetReachable === false) return;
    const token = await getStoredToken();
    if (!token) return;
    const pending = (await listQueue()).filter(
      item => item.userId === token.userId && (item.status === 'pending' || item.status === 'sending'),
    );
    let completed = 0;
    progress = `0 de ${pending.length}`;
    await publish();
    for (const item of pending) {
      const now = Math.floor(Date.now() / 1000);
      if (now - item.queuedAt >= EXPIRE_SECONDS) {
        await updateQueueItem(item.clientReportId, 'expired', item.retryCount, item.nextAttemptAt, 'Venció después de 7 días');
        continue;
      }
      if (item.nextAttemptAt > now) {
        nextRetryAt = nextRetryAt === null ? item.nextAttemptAt : Math.min(nextRetryAt, item.nextAttemptAt);
        continue;
      }
      await updateQueueItem(item.clientReportId, 'sending', item.retryCount, now);
      await publish();
      try {
        await submitWindReport(item.report);
        await removeQueueItem(item.clientReportId);
      } catch (error) {
        const apiError = error as { status?: number; retryAfter?: number; message?: string };
        if (apiError.status === 401) {
          pausedForLogin = true;
          break;
        }
        if (apiError.status && apiError.status >= 400 && apiError.status < 500 && apiError.status !== 429) {
          await updateQueueItem(item.clientReportId, 'failed', item.retryCount, now, apiError.message);
        } else {
          const delay = apiError.status === 429 && apiError.retryAfter
            ? apiError.retryAfter
            : Math.min(MAX_BACKOFF_SECONDS, 2 ** item.retryCount);
          await updateQueueItem(
            item.clientReportId,
            'pending',
            item.retryCount + 1,
            now + delay,
            apiError.message,
          );
          const nextAttempt = now + delay;
          nextRetryAt = nextRetryAt === null ? nextAttempt : Math.min(nextRetryAt, nextAttempt);
        }
      }
      completed += 1;
      progress = `${completed} de ${pending.length}`;
      await publish();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo sincronizar la cola.';
    for (const listener of subscribers) listener([], progress, message);
  } finally {
    syncing = false;
    progress = null;
    await publish();
    if (retryTimer) clearTimeout(retryTimer);
    if (nextRetryAt !== null && !pausedForLogin) {
      const delay = Math.max(1000, nextRetryAt * 1000 - Date.now());
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void syncQueue();
      }, delay);
    }
  }
}

export function resumeQueueAfterLogin(): void {
  pausedForLogin = false;
  void syncQueue();
}

export async function retryQueueItem(item: QueuedReport): Promise<void> {
  await updateQueueItem(item.clientReportId, 'pending', 0, 0);
  void syncQueue();
}

export async function discardQueueItem(item: QueuedReport): Promise<void> {
  await removeQueueItem(item.clientReportId);
  await publish();
}

export function startSyncMonitoring(): () => void {
  const netInfo = NetInfo.addEventListener(state => {
    if (state.isConnected && state.isInternetReachable !== false) void syncQueue();
  });
  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') void syncQueue();
  });
  return () => {
    netInfo();
    appState.remove();
  };
}
