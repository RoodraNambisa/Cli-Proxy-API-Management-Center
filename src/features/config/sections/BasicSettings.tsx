import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconSatellite, IconSettings, IconShield } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage } from '@/features/config/settingsFields';
import {
  ToggleRow,
  SectionGrid,
  SectionStack,
  Divider,
  FieldShell,
} from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function BasicSettings({
  values,
  validationErrors,
  disabled,
  onChange,
  activePageId,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const managementDiagnosticsDetailOptions = useMemo(
    () => [
      {
        value: 'safe',
        label: t('config_management.visual.sections.remote.diagnostics_detail_safe'),
      },
      {
        value: 'full',
        label: t('config_management.visual.sections.remote.diagnostics_detail_full'),
      },
    ],
    [t]
  );

  const portError = getValidationMessage(t, validationErrors?.port);

  const rmAccessPathError = getValidationMessage(t, validationErrors?.rmAccessPath);
  return (
    <>
      <ConfigSection
        id="server"
        hidden={activePageId !== 'global-basics'}
        icon={<IconSettings size={16} />}
        title={t('config_management.visual.sections.server.title')}
        description={t('config_management.visual.sections.server.description')}
      >
        <SectionGrid>
          <Input
            id="config-host"
            label={t('config_management.visual.sections.server.host')}
            placeholder="0.0.0.0"
            value={values.host}
            onChange={(e) => onChange({ host: e.target.value })}
            disabled={disabled}
          />
          <Input
            id="config-port"
            label={t('config_management.visual.sections.server.port')}
            type="number"
            placeholder="8317"
            value={values.port}
            onChange={(e) => onChange({ port: e.target.value })}
            disabled={disabled}
            error={portError}
          />
        </SectionGrid>
      </ConfigSection>

      <ConfigSection
        id="config-tls"
        hidden={activePageId !== 'global-basics'}
        icon={<IconShield size={16} />}
        title={t('config_management.visual.sections.tls.title')}
        description={t('config_management.visual.sections.tls.description')}
      >
        <SectionStack>
          <ToggleRow
            title={t('config_management.visual.sections.tls.enable')}
            description={t('config_management.visual.sections.tls.enable_desc')}
            checked={values.tlsEnable}
            disabled={disabled}
            onChange={(tlsEnable) => onChange({ tlsEnable })}
          />

          {values.tlsEnable ? (
            <>
              <Divider />
              <SectionGrid>
                <Input
                  label={t('config_management.visual.sections.tls.cert')}
                  placeholder="/path/to/cert.pem"
                  value={values.tlsCert}
                  onChange={(e) => onChange({ tlsCert: e.target.value })}
                  disabled={disabled}
                />
                <Input
                  label={t('config_management.visual.sections.tls.key')}
                  placeholder="/path/to/key.pem"
                  value={values.tlsKey}
                  onChange={(e) => onChange({ tlsKey: e.target.value })}
                  disabled={disabled}
                />
              </SectionGrid>
            </>
          ) : null}
        </SectionStack>
      </ConfigSection>

      <ConfigSection
        id="config-remote-management"
        hidden={activePageId !== 'global-basics'}
        icon={<IconSatellite size={16} />}
        title={t('config_management.visual.sections.remote.title')}
        description={t('config_management.visual.sections.remote.description')}
      >
        <SectionStack>
          <ToggleRow
            title={t('config_management.visual.sections.remote.allow_remote')}
            description={t('config_management.visual.sections.remote.allow_remote_desc')}
            checked={values.rmAllowRemote}
            disabled={disabled}
            onChange={(rmAllowRemote) => onChange({ rmAllowRemote })}
          />
          <ToggleRow
            title={t('config_management.visual.sections.remote.disable_panel')}
            description={t('config_management.visual.sections.remote.disable_panel_desc')}
            checked={values.rmDisableControlPanel}
            disabled={disabled}
            onChange={(rmDisableControlPanel) => onChange({ rmDisableControlPanel })}
          />
          <ToggleRow
            title={t('config_management.visual.sections.remote.auth_files_pagination')}
            description={t('config_management.visual.sections.remote.auth_files_pagination_desc')}
            checked={values.rmAuthFilesPagination}
            disabled={disabled}
            onChange={(rmAuthFilesPagination) => onChange({ rmAuthFilesPagination })}
          />
          <ToggleRow
            title={t('config_management.visual.sections.remote.live_logs')}
            description={t('config_management.visual.sections.remote.live_logs_desc')}
            checked={values.rmLiveLogs}
            disabled={disabled}
            onChange={(rmLiveLogs) => onChange({ rmLiveLogs })}
          />
          <FieldShell
            label={t('config_management.visual.sections.remote.diagnostics_detail_level')}
            htmlFor="config-management-diagnostics-detail-level"
            hint={t('config_management.visual.sections.remote.diagnostics_detail_level_desc')}
          >
            <Select
              id="config-management-diagnostics-detail-level"
              value={values.rmDiagnosticsDetailLevel}
              options={managementDiagnosticsDetailOptions}
              disabled={disabled}
              onChange={(rmDiagnosticsDetailLevel) =>
                onChange({
                  rmDiagnosticsDetailLevel: rmDiagnosticsDetailLevel === 'full' ? 'full' : 'safe',
                })
              }
            />
          </FieldShell>
          {values.rmDiagnosticsDetailLevel === 'full' ? (
            <div className={styles.diagnosticsRiskNotice}>
              {t('config_management.visual.sections.remote.diagnostics_detail_full_warning')}
            </div>
          ) : null}
          <SectionGrid>
            <Input
              label={t('config_management.visual.sections.remote.access_path')}
              placeholder={t('config_management.visual.sections.remote.access_path_placeholder')}
              value={values.rmAccessPath}
              onChange={(e) => onChange({ rmAccessPath: e.target.value })}
              disabled={disabled}
              hint={t('config_management.visual.sections.remote.access_path_hint')}
              error={rmAccessPathError}
            />
            <Input
              label={t('config_management.visual.sections.remote.panel_repo')}
              placeholder="https://github.com/router-for-me/Cli-Proxy-API-Management-Center"
              value={values.rmPanelRepo}
              onChange={(e) => onChange({ rmPanelRepo: e.target.value })}
              disabled={disabled}
            />
          </SectionGrid>
        </SectionStack>
      </ConfigSection>
    </>
  );
}
