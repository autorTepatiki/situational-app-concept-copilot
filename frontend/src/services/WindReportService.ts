import type { IncidentRegion, QueuedReport, WindReportRequest, WindReportsResponse } from '../types/api';
import { incidentBounds, filterToIncidentRegion } from '../utils/geo';
import { cacheWind, getCachedWind } from './CacheService';
import { apiRequest } from './ApiClient';
import { getDatabase } from './Database';
import { WIND_QUERY_MAX_DEGREES } from '../config/region';

export async function submitWindReport(report: WindReportRequest): Promise<unknown> {
  return apiRequest('wind', '/wind/reports', { method: 'POST', body: JSON.stringify(report) });
}

export async function getWindReports(
  region: IncidentRegion,
  viewport?: [number, number, number, number],
): Promise<{
  reports: WindReportsResponse;
  cachedAt: number;
  stale: boolean;
}> {
  const bounds = viewport
    ? (() => {
        const [west, south, east, north] = viewport;
        const centerLon = (west + east) / 2;
        const centerLat = (south + north) / 2;
        const half = WIND_QUERY_MAX_DEGREES / 2;
        return [centerLon - half, centerLat - half, centerLon + half, centerLat + half] as [
          number,
          number,
          number,
          number,
        ];
      })()
    : incidentBounds(region);
  const key = bounds.map(value => value.toFixed(2)).join(',');
  try {
    const query = new URLSearchParams({ bbox: bounds.join(','), hours: '6' });
    const response = await apiRequest<WindReportsResponse>('wind', `/wind/reports?${query}`);
    response.userReports = filterToIncidentRegion(response.userReports, region);
    response.apiData = filterToIncidentRegion(response.apiData, region);
    await cacheWind(key, response);
    return { reports: response, cachedAt: Math.floor(Date.now() / 1000), stale: false };
  } catch (error) {
    const cached = await getCachedWind(key);
    if (!cached) throw error;
    return {
      reports: {
        ...cached.data,
        userReports: filterToIncidentRegion(cached.data.userReports, region),
        apiData: filterToIncidentRegion(cached.data.apiData, region),
      },
      cachedAt: cached.updatedAt,
      stale: true,
    };
  }
}

export async function enqueue(report: WindReportRequest, userId: string): Promise<void> {
  const db = await getDatabase();
  const count = await db.execute('SELECT COUNT(*) AS count FROM report_queue');
  if (Number(count.rows?.[0]?.count ?? 0) >= 500) {
    throw new Error('La cola está llena (500 reportes). Sincroniza antes de crear otro.');
  }
  const now = Math.floor(Date.now() / 1000);
  const item: QueuedReport = {
    clientReportId: report.clientReportId,
    userId,
    report,
    capturedAt: report.timestamp,
    queuedAt: now,
    retryCount: 0,
    nextAttemptAt: now,
    status: 'pending',
  };
  await db.execute(
    'INSERT INTO report_queue (client_report_id, user_id, report, captured_at, queued_at, retry_count, next_attempt_at, status, last_error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [item.clientReportId, userId, JSON.stringify(report), item.capturedAt, now, 0, now, 'pending', null],
  );
}

export async function listQueue(): Promise<QueuedReport[]> {
  const db = await getDatabase();
  const result = await db.execute('SELECT * FROM report_queue ORDER BY captured_at, queued_at');
  return (result.rows ?? []).map(row => ({
    clientReportId: String(row.client_report_id),
    userId: String(row.user_id),
    report: JSON.parse(String(row.report)) as WindReportRequest,
    capturedAt: Number(row.captured_at),
    queuedAt: Number(row.queued_at),
    retryCount: Number(row.retry_count),
    nextAttemptAt: Number(row.next_attempt_at),
    status: String(row.status) as QueuedReport['status'],
    lastError: row.last_error == null ? undefined : String(row.last_error),
  }));
}

export async function updateQueueItem(
  id: string,
  status: QueuedReport['status'],
  retryCount: number,
  nextAttemptAt: number,
  message?: string,
): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    'UPDATE report_queue SET status = ?, retry_count = ?, next_attempt_at = ?, last_error = ? WHERE client_report_id = ?',
    [status, retryCount, nextAttemptAt, message ?? null, id],
  );
}

export async function removeQueueItem(id: string): Promise<void> {
  const db = await getDatabase();
  await db.execute('DELETE FROM report_queue WHERE client_report_id = ?', [id]);
}
