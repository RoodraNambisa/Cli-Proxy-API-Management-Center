import { GrokConfigEditor } from '@/components/config/GrokConfigEditor';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function GrokSettings({
  sourceYaml,
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  activePageId,
  focusTarget,
  videosSupported,
  countErrors,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  return (
    <>
      {activePageId === 'provider-grok' && (
        <GrokConfigEditor
          sourceYaml={sourceYaml}
          value={values.grok}
          baselineValue={baselineValues.grok}
          focusTarget={focusTarget}
          onChange={(grok) => onChange({ grok })}
          disabled={disabled}
        />
      )}

      <div className={styles.providerHub} hidden={activePageId !== 'provider-grok'}>
        {videosSupported && (
          <SettingsDisclosure
            id="config-grok-videos"
            title={t('openai_videos.title')}
            description={t('openai_videos.description')}
            focusTarget={focusTarget}
            dirty={hasDirtyConfigField(dirtyFields, ['videoBindingTTL'])}
            errorCount={countErrors(['videoBindingTTL'])}
          >
            <Input
              label={t('openai_videos.ttl')}
              hint={t('openai_videos.hint')}
              placeholder="3h"
              disabled={disabled}
              value={values.videoBindingTTL}
              error={getValidationMessage(t, validationErrors?.videoBindingTTL)}
              onChange={(event) => onChange({ videoBindingTTL: event.target.value })}
            />
          </SettingsDisclosure>
        )}
        <SettingsDisclosure
          id="config-grok-auth"
          title={t('config_management.grok.login_diagnostics')}
          description={t('config_management.settings_center.grok.description')}
          focusTarget={focusTarget}
        >
          <div className={styles.providerHubActions}>
            <Button type="button" variant="secondary" onClick={() => navigate('/ai-providers/xai')}>
              {t('ai_providers.xai_title')}
              <IconExternalLink size={15} />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigate('/oauth?provider=xai')}
            >
              {t('config_management.settings_center.grok.oauth')}
              <IconExternalLink size={15} />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigate('/auth-files?provider=xai')}
            >
              {t('config_management.settings_center.grok.auth_files')}
              <IconExternalLink size={15} />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigate('/quota?provider=xai')}
            >
              {t('config_management.settings_center.grok.quota')}
              <IconExternalLink size={15} />
            </Button>
          </div>
        </SettingsDisclosure>
      </div>
    </>
  );
}
