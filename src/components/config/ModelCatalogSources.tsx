import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/services/api/client';
import styles from './ModelCatalogSources.module.scss';

type Sources = { modelCatalogSource: string; codexCatalogSource: string; devinCatalogSource: string };
type Catalog = 'catalog' | 'codex-catalog' | 'devin-catalog';
type Status = Partial<
  Record<
    Catalog,
    {
      running: boolean;
      changed: boolean;
      updated_at?: string;
      error?: string;
      changed_providers?: string[];
    }
  >
>;
const catalogs = [
  ['catalog', 'modelCatalogSource'],
  ['codex-catalog', 'codexCatalogSource'],
  ['devin-catalog', 'devinCatalogSource'],
] as const;

export function ModelCatalogSources({
  values,
  onChange,
  disabled,
  dirty,
}: {
  values: Sources;
  onChange: (patch: Partial<Sources>) => void;
  disabled?: boolean;
  dirty?: boolean;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>({});
  const [busy, setBusy] = useState<Catalog>();
  const [error, setError] = useState(false);
  const active = useRef<AbortController | null>(null);
  const load = async (which?: Catalog) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const config = { signal: controller.signal, timeout: 70000 };
    setBusy(which);
    setError(false);
    try {
      const result = which
        ? await apiClient.post<Status>('/model-definitions/refresh?catalog=' + which, {}, config)
        : await apiClient.get<Status>('/model-definitions/status', config);
      if (!controller.signal.aborted) setStatus(result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(undefined);
    }
  };
  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, []);
  const running = catalogs.some(([key]) => status[key]?.running);
  useEffect(() => {
    if (!running || busy || error) return;
    const id = window.setTimeout(() => void load(), 2500);
    return () => window.clearTimeout(id);
  }, [status, running, busy, error]);
  return (
    <div className={styles.sources}>
      <p className="hint">
        {t(dirty ? 'catalog_update.save_first' : 'catalog_update.source_hint')}
      </p>
      {catalogs.map(([key, field]) => {
        const state = status[key];
        if (key === 'devin-catalog' && !state && !values.devinCatalogSource) return null;
        const pending = busy === key || state?.running;
        return (
          <div key={key}>
            <div className={styles.row}>
              <Input
                label={t('catalog_update.' + key)}
                value={values[field]}
                disabled={disabled || busy !== undefined}
                placeholder={t('catalog_update.automatic')}
                onChange={(event) => onChange({ [field]: event.target.value })}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled || dirty || busy !== undefined || state?.running}
                onClick={() => void load(key)}
              >
                {t(pending ? 'catalog_update.updating' : 'catalog_update.update')}
              </Button>
            </div>
            {state?.updated_at && (
              <p className="hint">
                {t('catalog_update.updated', { time: new Date(state.updated_at).toLocaleString() })}
                {state.changed_providers?.length
                  ? ' · ' + state.changed_providers.join(', ')
                  : ' · ' +
                    t(state.changed ? 'catalog_update.changed' : 'catalog_update.unchanged')}
              </p>
            )}
            {state?.error && (
              <p role="alert">
                {t('catalog_update.failure')} · {state.error}
              </p>
            )}
          </div>
        );
      })}
      {error && <p role="alert">{t('catalog_update.unavailable')}</p>}
    </div>
  );
}
