import { useTranslation } from 'react-i18next';
import { IconCode } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { CodexLiveMediaEditor } from '@/components/config/CodexLiveMediaEditor';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CodexLiveSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  return (
    <>
      <ConfigSection
        id="codex-live"
        hideHeading
        hidden={activePageId !== 'provider-codex'}
        icon={<IconCode size={16} />}
        title={t('config_management.visual.sections.codex_live.title')}
        description={t('config_management.visual.sections.codex_live.description')}
      >
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-live"
            title={t('config_management.visual.sections.codex_live.title')}
            description={t('config_management.visual.sections.codex_live.description')}
            focusTarget={focusTarget}
            targetIds={[]}
            dirty={hasDirtyConfigField(dirtyFields, ['codexLiveEnabled'])}
            errorCount={0}
          >
            <SectionGrid>
              <ToggleRow
                title={t('config_management.visual.sections.codex_live.enabled')}
                description={t('config_management.visual.sections.codex_live.enabled_desc')}
                checked={values.codexLiveEnabled}
                disabled={disabled}
                onChange={(codexLiveEnabled) => onChange({ codexLiveEnabled })}
              />
            </SectionGrid>
          </SettingsDisclosure>
        </PageGroup>
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-live-media"
            title={t('config_management.visual.sections.codex_media.title')}
            description={t('config_management.visual.sections.codex_media.description')}
            focusTarget={focusTarget}
            targetIds={[]}
            dirty={hasDirtyConfigField(dirtyFields, ['codexLiveMediaRelay'])}
            errorCount={
              Object.entries(validationErrors ?? {}).filter(
                ([key, error]) => error && key.startsWith('codexLiveMediaRelay.')
              ).length
            }
          >
            <CodexLiveMediaEditor
              value={values.codexLiveMediaRelay}
              disabled={disabled}
              onChange={(codexLiveMediaRelay) => onChange({ codexLiveMediaRelay })}
            />
          </SettingsDisclosure>
        </PageGroup>
      </ConfigSection>
    </>
  );
}
