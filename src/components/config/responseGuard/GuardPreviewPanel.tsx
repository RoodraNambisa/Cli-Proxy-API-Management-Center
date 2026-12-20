import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { Button } from '@/components/ui/Button';
import type { useCodexStateOptions } from '@/hooks/useCodexStateOptions';
import { apiClient } from '@/services/api/client';
import { authFilesApi } from '@/services/api/authFiles';
import {
  guardNameError,
  GUARD_LENGTH_LIMIT,
  validGuardLengthInput,
  type CodexResponseGuard,
  type GuardPreview,
} from '@/utils/codexResponseGuard';
import styles from '../CodexResponseGuardEditor.module.scss';

type Catalog = ReturnType<typeof useCodexStateOptions>;

export function GuardPreviewPanel({
  value,
  catalog,
  disabled,
}: {
  value: CodexResponseGuard;
  catalog: Catalog;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const [name, setName] = useState('');
  const [model, setModel] = useState('');
  const [returned, setReturned] = useState('');
  const [present, setPresent] = useState(false);
  const [length, setLength] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    signature: string;
    data?: GuardPreview;
    error?: string;
  }>();
  const request = useRef<AbortController | null>(null);
  const signature = JSON.stringify([value, name, model, returned, present, length, catalog.scope]);
  useEffect(() => {
    setBusy(false);
    return () => request.current?.abort();
  }, [signature]);
  const preview = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const data = await authFilesApi.previewCodexResponseGuard(
        {
          name,
          model,
          returned_model: returned,
          state_present: present,
          state_length: present ? Number(length) : 0,
          config: value,
        },
        apiClient.captureConnection(),
        controller.signal
      );
      if (!controller.signal.aborted) setResult({ signature, data });
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({ signature, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const current = result?.signature === signature ? result : undefined;
  return (
    <section className={styles.preview}>
      <h4>{text('preview')}</h4>
      <p className="hint">{text('preview_hint')}</p>
      <div className={styles.grid}>
        <div className={styles.field}>
          <label>{text('credential')}</label>
          <Select
            ariaLabel={text('credential')}
            value={name}
            disabled={disabled}
            options={[
              { value: '', label: text('select_credential') },
              ...catalog.data.credentials.map((c) => ({ value: c.id, label: c.name })),
            ]}
            onChange={setName}
          />
        </div>
        <Input
          label={text('requested_model')}
          value={model}
          disabled={disabled}
          onChange={(e) => setModel(e.target.value)}
        />
        <Input
          label={text('returned_model')}
          value={returned}
          disabled={disabled}
          onChange={(e) => setReturned(e.target.value)}
          placeholder={text('missing_placeholder')}
        />
        <ToggleSwitch
          label={text('state_present')}
          checked={present}
          disabled={disabled}
          onChange={setPresent}
        />
        <Input
          label={text('state_length')}
          type="number"
          min={1}
          max={GUARD_LENGTH_LIMIT}
          value={length}
          disabled={disabled || !present}
          onChange={(e) => setLength(e.target.value)}
        />
      </div>
      <Button
        variant="secondary"
        disabled={
          disabled ||
          busy ||
          !name ||
          !model.trim() ||
          guardNameError(model) ||
          Boolean(returned && guardNameError(returned)) ||
          (present && !validGuardLengthInput(length)) ||
          catalog.data.features?.response_guard !== true
        }
        onClick={() => void preview()}
      >
        {busy ? text('loading') : text('preview_action')}
      </Button>
      {current?.error && (
        <p role="alert" className="error-box">
          {current.error}
        </p>
      )}
      {current?.data && <PreviewResult data={current.data} />}
    </section>
  );
}

function PreviewResult({ data }: { data: GuardPreview }) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  return (
    <div className={styles.result} role="status">
      <strong>{text(`outcome_${data.outcome}`)}</strong>
      <dl>
        <dt>{text('upstream_model')}</dt>
        <dd>
          <code>{data.upstream_model}</code>
        </dd>
        <dt>{text('match-model')}</dt>
        <dd>{text(`verdict_${data.verdict.model}`)}</dd>
        <dt>{text('state_length')}</dt>
        <dd>{text(`verdict_${data.verdict.state}`)}</dd>
        <dt>{text('public_model')}</dt>
        <dd>
          <code>
            {data.outcome === 'blocked' ? text('outcome_blocked') : data.response_model || '—'}
          </code>
        </dd>
        <dt>{text('rule')}</dt>
        <dd>
          {data.policy.rule
            ? `#${data.policy.rule} ${data.policy.rule_name ?? ''}`
            : text('defaults')}
        </dd>
        <dt>{text('resource_scope')}</dt>
        <dd>{text(data.managed ? 'resource_managed' : 'resource_unmanaged')}</dd>
      </dl>
      {data.verdict.reasons.map((reason) => (
        <p key={reason}>{text(`reason_${reason}`)}</p>
      ))}
      <details>
        <summary>{text('sources')}</summary>
        <pre>
          {JSON.stringify(
            {
              sources: data.policy.sources,
              resource_acceptance: data.resource_acceptance,
            },
            null,
            2
          )}
        </pre>
      </details>
    </div>
  );
}
