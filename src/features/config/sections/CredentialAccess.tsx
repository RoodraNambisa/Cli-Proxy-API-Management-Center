import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ApiKeysCardEditor } from '@/components/config/ApiKeysCardEditor';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { SectionGrid, PageGroup, ToggleRow } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CredentialAccess({
  values,
  baselineValues,
  disabled,
  dirtyFields,
  validationErrors,
  onChange,
  pendingLimits,
  focusTarget,
  active,
}: SettingsSectionProps & { active: boolean; pendingLimits: boolean }) {
  const { t } = useTranslation();

  const credentialAccessDirty = hasDirtyConfigField(dirtyFields, ['rmSecretKey', 'authDir']);

  const apiKeysDirty = hasDirtyConfigField(dirtyFields, ['apiKeysText', 'apiKeyNames']);
  const wsAuthError = getValidationMessage(t, validationErrors?.wsAuth);

  const handleApiKeysTextChange = useCallback(
    (apiKeysText: string, apiKeyNames?: Record<string, string>) =>
      onChange({ apiKeysText, ...(apiKeyNames ? { apiKeyNames } : {}) }),
    [onChange]
  );
  return (
    <>
      <PageGroup active>
        <SettingsDisclosure
          id="config-credential-access"
          title={t('config_management.settings_center.disclosures.credential_access.title')}
          description={t(
            'config_management.settings_center.disclosures.credential_access.description'
          )}
          focusTarget={focusTarget}
          targetIds={['config-management-key', 'config-auth-dir']}
          dirty={credentialAccessDirty}
        >
          <SectionGrid>
            <Input
              id="config-management-key"
              label={t('config_management.visual.sections.remote.secret_key')}
              type="password"
              placeholder={t('config_management.visual.sections.remote.secret_key_placeholder')}
              value={values.rmSecretKey}
              onChange={(e) => onChange({ rmSecretKey: e.target.value })}
              disabled={disabled}
            />
            <Input
              id="config-auth-dir"
              label={t('config_management.visual.sections.auth.auth_dir')}
              placeholder="~/.cli-proxy-api"
              value={values.authDir}
              onChange={(e) => onChange({ authDir: e.target.value })}
              disabled={disabled}
              hint={t('config_management.visual.sections.auth.auth_dir_hint')}
            />
          </SectionGrid>
        </SettingsDisclosure>
        <SettingsDisclosure
          id="config-api-keys"
          title={t('config_management.settings_center.disclosures.api_keys.title')}
          summary={values.apiKeysText
            .split('\n')
            .filter((key) => key.trim())
            .length.toLocaleString()}
          focusTarget={focusTarget}
          dirty={apiKeysDirty || pendingLimits}
        >
          {(expanded) => (
            <ApiKeysCardEditor
              value={values.apiKeysText}
              names={values.apiKeyNames}
              savedValue={baselineValues.apiKeysText}
              disabled={disabled}
              active={active && expanded}
              onChange={handleApiKeysTextChange}
            />
          )}
        </SettingsDisclosure>
        <SettingsDisclosure
          id="config-ai-studio"
          title={t('config_management.visual.sections.ai_studio.title')}
          summary="/v1/ws"
          focusTarget={focusTarget}
          targetIds={['config-ws-auth']}
          dirty={hasDirtyConfigField(dirtyFields, ['wsAuth'])}
          errorCount={wsAuthError ? 1 : 0}
        >
          <ToggleRow
            id="config-ws-auth"
            title={t('config_management.visual.sections.ai_studio.ws_auth')}
            description={t('config_management.visual.sections.ai_studio.ws_auth_desc')}
            notice={t('config_management.visual.sections.ai_studio.ws_auth_notice')}
            checked={values.wsAuth}
            disabled={disabled}
            onChange={(wsAuth) => onChange({ wsAuth })}
          />
          {wsAuthError && (
            <div className="error-box" role="alert">
              {wsAuthError}
            </div>
          )}
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
