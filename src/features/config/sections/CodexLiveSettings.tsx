import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCode } from '@/components/ui/icons';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { ConfigSection } from '@/components/config/ConfigSection';
import { ConfigTable } from '@/components/config/ConfigTable';
import table from '@/components/config/ConfigTable.module.scss';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { CodexLiveMediaEditor } from '@/components/config/CodexLiveMediaEditor';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';
import { ProjectMediaSettings } from './ProjectMediaSettings';
import { useCodexRealtimeModels } from '../useCodexRealtimeModels';

const liveKey = 'config_management.visual.sections.codex_live.';

function CodexRealtimeModels() {
  const { t } = useTranslation();
  const models = useCodexRealtimeModels();
  const [expanded, setExpanded] = useState(false);
  if (!models.length) return null;

  const title = t(liveKey + 'models_title');
  const columns = [t(liveKey + 'model'), 'WebRTC', t(liveKey + 'direct_websocket')];
  const support = (supported: boolean, model: string) =>
    supported && model
      ? t(liveKey + 'model_mapping', { model })
      : t(supported ? 'common.yes' : 'common.no');

  return (
    <ConfigDisclosure
      id="config-codex-realtime-models"
      title={title}
      description={t(liveKey + 'models_hint')}
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      <ConfigTable label={title} columns={columns}>
        {models.map((model) => (
          <tr key={model.id} className={table.row}>
            {[
              <code key="id">{model.id}</code>,
              support(model.webrtc, model.webrtcModel),
              model.websocket && model.protocol ? (
                <code>
                  {model.protocol === 'translation'
                    ? '/v1/realtime/translations'
                    : '/v1/realtime?intent=transcription'}
                </code>
              ) : (
                support(model.websocket, model.websocketModel)
              ),
            ].map((cell, i) => (
              <td key={columns[i]} data-label={columns[i]}>
                <div className={table.cell}>{cell}</div>
              </td>
            ))}
          </tr>
        ))}
      </ConfigTable>
    </ConfigDisclosure>
  );
}

export function CodexLiveSettings({
  values,
  liveMediaErrorCount,
  mediaSettingsSupported,
  webRTCModesSupported,
  codexApiLiveSessionsSupported,
  projectLiveWebsocketSupported,
  projectMedia,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const live = (key: string) => t(liveKey + key);
  const media = (key: string) => t('config_management.visual.sections.codex_media.' + key);
  const projectChannels = codexApiLiveSessionsSupported
    ? 'sessions_api_channels'
    : 'sessions_channel';
  const projectHelp = codexApiLiveSessionsSupported ? 'sessions_api_desc' : 'sessions_desc';
  const hasProject =
    mediaSettingsSupported && !!(projectMedia?.live.length || projectMedia?.supported.size);
  const separateLive = hasProject && projectMedia.live.length > 0;
  const title = separateLive
    ? t('config_management.visual.sections.project_media.oauth_title')
    : live(mediaSettingsSupported ? 'media_title' : 'title');
  const description = separateLive
    ? t('config_management.visual.sections.project_media.oauth_hint')
    : live(mediaSettingsSupported ? 'media_description' : 'description');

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
            targetIds={[
              'config-codex-live-enabled',
              'config-codex-video',
              ...(separateLive ? [] : ['config-live-sessions']),
            ]}
            dirty={hasDirtyConfigField(dirtyFields, [
              'codexLiveEnabled',
              'multimediaCodexVideo',
              ...(separateLive ? [] : ['multimediaLiveSessions']),
            ])}
            errorCount={0}
          >
            <SectionGrid>
              <ToggleRow
                id="config-codex-live-enabled"
                title={live('enabled')}
                notice={live('oauth_channels')}
                description={live('enabled_desc')}
                checked={values.codexLiveEnabled}
                disabled={disabled}
                onChange={(codexLiveEnabled) => onChange({ codexLiveEnabled })}
              />
              {mediaSettingsSupported && (
                <>
                  {!separateLive && (
                    <ToggleRow
                      id="config-live-sessions"
                      title={live('sessions')}
                      notice={live(
                        projectLiveWebsocketSupported ? 'sessions_ws_channels' : projectChannels
                      )}
                      description={
                        projectLiveWebsocketSupported
                          ? t(liveKey + 'sessions_ws_desc', {
                              channels: live(
                                codexApiLiveSessionsSupported ? 'api_channels' : 'openai_channel'
                              ),
                            })
                          : live(projectHelp)
                      }
                      checked={values.multimediaLiveSessions}
                      disabled={disabled}
                      onChange={(multimediaLiveSessions) => onChange({ multimediaLiveSessions })}
                    />
                  )}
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
            <CodexRealtimeModels />
          </SettingsDisclosure>
        </PageGroup>
        {hasProject && (
          <PageGroup active={activePageId === 'provider-codex'}>
            <ProjectMediaSettings
              projectMedia={projectMedia}
              values={values}
              onChange={onChange}
              disabled={disabled}
              focusTarget={focusTarget}
              dirtyFields={dirtyFields}
            />
          </PageGroup>
        )}
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-live-media"
            title={media(webRTCModesSupported ? 'transport_title' : 'title')}
            description={media(
              webRTCModesSupported
                ? 'transport_description'
                : mediaSettingsSupported
                  ? 'shared_description'
                  : 'description'
            )}
            focusTarget={focusTarget}
            targetIds={['config-max-video-kbps', 'config-webrtc-mode']}
            dirty={hasDirtyConfigField(dirtyFields, ['codexLiveMediaRelay'])}
            errorCount={liveMediaErrorCount}
          >
            <CodexLiveMediaEditor
              value={values.codexLiveMediaRelay}
              mediaSettingsSupported={mediaSettingsSupported}
              projectControl={projectMedia?.attach}
              webRTCModesSupported={webRTCModesSupported}
              disabled={disabled}
              onChange={(codexLiveMediaRelay) => onChange({ codexLiveMediaRelay })}
            />
          </SettingsDisclosure>
        </PageGroup>
      </ConfigSection>
    </>
  );
}
