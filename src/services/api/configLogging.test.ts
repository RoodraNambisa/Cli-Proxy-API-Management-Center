import { expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';

it('reads active commercial mode separately from the configured value, keeping explicit zero and false', async () => {
  const raw = {
    'management-ui': {},
    'log-management-v2-supported': true,
    'commercial-mode': true,
    'commercial-mode-active': false,
    'request-log': true,
    'request-error-log': false,
    'error-logs-max-files': 0,
    'request-log-retention': { days: 3, 'max-total-size-mb': 500, extra: 2 },
  };
  const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(raw);
  expect(await configApi.getConfig()).toMatchObject({
    raw,
    logManagementV2Supported: true,
    commercialMode: true,
    commercialModeActive: false,
    requestLog: true,
    requestErrorLog: false,
    errorLogsMaxFiles: 0,
    requestLogRetention: { days: 3, maxTotalSizeMb: 500 },
  });
  expect(get.mock.calls.map((call) => call[1])).toEqual(['/config']);
});

it.each([false, undefined, 'true', 1])('requires boolean v2 support, received %s', async (flag) => {
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({
    'management-ui': {},
    'log-management-v2-supported': flag,
    'request-error-log': false,
    'request-log-retention': { days: 10 },
    'commercial-mode': true,
  });
  expect(await configApi.getConfig()).toMatchObject({
    logManagementV2Supported: false,
    requestErrorLog: true,
    errorLogsMaxFiles: 10,
    commercialModeActive: true,
    requestLogRetention: { days: 0, maxTotalSizeMb: 0 },
  });
});

it('applies reported defaults only to missing fields in the active configuration', async () => {
  const settings = {
    'management-ui': {},
    'log-management-v2-supported': true,
    'observability-defaults': {
      'request-log': false,
      'request-error-log': false,
      'request-log-retention': { 'max-total-size-mb': 1024, days: 3 },
      'logs-max-total-size-mb': 2048,
      'logs-retention-days': 7,
      'usage-statistics-persistence-enabled': false,
      'usage-statistics-detail-retention-days': 30,
      'usage-statistics-max-storage-megabytes': 512,
    },
  };
  vi.spyOn(apiClient, 'getAtConnection')
    .mockResolvedValueOnce(settings)
    .mockResolvedValueOnce({
      ...settings,
      'request-error-log': true,
      'request-log-retention': { days: 0 },
      'logs-max-total-size-mb': 0,
      'logs-retention-days': 0,
      'usage-statistics-persistence-enabled': true,
      'usage-statistics-detail-retention-days': 0,
      'usage-statistics-max-storage-megabytes': 0,
    });
  expect(await configApi.getConfig()).toMatchObject({
    requestLog: false,
    requestErrorLog: false,
    requestLogRetention: { maxTotalSizeMb: 1024, days: 3 },
    logsMaxTotalSizeMb: 2048,
    logsRetentionDays: 7,
    usageStatisticsPersistenceEnabled: false,
    usageStatisticsDetailRetentionDays: 30,
    usageStatisticsMaxStorageMegabytes: 512,
  });
  expect(await configApi.getConfig()).toMatchObject({
    requestErrorLog: true,
    requestLogRetention: { maxTotalSizeMb: 1024, days: 0 },
    logsMaxTotalSizeMb: 0,
    logsRetentionDays: 0,
    usageStatisticsPersistenceEnabled: true,
    usageStatisticsDetailRetentionDays: 0,
    usageStatisticsMaxStorageMegabytes: 0,
  });
});
