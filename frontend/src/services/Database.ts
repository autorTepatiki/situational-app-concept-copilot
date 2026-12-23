import { open, type DB } from '@op-engineering/op-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueuedReport, WindReportRequest } from '../types/api';

let database: DB | undefined;
let opening: Promise<DB> | undefined;
const LEGACY_QUEUE_KEY = '@fireaware:wind_report_queue';

export function parseLegacyQueue(value: string): QueuedReport[] {
  const parsed: unknown = JSON.parse(value);
  const entries = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && 'queue' in parsed && Array.isArray(parsed.queue)
      ? parsed.queue
      : null;
  if (!entries) throw new Error('La cola antigua tiene un formato desconocido; no se borró ningún reporte.');
  return entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`El reporte antiguo ${index + 1} no es válido; no se borró ningún reporte.`);
    }
    const item = entry as Record<string, unknown>;
    const report = item.report && typeof item.report === 'object'
      ? item.report as Record<string, unknown>
      : item;
    const clientReportId = String(report.clientReportId ?? item.clientReportId ?? '');
    const userId = typeof item.userId === 'string' ? item.userId : '';
    const calibration = report.calibration;
    if (
      !/^[A-Za-z0-9_-]{8,64}$/.test(clientReportId) ||
      !userId ||
      typeof report.latitude !== 'number' ||
      !Number.isFinite(report.latitude) ||
      report.latitude < -90 ||
      report.latitude > 90 ||
      typeof report.longitude !== 'number' ||
      !Number.isFinite(report.longitude) ||
      report.longitude < -180 ||
      report.longitude > 180 ||
      typeof report.direction !== 'number' ||
      !Number.isInteger(report.direction) ||
      report.direction < 0 ||
      report.direction > 359 ||
      typeof report.speed !== 'number' ||
      !Number.isFinite(report.speed) ||
      report.speed < 0 ||
      report.speed > 250 ||
      typeof report.timestamp !== 'number' ||
      !Number.isFinite(report.timestamp) ||
      !calibration ||
      typeof calibration !== 'object' ||
      typeof (calibration as Record<string, unknown>).referenceHeading !== 'number' ||
      !Number.isFinite((calibration as Record<string, unknown>).referenceHeading) ||
      typeof (calibration as Record<string, unknown>).timestamp !== 'number' ||
      !Number.isFinite((calibration as Record<string, unknown>).timestamp)
    ) {
      throw new Error(`El reporte antiguo ${index + 1} no cumple el contrato; no se borró ningún reporte.`);
    }
    const now = Math.floor(Date.now() / 1000);
    const capturedAt = Number(item.capturedAt ?? report.timestamp ?? now);
    const queuedAt = Number(item.queuedAt ?? now);
    if (!Number.isFinite(capturedAt) || !Number.isFinite(queuedAt)) {
      throw new Error(`El reporte antiguo ${index + 1} tiene una fecha inválida; no se borró ningún reporte.`);
    }
    const status = item.status === 'failed' || item.status === 'expired' ? item.status : 'pending';
    const request = { ...report, clientReportId } as WindReportRequest;
    return {
      clientReportId,
      userId,
      report: request,
      capturedAt,
      queuedAt,
      retryCount: Math.max(0, Number.isFinite(Number(item.retryCount)) ? Number(item.retryCount) : 0),
      nextAttemptAt: Math.max(0, Number.isFinite(Number(item.nextAttemptAt)) ? Number(item.nextAttemptAt) : now),
      status,
      lastError: typeof item.lastError === 'string' ? item.lastError : undefined,
    };
  });
}

export async function getDatabase(): Promise<DB> {
  if (database) return database;
  if (opening) return opening;
  opening = (async () => {
    const db = open({ name: 'fireaware.db' });
    await db.execute('PRAGMA foreign_keys = ON');
    const versionResult = await db.execute('PRAGMA user_version');
    let version = Number(versionResult.rows?.[0]?.user_version ?? 0);
    if (version < 1) {
      await db.transaction(async tx => {
        await tx.execute(
          'CREATE TABLE IF NOT EXISTS fires_cache (region TEXT PRIMARY KEY, geojson TEXT NOT NULL, downloaded_at INTEGER NOT NULL)',
        );
        await tx.execute(
          'CREATE TABLE IF NOT EXISTS wind_cache (bbox_key TEXT PRIMARY KEY, response TEXT NOT NULL, updated_at INTEGER NOT NULL)',
        );
        await tx.execute(
          'CREATE TABLE IF NOT EXISTS report_queue (client_report_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, report TEXT NOT NULL, captured_at INTEGER NOT NULL, queued_at INTEGER NOT NULL, retry_count INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, last_error TEXT)',
        );
        await tx.execute(
          'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
        );
        await tx.execute('PRAGMA user_version = 1');
      });
      version = 1;
    }
    if (version < 2) {
      const legacy = await AsyncStorage.getItem(LEGACY_QUEUE_KEY);
      if (legacy !== null) {
        const queue = parseLegacyQueue(legacy);
        await db.transaction(async tx => {
          for (const item of queue) {
            await tx.execute(
              'INSERT OR IGNORE INTO report_queue (client_report_id, user_id, report, captured_at, queued_at, retry_count, next_attempt_at, status, last_error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
              [
                item.clientReportId,
                item.userId,
                JSON.stringify(item.report),
                item.capturedAt,
                item.queuedAt,
                item.retryCount,
                item.nextAttemptAt,
                item.status,
                item.lastError ?? null,
              ],
            );
          }
        });
        await AsyncStorage.removeItem(LEGACY_QUEUE_KEY);
      }
      await db.execute('PRAGMA user_version = 2');
    }
    database = db;
    return db;
  })();
  try {
    return await opening;
  } finally {
    opening = undefined;
  }
}

export async function putValue(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.execute('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [key, value]);
}

export async function getValue(key: string): Promise<string | null> {
  const db = await getDatabase();
  const result = await db.execute('SELECT value FROM kv WHERE key = ?', [key]);
  return result.rows?.[0]?.value == null ? null : String(result.rows[0].value);
}
