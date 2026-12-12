import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';

type LoadOptions<T> = {
  active: boolean;
  disabled: boolean;
  embedded: boolean;
  prefix: 'request_body_audit' | 'request_body_release';
  read: (signal: AbortSignal) => Promise<T>;
  apply: (data: T) => void;
};

// Embedded panels stay mounted to retain edits, but only need data once visited.
export function useRequestBodyLoad<T>({
  active,
  disabled,
  embedded,
  prefix,
  read,
  apply,
}: LoadOptions<T>) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const pending = useRef<AbortController | null>(null);
  const visited = useRef(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const reload = useCallback(
    async ({ manual = false } = {}) => {
      if (disabled || (!active && !visited.current)) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      setLoading(true);
      try {
        const data = await read(controller.signal);
        if (controller.signal.aborted) return;
        apply(data);
        visited.current = true;
        setLoadError('');
        if (manual) notify(t(`config_management.${prefix}.refresh_success`), 'success');
      } catch (error) {
        if (controller.signal.aborted) return;
        const reason =
          error instanceof Error ? error.message : typeof error === 'string' ? error : '';
        const label = t(`config_management.${prefix}.refresh_failed`);
        const message = reason ? `${label}: ${reason}` : label;
        setLoadError(message);
        if (manual || !embedded) notify(message, 'error');
      } finally {
        if (!controller.signal.aborted) {
          pending.current = null;
          setLoading(false);
        }
      }
    },
    [active, disabled, embedded, prefix, read, apply, notify, t]
  );

  useEffect(() => {
    if (active && !disabled && !visited.current && !pending.current && !loadError) void reload();
  }, [active, disabled, loadError, reload]);

  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [disabled]
  );

  return { loading, loadError, reload };
}
