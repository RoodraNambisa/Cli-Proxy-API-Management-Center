import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconDiamond } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { useSettingsDisclosure } from '@/components/config/useSettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { SectionSubsection } from '@/features/config/SettingsLayout';
import {
  NativeImageEndpointEditor,
  ImagesStreamFlushSettings,
  LegacyImagesSettings,
} from '@/features/config/sections/ImageEndpointFields';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ImageEndpoints({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  focusRequest,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const collapseLegacyImagesSettings =
    values.images.native.generations.enabled && values.images.native.edits.enabled;

  const nativeGenerationsDirty =
    JSON.stringify(values.images.native.generations) !==
    JSON.stringify(baselineValues.images.native.generations);

  const nativeEditsDirty =
    JSON.stringify(values.images.native.edits) !==
    JSON.stringify(baselineValues.images.native.edits);

  const legacyImagesDirty =
    (
      [
        'codexModel',
        'imageModel',
        'unsupportedStatusCode',
        'enableFreePlanImageModel',
        'enableNAggregation',
        'overrideResponseFormatUrl',
        'responseFormatUrlDataUrl',
        'overrideTransparentBackground',
        'overrideInputFidelity',
      ] as const
    ).some((field) => values.images[field] !== baselineValues.images[field]) ||
    JSON.stringify(values.images.imageModels) !== JSON.stringify(baselineValues.images.imageModels);

  const { expanded: legacyImagesExpanded, setExpanded: setLegacyImagesExpanded } =
    useSettingsDisclosure({
      storageKey: 'config-management:images-legacy-expanded',
      focusTarget,
      focusRequest,
      focusMatches:
        focusTarget === 'config-images-legacy' || focusTarget === 'config-images-tool-models',
      dirty: legacyImagesDirty,
      errorCount: validationErrors?.['images.unsupportedStatusCode'] ? 1 : 0,
      defaultExpanded: !collapseLegacyImagesSettings,
    });

  const imagesUnsupportedStatusCodeError = getValidationMessage(
    t,
    validationErrors?.['images.unsupportedStatusCode']
  );

  const imagesStreamFlushIntervalError = getValidationMessage(
    t,
    validationErrors?.['images.streamFlushIntervalMs']
  );

  const imagesStreamFlushMinBytesError = getValidationMessage(
    t,
    validationErrors?.['images.streamFlushMinBytes']
  );

  const imagesNativeGenerationsStatusCodeError = getValidationMessage(
    t,
    validationErrors?.['images.native.generations.unsupportedModelStatusCode']
  );

  const imagesNativeEditsStatusCodeError = getValidationMessage(
    t,
    validationErrors?.['images.native.edits.unsupportedModelStatusCode']
  );
  return (
    <>
      <ConfigSection
        id="images"
        hideHeading
        hidden={activePageId !== 'provider-codex'}
        icon={<IconDiamond size={16} />}
        title={t('config_management.visual.sections.images.title')}
        description={t('config_management.visual.sections.images.description')}
      >
        <SettingsDisclosure
          id="config-codex-image-endpoints"
          title={t('config_management.visual.sections.images.title')}
          description={t('config_management.visual.sections.images.description')}
          focusTarget={focusTarget}
          targetIds={[
            'config-images-codex-request-timeout-seconds',
            'images-native-generations',
            'images-native-generations-models',
            'images-native-generations-param-rules',
            'images-native-generations-status-code',
            'images-native-edits',
            'images-native-edits-models',
            'images-native-edits-param-rules',
            'images-native-edits-status-code',
            'config-images-stream-flush',
            'config-images-legacy',
            'config-images-tool-models',
          ]}
          dirty={hasDirtyConfigField(dirtyFields, ['images'])}
          errorCount={
            Object.entries(validationErrors ?? {}).filter(
              ([key, error]) => error && key.startsWith('images.')
            ).length
          }
        >
          <Input
            id="config-images-codex-request-timeout-seconds"
            type="number"
            min={0}
            max={86400}
            step={1}
            placeholder="0"
            label={t('config_management.visual.sections.images.codex_request_timeout_seconds')}
            hint={t('config_management.visual.sections.images.codex_request_timeout_seconds_hint')}
            error={getValidationMessage(t, validationErrors?.['images.codexRequestTimeoutSeconds'])}
            value={values.images.codexRequestTimeoutSeconds}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                images: { ...values.images, codexRequestTimeoutSeconds: event.target.value },
              })
            }
          />
          <SectionSubsection
            title={t('config_management.visual.sections.images.native_title')}
            description={t('config_management.visual.sections.images.native_description')}
          >
            <div className={styles.blockStack}>
              <NativeImageEndpointEditor
                targetPrefix="images-native-generations"
                title={t('config_management.visual.sections.images.native_generations_title')}
                description={t(
                  'config_management.visual.sections.images.native_generations_description'
                )}
                value={values.images.native.generations}
                disabled={disabled}
                dirty={nativeGenerationsDirty}
                statusCodeError={imagesNativeGenerationsStatusCodeError}
                focusTarget={focusTarget}
                onChange={(generations) =>
                  onChange({
                    images: {
                      ...values.images,
                      native: {
                        ...values.images.native,
                        generations,
                      },
                    },
                  })
                }
              />
              <NativeImageEndpointEditor
                targetPrefix="images-native-edits"
                title={t('config_management.visual.sections.images.native_edits_title')}
                description={t('config_management.visual.sections.images.native_edits_description')}
                value={values.images.native.edits}
                disabled={disabled}
                dirty={nativeEditsDirty}
                statusCodeError={imagesNativeEditsStatusCodeError}
                focusTarget={focusTarget}
                onChange={(edits) =>
                  onChange({
                    images: {
                      ...values.images,
                      native: {
                        ...values.images.native,
                        edits,
                      },
                    },
                  })
                }
              />
            </div>
          </SectionSubsection>

          <div id="config-images-stream-flush">
            <SectionSubsection
              title={t('config_management.visual.sections.images.stream_flush_settings')}
              description={t('config_management.visual.sections.images.stream_flush_settings_desc')}
            >
              <ImagesStreamFlushSettings
                values={values}
                disabled={disabled}
                intervalError={imagesStreamFlushIntervalError}
                minBytesError={imagesStreamFlushMinBytesError}
                onChange={onChange}
              />
            </SectionSubsection>
          </div>

          <ConfigDisclosure
            id="config-images-legacy"
            title={t('config_management.visual.sections.images.legacy_responses_tool_settings')}
            description={t(
              'config_management.visual.sections.images.legacy_responses_tool_settings_desc'
            )}
            summary={t(
              collapseLegacyImagesSettings
                ? 'config_management.settings_center.legacy_images_optional'
                : 'config_management.settings_center.legacy_images_active'
            )}
            expanded={legacyImagesExpanded}
            onExpandedChange={setLegacyImagesExpanded}
            keepMounted
            dirty={legacyImagesDirty}
            errorCount={imagesUnsupportedStatusCodeError ? 1 : 0}
          >
            <LegacyImagesSettings
              values={values}
              disabled={disabled}
              unsupportedStatusCodeError={imagesUnsupportedStatusCodeError}
              onChange={onChange}
            />
          </ConfigDisclosure>
        </SettingsDisclosure>
      </ConfigSection>
    </>
  );
}
