import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import {
  previewServiceTier,
  previewChoices,
  type ClientTier,
  type TierTarget,
  type ServiceTierResult,
} from '@/services/api/serviceTier';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { validTierModel, tierModelId } from '@/utils/serviceTierPolicy';
import styles from './ServiceTierPreview.module.scss';

type Props = {
  target: TierTarget;
  connection?: ApiClientConnectionSnapshot;
  list: string;
  initialModel?: string;
};

function validPreviewModel(value: string) {
  return !/[\s\0]/.test(value) && validTierModel(tierModelId(value));
}

export function ServiceTierPreview({ target, connection, list, initialModel }: Props) {
  const { t } = useTranslation();
  const selector = useId();
  const [model, setModel] = useState(initialModel ?? '');
  const [alias, setAlias] = useState('');
  const [tier, setTier] = useState<ClientTier | ''>('');
  const [data, setData] = useState<ServiceTierResult>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const input = model.trim(),
    requested = alias.trim();
  const valid = validPreviewModel(input) && (!requested || validPreviewModel(requested));
  useEffect(() => () => request.current?.abort(), []);
  const reset = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setFailure('');
    setData(undefined);
  };
  const refresh = async () => {
    if (!valid || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailure('');
    setData(undefined);
    try {
      const result = await previewServiceTier(
        connection ?? apiClient.captureConnection(),
        {
          ...target,
          model: input,
          requested_model: requested || undefined,
          service_tier: tier || undefined,
        },
        controller.signal
      );
      if (!controller.signal.aborted) setData(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      const failure = error as { status?: number; details?: { code?: string } };
      const code = failure?.details?.code;
      const status = Number(failure?.status);
      if (code === 'tier_preview_key_required') setFailure('key_required');
      else if (code === 'tier_preview_unsupported_provider') setFailure('unsupported');
      else if (code === 'tier_preview_invalid_model') setFailure('invalid_model');
      else setFailure(status === 404 ? 'missing' : status === 400 ? 'invalid' : 'failed');
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  };
  return (
    <div className={styles.preview}>
      <p className={styles.scope}>{t('tier_preview.scope')}</p>
      <div className={styles.inputs}>
        <Input
          list={list}
          label={t('tier_preview.model')}
          value={model}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('tier_policy.search')}
          error={input && !validPreviewModel(input) ? t('tier_policy.invalid') : undefined}
          onChange={(e) => {
            reset();
            setModel(e.target.value);
          }}
        />
        <Input
          label={t('tier_preview.requested')}
          value={alias}
          autoComplete="off"
          spellCheck={false}
          error={requested && !validPreviewModel(requested) ? t('tier_policy.invalid') : undefined}
          onChange={(e) => {
            reset();
            setAlias(e.target.value);
          }}
        />
        <div className="form-group">
          <label htmlFor={selector}>{t('tier_preview.client')}</label>
          <Select
            fullWidth
            id={selector}
            ariaLabel={t('tier_preview.client')}
            value={tier || 'omit'}
            onChange={(next) => {
              reset();
              setTier(next === 'omit' ? '' : (next as ClientTier));
            }}
            options={[
              { value: 'omit', label: t('tier_preview.none') },
              ...previewChoices.map((value) => ({
                value,
                label: value === 'priority' ? 'Fast · priority' : value,
              })),
            ]}
          />
        </div>
        <Button
          variant="secondary"
          type="button"
          loading={busy}
          disabled={!valid || busy}
          onClick={() => void refresh()}
        >
          {t('tier_preview.action')}
        </Button>
      </div>
      {failure && (
        <div role="alert" className="error-box">
          {t('tier_preview.' + failure)}
        </div>
      )}
      <div role="status" aria-live="polite">
        {data && <TierResult data={data} model={tierModelId(input)} />}
      </div>
    </div>
  );
}

function TierResult({ data, model }: { data: ServiceTierResult; model: string }) {
  const { t } = useTranslation();
  const scope = (key: string) =>
    key === 'priority'
      ? t('settings_hub.priority', { value: data.priority })
      : t('tier_policy.source_' + key);
  return (
    <div className={styles.result}>
      <div className={styles.outbound}>
        <span>{model}</span>
        <span>{t('tier_preview.outbound')}</span>
        <strong>
          {data.outbound_status === 'set'
            ? data.outbound_tier
            : t('tier_preview.' + data.outbound_status)}
        </strong>
        {data.source !== 'inherit' && (
          <span>
            {scope(data.source)} · {t('tier_policy.' + data.policy)}
          </span>
        )}
      </div>
      {data.reason !== 'forced' && (
        <p className={styles.reason}>{t('tier_preview.reason_' + data.reason)}</p>
      )}
      <details>
        <summary>{t('tier_preview.chain')}</summary>
        <dl className={styles.layers}>
          {data.layers.map((l) => (
            <div key={l.source} data-selected={l.selected}>
              <dt>{scope(l.source)}</dt>
              <dd>
                {l.selected && <span>{t('tier_preview.used')}</span>}
                {t('tier_policy.' + l.policy)}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
