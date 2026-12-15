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
  tierModelId,
  setModelTier,
  type TierFields,
  type TierPolicy,
} from '@/utils/serviceTierPolicy';
import { ServiceTierPreview } from './ServiceTierPreview';
import { IconChevronRight } from '@/components/ui/icons';
import type { TierRows } from '@/hooks/useTierModelRows';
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
  rows?: TierRows;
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
  if (!choice) return t('tier_policy.follow_global', { value: t('tier_policy.inherit_legacy') });
  return t('tier_policy.follow_source', {
    source:
      t('tier_policy.source_' + choice.source) +
      (choice.source === 'priority' ? ' ' + (priority ?? 0) : ''),
    value: t('tier_policy.' + choice.value),
  });
}

export function TierModelSelect({
  model,
  index,
  ...props
}: Props & { model: string; index?: number }) {
  const { t } = useTranslation();
  const name = tierModelId(model);
  const row = props.rows?.get(name);
  const inherit = useInheritLabel(props, name);
  if (!validTierModel(name) || (row && row.index !== index)) return null;
  const value = props.fields['service-tier-models']?.[name];
  return (
    <div className={styles.row}>
      <span title={name}>
        {t('tier_policy.model')}{index === undefined && ' · ' + name}
      </span>
      <TierSelect
        id={row?.id}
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
  const model = tierModelId(draft);
  const invalid = Boolean(draft.trim()) && (!validTierModel(model) || /\s/.test(draft.trim()));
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
            {models.map((id) => {
              const base = tierModelId(id);
              const value = fields['service-tier-models']?.[id];
              if (base !== id)
                return (
                  <div key={id} className={styles.legacy}>
                    <span>{t('tier_model.original', { id, base })}</span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onChange(setModelTier(fields, id, 'inherit'))}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                );
              const row = props.rows?.get(id);
              if (!row) return <TierModelSelect key={id} model={id} {...props} />;
              return (
                <button
                  type="button"
                  className={styles.modelLink}
                  key={id}
                  disabled={disabled}
                  aria-controls={row.id}
                  onClick={() => {
                    const control = document.getElementById(row.id);
                    if (!control) return;
                    for (let node = control.parentElement; node; node = node.parentElement) {
                      if (node instanceof HTMLDetailsElement) node.open = true;
                    }
                    control.focus({ preventScroll: true });
                    control.scrollIntoView?.({ block: 'center' });
                  }}
                >
                  <span>{id}</span>
                  <span>
                    {t('tier_policy.' + value)} <IconChevronRight size={14} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
            <div className={styles.row}>
              <Input
                list={list}
                disabled={disabled}
                value={draft}
                aria-label={t('tier_policy.search')}
                placeholder={t('tier_policy.search')}
                onChange={(e) => setDraft(e.target.value)}
                error={invalid ? t('tier_policy.invalid') : undefined}
                hint={
                  !invalid && draft.trim() !== model
                    ? t('tier_model.resolved', { model })
                    : undefined
                }
              />
              <TierSelect
                disabled={disabled || !model || invalid || exists}
                label={t('tier_policy.add')}
                inheritLabel={exists ? t('tier_policy.exists') : t('tier_policy.add')}
                value="inherit"
                onChange={(v) => {
                  if (v !== 'inherit' && !invalid && validTierModel(model) && !exists) {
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
              draft={{ fields, parent: props.parent, priority: props.priority }}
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
