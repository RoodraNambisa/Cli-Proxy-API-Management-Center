import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconSatellite } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, SectionStack, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function StreamingSettings({
  values,
  validationErrors,
  disabled,
  onChange,
  activePageId,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const keepaliveInputId = useId();

  const keepaliveHintId = `${keepaliveInputId}-hint`;

  const keepaliveErrorId = `${keepaliveInputId}-error`;

  const nonstreamKeepaliveInputId = useId();

  const nonstreamKeepaliveHintId = `${nonstreamKeepaliveInputId}-hint`;

  const nonstreamKeepaliveErrorId = `${nonstreamKeepaliveInputId}-error`;

  const isKeepaliveDisabled =
    values.streaming.keepaliveSeconds === '' || values.streaming.keepaliveSeconds === '0';

  const isNonstreamKeepaliveDisabled =
    values.streaming.nonstreamKeepaliveInterval === '' ||
    values.streaming.nonstreamKeepaliveInterval === '0';

  const keepaliveError = getValidationMessage(t, validationErrors?.['streaming.keepaliveSeconds']);

  const bootstrapRetriesError = getValidationMessage(
    t,
    validationErrors?.['streaming.bootstrapRetries']
  );

  const streamFlushIntervalError = getValidationMessage(
    t,
    validationErrors?.['streaming.streamFlushIntervalMs']
  );

  const streamFlushMinBytesError = getValidationMessage(
    t,
    validationErrors?.['streaming.streamFlushMinBytes']
  );

  const nonstreamKeepaliveError = getValidationMessage(
    t,
    validationErrors?.['streaming.nonstreamKeepaliveInterval']
  );
  return (
    <>
      <ConfigSection
        id="config-streaming"
        hidden={activePageId !== 'global-streaming'}
        icon={<IconSatellite size={16} />}
        title={t('config_management.visual.sections.streaming.title')}
        description={t('config_management.visual.sections.streaming.description')}
      >
        <SectionStack>
          <SectionGrid>
            <FieldShell
              label={t('config_management.visual.sections.streaming.keepalive_seconds')}
              htmlFor={keepaliveInputId}
              hint={t('config_management.visual.sections.streaming.keepalive_hint')}
              hintId={keepaliveHintId}
              error={keepaliveError}
              errorId={keepaliveErrorId}
            >
              <div className={styles.fieldControl}>
                <input
                  id={keepaliveInputId}
                  className="input"
                  type="number"
                  min={0}
                  max={9223372036}
                  step={1}
                  placeholder="0"
                  value={values.streaming.keepaliveSeconds}
                  onChange={(e) =>
                    onChange({
                      streaming: {
                        ...values.streaming,
                        keepaliveSeconds: e.target.value,
                      },
                    })
                  }
                  disabled={disabled}
                />
                {isKeepaliveDisabled ? (
                  <span className={styles.inlinePill}>
                    {t('config_management.visual.sections.streaming.disabled')}
                  </span>
                ) : null}
              </div>
            </FieldShell>

            <Input
              label={t('config_management.visual.sections.streaming.bootstrap_retries')}
              type="number"
              placeholder="1"
              value={values.streaming.bootstrapRetries}
              onChange={(e) =>
                onChange({
                  streaming: {
                    ...values.streaming,
                    bootstrapRetries: e.target.value,
                  },
                })
              }
              disabled={disabled}
              hint={t('config_management.visual.sections.streaming.bootstrap_hint')}
              error={bootstrapRetriesError}
            />
          </SectionGrid>

          <SectionGrid>
            <Input
              label={t('config_management.visual.sections.streaming.stream_flush_interval_ms')}
              type="number"
              placeholder="0"
              value={values.streaming.streamFlushIntervalMs}
              onChange={(e) =>
                onChange({
                  streaming: {
                    ...values.streaming,
                    streamFlushIntervalMs: e.target.value,
                  },
                })
              }
              disabled={disabled}
              hint={t('config_management.visual.sections.streaming.stream_flush_interval_hint')}
              error={streamFlushIntervalError}
            />
            <Input
              label={t('config_management.visual.sections.streaming.stream_flush_min_bytes')}
              type="number"
              placeholder="0"
              value={values.streaming.streamFlushMinBytes}
              onChange={(e) =>
                onChange({
                  streaming: {
                    ...values.streaming,
                    streamFlushMinBytes: e.target.value,
                  },
                })
              }
              disabled={disabled}
              hint={t('config_management.visual.sections.streaming.stream_flush_min_bytes_hint')}
              error={streamFlushMinBytesError}
            />
          </SectionGrid>

          <SectionGrid>
            <ToggleRow
              title={t('config_management.visual.sections.streaming.enable_stream_flush')}
              description={t(
                'config_management.visual.sections.streaming.enable_stream_flush_desc'
              )}
              checked={values.streaming.enableStreamFlush}
              disabled={disabled}
              onChange={(enableStreamFlush) =>
                onChange({
                  streaming: {
                    ...values.streaming,
                    enableStreamFlush,
                  },
                })
              }
            />
            <ToggleRow
              title={t('config_management.visual.sections.streaming.trust_upstream_sse')}
              description={t('config_management.visual.sections.streaming.trust_upstream_sse_desc')}
              checked={values.streaming.trustUpstreamSSE}
              disabled={disabled}
              onChange={(trustUpstreamSSE) =>
                onChange({
                  streaming: {
                    ...values.streaming,
                    trustUpstreamSSE,
                  },
                })
              }
            />
          </SectionGrid>

          <SectionGrid>
            <FieldShell
              label={t('config_management.visual.sections.streaming.nonstream_keepalive')}
              htmlFor={nonstreamKeepaliveInputId}
              hint={t('config_management.visual.sections.streaming.nonstream_keepalive_hint')}
              hintId={nonstreamKeepaliveHintId}
              error={nonstreamKeepaliveError}
              errorId={nonstreamKeepaliveErrorId}
            >
              <div className={styles.fieldControl}>
                <input
                  id={nonstreamKeepaliveInputId}
                  className="input"
                  type="number"
                  placeholder="0"
                  value={values.streaming.nonstreamKeepaliveInterval}
                  onChange={(e) =>
                    onChange({
                      streaming: {
                        ...values.streaming,
                        nonstreamKeepaliveInterval: e.target.value,
                      },
                    })
                  }
                  disabled={disabled}
                />
                {isNonstreamKeepaliveDisabled ? (
                  <span className={styles.inlinePill}>
                    {t('config_management.visual.sections.streaming.disabled')}
                  </span>
                ) : null}
              </div>
            </FieldShell>
          </SectionGrid>
        </SectionStack>
      </ConfigSection>
    </>
  );
}
