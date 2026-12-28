import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { ConfigTable } from '@/components/config/ConfigTable';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import table from '@/components/config/ConfigTable.module.scss';
import {
  isFileModel,
  projectSettingId,
  type ProjectMediaSupport,
} from '@/domain/config/projectMedia';
import { projectMediaFields, type ProjectMediaKey } from '@/types/projectMedia';
import { effectiveWebRTCMode } from '@/utils/codexLiveMedia';
import { hasDirtyConfigField } from '../settingsFields';
import { SectionGrid, ToggleRow } from '../SettingsLayout';
import type { SettingsSectionProps } from '../settingsTypes';

const label = 'config_management.visual.sections.project_media.';
type Props = Pick<
  SettingsSectionProps,
  'values' | 'projectMedia' | 'disabled' | 'focusTarget' | 'dirtyFields' | 'onChange'
>;

// A shared model name can have different transports on OAuth and projects.
function ProjectModels({ support }: { support: ProjectMediaSupport }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const title = t(label + 'catalog');
  const columns = [
    t('config_management.visual.sections.codex_live.model'),
    t(label + 'protocol'),
    t(label + 'endpoints'),
  ];
  const rows = support.live.map((id) => ({ id, protocol: 'Live', paths: ['/v1/live/sessions'] }));
  for (const m of support.models) {
    const paths: string[] = [];
    if (m.realtime) {
      const prefix = m.realtime === 'translation' ? '/v1/realtime/translations' : '/v1/realtime';
      paths.push(
        prefix + (m.realtime === 'transcription' ? '?intent=transcription' : ''),
        prefix + '/calls'
      );
    }
    if (m.transcription) paths.push('/v1/audio/transcriptions');
    if (m.translation) paths.push('/v1/audio/translations');
    if (m.speech) paths.push('/v1/audio/speech');
    const protocol = [m.realtime ? 'Realtime' : '', isFileModel(m) ? 'Audio' : '']
      .filter(Boolean)
      .join(' / ');
    rows.push({ id: m.id, protocol, paths });
  }
  if (!rows.length) return null;
  return (
    <ConfigDisclosure
      id="config-project-media-models"
      title={title}
      description={t(label + 'catalog_hint')}
      expanded={open}
      onExpandedChange={setOpen}
    >
      <ConfigTable label={title} columns={columns}>
        {rows.map(({ id, protocol, paths }) => (
          <tr key={id} className={table.row}>
            <td data-label={columns[0]}>
              <div className={table.cell}>
                <code>{id}</code>
              </div>
            </td>
            <td data-label={columns[1]}>
              <div className={table.cell}>{protocol}</div>
            </td>
            <td data-label={columns[2]}>
              {paths.map((path) => (
                <div key={path} className={table.cell}>
                  <code>{path}</code>
                </div>
              ))}
            </td>
          </tr>
        ))}
      </ConfigTable>
    </ConfigDisclosure>
  );
}

export function ProjectMediaSettings({
  projectMedia,
  values,
  disabled,
  focusTarget,
  dirtyFields,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const fields = projectMediaFields.filter(([, key]) => projectMedia.supported.has(key));
  const live = projectMedia.live.length > 0;
  const prerequisite = (key: ProjectMediaKey) => {
    if (key === 'realtime-client-secrets' && !values.multimediaRealtime) return 'requires_realtime';
    if (key.startsWith('live-') && !values.multimediaLiveSessions) return 'requires_live';
    if (key === 'live-connections' && effectiveWebRTCMode(values.codexLiveMediaRelay) !== 'direct')
      return 'requires_direct';
  };
  return (
    <SettingsDisclosure
      id="config-project-media"
      title={t(label + 'title')}
      description={t(label + 'description')}
      focusTarget={focusTarget}
      targetIds={['config-live-sessions', ...fields.map(([, key]) => projectSettingId(key))]}
      dirty={hasDirtyConfigField(dirtyFields, [
        'multimediaLiveSessions',
        ...fields.map(([field]) => field),
      ])}
      errorCount={0}
    >
      <SectionGrid>
        {live && (
          <ToggleRow
            id="config-live-sessions"
            title={t(label + 'live')}
            checked={values.multimediaLiveSessions}
            disabled={disabled}
            description={t(label + 'live_help', { models: projectMedia.live.join(' / ') })}
            notice={t(label + 'live_note')}
            onChange={(multimediaLiveSessions) => onChange({ multimediaLiveSessions })}
          />
        )}
        {fields.map(([field, key]) => {
          const required = prerequisite(key);
          return (
            <ToggleRow
              key={key}
              id={projectSettingId(key)}
              title={t(label + key)}
              checked={values[field]}
              disabled={disabled || (!!required && !values[field])}
              description={t(label + key + '_help')}
              notice={t(label + (required ?? key + '_note'))}
              onChange={(value) => onChange({ [field]: value })}
            />
          );
        })}
      </SectionGrid>
      <ProjectModels support={projectMedia} />
    </SettingsDisclosure>
  );
}
