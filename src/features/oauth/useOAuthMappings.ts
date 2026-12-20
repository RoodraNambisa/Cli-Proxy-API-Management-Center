import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useAuthStore, useNotificationStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { isCurrentManagementConnection } from '@/services/api/connection';
import { getStatusCode } from '@/services/api/authFiles/parse';
import { managementConnectionKey } from '@/utils/managementConnectionKey';

type Phase = 'loading' | 'ready' | 'unsupported' | 'failed';
type Values<T> = Record<string, T[]>;

export function useOAuthMappings<T>(read: () => Promise<Values<T>>) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [values, setValues] = useState<Values<T>>({});
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const connected = useAuthStore(
    (state) => state.connectionStatus === 'connected' && !state.serverIdMismatch
  );
  const scope = useAuthStore(managementConnectionKey);
  const owner = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!connected || !active) return;
    const lifecycle = new AbortController();
    owner.current = lifecycle;
    if (phase === 'loading')
      void read().then(
        (data) => {
          if (!lifecycle.signal.aborted) {
            setValues(data);
            setPhase('ready');
          }
        },
        (err) => {
          if (!lifecycle.signal.aborted)
            setPhase(getStatusCode(err) === 404 ? 'unsupported' : 'failed');
        }
      );
    return () => {
      lifecycle.abort();
      owner.current = null;
    };
  }, [scope, connected, active, read, phase]);

  const canSave = active && connected && phase === 'ready' && !saving;
  const commit = async (key: string, write: () => Promise<unknown>) => {
    const lifetime = owner.current;
    if (!key || !canSave || pending.current || !lifetime) return false;
    const connection = apiClient.captureConnection();
    const current = () =>
      !lifetime.signal.aborted &&
      managementConnectionKey(useAuthStore.getState()) === scope &&
      isCurrentManagementConnection(connection);
    if (!current()) return false;
    pending.current = true;
    setSaving(true);
    try {
      // Legacy endpoints have no compare-and-swap. Check the selected provider only,
      // so a concurrent edit to a different provider remains independent.
      const latest = await read();
      if (!current()) return false;
      if (JSON.stringify(values[key] ?? []) !== JSON.stringify(latest[key] ?? [])) {
        notify(t('oauth_excluded.changed'), 'warning');
        return false;
      }
      await write();
      return current();
    } catch (err) {
      if (current()) throw err;
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return {
    values,
    initialLoading: phase === 'loading' && connected,
    unsupported: phase === 'unsupported',
    loadFailed: phase === 'failed',
    retry: () => setPhase('loading'),
    canSave,
    commit,
    saving,
    disableControls: !active || !connected || phase !== 'ready',
  };
}
