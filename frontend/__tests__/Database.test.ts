import { parseLegacyQueue } from '../src/services/Database';

test('legacy queue migration preserves the report identity and scheduling data', () => {
  const queue = parseLegacyQueue(JSON.stringify([
    {
      userId: 'brigadista-1',
      capturedAt: 1710000000,
      queuedAt: 1710000001,
      retryCount: 2,
      nextAttemptAt: 1710000010,
      status: 'pending',
      report: {
        clientReportId: 'client-report-1',
        latitude: -34.6,
        longitude: -58.4,
        direction: 90,
        speed: 18,
        timestamp: 1710000000,
        calibration: { referenceHeading: 90, timestamp: 1710000000 },
      },
    },
  ]));

  expect(queue).toHaveLength(1);
  expect(queue[0]).toMatchObject({
    clientReportId: 'client-report-1',
    userId: 'brigadista-1',
    capturedAt: 1710000000,
    queuedAt: 1710000001,
    retryCount: 2,
    nextAttemptAt: 1710000010,
    status: 'pending',
  });
  expect(queue[0].report.calibration.referenceHeading).toBe(90);
});

test('legacy queue migration refuses malformed data without discarding it', () => {
  expect(() => parseLegacyQueue(JSON.stringify([{ userId: 'brigadista-1' }]))).toThrow('no cumple el contrato');
});
