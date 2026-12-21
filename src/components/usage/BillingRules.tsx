import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { CredentialPicker, credentialText, useCredentialNames } from '@/features/credentialNames';
import { displayNames, lookupUrl, type Directory } from '@/features/credentialNames/names';
import { Pager } from '@/components/ui/Pager';
import { apiClient } from '@/services/api/client';
import type { UsageBilling, UsageBillingUpdate, UsageBillingSwitches } from '@/types';
import {
  billingFields,
  billingSetting,
  normalizeBilling,
  sameBilling,
  type BillingField,
  type OverrideScope,
} from '@/utils/usage/billing';
import styles from './BillingRules.module.scss';
import pageStyles from '@/styles/views/UsagePage.module.scss';

const pageSize = 10;
const labels = {
  'long-context': 'usage_stats.billing_long',
  accelerated: 'usage_stats.billing_accelerated',
} as const;

interface Props extends UsageBillingUpdate {
  disabled: boolean;
  saving: boolean;
  onSave: (update: UsageBillingUpdate) => Promise<'saved' | 'conflict' | 'failed' | undefined>;
  onReload: () => Promise<void>;
}

// The shared label hook returns names only. When priority rules exist, use the
// same directory response for names and current priorities in one page request.
function useRuleCredentials(indexes: string[], withPriority: boolean, snapshot: UsageBilling) {
  const names = useCredentialNames(withPriority ? [] : indexes);
  const key = withPriority && indexes.length ? JSON.stringify(indexes) : '';
  const [page, setPage] = useState<{ key: string; snapshot: UsageBilling; data?: Directory }>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiClient
      .postAtConnection<Directory>(
        apiClient.captureConnection(),
        lookupUrl,
        { indexes: JSON.parse(key) },
        { signal }
      )
      .then((data) => {
        if (!signal.aborted) setPage({ key, snapshot, data });
      })
      .catch(() => {
        if (!signal.aborted) setPage({ key, snapshot });
      });
    return () => controller.abort();
  }, [key, snapshot]);
  const ready = page?.key === key && page.snapshot === snapshot;
  const current = ready ? page.data?.names : undefined;
  const directoryNames = useMemo(() => displayNames(current), [current]);
  return {
    names: withPriority ? directoryNames : names,
    current,
    loading: Boolean(key && !ready),
  };
}

