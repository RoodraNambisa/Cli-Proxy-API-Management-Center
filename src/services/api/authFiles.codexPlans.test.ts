import { AxiosHeaders } from 'axios';
import { expect, it, vi } from 'vitest';
import { authFilesApi } from './authFiles';
import { apiClient } from './client';

function conflict(data: unknown) {
  return {
    status: 409,
    statusText: 'Conflict',
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

it('distinguishes an already running task from a rejected credential selection', async () => {
  const raw = vi
    .spyOn(apiClient, 'requestRaw')
    .mockResolvedValueOnce(
      conflict({ state: 'running', current_name: 'first.json', running: true })
    )
    .mockResolvedValueOnce(conflict({ error_category: 'credential_changed' }));
  await expect(authFilesApi.startCodexPlanTypeRefresh()).resolves.toMatchObject({
    actionConflict: true,
    state: 'running',
    currentName: 'first.json',
  });
  await expect(authFilesApi.startCodexPlanTypeRefresh('failed')).rejects.toMatchObject({
    status: 409,
    details: { error_category: 'credential_changed' },
  });
  expect(raw).toHaveBeenCalledTimes(2);
});

it('does not infer a retry target from a changed account on a mixed-version server', async () => {
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({
      state: 'completed_with_errors',
      results: [
        { name: 'changed.json', status: 'failed', error_category: 'credential_changed' },
        { name: 'stale.json', status: 'skipped', errorCategory: 'credential_changed' },
      ],
    })
    .mockResolvedValueOnce({
      state: 'completed_with_errors',
      results: [{ name: 'legacy.json', status: 'failed', error: 'unavailable' }],
    });
  const batch = await authFilesApi.getCodexPlanTypeRefreshStatus();
  expect(batch.canRetryFailed).toBe(false);
  expect(batch.results.map((r) => r.errorCategory)).toEqual([
    'credential_changed',
    'credential_changed',
  ]);
  expect((await authFilesApi.getCodexPlanTypeRefreshStatus()).canRetryFailed).toBe(true);
});

it('sends the observed task identity on control, retry and clear, while preserving legacy calls', async () => {
  const raw = vi
    .spyOn(apiClient, 'requestRaw')
    .mockResolvedValue(conflict({ state: 'paused', task_id: 'current' }));
  const reply = await authFilesApi.controlCodexPlanTypeRefresh('resume', { taskId: 'expected' });
  expect(reply.taskId).toBe('current');
  await authFilesApi.startCodexPlanTypeRefresh('failed', { taskId: 'expected' });
  await authFilesApi.clearCodexPlanTypeRefreshStatus({ taskId: 'expected' });
  await authFilesApi.clearCodexPlanTypeRefreshStatus();
  expect(raw.mock.calls.map(([config]) => config.params)).toEqual([
    { task_id: 'expected' },
    { task_id: 'expected' },
    { task_id: 'expected' },
    undefined,
  ]);
});
