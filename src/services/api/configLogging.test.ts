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
