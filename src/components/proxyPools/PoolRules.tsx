import { useState, type Dispatch, type KeyboardEvent, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigSummary, ConfigTable, ConfigTableRow } from '@/components/config/ConfigTable';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { IconChevronDown, IconChevronUp, IconPlus, IconTrash2, IconX } from '@/components/ui/icons';
import type { ProxyPool, ProxyRuleTarget } from '@/types';
import {
  DIRECT_TARGET_VALUE,
  createRuleDraftId,
  poolTargetValue,
  type ProxyRuleDraft,
} from './proxyRuleDraft';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

function PriorityEditor({
  values,
  onChange,
  disabled,
}: {
  values: number[];
  onChange: (values: number[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');

  const add = () => {
    if (disabled || !draft.trim()) return;
    const value = Number(draft);
    if (!Number.isSafeInteger(value) || values.includes(value)) return;
    onChange([...values, value]);
    setDraft('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  };

  return (
    <div className={styles.priorityEditor}>
      <div className={styles.chipList}>
        {values.map((value) => (
          <span key={value} className={styles.chip}>
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((item) => item !== value))}
              disabled={disabled}
              title={t('proxy_pools.remove_priority')}
              aria-label={t('proxy_pools.remove_priority')}
            >
              <IconX size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className={styles.priorityInputRow}>
        <input
          className="input"
          type="number"
          step="1"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label={t('proxy_pools.rule_credential_priorities')}
          placeholder="-1, 0, 1"
          disabled={disabled}
        />
        <Button variant="secondary" size="sm" onClick={add} disabled={disabled || !draft.trim()}>
          <IconPlus size={14} />
          {t('common.add')}
        </Button>
      </div>
    </div>
  );
}

function RuleTargetsEditor({
  targets,
  pools,
  schemaVersion,
  onChange,
  disabled,
}: {
  targets: ProxyRuleTarget[];
  pools: ProxyPool[];
  schemaVersion: number;
  onChange: (targets: ProxyRuleTarget[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [candidate, setCandidate] = useState('');
  const selectedPools = new Set(targets.map((target) => target.pool).filter(Boolean));
  const hasDirect = targets.some((target) => target.direct);
  const availableOptions = [
    ...pools
      .filter((pool) => !selectedPools.has(pool.name))
      .map((pool) => ({ value: poolTargetValue(pool.name), label: pool.name })),
    ...(!hasDirect
      ? [{ value: DIRECT_TARGET_VALUE, label: t('proxy_pools.rule_target_direct') }]
      : []),
  ];

  const selectedCandidate = availableOptions.some((option) => option.value === candidate)
    ? candidate
    : '';

  if (schemaVersion < 2) {
    return (
      <>
        <Select
          ariaLabel={t('proxy_pools.rule_pool')}
          value={targets[0]?.pool ?? ''}
          options={pools.map((pool) => ({ value: pool.name, label: pool.name }))}
          onChange={(pool) => onChange([{ pool, priority: 0 }])}
          disabled={disabled}
        />
        <span className={styles.fieldHint}>{t('proxy_pools.legacy_rule_targets_hint')}</span>
      </>
    );
  }

  const addTarget = () => {
    if (!selectedCandidate) return;
    onChange([
      ...targets,
      selectedCandidate === DIRECT_TARGET_VALUE
        ? { direct: true, priority: 0 }
        : {
            pool: selectedCandidate.slice('target:pool:'.length),
            priority: 0,
          },
    ]);
    setCandidate('');
  };

  return (
    <div className={styles.ruleTargetsEditor}>
      <div className={styles.ruleTargetList}>
        {targets.map((target, targetIndex) => (
          <div
            key={target.direct ? DIRECT_TARGET_VALUE : poolTargetValue(target.pool ?? '')}
            className={styles.ruleTargetItem}
          >
            <strong>
              {target.direct ? t('proxy_pools.rule_target_direct') : target.pool || '-'}
            </strong>
            <label>
              <span>{t('proxy_pools.rule_target_priority')}</span>
              <input
                className="input"
                type="number"
                step="1"
                value={target.priority ?? 0}
                aria-label={t('proxy_pools.rule_target_priority_for', {
                  target: target.direct ? t('proxy_pools.rule_target_direct') : target.pool,
                })}
                onChange={(event) => {
                  const priority = Number(event.target.value);
                  if (!Number.isSafeInteger(priority)) return;
                  onChange(
                    targets.map((item, itemIndex) =>
                      itemIndex === targetIndex ? { ...item, priority } : item
                    )
                  );
                }}
                disabled={disabled}
              />
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(targets.filter((_, index) => index !== targetIndex))}
              disabled={disabled}
              title={t('proxy_pools.remove_rule_target')}
              aria-label={t('proxy_pools.remove_rule_target')}
            >
              <IconTrash2 size={14} />
            </Button>
          </div>
        ))}
      </div>
      <div className={styles.ruleTargetAdd}>
        <Select
          ariaLabel={t('proxy_pools.select_rule_target')}
          value={selectedCandidate}
          options={availableOptions}
          onChange={setCandidate}
          placeholder={t('proxy_pools.select_rule_target')}
          disabled={disabled || availableOptions.length === 0}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={addTarget}
          disabled={disabled || !selectedCandidate}
        >
          <IconPlus size={14} />
          {t('common.add')}
        </Button>
      </div>
    </div>
  );
}

type PoolRulesProps = {
  pools: ProxyPool[];
  rules: ProxyRuleDraft[];
  setRules: Dispatch<SetStateAction<ProxyRuleDraft[]>>;
  providerOptions: string[];
  rulesSchemaVersion: number;
  rulesEditable: boolean;
  rulesDirty: boolean;
  savingRules: boolean;
  disabled: boolean;
  saveRules: () => Promise<void>;
};

export function PoolRules({
  pools,
  rules,
  setRules,
  providerOptions,
  rulesSchemaVersion,
  rulesEditable,
  rulesDirty,
  savingRules,
  disabled,
  saveRules,
}: PoolRulesProps) {
  const { t } = useTranslation();
  const addRule = () => {
    setRules((current) => [
      ...current,
      {
        clientId: createRuleDraftId(),
        name: '',
        targets: pools[0] ? [{ pool: pools[0].name, priority: 0 }] : [],
        providers: [],
        priorities: [],
      },
    ]);
  };

  const updateRule = (clientId: string, patch: Partial<ProxyRuleDraft>) => {
    setRules((current) =>
      current.map((rule) => (rule.clientId === clientId ? { ...rule, ...patch } : rule))
    );
  };

  const moveRule = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= rules.length) return;
    setRules((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  return (
    <section className={styles.viewSection}>
      <div className={styles.sectionHeader}>
        <div>
          <h2>{t('proxy_pools.rules_title')}</h2>
          {rulesDirty && <span className={styles.draftMark}>{t('proxy_workspace.unsaved')}</span>}
        </div>
        <div className={styles.rowActions}>
          <Button
            variant="secondary"
            onClick={addRule}
            disabled={disabled || !rulesEditable || (rulesSchemaVersion < 2 && pools.length === 0)}
          >
            <IconPlus size={16} />
            {t('proxy_pools.add_rule')}
          </Button>
          <Button
            onClick={() => void saveRules()}
            loading={savingRules}
            disabled={disabled || !rulesEditable || !rulesDirty}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
      {!rulesEditable ? (
        <div className={styles.compatibilityNotice}>
          {t('proxy_pools.legacy_rule_targets_blocked')}
        </div>
      ) : null}
      <details className={styles.help}>
        <summary>{t('proxy_workspace.rule_order')}</summary>
        <p>{t('proxy_pools.first_match_notice')}</p>
        <p>{t('proxy_pools.rules_description')}</p>
        {rulesSchemaVersion >= 2 && <p>{t('proxy_pools.rule_targets_hint')}</p>}
      </details>
      {rules.length === 0 ? (
        <div className={styles.emptyState}>{t('proxy_pools.rules_empty')}</div>
      ) : (
        <ConfigTable
          numbered
          label={t('proxy_pools.rules_title')}
          columns={[
            t('config_management.visual.common.rule_column'),
            t('config_management.visual.common.match_column'),
            t('proxy_pools.rule_targets'),
            t('config_management.visual.common.actions'),
          ]}
        >
          {rules.map((rule, index) => {
            const providers = rule.providers ?? [];
            const unknownProviders = providers.filter(
              (provider) => !providerOptions.includes(provider as (typeof providerOptions)[number])
            );
            return (
              <ConfigTableRow
                key={rule.clientId}
                title={rule.name || `#${index + 1}`}
                initialExpanded={!rule.name || !rule.targets.length}
                labels={[
                  t('config_management.visual.common.rule_column'),
                  t('config_management.visual.common.match_column'),
                  t('proxy_pools.rule_targets'),
                ]}
                cells={[
                  <strong>#{index + 1}</strong>,
                  <ConfigSummary
                    entries={[
                      [t('proxy_pools.rule_name'), rule.name],
                      ['providers', providers.join(', ')],
                      ['priorities', rule.priorities?.join(', ')],
                    ]}
                  />,
                  <ConfigSummary
                    entries={rule.targets.map((target) => [
                      String(target.priority ?? 0),
                      target.direct ? t('proxy_pools.rule_target_direct') : target.pool,
                    ])}
                  />,
                ]}
                actions={
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('proxy_pools.move_up')}
                      title={t('proxy_pools.move_up')}
                      disabled={disabled || !rulesEditable || index === 0}
                      onClick={() => moveRule(index, -1)}
                    >
                      <IconChevronUp size={15} />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('proxy_pools.move_down')}
                      title={t('proxy_pools.move_down')}
                      disabled={disabled || !rulesEditable || index === rules.length - 1}
                      onClick={() => moveRule(index, 1)}
                    >
                      <IconChevronDown size={15} />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('common.delete')}
                      title={t('common.delete')}
                      disabled={disabled || !rulesEditable}
                      onClick={() =>
                        setRules((current) =>
                          current.filter((item) => item.clientId !== rule.clientId)
                        )
                      }
                    >
                      <IconTrash2 size={15} />
                    </Button>
                  </>
                }
              >
                <div className={styles.ruleFields}>
                  <Input
                    label={t('proxy_pools.rule_name')}
                    value={rule.name}
                    onChange={(event) => updateRule(rule.clientId, { name: event.target.value })}
                    disabled={disabled || !rulesEditable}
                  />
                  <div className="form-group">
                    <label>{t('proxy_pools.rule_targets')}</label>
                    <RuleTargetsEditor
                      targets={rule.targets}
                      pools={pools}
                      schemaVersion={rulesSchemaVersion}
                      onChange={(targets) => updateRule(rule.clientId, { targets })}
                      disabled={disabled || !rulesEditable}
                    />
                  </div>
                  <div className={styles.ruleWideField}>
                    <label>{t('proxy_pools.rule_providers')}</label>
                    <div className={styles.providerChoices}>
                      {[...providerOptions, ...unknownProviders].map((provider) => (
                        <SelectionCheckbox
                          key={provider}
                          checked={providers.includes(provider)}
                          label={provider}
                          onChange={(checked) =>
                            updateRule(rule.clientId, {
                              providers: checked
                                ? [...providers, provider]
                                : providers.filter((item) => item !== provider),
                            })
                          }
                          disabled={disabled || !rulesEditable}
                        />
                      ))}
                    </div>
                    <span className={styles.fieldHint}>
                      {t('proxy_pools.providers_empty_hint')}
                    </span>
                  </div>
                  <div className={styles.ruleWideField}>
                    <label>{t('proxy_pools.rule_credential_priorities')}</label>
                    <PriorityEditor
                      values={rule.priorities ?? []}
                      onChange={(priorities) => updateRule(rule.clientId, { priorities })}
                      disabled={disabled || !rulesEditable}
                    />
                    <span className={styles.fieldHint}>
                      {t('proxy_pools.priorities_empty_hint')}
                    </span>
                  </div>
                </div>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      )}
    </section>
  );
}
