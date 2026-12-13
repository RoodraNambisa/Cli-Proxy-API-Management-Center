import { authFilesApi } from '@/services/api/authFiles';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { oauthApi, type OAuthStartResponse } from '@/services/api/oauth';
import type { AuthFileItem } from '@/types/authFile';

type Result =
  | 'success'
  | 'verified'
  | 'verify_failed'
  | 'verify_unavailable'
  | 'verify_unknown'
  | 'legacy'
  | 'unsupported'
  | 'expired'
  | 'identity'
  | 'changed'
  | 'uncertain'
  | 'not_adopted'
  | 'saved_unknown'
  | 'failed'
  | 'start_failed';

export type AuthorizationView = {
  phase: 'idle' | 'starting' | 'waiting' | 'verifying' | 'result';
  url?: string;
  result?: Result;
  evidence?: AuthorizationEvidence;
  checking?: boolean;
  pollFailed?: boolean;
  cancelling?: boolean;
  cancelFailed?: boolean;
  callback?: 'sending' | 'sent' | 'wrong_callback' | 'callback_failed';
};

const verificationStates = [
  'not_requested',
  'verifying',
  'verified',
  'disabled',
  'unavailable',
  'failed',
] as const;

export type AuthorizationEvidence = {
  saved?: boolean;
  adopted?: boolean;
  verification_status?: (typeof verificationStates)[number];
  inference_verified?: boolean;
  renewal_verified?: boolean;
};

type Status = AuthorizationEvidence & {
  status?: string;
  code?: string;
  error?: unknown;
  adoption_error?: unknown;
  verification_error?: unknown;
};

function evidence(status: Status): AuthorizationEvidence {
  const value: AuthorizationEvidence = {};
  for (const field of ['saved', 'adopted', 'inference_verified', 'renewal_verified'] as const) {
    if (typeof status[field] === 'boolean') value[field] = status[field];
  }
  if (status.code === 'credential_save_uncertain') delete value.saved;
  if (status.verification_status && verificationStates.includes(status.verification_status))
    value.verification_status = status.verification_status;
  return value;
}

function failure(code: unknown, fallback: Result): Result {
  switch (code) {
    case 'codex_reauthorize_unsupported':
      return 'unsupported';
    case 'credential_not_found':
    case 'credential_changed':
      return 'changed';
    case 'credential_identity_unverifiable':
    case 'credential_identity_mismatch':
      return 'identity';
    case 'credential_save_uncertain':
      return 'uncertain';
    case 'credential_not_adopted':
      return 'not_adopted';
    case 'oauth_session_expired':
      return 'expired';
    default:
      return fallback;
  }
}

export function authorizationResult(status: Status, verify: boolean): Result {
  if (status.saved === false) return failure(status.code, 'failed');
  if (status.adoption_error || (status.saved === true && status.adopted === false))
    return 'not_adopted';
  if (
    status.saved === true &&
    (status.verification_status === 'failed' || status.verification_error)
  )
    return 'verify_failed';
  if (status.status !== 'ok' || status.error) {
    // A later error cannot undo a save already acknowledged while verifying.
    if (status.saved === true && status.code !== 'credential_not_adopted') return 'saved_unknown';
    return failure(status.code, 'failed');
  }
  if (status.saved !== true) return 'uncertain';
  if (status.adopted !== true) return 'saved_unknown';
  if (!verify) return 'success';
  switch (status.verification_status) {
    case 'disabled':
    case 'unavailable':
    case 'not_requested':
      return 'verify_unavailable';
    case 'verified':
      return 'verified';
    default:
      // Runtime evidence can belong to a different probe.
      return 'verify_unknown';
  }
}

function webUrl(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\r\n\0]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password) return;
    return url;
  } catch {
    return;
  }
}

export function validLoginUrl(url: string, state: string) {
  const parsed = webUrl(url);
  if (!parsed || !state) return false;
  const query = parsed.searchParams.getAll('state');
  return query.length === 0 || (query.length === 1 && query[0] === state);
}

export function validCodexCallback(value: string, state: string, loginUrl: string) {
  const url = webUrl(value.trim());
  if (!url || url.hash || !state) return false;
  const params = url.searchParams;
  if (params.getAll('state').length !== 1 || params.get('state') !== state) return false;
  if (params.getAll('code').length !== 1 || !params.get('code')?.trim() || params.has('error'))
    return false;
  const redirects = webUrl(loginUrl)?.searchParams.getAll('redirect_uri');
  if (!redirects) return false;
  if (!redirects.length) return true;
  const expected = webUrl(redirects[0]);
  return (
    redirects.length === 1 &&
    !!expected &&
    url.origin === expected.origin &&
    url.pathname === expected.pathname
  );
}

export function sameManagementConnection(connection: ApiClientConnectionSnapshot) {
  const active = apiClient.captureConnection();
  return (
    active.apiBase === connection.apiBase &&
    active.managementKey === connection.managementKey &&
    (connection.generation === undefined || active.generation === connection.generation) &&
    (!connection.serverId || active.serverId === connection.serverId)
  );
}

