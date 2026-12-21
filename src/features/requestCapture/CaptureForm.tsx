import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { CredentialPicker } from '@/features/credentialNames';
import { useConfigStore, useModelsStore } from '@/stores';
import type { CaptureApi } from './api';
import { KeyPicker } from './KeyPicker';
import { useMessages } from './messages';
import { selectedKeyLabels, useCredentialLabels, type CaptureOptions } from './options';
import {
  defaults,
  hasResponse,
  invalidField,
  maximum,
  numberFields,
  partKind,
  presets,
  startRequest,
  type FormValues,
  type NumberField,
  type Prefill,
} from '@/domain/requestCapture/settings';
import { directions, type Kind, type Maxima, type Start } from '@/domain/requestCapture/types';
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

type ScopeProps = { api: CaptureApi; value: Start; options: CaptureOptions; editing?: boolean };

export function Scope({ api, value, options, editing }: ScopeProps) {
  const t = useMessages();
  // The picker already resolves the selection during editing.
  const credentials = useCredentialLabels(editing ? [] : value.filters.credential_refs, api);
  const keys = selectedKeyLabels(value.filters.key_refs, options.preview?.keys);
  const conditions = fields.flatMap((field) => {
    const values = value.filters[field];
    if (!values.length) return [];
    if (editing && field === 'credential_refs') return [t(field) + ' × ' + values.length];
    const display = values.map((ref) => {
      if (field === 'credential_refs') return credentials.get(ref) ?? '—';
      if (field === 'key_refs') return keys.get(ref);
      return ref;
    });
    return [t(field) + ' ' + display.join(', ')];
  });
  const { outcome } = value.filters;
  if (!conditions.length && outcome === 'any') conditions.push(t('allTraffic'));
  conditions.push(t(outcome === 'failed' ? 'finalFailure' : outcome));
  return (
    <small className={styles.scope}>
      <strong>{t('currentFilters')}</strong> {conditions.join(' · ')} · {t(value.mode)} ·{' '}
      {captureLabel(value.parts, t)}
      {value.stream_events ? ' + ' + t('events') : ''}
    </small>
  );
}

type Props = {
  api: CaptureApi;
  options: CaptureOptions;
  limits: Maxima;
  seed: Prefill;
  busy: boolean;
  draft?: FormValues;
  setDraft: (value: FormValues) => void;
  start: (request: Start) => void;
};

function CaptureParts({
  form,
  update,
  busy,
  streamEvents,
}: {
  form: FormValues;
  update: (patch: Partial<FormValues>) => void;
  busy: boolean;
  streamEvents: boolean;
}) {
  const t = useMessages();
  const toggle = (kind: Kind) => {
    const parts = form.parts.includes(kind)
      ? form.parts.filter((part) => part !== kind)
      : [...form.parts, kind];
    update({
      parts,
      stream_events: hasResponse(parts) && (!hasResponse(form.parts) || form.stream_events),
    });
  };
  return (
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
            checked={streamEvents}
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
  );
}

export function CaptureForm({ api, options, limits, seed, busy, start, draft, setDraft }: Props) {
  const t = useMessages();
  const id = useId();
  const form = draft ?? defaults(limits, seed);
  const [review, setReview] = useState(false);
  const cached = useModelsStore((state) => state.models);
  const [keySearch, setKeySearch] = useState('');
  const { preview, load, loading, failed } = options;
  const pendingKey = !!keySearch.trim();
  const models = new Set([...(preview?.models ?? []), ...cached.map((model) => model.name)]);
  const update = (patch: Partial<FormValues>) => {
    setReview(false);
    setDraft({ ...form, ...patch });
  };
  const request = startRequest(form);
  const error = invalidField(form, limits);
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
  const filter = (field: 'client_models' | 'upstream_models' | 'paths') => (
    <Input
      label={t(field)}
      list={id + (field === 'paths' ? field : 'models')}
      autoComplete="off"
      spellCheck={false}
      placeholder={t('all')}
      value={form[field]}
      aria-invalid={field === error}
      onChange={(event) => update({ [field]: event.target.value })}
    />
  );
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
        if (busy || error || pendingKey) return;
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
          <Button type="button" size="sm" variant="ghost" onClick={load} loading={loading}>
            {t('loadOptions')}
          </Button>
        </div>
        {failed && <small role="status">{t('partialOptions')}</small>}
        {form.outcome !== 'any' && <small>{t('candidate')}</small>}
        <datalist id={id + 'models'}>
          {Array.from(models, (name) => (
            <option key={name} value={name} />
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
          {filter('upstream_models')}
          <CredentialPicker
            label={t('credential_refs')}
            multiple
            connection={api.connection}
            disabled={busy}
            placeholder={t('all')}
            value={form.credential_refs}
            onChange={(credential_refs) => update({ credential_refs })}
          />
          <KeyPicker
            options={options}
            selected={request.filters.key_refs}
            search={keySearch}
            onSearch={(value) => {
              setReview(false);
              setKeySearch(value);
            }}
            onChange={(ids) => {
              setKeySearch('');
              update({ key_refs: ids.join(',') });
            }}
          />
          {filter('paths')}
        </fieldset>
        <small>{t('keyHint')}</small>
      </details>

      <CaptureParts form={form} update={update} busy={busy} streamEvents={request.stream_events} />

      <details className={styles.block}>
        <summary>{t('budgets')}</summary>
        <fieldset disabled={busy} className={styles.grid}>
          {budgets.map(number)}
        </fieldset>
        <small>{t('shared')}</small>
      </details>
      <div className={styles.block}>
        <Scope api={api} value={request} options={options} editing={!review} />
        {pendingKey && <small role="status">{t('pendingKey')}</small>}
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
                else {
                  setKeySearch('');
                  update(defaults(limits, { authIndex: '', model: '', requestId: '' }));
                }
              }}
            >
              {t(review ? 'cancel' : 'reset')}
            </Button>
            <Button
              type="submit"
              size="sm"
              className={styles.primary}
              loading={busy}
              disabled={!!error || pendingKey}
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
