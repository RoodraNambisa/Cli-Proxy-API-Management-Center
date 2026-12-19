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
  liveMediaErrorCount,
  mediaSettingsSupported,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const live = (key: string) => t(`config_management.visual.sections.codex_live.${key}`);
  const title = live(mediaSettingsSupported ? 'media_title' : 'title');
  const description = live(mediaSettingsSupported ? 'media_description' : 'description');

  return (
    <>
      <ConfigSection
        id="codex-live"
        hideHeading
        hidden={activePageId !== 'provider-codex'}
        icon={<IconCode size={16} />}
        title={title}
        description={description}
      >
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-live"
            title={title}
            description={description}
            focusTarget={focusTarget}
            targetIds={['config-codex-video', 'config-live-sessions']}
            dirty={hasDirtyConfigField(dirtyFields, [
              'codexLiveEnabled',
              'multimediaCodexVideo',
              'multimediaLiveSessions',
            ])}
            errorCount={0}
          >
            <SectionGrid>
              <ToggleRow
                title={live(mediaSettingsSupported ? 'voice' : 'enabled')}
                description={live('enabled_desc')}
                checked={values.codexLiveEnabled}
                disabled={disabled}
                onChange={(codexLiveEnabled) => onChange({ codexLiveEnabled })}
              />
              {mediaSettingsSupported && (
                <>
                  <ToggleRow
                    id="config-live-sessions"
                    title={live('sessions')}
                    description={live('sessions_desc')}
                    checked={values.multimediaLiveSessions}
                    disabled={disabled}
                    onChange={(multimediaLiveSessions) => onChange({ multimediaLiveSessions })}
                  />
                  <ToggleRow
                    id="config-codex-video"
                    title={live('video')}
                    description={live('video_desc')}
                    notice={live('video_upload')}
                    checked={values.multimediaCodexVideo}
                    disabled={disabled}
                    onChange={(multimediaCodexVideo) => onChange({ multimediaCodexVideo })}
                  />
                </>
              )}
            </SectionGrid>
          </SettingsDisclosure>
        </PageGroup>
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-live-media"
            title={t('config_management.visual.sections.codex_media.title')}
            description={t(
              mediaSettingsSupported
                ? 'config_management.visual.sections.codex_media.shared_description'
                : 'config_management.visual.sections.codex_media.description'
            )}
            focusTarget={focusTarget}
            targetIds={['config-max-video-kbps']}
            dirty={hasDirtyConfigField(dirtyFields, ['codexLiveMediaRelay'])}
            errorCount={liveMediaErrorCount}
          >
            <CodexLiveMediaEditor
              value={values.codexLiveMediaRelay}
              mediaSettingsSupported={mediaSettingsSupported}
              disabled={disabled}
              onChange={(codexLiveMediaRelay) => onChange({ codexLiveMediaRelay })}
            />
          </SettingsDisclosure>
        </PageGroup>
      </ConfigSection>
    </>
  );
}
