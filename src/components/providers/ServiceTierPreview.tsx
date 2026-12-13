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
import { IconChevronRight } from '@/components/ui/icons';
import { validTierModel, tierModelId, type TierFields } from '@/utils/serviceTierPolicy';
import styles from './ServiceTierPreview.module.scss';

type Props = {
  target: TierTarget;
  connection?: ApiClientConnectionSnapshot;
  list: string;
  initialModel?: string;
  draft?: { fields: TierFields; parent?: TierFields; priority?: number | null };
};

function validPreviewModel(value: string) {
  return !/[\s\0]/.test(value) && validTierModel(tierModelId(value));
}

function tierLabel(tier: ClientTier, standard: string) {
  if (tier === 'default') return standard + ' · default';
  if (tier === 'priority') return 'Fast · priority';
  return tier;
}

export function ServiceTierPreview({ target, connection, list, initialModel, draft }: Props) {
  const { t } = useTranslation();
  const selector = useId();
  const [model, setModel] = useState(initialModel ?? '');
  const [alias, setAlias] = useState('');
  const [tier, setTier] = useState<ClientTier | ''>('');
  const [preview, setPreview] = useState<{ result: ServiceTierResult; draftKey: string }>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const input = model.trim(),
    requested = alias.trim();
  const upstream = tierModelId(input);
  // Only compare the relevant draft inputs locally. The server always evaluates saved settings.
  const draftKey = JSON.stringify([
    draft?.priority,
    draft?.fields['service-tier-policy'],
    draft?.fields['service-tier-models']?.[upstream],
    draft?.parent?.['service-tier-policy'],
    draft?.parent?.['service-tier-models']?.[upstream],
  ]);
  const valid = validPreviewModel(input) && (!requested || validPreviewModel(requested));
  useEffect(() => () => request.current?.abort(), []);
  const reset = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setFailure('');
    setPreview(undefined);
  };
  const refresh = async () => {
    if (!valid || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailure('');
    setPreview(undefined);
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
      if (!controller.signal.aborted) setPreview({ result, draftKey });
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
                label: tierLabel(value, t('tier_saved.standard')),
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
        {preview && (
          <TierResult
            data={preview.result}
            model={upstream}
            draftChanged={preview.draftKey !== draftKey}
          />
        )}
      </div>
    </div>
  );
}

function TierResult({
  data,
  model,
  draftChanged,
}: {
  data: ServiceTierResult;
  model: string;
  draftChanged: boolean;
}) {
  const { t } = useTranslation();
  const scope = (key: string) =>
    key === 'priority'
      ? t('settings_hub.priority', { value: data.priority })
      : t('tier_policy.source_' + key);
  return (
    <details className={styles.result}>
      <summary className={styles.outbound}>
        <span className={styles.saved}>{t('tier_saved.label')}</span>
        <span>{model}</span>
        <span>{t('tier_preview.outbound')}</span>
        <strong>
          {data.outbound_status === 'set'
            ? tierLabel(data.outbound_tier, t('tier_saved.standard'))
            : t('tier_preview.' + data.outbound_status)}
        </strong>
        {data.source !== 'inherit' && (
          <span>
            {scope(data.source)} · {t('tier_policy.' + data.policy)}
          </span>
        )}
        <span className={styles.chain}>
          {t('tier_preview.chain')} <IconChevronRight size={14} />
        </span>
        {draftChanged && <span className={styles.draft}>{t('tier_saved.draft')}</span>}
        {data.reason !== 'forced' && (
          <span className={styles.reason}>{t('tier_preview.reason_' + data.reason)}</span>
        )}
      </summary>
      <dl className={styles.layers}>
        {data.layers.map((l, index) => {
          const parent = data.layers.slice(index + 1).find((layer) => layer.policy !== 'inherit');
          return (
            <div key={l.source} data-selected={l.selected}>
              <dt>{scope(l.source)}</dt>
              <dd>
                {l.selected && <span>{t('tier_preview.used')}</span>}
                {l.policy !== 'inherit'
                  ? t('tier_policy.' + l.policy)
                  : parent
                    ? t('tier_policy.follow_source', {
                        source: scope(parent.source),
                        value: t('tier_policy.' + parent.policy),
                      })
                    : t('tier_policy.inherit_legacy')}
              </dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}
