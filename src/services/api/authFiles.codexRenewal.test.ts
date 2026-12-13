import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authFilesApi, normalizeAuthFileEntry } from './authFiles';
import { apiClient } from './client';
import type { AuthFileItem } from '@/types/authFile';
import {
  codexRenewalIssue,
  codexSignInRequired,
  codexTarget,
} from '@/features/authFiles/codexRenewal';

const connection = {
  apiBase: 'https://management.invalid',
  managementKey: 'fixture',
  timeout: 1200,
};
const file: AuthFileItem = {
  name: 'demo.json',
  auth_index: 'opaque-A',
  type: 'codex',
  auth_mode: 'oauth',
  codex_reauthorize_supported: true,
  requires_sign_in: true,
  renewal_state: 'expired_sign_in_required',
};

beforeEach(() => {
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({ files: [] });
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({
    status: 'ok',
    url: 'https://login.invalid/start',
    state: 'sample',
  });
});

describe('Codex file lifecycle snapshots', () => {
  it('keeps scheduling, failure and evidence fields independent on both list paths', async () => {
    const entry = {
      ...file,
      access_token_expires_at: '2026-12-31T05:00:00.123456789Z',
      next_refresh_after: '2026-12-27T03:00:00Z',
      renewal_verified_at: '2026-12-15T03:00:00Z',
      renewal_state: 'retry_scheduled',
      recovery_stage: 'quota_blocked',
      adopted: true,
      inference_verified: true,
      renewal_verified: false,
      requires_sign_in: false,
      refresh_error: {
        code: 'refresh_failed',
        message: 'Temporary failure',
        http_status: 429,
        stage: 'refresh',
      },
    };
    vi.mocked(apiClient.getAtConnection).mockResolvedValue({ files: [entry] });
    const abort = new AbortController();
    const plain = await authFilesApi.list(connection, abort.signal);
    const paged = await authFilesApi.listPaged({ page: 1, pageSize: 10 }, connection, abort.signal);
    for (const data of [plain, paged]) {
      expect(data.files[0]).toMatchObject(entry);
      expect(codexSignInRequired(data.files[0])).toBe(false);
      expect(codexRenewalIssue(data.files[0])).toBe('quota_blocked');
    }
    expect(apiClient.getAtConnection).toHaveBeenCalledTimes(2);
    expect(apiClient.postAtConnection).not.toHaveBeenCalled();
  });

  it('does not synthesize write access or recovery evidence from a same-name runtime row', async () => {
    const primary = {
      name: file.name,
      source: 'file',
      type: 'codex',
      auth_index: 'A',
      adopted: false,
    };
    vi.mocked(apiClient.getAtConnection).mockResolvedValue({
      files: [
        {
          ...file,
          runtime_only: true,
          auth_index: 'B',
          next_action: 'sign_in',
          renewal_verified: true,
        },
        primary,
      ],
    });
    const result = await authFilesApi.list(connection);
    expect(result.files).toHaveLength(1);
    const [row] = result.files;
    expect(row.adopted).toBe(false);
    expect(row.renewal_verified).toBeUndefined();
    expect(row.requires_sign_in).toBeUndefined();
    expect(row.codex_reauthorize_supported).toBeUndefined();
    expect(codexTarget(row)).toBeUndefined();
  });

  it('retains a supported local target without inheriting the runtime shadow or its dates', async () => {
    const primary = { ...file, source: 'file', auth_index: 'A' };
    const runtime = {
      ...file,
      auth_index: 'B',
      runtime_only: true,
      last_refresh: '2025-11-05T00:00:00Z',
      renewal_verified_at: '2026-10-10T01:00:00Z',
      renewal_verified: true,
    };
    vi.mocked(apiClient.getAtConnection).mockResolvedValue({ files: [primary, runtime] });
    const [row] = (await authFilesApi.list(connection)).files;
    expect(codexTarget(row)).toEqual({ name: primary.name });
    expect(row.last_refresh).toBeUndefined();
    expect(row.renewal_verified_at).toBeUndefined();
    expect(row.renewal_verified).toBeUndefined();
  });

  it('withholds the targeted action when two local records have conflicting identities', async () => {
    vi.mocked(apiClient.getAtConnection).mockResolvedValue({
      files: [
        { ...file, auth_index: 'A' },
        { ...file, auth_index: 'B' },
      ],
    });
    const [row] = (await authFilesApi.list(connection)).files;
    expect(codexTarget(row)).toBeUndefined();
    await expect(authFilesApi.reauthorizeCodex(row)).rejects.toThrow();
    expect(apiClient.postAtConnection).not.toHaveBeenCalled();
  });

  it('does not trust malformed booleans, statuses, links or diagnostic secrets', () => {
    const untrusted = {
      name: 'old.json',
      type: 'codex',
      requires_sign_in: 'true',
      codex_reauthorize_supported: 1,
      renewal_verified: 'false',
      adopted: 1,
      renewal_state: 'toString',
      recovery_stage: {},
      next_action: 'https://example.invalid',
      access_token_expires_at: 'broken',
      next_refresh_after: 0,
      refresh_error: {
        http_status: 0,
        code: 'failed',
        message: 'Bearer fixture-secret',
        stage: 'https://fixture.invalid',
        raw: 'fixture-secret',
      },
    } as unknown as AuthFileItem;
    expect(normalizeAuthFileEntry(untrusted)).toEqual({
      name: 'old.json',
      type: 'codex',
      refresh_error: { code: 'failed' },
    });
  });

  it('does not infer sign-in or renewal from inference, dates, HTTP 401 or a transient retry', () => {
    const healthy: AuthFileItem = {
      ...file,
      requires_sign_in: false,
      renewal_state: 'awaiting_first_renewal',
      access_token_expires_at: 1,
      last_refresh: '2026-01-01T00:00:00Z',
      inference_verified: true,
      last_error_status_code: 401,
    };
    expect(codexSignInRequired(healthy)).toBe(false);
    expect(normalizeAuthFileEntry(healthy).renewal_verified).toBeUndefined();
    expect(codexSignInRequired({ ...healthy, renewal_state: 'retry_scheduled' })).toBe(false);
    expect(
      codexSignInRequired({
        ...healthy,
        next_action: 'sign_in',
        renewal_state: 'refresh_outcome_unknown',
      })
    ).toBe(true);
  });
});

