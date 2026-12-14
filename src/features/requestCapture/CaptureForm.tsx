import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { createBoardApi } from '@/features/routing/api';
import { defaultQuery } from '@/features/routing/types';
import { authFilesApi } from '@/services/api/authFiles';
import { useConfigStore, useModelsStore } from '@/stores';
import type { CaptureApi } from './api';
import { useMessages } from './messages';
import {
  defaults,
  hasResponse,
  invalidField,
  maximum,
  numberFields,
  partKind,
  presets,
  startRequest,
  validCredential,
  validKeyRef,
  type FilterField,
  type FormValues,
  type NumberField,
  type Prefill,
} from './settings';
import { directions, type Kind, type Maxima, type Start } from './types';
import styles from './Capture.module.scss';

const paths = [
  '/v1/responses',
  '/v1/chat/completions',
  '/v1/responses/compact',
  '/v1/messages',
  '/v1/images/generations',
  '/v1/realtime',
];
const fields = [
  'client_models',
  'upstream_models',
  'credential_refs',
  'key_refs',
  'paths',
] as const;
const budgets = ['retention_seconds', 'records', 'memory_mib', 'record_kib', 'in_flight'] as const;
type Option = { value: string; name?: string };
const credentialPageSize = 100;

function useOptions(api: CaptureApi) {
  const [routing, setRouting] = useState<{ models: string[]; keys: Option[] } | null>();
  const [credentials, setCredentials] = useState<Option[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1 });
  const [loading, setLoading] = useState(false);
  const [partial, setPartial] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  const load = async (page?: number) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    // The read-only routing preview contains public key IDs. Never fetch /api-keys.
    const [overview, files] = await Promise.allSettled([
      page === undefined
        ? createBoardApi(api.connection).overview(defaultQuery, new Map(), null, signal)
        : null,
      authFilesApi.listPaged(
        { includeConfig: true, page: page ?? 1, pageSize: credentialPageSize },
        api.connection,
        signal
      ),
    ]);
    if (signal.aborted) return;
    if (page === undefined) {
      const view = overview.status === 'fulfilled' ? overview.value : null;
      setRouting(
        view
          ? {
              keys: (view.keys ?? [])
                .filter((key) => validKeyRef(key.id))
                .map(({ id, name }) => ({ value: id, name })),
              models: view.models ?? [],
            }
          : null
      );
    }
    if (files.status === 'fulfilled') {
      const { files: items, pagination: info, total } = files.value;
      const indexes = new Map<string, string>();
      // Older servers may ignore paging. Never keep an unbounded option list.
      for (const file of items.slice(0, credentialPageSize)) {
        const index = String(file.authIndex ?? file['auth_index'] ?? '').trim();
        if (validCredential(index)) indexes.set(index, file.name);
      }
      setCredentials(Array.from(indexes, ([value, name]) => ({ value, name })));
      const size = info?.page_size || credentialPageSize;
      setPagination({
        page: info?.page || page || 1,
        pages: info?.enabled ? info.total_pages || Math.ceil((total ?? 0) / size) : 1,
      });
      setPartial(items.length > credentialPageSize);
    } else setPartial(true);
    setLoading(false);
    request.current = null;
  };
  return {
    models: routing?.models ?? [],
    keys: routing?.keys ?? [],
    credentials,
    ...pagination,
    load,
    loading,
    partial: partial || routing === null,
  };
}

function Policy() {
  const t = useMessages();
  const config = useConfigStore((state) => state.config);
  const message = config?.commercialModeActive
    ? 'diskOff'
    : config?.requestLog === undefined
      ? 'diskIndependent'
      : config.requestErrorLog === false && !config.requestLog
        ? 'diskOff'
        : config.requestLog
          ? 'diskAll'
          : 'diskErrors';
  return <small>{t(message)}</small>;
}

function captureLabel(parts: Kind[], t: ReturnType<typeof useMessages>) {
  const preset = (Object.keys(presets) as (keyof typeof presets)[]).find(
    (key) =>
      parts.length === presets[key].length && presets[key].every((part) => parts.includes(part))
  );
  return preset ? t(preset) : `${t('parts')} ${parts.length}/8`;
}

