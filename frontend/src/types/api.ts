export type AuthToken = {
  token: string;
  expiresAt: number;
  userId: string;
  role: 'brigadista' | 'admin';
};

export type WindCalibration = {
  referenceHeading: number;
  timestamp: number;
};

export type WindReportRequest = {
  latitude: number;
  longitude: number;
  direction: number;
  speed: number;
  timestamp: number;
  calibration: WindCalibration;
  clientReportId: string;
};

export type WindReportResponse = {
  reportId: string;
  confirmationCode: string;
  receivedAt: number;
};

export type WindUserReport = WindReportRequest & {
  reportId: string;
  userId: string;
  reporter: string;
};

export type WindApiPoint = {
  latitude: number;
  longitude: number;
  direction: number;
  speed: number;
  timestamp: number;
  source: string;
};

export type WindReportsResponse = {
  userReports: WindUserReport[];
  apiData: WindApiPoint[];
  count: number;
  apiDataCount: number;
  timeRange: { from: number; to: number; hoursRequested: number };
};

export type ApiError = Error & {
  status: number;
  code: string;
  retryAfter?: number;
};

export type IncidentRegion = {
  centerLat: number;
  centerLon: number;
  radiusKm: 50;
  establishedAt: number;
  establishedBy: string;
  source: 'login' | 'gps-prompt' | 'manual';
};

export type QueuedReport = {
  clientReportId: string;
  userId: string;
  report: WindReportRequest;
  capturedAt: number;
  queuedAt: number;
  retryCount: number;
  nextAttemptAt: number;
  status: 'pending' | 'sending' | 'failed' | 'expired';
  lastError?: string;
};
