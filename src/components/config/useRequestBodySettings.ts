import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { useConfigStore, useNotificationStore } from '@/stores';
import type { PanelReloadIntent } from './panelHandle';

type Settings<T> = {
  active: boolean;
  disabled: boolean;
  embedded: boolean;
  section: 'request-body-audit' | 'request-body-release';
  draft: object;
  dirty: boolean;
  read(signal: AbortSignal): Promise<T>;
  write(config: T, version?: ConfigWriteVersion, signal?: AbortSignal): Promise<T | null>;
  apply(config: T, replace: boolean): void;
};

function detail(error: unknown) {
  if ((error as { code?: string })?.code === 'invalid_config_response') return '';
  const reason = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return reason ? `: ${reason}` : '';
}

// A hidden panel can still take part in a combined save. The login owns
// its requests, while visibility only controls the initial lazy read.
export function useRequestBodySettings<T>({
  active,
  disabled,
  embedded,
  section,
  draft,
  dirty,
  read,
  write,
  apply,
}: Settings<T>) {
  const { t } = useTranslation();
  const prefix = 'config_management.' + section.replace(/-/g, '_');
  const notify = useNotificationStore((state) => state.showNotification);
  const requests = useManagementRequest();
  const visited = useRef(false);
  const latest = useRef(draft);
  const [busy, setBusy] = useState<'read' | 'write'>();
  const [loadError, setLoadError] = useState('');
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);
  useLayoutEffect(() => {
    visited.current = false;
    setLoadError('');
    setBusy(undefined);
  }, [requests]);
  useLayoutEffect(() => {
    if (!disabled) return;
    requests.cancel();
    setBusy(undefined);
  }, [disabled, requests]);

  const reload = useCallback(
    async (intent: PanelReloadIntent = 'preserve', manual = false) => {
      if (disabled || (!active && !visited.current) || (dirty && intent === 'preserve')) return;
      const op = requests.begin('exclusive');
      if (!op) return;
      setBusy('read');
      try {
        const data = await read(op.signal);
        if (!op.current()) return;
        apply(data, latest.current === draft);
        visited.current = true;
        setLoadError('');
        if (manual) notify(t(`${prefix}.refresh_success`), 'success');
      } catch (error) {
        if (!op.current()) return;
        const message = t(`${prefix}.refresh_failed`) + detail(error);
        setLoadError(message);
        if (manual || !embedded) notify(message, 'error');
      } finally {
        if (op.finish()) setBusy(undefined);
      }
    },
    [active, disabled, embedded, prefix, dirty, draft, requests, read, apply, notify, t]
  );

  useEffect(() => {
    if (active && !disabled && !visited.current && !loadError) void reload();
  }, [active, disabled, loadError, reload]);

  const save = useCallback(
    async (config: T, version?: ConfigWriteVersion) => {
      if (disabled || !visited.current || loadError || latest.current !== draft) return false;
      const op = requests.begin('exclusive');
      if (!op) return false;
      setBusy('write');
      try {
        const updated = await write(config, version, op.signal);
        if (!op.current()) return false;
        apply(updated ?? config, latest.current === draft);
        const store = useConfigStore.getState();
        store.clearCache(section);
        // The editor refreshes the shared snapshot once per combined save.
        if (!embedded && op.current()) {
          await store.fetchConfig(undefined, true).catch(() => undefined);
        }
        if (!op.current()) return false;
        if (updated == null) notify(t('config_management.panel_saved_refresh_failed'), 'warning');
        else notify(t(`${prefix}.save_success`), 'success');
        return true;
      } catch (error) {
        if (op.current()) notify(t(`${prefix}.save_failed`) + detail(error), 'error');
        return false;
      } finally {
        if (op.finish()) setBusy(undefined);
      }
    },
    [disabled, embedded, loadError, draft, section, prefix, requests, write, apply, notify, t]
  );

  return { loading: busy === 'read', saving: busy === 'write', loadError, reload, save };
}