// One attempt owns one server state. Its async continuations never consult a
// newer file or a newer connection to poll, submit a callback or cancel.
export function createCodexAuthorization(
  connection: ApiClientConnectionSnapshot,
  publish: (view: AuthorizationView) => void,
  refresh: () => void,
  dismiss: () => void
) {
  let closed = false;
  let view: AuthorizationView = { phase: 'idle' };
  let login: OAuthStartResponse | undefined;
  let state = '';
  let verify = false;
  let timer: number | undefined;
  let expiry: number | undefined;
  let failures = 0;

  function update(patch: Partial<AuthorizationView>) {
    view = { ...view, ...patch };
    publish(view);
  }

  function release() {
    if (closed) return;
    closed = true;
    window.clearTimeout(timer);
    window.clearTimeout(expiry);
    if (state && !view.cancelling && view.phase !== 'verifying')
      void oauthApi.cancelAuth(state, connection).catch(() => {});
  }

  function current() {
    if (closed) return false;
    if (sameManagementConnection(connection)) return true;
    release();
    dismiss();
    return false;
  }

  function finish(result: Result, reload: boolean, status?: Status) {
    if (!current()) return;
    state = '';
    release();
    publish({ phase: 'result', result, evidence: status ? evidence(status) : undefined });
    if (reload) refresh();
  }

  async function check() {
    if (!current() || !state || view.checking || view.cancelling) return;
    window.clearTimeout(timer);
    update({ checking: true });
    try {
      const status: Status = await oauthApi.getAuthStatus(state, connection);
      if (!current()) return;
      if (view.cancelling) {
        update({ checking: false });
        return;
      }
      const saved = view.evidence?.saved === true;
      if (status?.status === 'ok' || status?.status === 'error') {
        const outcome = saved && status.saved === undefined ? { ...status, saved: true } : status;
        finish(authorizationResult(outcome, verify), true, outcome);
        return;
      }
      if (status?.status !== 'wait') throw new Error('Invalid OAuth status');
      failures = 0;
      if (status.saved === true || status.verification_status === 'verifying') {
        window.clearTimeout(expiry);
        update({
          phase: 'verifying',
          evidence: { ...view.evidence, ...evidence(status) },
          url: undefined,
          callback: undefined,
          cancelFailed: false,
        });
        // Verification may outlive the dialog. Publish the new credential
        // once now, and the final verification evidence when it arrives.
        if (!saved && status.saved === true) refresh();
      }
      update({ checking: false, pollFailed: false });
    } catch {
      if (!current()) return;
      failures++;
      update({ checking: false, pollFailed: true });
    }
    // A slow poll cannot overlap the next one. Leave manual checks available
    // after repeated transport failures without creating another login.
    if (!view.cancelling && failures < 3) timer = window.setTimeout(() => void check(), 3000);
  }

  async function start(file: AuthFileItem, options: { verify: boolean; verifyModel: string }) {
    if (!current() || view.phase !== 'idle') return;
    verify = options.verify && !file.disabled;
    update({ phase: 'starting' });
    try {
      // Let the start response arrive after dismissal so a newly allocated
      // session can still be cancelled on its original management connection.
      login = await authFilesApi.reauthorizeCodex(file, options, connection);
      const id = typeof login?.state === 'string' ? login.state.trim() : '';
      if (!current()) {
        if (id) void oauthApi.cancelAuth(id, connection).catch(() => {});
        return;
      }
      if (!id || !validLoginUrl(login.url, id) || (login.status && login.status !== 'ok')) {
        if (id) void oauthApi.cancelAuth(id, connection).catch(() => {});
        finish('start_failed', false);
        return;
      }
      state = id;
      update({ phase: 'waiting', url: login.url });
      const seconds = Number(login.expires_in);
      if (seconds > 0 && seconds < 2147483) {
        expiry = window.setTimeout(() => {
          if (!current() || view.phase !== 'waiting') return;
          if (!view.cancelling) void oauthApi.cancelAuth(state, connection).catch(() => {});
          finish('expired', true);
        }, seconds * 1000);
      }
      timer = window.setTimeout(() => void check(), 3000);
    } catch (error) {
      const response = error as { status?: number; data?: { code?: unknown } };
      const legacy = [404, 405, 501].includes(response?.status ?? 0);
      const result = failure(response?.data?.code, legacy ? 'legacy' : 'start_failed');
      finish(result, result === 'changed');
    }
  }

  async function submit(value: string) {
    if (
      !current() ||
      !login ||
      view.phase !== 'waiting' ||
      view.cancelling ||
      view.callback === 'sending' ||
      view.callback === 'sent'
    )
      return;
    if (!validCodexCallback(value, state, login.url)) {
      update({ callback: 'wrong_callback' });
      return;
    }
    update({ callback: 'sending' });
    try {
      const response = await oauthApi.submitCallback('codex', value.trim(), connection);
      if (!current() || view.phase !== 'waiting') return;
      if (response?.status !== 'ok') throw new Error('Callback rejected');
      update({ callback: 'sent' });
      void check();
    } catch {
      if (current() && view.phase === 'waiting') update({ callback: 'callback_failed' });
    }
  }

  async function cancel() {
    if (!current() || view.cancelling) return;
    if (!state || view.phase === 'verifying') {
      release();
      dismiss();
      return;
    }
    window.clearTimeout(timer);
    update({ cancelling: true, cancelFailed: false });
    let cancelled = false;
    try {
      cancelled = (await oauthApi.cancelAuth(state, connection))?.cancelled === true;
    } catch {
      // Cancellation can race a completed save. Confirm with the same state.
    }
    if (!current()) return;
    if (cancelled) {
      state = '';
      release();
      dismiss();
      return;
    }
    update({ cancelling: false, cancelFailed: true });
    void check();
  }

  return { start, check, submit, cancel, release };
}
