import { memo, useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useCodexStateOptions } from '@/hooks/useCodexStateOptions';
import { getAuthFileModelCapability, type AuthFileModelItem } from '../constants';
import { ModelProbeDetailsModal } from './ModelProbeDetailsModal';
import { ModelProbeForm } from './ModelProbeForm';
import { useModelProbe, type ModelProbe, type ProbeFeatures } from './useModelProbe';
import styles from './AuthFileModelProbe.module.scss';

type ProbeProps = { fileName: string; provider: string; models: AuthFileModelItem[] };

function useModelSelection(models: AuthFileModelItem[], provider: string) {
  const [search, setSearch] = useState('');
  const [extraModels, setExtraModels] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const allModels = useMemo(
    () => [
      ...new Set([
        ...models
          .filter(
            (model) =>
              model.supports_decisions !== true &&
              (getAuthFileModelCapability(model, provider) ??
                (/image|video/i.test(model.id) ? 'image' : 'text')) === 'text'
          )
          .map((model) => model.id),
        ...extraModels,
      ]),
    ],
    [models, provider, extraModels]
  );

  const query = search.trim().toLowerCase();
  const visibleModels = useMemo(
    () => (query ? allModels.filter((model) => model.toLowerCase().includes(query)) : allModels),
    [allModels, query]
  );

  const select = (names: string[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const model of names) {
        if (checked) next.add(model);
        else next.delete(model);
      }
      return next;
    });
  };

  const addModel = (name: string) => {
    setExtraModels((current) => [...new Set([...current, name])]);
    setSearch('');
  };

  return { allModels, visibleModels, selected, setSelected, select, search, setSearch, addModel };
}

type AcquisitionResult = ModelProbe['acquisition']['stateAcquisition']['results'][string];
type ResultProps = {
  t: TFunction;
  model: string;
  entry?: ModelProbe['tests']['results'][string];
  acquisition?: AcquisitionResult;
  cookieAcquired?: AcquisitionResult;
  setDetailModel: (model: string) => void;
};

const ProbeResultCell = memo(function ProbeResultCell({
  t,
  model,
  entry,
  acquisition,
  cookieAcquired,
  setDetailModel,
}: ResultProps) {
  const result = entry?.result;
  return (
    <td>
      {result && (
        <span>
          {(result.latency_ms / 1000).toFixed(2)} s
          {result.status_code ? ` · ${result.status_code}` : ''}
        </span>
      )}
      {(result || entry?.error) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDetailModel(model)}
          aria-label={`${t('model_probe.details')} ${model}`}
        >
          {t('model_probe.details')}
        </Button>
      )}
      {acquisition && (
        <div
          className={
            acquisition.status === 'failed'
              ? styles.failed
              : acquisition.status === 'success'
                ? styles.success
                : styles.hint
          }
        >
          <span role="status">{t(`model_probe.state_acquire_states.${acquisition.status}`)}</span>
          {acquisition.status === 'success' && acquisition.snapshot && (
            <div>
              {acquisition.snapshot.length} · {acquisition.snapshot.digest}
            </div>
          )}
          {acquisition.error && (
            <div>
              {acquisition.error}
              {acquisition.snapshot?.last_status
                ? ` · HTTP ${acquisition.snapshot.last_status}`
                : ''}
            </div>
          )}
        </div>
      )}
      {cookieAcquired && (
        <div className={cookieAcquired.status === 'failed' ? styles.error : styles.hint}>
          {t('model_probe.cookie_acquire')}:{' '}
          {t(`model_probe.state_acquire_states.${cookieAcquired.status}`)}
          {cookieAcquired.error ? ` · ${cookieAcquired.error}` : ''}
        </div>
      )}
      {!result && !entry?.error && !acquisition && !cookieAcquired && '—'}
    </td>
  );
});

type TableProps = {
  provider: string;
  selection: Pick<ReturnType<typeof useModelSelection>, 'visibleModels' | 'selected' | 'select'>;
  tests: ModelProbe['tests'];
  acquisitions: ModelProbe['acquisition'];
  setDetailModel: (model: string) => void;
};

