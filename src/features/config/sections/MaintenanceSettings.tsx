import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconShield } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, SectionStack, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function MaintenanceSettings({
  values,
  validationErrors,
  disabled,
  onChange,
  activePageId,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const maintenanceDeleteStatusCodesInputId = useId();

  const maintenanceDeleteStatusCodesHintId = `${maintenanceDeleteStatusCodesInputId}-hint`;

  const maintenanceDeleteStatusCodesErrorId = `${maintenanceDeleteStatusCodesInputId}-error`;

  const authMaintenanceScanIntervalError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.scanIntervalSeconds']
  );

  const authMaintenanceDeleteIntervalError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.deleteIntervalSeconds']
  );

  const authMaintenanceDeleteStatusCodesError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.deleteStatusCodes']
  );

  const authMaintenanceQuotaStrikeThresholdError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.quotaStrikeThreshold']
  );

  const authMaintenanceDisableQuotaStrikeThresholdError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.disableQuotaStrikeThreshold']
  );
  return (
    <>
      <ConfigSection
        id="config-auth-maintenance"
        hidden={activePageId !== 'global-observability'}
        icon={<IconShield size={16} />}
        title={t('config_management.visual.sections.maintenance.title')}
        description={t('config_management.visual.sections.maintenance.description')}
      >
        <SectionStack>
          <SectionGrid>
            <ToggleRow
              title={t('config_management.visual.sections.maintenance.enable')}
              description={t('config_management.visual.sections.maintenance.enable_desc')}
              checked={values.authMaintenance.enable}
              disabled={disabled}
              onChange={(enable) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    enable,
                  },
                })
              }
            />
            <ToggleRow
              title={t('config_management.visual.sections.maintenance.delete_quota_exceeded')}
              description={t(
                'config_management.visual.sections.maintenance.delete_quota_exceeded_desc'
              )}
              checked={values.authMaintenance.deleteQuotaExceeded}
              disabled={disabled}
              onChange={(deleteQuotaExceeded) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    deleteQuotaExceeded,
                  },
                })
              }
            />
            <ToggleRow
              title={t('config_management.visual.sections.maintenance.disable_quota_exceeded')}
              description={t(
                'config_management.visual.sections.maintenance.disable_quota_exceeded_desc'
              )}
              checked={values.authMaintenance.disableQuotaExceeded}
              disabled={disabled}
              onChange={(disableQuotaExceeded) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    disableQuotaExceeded,
                  },
                })
              }
            />
          </SectionGrid>

          <SectionGrid>
            <Input
              label={t('config_management.visual.sections.maintenance.scan_interval_seconds')}
              type="number"
              placeholder="30"
              value={values.authMaintenance.scanIntervalSeconds}
              onChange={(e) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    scanIntervalSeconds: e.target.value,
                  },
                })
              }
              disabled={disabled}
              error={authMaintenanceScanIntervalError}
            />
            <Input
              label={t('config_management.visual.sections.maintenance.delete_interval_seconds')}
              type="number"
              placeholder="5"
              value={values.authMaintenance.deleteIntervalSeconds}
              onChange={(e) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    deleteIntervalSeconds: e.target.value,
                  },
                })
              }
              disabled={disabled}
              error={authMaintenanceDeleteIntervalError}
              hint={t('config_management.visual.sections.maintenance.delete_interval_seconds_desc')}
            />
            <Input
              label={t('config_management.visual.sections.maintenance.quota_strike_threshold')}
              type="number"
              placeholder="6"
              value={values.authMaintenance.quotaStrikeThreshold}
              onChange={(e) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    quotaStrikeThreshold: e.target.value,
                  },
                })
              }
              disabled={disabled}
              error={authMaintenanceQuotaStrikeThresholdError}
            />
            <Input
              label={t(
                'config_management.visual.sections.maintenance.disable_quota_strike_threshold'
              )}
              type="number"
              placeholder="6"
              value={values.authMaintenance.disableQuotaStrikeThreshold}
              onChange={(e) =>
                onChange({
                  authMaintenance: {
                    ...values.authMaintenance,
                    disableQuotaStrikeThreshold: e.target.value,
                  },
                })
              }
              disabled={disabled}
              error={authMaintenanceDisableQuotaStrikeThresholdError}
            />
          </SectionGrid>

          <FieldShell
            label={t('config_management.visual.sections.maintenance.delete_status_codes')}
            htmlFor={maintenanceDeleteStatusCodesInputId}
            hint={t('config_management.visual.sections.maintenance.delete_status_codes_desc')}
            hintId={maintenanceDeleteStatusCodesHintId}
            error={authMaintenanceDeleteStatusCodesError}
            errorId={maintenanceDeleteStatusCodesErrorId}
          >
            <div className={styles.fieldControl}>
              <textarea
                id={maintenanceDeleteStatusCodesInputId}
                className={`input ${styles.fieldTextarea}`}
                placeholder="401, 403"
                value={values.authMaintenance.deleteStatusCodes}
                onChange={(e) =>
                  onChange({
                    authMaintenance: {
                      ...values.authMaintenance,
                      deleteStatusCodes: e.target.value,
                    },
                  })
                }
                disabled={disabled}
                rows={3}
                aria-invalid={Boolean(authMaintenanceDeleteStatusCodesError)}
                aria-describedby={`${maintenanceDeleteStatusCodesHintId} ${authMaintenanceDeleteStatusCodesError ? maintenanceDeleteStatusCodesErrorId : ''}`.trim()}
              />
            </div>
          </FieldShell>
        </SectionStack>
      </ConfigSection>
    </>
  );
}
