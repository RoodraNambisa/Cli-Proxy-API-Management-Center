import trafficStyles from '@/features/traffic/Traffic.module.scss';
import { QueueFields } from '@/features/traffic/QueueFields';
import { defaultRoutingAdmission, emptyQueue } from '@/features/traffic/types';
import { Link } from 'react-router-dom';
import { useConfigStore } from '@/stores/useConfigStore';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import type { VisualConfigValues } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { SectionGrid, FieldShell, SettingInput } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function RoutingSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  focusTarget,
  admissionSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const hasBoard = useConfigStore((s) => s.config?.raw?.['routing-board-supported'] === true);
  const routingStrategyLabelId = useId();

  const routingStrategyHintId = `${routingStrategyLabelId}-hint`;

  const routingFillFirstRangeError = getValidationMessage(
    t,
    validationErrors?.routingFillFirstRange
  );

  const routingFillFirstPerAuthRpmError = getValidationMessage(
    t,
    validationErrors?.routingFillFirstPerAuthRpm
  );

  const routingAdmission = values.routingAdmission ?? defaultRoutingAdmission();

  const routingPerAuthRequestLimitError = getValidationMessage(
    t,
    validationErrors?.routingPerAuthRequestLimit
  );

  const routingPerAuthRequestWindowMinutesError = getValidationMessage(
    t,
    validationErrors?.routingPerAuthRequestWindowMinutes
  );

  const routingSettingsDirty = hasDirtyConfigField(dirtyFields, [
    'routingStrategy',
    'routingFillFirstRange',
    'routingFillFirstPerAuthRpm',
    'routingAdmission',
    'routingPerAuthRequestLimit',
    'routingPerAuthRequestWindowMinutes',
  ]);

  const routingSettingsErrorCount = [
    validationErrors?.routingAdmission,
    routingFillFirstRangeError,
    routingFillFirstPerAuthRpmError,
    routingPerAuthRequestLimitError,
    routingPerAuthRequestWindowMinutesError,
  ].filter(Boolean).length;
  return (
    <>
      <SettingsDisclosure
        id="config-network-routing"
        title={t('config_management.settings_center.disclosures.routing.title')}
        description={t('config_management.settings_center.disclosures.routing.description')}
        focusTarget={focusTarget}
        targetIds={[
          'config-routing',
          'config-routing-concurrency',
          'config-routing-queue',
          'config-routing-per-auth-request-limit',
          'config-routing-per-auth-request-window-minutes',
        ]}
        dirty={routingSettingsDirty}
        errorCount={routingSettingsErrorCount}
      >
        {hasBoard && (
          <Link to="/routing" className="btn btn-secondary btn-sm" style={{ marginBottom: 12 }}>
            {t('route_board.title')} →
          </Link>
        )}
        <SectionGrid>
          <div id="config-routing" className={styles.pageGroup}>
            <FieldShell
              label={t('config_management.visual.sections.network.routing_strategy')}
              labelId={routingStrategyLabelId}
              hint={t('config_management.visual.sections.network.routing_strategy_hint')}
              compactHint
              hintId={routingStrategyHintId}
            >
              <Select
                value={values.routingStrategy}
                options={[
                  {
                    value: 'weighted-round-robin',
                    label: t(
                      'config_management.visual.sections.network.strategy_weighted_round_robin'
                    ),
                  },
                  {
                    value: 'round-robin',
                    label: t('config_management.visual.sections.network.strategy_round_robin'),
                  },
                  {
                    value: 'fill-first',
                    label: t('config_management.visual.sections.network.strategy_fill_first'),
                  },
                  {
                    value: 'random',
                    label: t('config_management.visual.sections.network.strategy_random'),
                  },
                ]}
                id={`${routingStrategyLabelId}-select`}
                disabled={disabled}
                ariaLabelledBy={routingStrategyLabelId}
                ariaDescribedBy={routingStrategyHintId}
                onChange={(nextValue) =>
                  onChange({
                    routingStrategy: nextValue as VisualConfigValues['routingStrategy'],
                  })
                }
              />
            </FieldShell>
          </div>
          {admissionSupported && (
            <SettingInput
              label={t('traffic.credential_limit')}
              type="number"
              min={0}
              id="config-routing-concurrency"
              value={routingAdmission.concurrency}
              disabled={disabled}
              error={getValidationMessage(t, validationErrors?.routingAdmission)}
              hint={t('traffic.zero_unlimited')}
              onChange={(e) =>
                onChange({
                  routingAdmission: { ...routingAdmission, concurrency: Number(e.target.value) },
                })
              }
            />
          )}
          {admissionSupported && (
            <div style={{ gridColumn: '1 / -1', display: 'grid', gap: 20 }}>
              <QueueFields
                id="config-routing-queue"
                value={routingAdmission.queue}
                disabled={disabled}
                onChange={(queue) =>
                  onChange({
                    routingAdmission: { ...routingAdmission, queue: queue ?? emptyQueue() },
                  })
                }
              />
              <div className={trafficStyles.fields}>
                <SettingInput
                  label={t('traffic.process_requests')}
                  type="number"
                  min={0}
                  value={routingAdmission.maxQueuedRequests}
                  disabled={disabled}
                  hint={t('traffic.process_defaults')}
                  onChange={(e) =>
                    onChange({
                      routingAdmission: {
                        ...routingAdmission,
                        maxQueuedRequests: Number(e.target.value),
                      },
                    })
                  }
                />
                <SettingInput
                  label={t('traffic.process_bytes')}
                  type="number"
                  min={0}
                  value={routingAdmission.maxQueuedBytes}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange({
                      routingAdmission: {
                        ...routingAdmission,
                        maxQueuedBytes: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
            </div>
          )}
          <SettingInput
            id="config-routing-per-auth-request-limit"
            label={t('config_management.visual.sections.network.routing_per_auth_request_limit')}
            type="number"
            min={0}
            placeholder="0"
            value={values.routingPerAuthRequestLimit}
            onChange={(event) => onChange({ routingPerAuthRequestLimit: event.target.value })}
            disabled={disabled}
            hint={t(
              'config_management.visual.sections.network.routing_per_auth_request_limit_hint'
            )}
            error={routingPerAuthRequestLimitError}
          />
          <SettingInput
            id="config-routing-per-auth-request-window-minutes"
            label={t(
              'config_management.visual.sections.network.routing_per_auth_request_window_minutes'
            )}
            type="number"
            min={1}
            placeholder="1"
            value={values.routingPerAuthRequestWindowMinutes}
            onChange={(event) =>
              onChange({ routingPerAuthRequestWindowMinutes: event.target.value })
            }
            disabled={disabled}
            hint={t(
              'config_management.visual.sections.network.routing_per_auth_request_window_minutes_hint'
            )}
            error={routingPerAuthRequestWindowMinutesError}
          />
          {values.routingStrategy === 'fill-first' && (
            <>
              <SettingInput
                label={t('config_management.visual.sections.network.routing_fill_first_range')}
                type="number"
                min={1}
                placeholder="1"
                value={values.routingFillFirstRange}
                onChange={(e) => onChange({ routingFillFirstRange: e.target.value })}
                disabled={disabled}
                hint={t('config_management.visual.sections.network.routing_fill_first_range_hint')}
                error={routingFillFirstRangeError}
              />
              <SettingInput
                label={t(
                  'config_management.visual.sections.network.routing_fill_first_per_auth_rpm'
                )}
                type="number"
                min={0}
                placeholder="0"
                value={values.routingFillFirstPerAuthRpm}
                onChange={(e) => onChange({ routingFillFirstPerAuthRpm: e.target.value })}
                disabled={disabled}
                hint={`${t(
                  'config_management.visual.sections.network.routing_fill_first_per_auth_rpm_hint'
                )}${
                  Number(values.routingPerAuthRequestLimit) > 0
                    ? ` ${t(
                        'config_management.visual.sections.network.routing_generic_limit_precedence'
                      )}`
                    : ''
                }`}
                error={routingFillFirstPerAuthRpmError}
              />
            </>
          )}
        </SectionGrid>
      </SettingsDisclosure>
    </>
  );
}