describe('targeted reauthorization contract', () => {
  it('sends one target, explicit opt-in and only a selected verification model', async () => {
    const post = vi.mocked(apiClient.postAtConnection);
    await authFilesApi.reauthorizeCodex(file, { verifyModel: 'ignored' }, connection);
    await authFilesApi.reauthorizeCodex(
      { ...file, name: '', auth_index: 0 },
      { verify: true, verifyModel: ' fixture-mini ' },
      connection
    );
    await authFilesApi.reauthorizeCodex(file, { verify: true }, connection);
    await authFilesApi.reauthorizeCodex(
      { ...file, disabled: true },
      { verify: true, verifyModel: 'ignored' },
      connection
    );
    expect(post.mock.calls.map((call) => call[2])).toEqual([
      { name: file.name, verify: false },
      { auth_index: '0', verify: true, verify_model: 'fixture-mini' },
      { name: file.name, verify: true },
      { name: file.name, verify: false },
    ]);
    for (const [snapshot, path, , config] of post.mock.calls) {
      expect(snapshot).toBe(connection);
      expect(path).toBe('/auth-files/codex/reauthorize');
      expect(config).toEqual({ params: { is_webui: true } });
    }
    expect(apiClient.getAtConnection).not.toHaveBeenCalled();
  });

  it.each([
    { codex_reauthorize_supported: undefined },
    { codex_reauthorize_supported: false },
    { type: 'claude' },
    { entry_kind: 'api' },
    { runtime_only: 'true' },
    { retired: true },
    { auth_kind: 'api-key' },
    { auth_mode: 'agentIdentity' },
    { using_api: true },
    { retained_for_dependents: true },
    { name: '../outside.json' },
    { name: 'bad\nname.json' },
    { name: ' name.json' },
    { name: '', auth_index: null },
    { name: '', auth_index: 'x'.repeat(129) },
    { name: '界'.repeat(171) },
    { name: '', auth_index: { unexpected: true } },
  ])(
    'rejects unavailable or ambiguous target %j without starting ordinary OAuth',
    async (patch) => {
      await expect(
        authFilesApi.reauthorizeCodex({ ...file, ...patch } as AuthFileItem)
      ).rejects.toThrow();
      expect(apiClient.postAtConnection).not.toHaveBeenCalled();
      expect(apiClient.getAtConnection).not.toHaveBeenCalled();
    }
  );

  it.each(['test\nmodel', 'm\r', 'm\0', '界'.repeat(86)])(
    'rejects invalid model %j when verification is enabled',
    async (model) => {
      await expect(
        authFilesApi.reauthorizeCodex(file, { verify: true, verifyModel: model })
      ).rejects.toThrow();
      expect(apiClient.postAtConnection).not.toHaveBeenCalled();
    }
  );
});