function RuleList({
  billing,
  snapshot,
  scope,
  disabled,
  onChange,
}: {
  billing: UsageBilling;
  snapshot: UsageBilling;
  scope: OverrideScope;
  disabled: boolean;
  onChange: (billing: UsageBilling) => void;
}) {
  const { t } = useTranslation();
  const credential = scope === 'credentials';
  const title = t(
    credential ? 'usage_stats.billing_credentials' : 'usage_stats.billing_priorities'
  );
  const [number, setNumber] = useState('');
  const [selectedPage, setPage] = useState(1);
  const entries = billing[scope];
  const ids = useMemo(() => {
    const keys = Object.keys(entries ?? {});
    return credential ? keys.sort() : keys.sort((a, b) => Number(a) - Number(b));
  }, [entries, credential]);
  const page = Math.max(1, Math.min(selectedPage, Math.ceil(ids.length / pageSize)));
  const visible = ids.slice((page - 1) * pageSize, page * pageSize);
  const priorityFields = useMemo(() => {
    const fields = new Set<BillingField>();
    if (credential) {
      for (const rule of Object.values(billing.priorities ?? {})) {
        for (const field of billingFields) if (rule[field] !== undefined) fields.add(field);
      }
    }
    return fields;
  }, [billing.priorities, credential]);
  const { names, current, loading } = useRuleCredentials(
    credential ? visible : [],
    priorityFields.size > 0,
    snapshot
  );

  const update = (id: string, rule?: Partial<UsageBillingSwitches>) => {
    const next = Object.assign(Object.create(null) as NonNullable<typeof entries>, entries);
    if (rule) next[id] = rule;
    else delete next[id];
    onChange({ ...billing, [scope]: next });
  };

  const add = (id: string) => {
    if (!id) return;
    const exists = ids.includes(id);
    if (!exists) update(id, {});
    const position = ids.filter((key) => (credential ? key < id : Number(key) < Number(id))).length;
    setPage(1 + Math.floor(position / pageSize));
    setNumber('');
  };
  const validNumber =
    /^-?\d+$/.test(number) && Number(number) >= -2147483648 && Number(number) <= 2147483647;

  return (
    <section className={styles.list} aria-label={title}>
      <div className={styles.toolbar}>
        <h4>
          {title} ({ids.length})
        </h4>
        {credential ? (
          <CredentialPicker
            label={t('usage_stats.billing_pick')}
            placeholder={t('credential_picker.search')}
            value=""
            onChange={add}
            disabled={disabled}
          />
        ) : (
          <form
            className={styles.add}
            onSubmit={(event) => {
              event.preventDefault();
              if (validNumber && !disabled) add(String(Number(number)));
            }}
          >
            <input
              className="input"
              type="number"
              step="1"
              aria-label={t('usage_stats.billing_priority')}
              placeholder={t('usage_stats.billing_priority')}
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              disabled={disabled}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={!validNumber || disabled}>
              {t('common.add')}
            </Button>
          </form>
        )}
      </div>
      {visible.map((id) => {
        const rule = entries?.[id] ?? {};
        const priority = credential ? current?.[id]?.priority : Number(id);
        const name = credential
          ? credentialText(id, names)
          : t('usage_stats.billing_priority_name', { priority });
        const setField = (field: BillingField, value: string) => {
          const next = { ...rule };
          if (value === '') delete next[field];
          else next[field] = value === 'on';
          update(id, next);
        };
        return (
          <div key={id} role="group" aria-label={name} className={styles.row}>
            <div className={styles.identity}>
              <strong title={credential ? id : undefined}>{name}</strong>
              {credential && current?.[id] && (
                <small>
                  {[
                    current[id].provider,
                    priority !== undefined
                      ? t('usage_stats.billing_priority_name', { priority })
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
            </div>
            {billingFields.map((field) => {
              const setting = billingSetting(billing, field, priority, credential ? id : undefined);
              const unknown =
                priorityFields.has(field) && priority === undefined && rule[field] === undefined;
              const source =
                setting.source === 'global'
                  ? t('usage_stats.billing_global')
                  : setting.source === 'priority'
                    ? t('usage_stats.billing_priority_name', { priority })
                    : t('usage_stats.billing_credential');
              const value = rule[field];
              return (
                <label className={styles.field} key={field}>
                  <span>{t(labels[field])}</span>
                  <select
                    className="input"
                    aria-label={t(labels[field])}
                    value={value === undefined ? '' : value ? 'on' : 'off'}
                    disabled={disabled}
                    onChange={(event) => setField(field, event.target.value)}
                  >
                    <option value="">{t('usage_stats.billing_inherit')}</option>
                    <option value="on">{t('usage_stats.billing_on')}</option>
                    <option value="off">{t('usage_stats.billing_off')}</option>
                  </select>
                  <small>
                    {unknown
                      ? t(loading ? 'common.loading' : 'usage_stats.billing_unknown')
                      : t('usage_stats.billing_effective', {
                          value: t(
                            setting.enabled ? 'usage_stats.billing_on' : 'usage_stats.billing_off'
                          ),
                          source,
                        })}
                  </small>
                </label>
              );
            })}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => update(id)}
            >
              {t('usage_stats.billing_remove')}
            </Button>
          </div>
        );
      })}
      <Pager page={page} size={pageSize} total={ids.length} onPage={setPage} />
    </section>
  );
}

export function BillingRules({
  billing,
  billing_revision,
  disabled,
  saving,
  onSave,
  onReload,
}: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<UsageBillingUpdate & {
    base: UsageBilling;
    conflict?: boolean;
    reloadFrom?: UsageBilling;
  }>();
  const dirty = useMemo(() => !!draft && !sameBilling(draft.billing, draft.base), [draft]);
  const changed = draft && draft.billing_revision !== billing_revision;
  // A failed reload keeps the previous snapshot. Only a fresh read may discard edits.
  if ((changed && !dirty) || (draft?.reloadFrom && draft.reloadFrom !== billing)) {
    setDraft(undefined);
  }
  const stale = Boolean(draft?.conflict || (!saving && changed));
  const rules = draft?.billing ?? billing;
  const change = (next: UsageBilling) => {
    setDraft({
      billing: next,
      base: draft?.base ?? billing,
      billing_revision: draft?.billing_revision ?? billing_revision,
    });
  };
  const save = async () => {
    if (!draft || !dirty || disabled || stale || saving) return;
    const normalized = normalizeBilling(draft.billing);
    if (!normalized) return;
    const result = await onSave({ billing: normalized, billing_revision: draft.billing_revision });
    if (result === 'saved') setDraft(undefined);
    if (result === 'conflict') setDraft({ ...draft, conflict: true });
  };
  return (
    <div className={pageStyles.pricesList}>
      <div className={pageStyles.priceHeader}>
        <button
          type="button"
          className={pageStyles.subAction}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {t('usage_stats.billing_title')}
          <IconChevronDown size={14} />
        </button>
        {!expanded &&
          billingFields.map((field) => (
            <span key={field}>
              {t(labels[field])} ·{' '}
              {t(rules[field] ? 'usage_stats.billing_on' : 'usage_stats.billing_off')}
            </span>
          ))}
        {dirty && <span>{t('usage_stats.billing_unsaved')}</span>}
      </div>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className={styles.editor}>
            <div className={styles.global}>
              <h4>{t('usage_stats.billing_global')}</h4>
              {billingFields.map((field) => (
                <ToggleSwitch
                  key={field}
                  checked={rules[field]}
                  label={t(labels[field])}
                  disabled={disabled || stale}
                  onChange={(value) => change({ ...rules, [field]: value })}
                />
              ))}
            </div>
            <p className={pageStyles.formHint}>{t('usage_stats.billing_hint')}</p>
            <p className={pageStyles.formHint}>{t('usage_stats.billing_history')}</p>
            {(['priorities', 'credentials'] as const).map((scope) => (
              <RuleList
                key={scope}
                scope={scope}
                billing={rules}
                snapshot={billing}
                disabled={disabled || stale}
                onChange={change}
              />
            ))}
            <div className={styles.actions}>
              {stale ? (
                <>
                  <p role="alert">{t('usage_stats.billing_conflict')}</p>
                  <Button
                    type="button"
                    size="sm"
                    disabled={disabled}
                    onClick={() => {
                      if (draft) setDraft({ ...draft, reloadFrom: billing });
                      void onReload().catch(() => {});
                    }}
                  >
                    {t('usage_stats.billing_reload')}
                  </Button>
                </>
              ) : (
                <>
                  {draft && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => setDraft(undefined)}
                    >
                      {t('common.cancel')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    loading={saving}
                    disabled={!dirty || disabled}
                    onClick={() => void save()}
                  >
                    {t('usage_stats.billing_save')}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
