import { useEffect, useId, useState } from 'react';
import { authFilesApi } from '@/services/api/authFiles';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import {
  tierPolicies,
  inheritedTier,
  validTierModel,
  setModelTier,
  type TierFields,
  type TierPolicy,
} from '@/utils/serviceTierPolicy';
import { ServiceTierPreview } from './ServiceTierPreview';
import styles from './ServiceTierPolicy.module.scss';

type Selection = {
  id?: string;
  value?: TierPolicy | null;
  onChange: (value: TierPolicy) => void;
  disabled?: boolean;
  inheritLabel?: string;
  label?: string;
};
export function TierSelect({ id, value, onChange, disabled, inheritLabel, label }: Selection) {
  const { t } = useTranslation();
  return (
    <Select
      id={id}
      fullWidth
      ariaLabel={label ?? t('tier_policy.title')}
      disabled={disabled}
      value={value || 'inherit'}
      options={tierPolicies.map((v) => ({
        value: v,
        label: v === 'inherit' && inheritLabel ? inheritLabel : t('tier_policy.' + v),
      }))}
      onChange={(v) => onChange(v as TierPolicy)}
    />
  );
}

type Props = {
  fields: TierFields;
  parent?: TierFields;
  priority?: number | null;
  onChange: (fields: TierFields) => void;
  disabled?: boolean;
};
function useInheritLabel({ fields, parent, priority }: Props, model?: string) {
  const { t } = useTranslation();
  const routing = useConfigStore((s) => s.config?.raw?.routing) as Parameters<
    typeof inheritedTier
  >[0];
  const choice = inheritedTier(routing, Number(priority ?? 0), fields, parent, model);
  if (!choice) return t('tier_policy.inherit_legacy');
  return [
    t('tier_policy.inherit'),
    t('tier_policy.source_' + choice.source) +
      (choice.source === 'priority' ? ' ' + (priority ?? 0) : ''),
    t('tier_policy.' + choice.value),
  ].join(' · ');
}

export function TierModelSelect({ model, ...props }: Props & { model: string }) {
  const { t } = useTranslation();
  const name = model.trim();
  const inherit = useInheritLabel(props, name);
  if (!validTierModel(name)) return null;
  const value = props.fields['service-tier-models']?.[name];
  return (
    <div className={styles.row}>
      <span title={name}>
        {t('tier_policy.model')} · {name}
      </span>
      <TierSelect
        label={t('tier_policy.title') + ' · ' + name}
        disabled={props.disabled}
        inheritLabel={inherit}
        value={typeof value === 'string' ? value : 'inherit'}
        onChange={(v) => props.onChange(setModelTier(props.fields, name, v))}
      />
    </div>
  );
}

type TierEditorProps = Props & {
  suggestions?: string[];
  authName?: string;
  configId?: string;
  connection?: ApiClientConnectionSnapshot;
};

export function TierEditor(props: TierEditorProps) {
  const generation = useAuthStore((s) => s.connectionGeneration);
  const key = JSON.stringify([generation, props.authName, props.configId]);
  return <CredentialTierEditor key={key} {...props} />;
}

function CredentialTierEditor({
  suggestions = [],
  authName,
  configId,
  connection,
  ...props
}: TierEditorProps) {
  const { t } = useTranslation();
  const list = useId();
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const supported = useConfigStore(
    (s) => s.config?.raw?.['service-tier-preview-supported'] === true
  );
  const target =
    supported && (configId ? { config_id: configId } : authName ? { name: authName } : undefined);
  const active = Boolean(expanded || (target && previewing));
  const [catalog, setCatalog] = useState<{ name: string; models: string[] }>();
  useEffect(() => {
    if (!active || !authName || catalog?.name === authName) return;
    const controller = new AbortController();
    authFilesApi
      .getModelsForAuthFile(authName, connection, controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted)
          setCatalog({
            name: authName,
            models: entries.map((m) => m.upstream_id || m.id).filter(Boolean),
          });
      })
      .catch(() => {
        /* Manual IDs remain available for credentials without a registered catalog. */
      });
    return () => controller.abort();
  }, [active, authName, connection, catalog?.name]);
  const { fields, disabled, onChange } = props;
  const models = Object.keys(fields['service-tier-models'] ?? {});
  const policy = fields['service-tier-policy'];
  const inherit = useInheritLabel(props);
  const model = draft.trim();
  const invalid = !!model && !validTierModel(model);
  const exists = models.includes(model);
  return (
    <div className={styles.editor}>
      <div className="form-group">
        <label>{t('tier_policy.title')}</label>
        <TierSelect
          value={policy}
          disabled={disabled}
          inheritLabel={inherit}
          onChange={(v) =>
            onChange({ ...fields, 'service-tier-policy': v === 'inherit' ? null : v })
          }
        />
      </div>
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>{t('tier_policy.exceptions', { count: models.length })}</summary>
        {expanded && (
          <>
            <div className="hint">{t('tier_policy.hint')}</div>
            {models.map((id) => (
              <TierModelSelect key={id} model={id} {...props} />
            ))}
            <div className={styles.row}>
              <Input
                list={list}
                disabled={disabled}
                value={draft}
                aria-label={t('tier_policy.search')}
                placeholder={t('tier_policy.search')}
                onChange={(e) => setDraft(e.target.value)}
                error={invalid ? t('tier_policy.invalid') : undefined}
              />
              <TierSelect
                disabled={disabled || !model || invalid || exists}
                label={t('tier_policy.add')}
                inheritLabel={exists ? t('tier_policy.exists') : t('tier_policy.add')}
                value="inherit"
                onChange={(v) => {
                  if (v !== 'inherit' && validTierModel(model) && !exists) {
                    onChange(setModelTier(fields, model, v));
                    setDraft('');
                  }
                }}
              />
            </div>
          </>
        )}
      </details>
      {target && (
        <details onToggle={(e) => setPreviewing(e.currentTarget.open)}>
          <summary>{t('tier_preview.title')}</summary>
          {previewing && (
            <ServiceTierPreview
              target={target}
              list={list}
              connection={connection}
              initialModel={
                validTierModel(model) ? model : models.length === 1 ? models[0] : undefined
              }
            />
          )}
        </details>
      )}
      {active && (
        <datalist id={list}>
          {[
            ...new Set(
              [
                ...models,
                ...suggestions,
                ...(catalog && catalog.name === authName ? catalog.models : []),
              ].filter(Boolean)
            ),
          ].map((m) => (
            <option value={m} key={m} />
          ))}
        </datalist>
      )}
    </div>
  );
}

export function TierSummary({
  file,
}: {
  file: { service_tier_policy?: string; service_tier_models_count?: number };
}) {
  const { t } = useTranslation();
  const value = file.service_tier_policy;
  const count = file.service_tier_models_count ?? 0;
  if (!value && !count) return null;
  return (
    <div className={styles.summary}>
      <span>{t('tier_policy.title')}</span>
      {[value ? t('tier_policy.' + value) : '', count ? t('tier_policy.exceptions', { count }) : '']
        .filter(Boolean)
        .join(' · ')}
    </div>
  );
}
