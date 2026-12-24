import { useMemo, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import { ConfigSummary, ConfigTable, ConfigTableRow } from '@/components/config/ConfigTable';
import { RoutingCredentialPicker } from '@/components/config/RoutingCredentialPicker';
import { TagListEditor } from '@/components/config/ConfigListEditors';
import { Button } from '@/components/ui/Button';
import { makeClientId } from '@/utils/clientId';
import type {
  RoutingPriorityOverrideVisualEntry,
  RoutingSubscriptionOverrideVisualEntry,
} from '@/types/visualConfig';
import { FieldShell, SettingInput, SectionGrid } from '@/features/config/SettingsLayout';
import { getValidationMessage, limitOverrideSummary } from '@/features/config/settingsFields';
import type { SettingsSectionProps } from '@/features/config/settingsTypes';
import styles from '@/components/config/VisualConfigEditor.module.scss';

const MESSAGES = 'config_management.visual.sections.network.priority_subscription_overrides';
const PLAN_TYPES = [
  'free',
  'plus',
  'pro',
  'team',
  'business',
  'enterprise',
  'go',
  'k12',
  'free_workspace',
  'prolite',
  'education',
  'edu',
  'edu_plus',
  'edu_pro',
  'enterprise_cbp_automation',
  'enterprise_cbp_usage_based',
  'finserv',
  'hc',
  'quorum',
  'sci',
] as const;

type SubscriptionRule = RoutingSubscriptionOverrideVisualEntry;

type Props = Pick<
  SettingsSectionProps,
  'providerOptions' | 'disabled' | 'admissionSupported' | 'validationErrors'
> & {
  id?: string;
  selectedIndex?: number;
  focusRequest?: number;
  rule: Pick<RoutingPriorityOverrideVisualEntry, 'clientId' | 'priority' | 'subscriptionOverrides'>;
  savedIds: ReadonlySet<string>;
  onChange: (rules: SubscriptionRule[]) => void;
};

function MatchTags({
  targetId,
  rule,
  field,
  options,
  disabled,
  error,
  onChange,
}: {
  targetId?: string;
  rule: SubscriptionRule;
  field: 'planTypes' | 'providers';
  options: ComponentProps<typeof TagListEditor>['suggestionOptions'];
  disabled: boolean;
  error?: string;
  onChange: (values: string[]) => void;
}) {
  const { t } = useTranslation();
  const inputId =
    targetId ??
    `routing-subscription-${rule.clientId}-${field === 'planTypes' ? 'plan-types' : 'providers'}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const prefix = `${MESSAGES}_${field === 'planTypes' ? 'plan_types' : 'providers'}`;
  const label = t(prefix);
  return (
    <FieldShell
      label={label}
      htmlFor={inputId}
      hint={t(`${prefix}_hint`)}
      hintId={hintId}
      compactHint
      error={error}
      errorId={errorId}
    >
      <TagListEditor
        value={rule[field]}
        disabled={disabled}
        inputId={inputId}
        inputAriaLabel={label}
        ariaDescribedBy={error ? `${hintId} ${errorId}` : hintId}
        ariaInvalid={Boolean(error)}
        placeholder={t(`${prefix}_placeholder`)}
        emptyLabel={t(`${prefix}_empty`)}
        suggestionOptions={options}
        suggestionButtonLabel={t(`${prefix}_choose`)}
        suggestionTitle={t(`${prefix}_choose_title`)}
        suggestionDescription={t(`${prefix}_choose_desc`)}
        onChange={onChange}
      />
    </FieldShell>
  );
}

export function PrioritySubscriptionOverrides({
  id,
  selectedIndex,
  focusRequest,
  rule,
  savedIds,
  providerOptions,
  validationErrors,
  admissionSupported,
  disabled,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const planOptions = useMemo(
    () =>
      PLAN_TYPES.map((value) => ({
        value,
        label: t(`${MESSAGES}_plan_type_${value}`),
      })),
    [t]
  );
  const rows = rule.subscriptionOverrides;
  const title = t(MESSAGES);
  const inherit = t(`${MESSAGES}_inherit_priority`);
  const labels = [
    t('config_management.visual.common.rule_column'),
    t('config_management.visual.common.match_column'),
    t('config_management.visual.common.effect_column'),
  ];

  const add = () =>
    onChange([
      ...rows,
      {
        clientId: makeClientId(),
        providers: [],
        planTypes: [],
        perAuthRequestLimit: '',
        perAuthRequestWindowMinutes: '',
      },
    ]);

  return (
    <div id={id} className={styles.subscriptionOverrideSection}>
      <div className={styles.blockHeaderRow}>
        <div className={styles.fieldCaption}>
          <div className={styles.blockLabel}>{title}</div>
          <ConfigHelp compact title={title} text={t(`${MESSAGES}_hint`)} />
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={add} disabled={disabled}>
          {t(`${MESSAGES}_add`)}
        </Button>
      </div>
      {rows.length === 0 ? (
        <div className={styles.emptyState}>{t(`${MESSAGES}_empty`)}</div>
      ) : (
        <ConfigTable
          numbered
          label={title}
          columns={[...labels, t('config_management.visual.common.actions')]}
        >
          {rows.map((row, index) => {
            const selected = index === selectedIndex;
            const fieldId = (name: string) =>
              selected && id ? `${id}-${index}-${name}` : undefined;
            const path = `routingPriorityOverrides.${rule.clientId}.subscriptionOverrides.${row.clientId}`;
            const planError = getValidationMessage(t, validationErrors?.[`${path}.planTypes`]);
            const credentialsError = getValidationMessage(
              t,
              validationErrors?.[`${path}.credentials`]
            );
            const concurrencyError = getValidationMessage(
              t,
              validationErrors?.[`${path}.perAuthConcurrency`]
            );
            const limitError = getValidationMessage(
              t,
              validationErrors?.[`${path}.perAuthRequestLimit`]
            );
            const windowError = getValidationMessage(
              t,
              validationErrors?.[`${path}.perAuthRequestWindowMinutes`]
            );
            const update = (patch: Partial<SubscriptionRule>) =>
              onChange(
                rows.map((entry) =>
                  entry.clientId === row.clientId ? { ...entry, ...patch } : entry
                )
              );
            const remove = () => onChange(rows.filter((entry) => entry.clientId !== row.clientId));
            const unlimited =
              row.perAuthRequestLimit.trim() !== '' && Number(row.perAuthRequestLimit) === 0;

            return (
              <ConfigTableRow
                key={row.clientId}
                reveal={selected ? focusRequest : undefined}
                title={t(`${MESSAGES}_rule`, { index: index + 1 })}
                initialExpanded={!savedIds.has(row.clientId)}
                invalid={Boolean(
                  planError || credentialsError || concurrencyError || limitError || windowError
                )}
                labels={labels}
                cells={[
                  <strong>#{index + 1}</strong>,
                  <ConfigSummary
                    entries={[
                      ['providers', row.providers.join(', ')],
                      ['plan-types', row.planTypes.join(', ') || t(`${MESSAGES}_plan_types_empty`)],
                      [t('routing_credentials.label'), (row.credentials ?? []).join(', ')],
                    ]}
                  />,
                  <ConfigSummary
                    empty={inherit}
                    entries={[
                      ['per-auth-concurrency', limitOverrideSummary(row.perAuthConcurrency, t)],
                      ['per-auth-request-limit', limitOverrideSummary(row.perAuthRequestLimit, t)],
                      [
                        'per-auth-request-window-minutes',
                        unlimited ? '' : row.perAuthRequestWindowMinutes,
                      ],
                    ]}
                  />,
                ]}
                actions={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    className={styles.destructiveAction}
                    onClick={remove}
                  >
                    {t('config_management.visual.common.delete')}
                  </Button>
                }
              >
                <SectionGrid>
                  <MatchTags
                    rule={row}
                    field="providers"
                    targetId={fieldId('providers')}
                    options={providerOptions}
                    disabled={disabled}
                    onChange={(providers) => update({ providers })}
                  />
                  <MatchTags
                    rule={row}
                    field="planTypes"
                    targetId={fieldId('plan-types')}
                    options={planOptions}
                    disabled={disabled}
                    error={planError}
                    onChange={(planTypes) => update({ planTypes })}
                  />
                </SectionGrid>
                <div id={fieldId('credentials')}>
                  <RoutingCredentialPicker
                    value={row.credentials ?? []}
                    priority={rule.priority}
                    disabled={disabled}
                    error={credentialsError}
                    onChange={(credentials) => update({ credentials })}
                  />
                </div>
                <SectionGrid>
                  {admissionSupported && (
                    <SettingInput
                      id={fieldId('concurrency')}
                      label={t('traffic.credential_limit')}
                      type="number"
                      min={0}
                      value={row.perAuthConcurrency ?? ''}
                      error={concurrencyError}
                      placeholder={t('traffic.inherit')}
                      disabled={disabled}
                      onChange={(e) => update({ perAuthConcurrency: e.target.value })}
                    />
                  )}
                  <SettingInput
                    id={fieldId('limit')}
                    label={t(`${MESSAGES}_limit`)}
                    type="number"
                    min={0}
                    placeholder={inherit}
                    value={row.perAuthRequestLimit}
                    onChange={(event) => update({ perAuthRequestLimit: event.target.value })}
                    disabled={disabled}
                    hint={t(`${MESSAGES}_limit_hint`)}
                    error={limitError}
                  />
                  <SettingInput
                    id={fieldId('window')}
                    label={t(`${MESSAGES}_window`)}
                    type="number"
                    min={1}
                    placeholder={inherit}
                    value={row.perAuthRequestWindowMinutes}
                    onChange={(event) =>
                      update({ perAuthRequestWindowMinutes: event.target.value })
                    }
                    disabled={disabled}
                    hint={t(`${MESSAGES}_window_hint`)}
                    error={windowError}
                  />
                </SectionGrid>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      )}
    </div>
  );
}
