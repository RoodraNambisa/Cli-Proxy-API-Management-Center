import { useLayoutEffect, useRef, useState } from 'react';
import { useOperationSlot } from '@/hooks/useOperationSlot';
import { apiClient } from '@/services/api/client';
import { isConfigConflict } from '@/services/api/configVersion';
import { oauthApi } from '@/services/api/oauth';
import { useConfigStore } from '@/stores';

type Client = { id: string; version: string; configured: boolean; etag?: string };
type Edit = { id: string; version: string; secret: string };
type Draft = Edit & { base: Client };
type Failure = 'conflict' | 'save' | 'unconfirmed' | 'reload';

function currentClient(settings: unknown, configured: boolean, etag?: string): Client {
  const raw = settings as Record<string, unknown> | undefined;
  return {
    id: String(raw?.['client-id'] ?? ''),
    version: String(raw?.['client-version'] ?? ''),
    configured,
    etag,
  };
}

function sameClient(a: Client, b: Client) {
  return (
    a.id === b.id && a.version === b.version && a.configured === b.configured && a.etag === b.etag
  );
}

// The parent OAuth page remounts on login changes. A draft freezes both the
// visible client and the write condition. The write-only secret stays local.
export function useGoogleUltraSettings(settings: unknown, configured: boolean, disabled: boolean) {
  const [owner] = useState(() => ({
    connection: apiClient.captureConnection(),
    signal: apiClient.sessionSignal,
  }));
  const requests = useOperationSlot(owner.signal);
  const etag = useConfigStore((s) => s.config?.sourceETag);
  const refresh = useConfigStore((s) => s.fetchConfig);
  const invalidate = useConfigStore((s) => s.clearCache);
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const requireTag = useRef(!!etag);
  useLayoutEffect(() => {
    if (etag) requireTag.current = true;
  }, [etag]);

  const server = currentClient(settings, configured, etag);
  const base = draft?.base ?? server;
  const { id, version, secret } = draft ?? { ...server, secret: '' };
  const canKeep = base.configured && id.trim() === base.id;
  const conflict = (!!draft && !sameClient(server, base)) || (requireTag.current && !etag);
  const problem = failure === 'unconfirmed' ? failure : conflict ? 'conflict' : failure;
  const blocked = !!problem && problem !== 'save';
  const valid = !!id.trim() && !!version.trim() && (canKeep || !!secret.trim());
  const canSave = !disabled && !busy && !blocked && !!draft && valid;

  const change = (patch: Partial<Edit>) => {
    if (disabled || busy || blocked) return;
    setFailure(undefined);
    const next = { id, version, secret, base, ...patch };
    setDraft(
      next.id === base.id && next.version === base.version && !next.secret ? undefined : next
    );
  };

  const perform = async (action: 'save' | 'reload') => {
    if (busy || disabled || (action === 'save' && !canSave)) return;
    const operation = requests.begin('exclusive');
    if (!operation) return;
    setBusy(true);
    let written = false;
    try {
      if (action === 'save') {
        await oauthApi.saveGoogleUltra(
          {
            'client-id': id.trim(),
            'client-version': version.trim(),
            ...(secret.trim() ? { 'client-secret': secret.trim() } : {}),
          },
          { connection: owner.connection, signal: operation.signal, etag: base.etag }
        );
        if (!operation.current()) return;
        written = true;
        setDraft({ id, version, secret: '', base });
      }
      // Do not join an in-flight read that started before this write or conflict.
      invalidate('google-ultra');
      if (!operation.current()) return;
      const next = await refresh(undefined, true);
      if (!operation.current()) return;
      if (requireTag.current && !next?.sourceETag) {
        setFailure(written ? 'unconfirmed' : 'reload');
        return;
      }
      setDraft(undefined);
      setFailure(undefined);
    } catch (error) {
      if (!operation.current()) return;
      if (written) setFailure('unconfirmed');
      else if (action === 'reload') setFailure('reload');
      else setFailure(isConfigConflict(error) ? 'conflict' : 'save');
    } finally {
      if (operation.finish()) setBusy(false);
    }
  };
  return {
    id,
    version,
    secret,
    canKeep,
    canSave,
    busy,
    blocked,
    problem,
    change,
    save: () => perform('save'),
    reload: () => perform('reload'),
  };
}