function ProbeTable({ provider, selection, tests, acquisitions, setDetailModel }: TableProps) {
  const { t } = useTranslation();
  const { visibleModels, selected, select } = selection;
  const { busy, invalidRequest, results, run } = tests;
  const { stateAcquisition, cookieAcquisition, canAcquireCookie, acquireState } = acquisitions;

  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                aria-label={t('model_probe.select_visible')}
                disabled={busy || !visibleModels.length}
                checked={
                  visibleModels.length > 0 && visibleModels.every((model) => selected.has(model))
                }
                onChange={(event) => select(visibleModels, event.target.checked)}
              />
            </th>
            <th>{t('model_probe.model')}</th>
            <th>{t('model_probe.status')}</th>
            <th>{t('model_probe.result')}</th>
            <th>{t('model_probe.action')}</th>
          </tr>
        </thead>
        <tbody>
          {visibleModels.map((model) => {
            const entry = results[model];
            const acquisition = stateAcquisition.results[model];
            const cookieAcquired = cookieAcquisition.results[model];
            return (
              <tr key={model}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${t('model_probe.select')} ${model}`}
                    disabled={busy}
                    checked={selected.has(model)}
                    onChange={(event) => select([model], event.target.checked)}
                  />
                </td>
                <td className={styles.model}>{model}</td>
                <td
                  className={
                    entry?.state === 'success'
                      ? styles.success
                      : entry?.state === 'failed'
                        ? styles.failed
                        : ''
                  }
                >
                  {t(`model_probe.states.${entry?.state ?? 'idle'}`)}
                </td>
                <ProbeResultCell
                  t={t}
                  model={model}
                  entry={entry}
                  acquisition={acquisition}
                  cookieAcquired={cookieAcquired}
                  setDetailModel={setDetailModel}
                />
                <td>
                  <div className={styles.modelActions}>
                    <Button
                      variant="secondary"
                      disabled={busy || invalidRequest}
                      onClick={() => void run([model])}
                      aria-label={`${t('model_probe.test')} ${model}`}
                    >
                      {t('model_probe.test')}
                    </Button>
                    {canAcquireCookie && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        loading={cookieAcquisition.pending === model}
                        onClick={() => void acquireState(model, 'cookie-only')}
                      >
                        {t('model_probe.cookie_acquire')}
                      </Button>
                    )}
                    {provider === 'codex' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        loading={stateAcquisition.pending === model}
                        onClick={() => void acquireState(model)}
                        aria-label={`${t('model_probe.state_acquire')} ${model}`}
                        title={t('model_probe.state_acquire_hint')}
                      >
                        {t('model_probe.state_acquire')}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!visibleModels.length && <div className={styles.hint}>{t('model_probe.empty')}</div>}
    </div>
  );
}

function ProbeSession({
  provider,
  fileName,
  models,
  features,
}: ProbeProps & { features: ProbeFeatures }) {
  const { t } = useTranslation();
  const { form, tests, acquisition, details } = useModelProbe(fileName, provider, features);
  const { busy, running, invalidRequest, results, run, cancel } = tests;
  const { stateAcquisition, stopAcquisition } = acquisition;
  const { detailModel, setDetailModel } = details;
  const selection = useModelSelection(models, provider);
  const { allModels, visibleModels, selected, setSelected, search, setSearch, addModel } =
    selection;
  const [manualModel, setManualModel] = useState('');
  const finished = Object.values(results).filter(
    (value) => value.state === 'success' || value.state === 'failed'
  ).length;

  return (
    <div className={styles.root}>
      <ModelProbeForm {...form} />
      <div className={styles.toolbar}>
        <Button
          disabled={busy || !visibleModels.length || invalidRequest}
          onClick={() => void run(visibleModels)}
        >
          {t('model_probe.test_visible', { count: visibleModels.length })}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !allModels.some((model) => selected.has(model)) || invalidRequest}
          onClick={() => void run(allModels.filter((model) => selected.has(model)))}
        >
          {t('model_probe.test_selected', { count: selected.size })}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !Object.values(results).some((value) => value.state === 'success')}
          onClick={() =>
            setSelected(new Set(allModels.filter((model) => results[model]?.state === 'success')))
          }
        >
          {t('model_probe.select_success')}
        </Button>
        {running && (
          <Button variant="danger" onClick={cancel}>
            {t('model_probe.cancel')}
          </Button>
        )}
        {stateAcquisition.pending && (
          <Button variant="secondary" onClick={stopAcquisition}>
            {t('model_probe.state_acquire_stop')}
          </Button>
        )}
        <input
          className="input"
          aria-label={t('model_probe.filter')}
          placeholder={t('model_probe.filter')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <ProbeTable
        provider={provider}
        selection={selection}
        tests={tests}
        acquisitions={acquisition}
        setDetailModel={setDetailModel}
      />
      {detailModel && (
        <ModelProbeDetailsModal
          model={detailModel}
          result={results[detailModel]?.result}
          error={results[detailModel]?.error}
          onClose={() => setDetailModel(null)}
          onUseState={
            provider === 'codex'
              ? (value) => form.change({ stateMode: 'custom', customState: value })
              : undefined
          }
        />
      )}
      <form
        className={styles.toolbar}
        onSubmit={(event) => {
          event.preventDefault();
          const model = manualModel.trim();
          if (model && !busy) {
            addModel(model);
            setManualModel('');
          }
        }}
      >
        <input
          className="input"
          aria-label={t('model_probe.manual_model')}
          placeholder={t('model_probe.manual_model')}
          maxLength={256}
          value={manualModel}
          disabled={busy}
          onChange={(event) => setManualModel(event.target.value)}
        />
        <Button variant="secondary" type="submit" disabled={busy || !manualModel.trim()}>
          {t('model_probe.add_model')}
        </Button>
        <span className={styles.hint} role="status">
          {t('model_probe.progress', { count: finished, total: allModels.length })}
        </span>
      </form>
    </div>
  );
}

export function AuthFileModelProbe(props: ProbeProps) {
  const stateOptions = useCodexStateOptions();
  const refresh = useEffectEvent(() => {
    void stateOptions.refresh();
  });
  useEffect(() => {
    if (props.provider !== 'codex') return;
    // An abandoned mount must not start a second options request.
    let active = true;
    queueMicrotask(() => {
      if (active) refresh();
    });
    return () => {
      active = false;
    };
  }, [props.provider, stateOptions.scope]);

  const { features, auto_cookie_enabled } = stateOptions.data;
  return (
    <ProbeSession
      key={JSON.stringify([stateOptions.scope, props.fileName, props.provider])}
      {...props}
      features={{
        cookieSupported: features?.cookie_only === true,
        autoCookieEnabled: auto_cookie_enabled === true,
        guardSupported: features?.response_guard === true,
      }}
    />
  );
}