export function Scope({ value }: { value: Start }) {
  const t = useMessages();
  const conditions = fields.flatMap((field) => {
    const values = value.filters[field];
    if (!values.length) return [];
    const display = field === 'key_refs' ? values.map((ref) => '…' + ref.slice(-8)) : values;
    return [t(field) + ' ' + display.join(', ')];
  });
  return (
    <small className={styles.scope}>
      {conditions.length ? conditions.join(' · ') : t('allTraffic')}
      {' · '}
      {t(value.filters.outcome === 'failed' ? 'finalFailure' : value.filters.outcome)} ·{' '}
      {captureLabel(value.parts, t)}
      {value.stream_events ? ' + ' + t('events') : ''}
    </small>
  );
}

type Props = {
  api: CaptureApi;
  limits: Maxima;
  seed: Prefill;
  busy: boolean;
  draft?: FormValues;
  setDraft: (value: FormValues) => void;
  start: (request: Start) => void;
};

export function CaptureForm({ api, limits, seed, busy, start, draft, setDraft }: Props) {
  const t = useMessages();
  const id = useId();
  const form = draft ?? defaults(limits, seed);
  const [review, setReview] = useState(false);
  const cached = useModelsStore((state) => state.models);
  const { models, keys, credentials, page, pages, load, loading, partial } = useOptions(api);
  const update = (patch: Partial<FormValues>) => {
    setReview(false);
    setDraft({ ...form, ...patch });
  };
  const request = startRequest(form);
  const error = invalidField(form, limits);
  const toggle = (kind: Kind) => {
    const parts = form.parts.includes(kind)
      ? form.parts.filter((part) => part !== kind)
      : [...form.parts, kind];
    update({
      parts,
      stream_events: hasResponse(parts) && (!hasResponse(form.parts) || form.stream_events),
    });
  };
  const number = (field: NumberField) => (
    <Input
      key={field}
      label={t(field)}
      type="number"
      inputMode="numeric"
      min={numberFields[field].min}
      max={maximum(field, limits, request.limits.memory_mib)}
      step={1}
      required
      value={form[field]}
      aria-invalid={field === error}
      onChange={(event) => update({ [field]: event.target.value })}
    />
  );
  const filter = (field: FilterField) => {
    const list = field.endsWith('models') ? 'models' : field;
    return (
      <Input
        key={field}
        label={t(field)}
        list={id + list}
        autoComplete="off"
        spellCheck={false}
        placeholder={field === 'key_refs' ? t('keyFormat') : t('all')}
        value={form[field]}
        aria-invalid={field === error}
        onChange={(event) => update({ [field]: event.target.value })}
      />
    );
  };
  const select = (field: 'mode' | 'outcome', values: FormValues[typeof field][]) => (
    <div className={styles.field}>
      <span>{t(field)}</span>
      <Select
        ariaLabel={t(field)}
        value={form[field]}
        options={values.map((value) => ({
          value,
          label: t(value === 'failed' ? 'finalFailure' : value),
        }))}
        onChange={(value) => update({ [field]: value })}
        disabled={busy}
      />
    </div>
  );

  return (
    <form
      className={styles.editor}
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || error) return;
        if (request.parts.length && !review) {
          setReview(true);
          return;
        }
        start(request);
      }}
    >
      <div className={styles.bar}>
        <h3>{t('new')}</h3>
        <Policy />
      </div>
      {seed.requestId && (
        <small>
          {t('noHistory')} · {seed.requestId}
        </small>
      )}
      <fieldset disabled={busy} className={styles.block}>
        <div className={styles.grid}>
          {select('mode', ['next', 'continuous'])}
          {filter('client_models')}
          {select('outcome', ['any', 'failed', 'retried'])}
          {number('duration_seconds')}
        </div>
        <div className={styles.bar}>
          <small>{t('exact')}</small>
          <Button type="button" size="sm" variant="ghost" onClick={() => load()} loading={loading}>
            {t('loadOptions')}
          </Button>
        </div>
        {partial && <small role="status">{t('partialOptions')}</small>}
        {form.outcome !== 'any' && <small>{t('candidate')}</small>}
        <datalist id={id + 'models'}>
          {Array.from(new Set([...models, ...cached.map((model) => model.name)])).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <datalist id={id + 'credential_refs'}>
          {credentials.map(({ value, name }) => (
            <option key={value} value={value} label={name} />
          ))}
        </datalist>
        <datalist id={id + 'key_refs'}>
          {keys.map(({ value, name }) => (
            <option key={value} value={value} label={(name ?? 'Key') + ' · …' + value.slice(-8)} />
          ))}
        </datalist>
        <datalist id={id + 'paths'}>
          {paths.map((path) => (
            <option key={path} value={path} />
          ))}
        </datalist>
      </fieldset>

      <details className={styles.block} open={!!seed.authIndex}>
        <summary>{t('filters')}</summary>
        <fieldset disabled={busy} className={styles.grid}>
          {fields.slice(1).map(filter)}
        </fieldset>
        {pages > 1 && (
          <div className={styles.line}>
            <small role="status">
              {t('credential_refs')} {page} / {pages}
            </small>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy || loading || page <= 1}
              onClick={() => load(page - 1)}
            >
              {t('previousPage')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy || loading || page >= pages}
              onClick={() => load(page + 1)}
            >
              {t('nextPage')}
            </Button>
          </div>
        )}
        <small>{t('keyHint')}</small>
      </details>

      <fieldset disabled={busy} className={styles.block}>
        <div className={styles.bar}>
          <div className={styles.line}>
            <h4>{t('parts')}</h4>
            <div className={styles.pills}>
              {(Object.keys(presets) as (keyof typeof presets)[]).map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={captureLabel(form.parts, t) === t(name)}
                  onClick={() => update({ parts: presets[name], stream_events: name === 'bodies' })}
                >
                  {t(name)}
                </button>
              ))}
            </div>
          </div>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={request.stream_events}
              disabled={!hasResponse(form.parts)}
              onChange={(event) => update({ stream_events: event.target.checked })}
            />
            {t('stream')}
          </label>
        </div>
        <div className={styles.matrix}>
          {directions.map((direction) => (
            <div key={direction} className={styles.direction}>
              <strong>{t(direction)}</strong>
              <div className={styles.line}>
                {(['headers', 'body'] as const).map((section) => {
                  const kind = partKind(direction, section);
                  return (
                    <label className={styles.check} key={kind}>
                      <input
                        type="checkbox"
                        aria-label={t(direction) + ' ' + t(section)}
                        checked={form.parts.includes(kind)}
                        onChange={() => toggle(kind)}
                      />
                      {t(section)}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      <details className={styles.block}>
        <summary>{t('budgets')}</summary>
        <fieldset disabled={busy} className={styles.grid}>
          {budgets.map(number)}
        </fieldset>
        <small>{t('shared')}</small>
      </details>
      <div className={styles.block}>
        <Scope value={request} />
        {review && <small>{t('lifetime')}</small>}
        {review && (
          <div role="alert" className={styles.warning}>
            {t('sensitive')}
          </div>
        )}
        {error && (
          <div role="alert" className={styles.danger}>
            {t(error)} · {t(error === 'key_refs' ? 'keyHint' : 'invalid')}
          </div>
        )}
        <div className={styles.bar}>
          <small>
            {request.duration_seconds} s · {request.limits.records} {t('items')} ·{' '}
            {request.limits.memory_mib} MiB
          </small>
          <div className={styles.line}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (review) setReview(false);
                else update(defaults(limits, { authIndex: '', model: '', requestId: '' }));
              }}
            >
              {t(review ? 'cancel' : 'reset')}
            </Button>
            <Button
              type="submit"
              size="sm"
              className={styles.primary}
              loading={busy}
              disabled={!!error}
            >
              {t(
                review ? 'confirmStart' : form.mode === 'next' ? 'captureNext' : 'startContinuous'
              )}{' '}
              · {captureLabel(form.parts, t)}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
