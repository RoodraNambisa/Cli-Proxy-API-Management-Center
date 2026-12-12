import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { useSettingsDisclosure } from '@/components/config/useSettingsDisclosure';
import type { NativeImageEndpointVisualConfig, VisualConfigValues } from '@/types/visualConfig';
import { StringListEditor } from '@/components/config/VisualConfigEditorBlocks';
import { ToggleRow, SectionGrid, FieldShell } from '@/features/config/SettingsLayout';
import { type VisualConfigEditorProps } from '@/features/config/settingsTypes';

export function NativeImageEndpointEditor({
  targetPrefix,
  title,
  description,
  value,
  disabled,
  dirty,
  statusCodeError,
  focusTarget,
  onChange,
}: {
  targetPrefix: 'images-native-generations' | 'images-native-edits';
  title: string;
  description: string;
  value: NativeImageEndpointVisualConfig;
  disabled?: boolean;
  dirty?: boolean;
  statusCodeError?: string;
  focusTarget?: string;
  onChange: (value: NativeImageEndpointVisualConfig) => void;
}) {
  const { t } = useTranslation();
  const storageKey = `config-management:${targetPrefix}-expanded`;
  const { expanded, setExpanded: handleExpandedChange } = useSettingsDisclosure({
    storageKey,
    focusTarget,
    focusMatches: Boolean(focusTarget?.startsWith(targetPrefix)),
    dirty,
    errorCount: statusCodeError ? 1 : 0,
    defaultExpanded: value.enabled,
  });
  const updateValue = (patch: Partial<NativeImageEndpointVisualConfig>) =>
    onChange({ ...value, ...patch });

  useEffect(() => {
    if (!focusTarget?.startsWith(targetPrefix)) return;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(focusTarget) ?? document.getElementById(targetPrefix);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusTarget, targetPrefix]);

  return (
    <ConfigDisclosure
      id={targetPrefix}
      title={title}
      description={description}
      summary={t(
        value.enabled
          ? 'config_management.settings_center.status_enabled'
          : 'config_management.settings_center.status_disabled'
      )}
      expanded={expanded}
      keepMounted
      onExpandedChange={handleExpandedChange}
      dirty={dirty}
      errorCount={statusCodeError ? 1 : 0}
      actions={
        <ToggleSwitch
          checked={value.enabled}
          disabled={disabled}
          onChange={(enabled) => {
            handleExpandedChange(enabled);
            updateValue({ enabled });
          }}
          ariaLabel={t('config_management.visual.sections.images.native_enabled')}
        />
      }
    >
      <div id={`${targetPrefix}-models`} tabIndex={-1}>
        <FieldShell
          label={t('config_management.visual.sections.images.native_models')}
          hint={t('config_management.visual.sections.images.native_models_hint')}
          compactHint
        >
          <StringListEditor
            compact
            value={value.models}
            disabled={disabled}
            placeholder={t('config_management.visual.sections.images.native_models_placeholder')}
            inputAriaLabel={t('config_management.visual.sections.images.native_models')}
            onChange={(models) => updateValue({ models })}
          />
        </FieldShell>
      </div>
      <div id={`${targetPrefix}-param-rules`} tabIndex={-1}>
        <FieldShell
          label={t('config_management.visual.sections.images.native_param_rules')}
          hint={t('config_management.visual.sections.images.native_param_rules_hint')}
        >
          <StringListEditor
            value={value.paramRules}
            disabled={disabled}
            placeholder={t(
              'config_management.visual.sections.images.native_param_rules_placeholder'
            )}
            inputAriaLabel={t('config_management.visual.sections.images.native_param_rules')}
            onChange={(paramRules) => updateValue({ paramRules })}
          />
        </FieldShell>
      </div>
      <SectionGrid>
        <Input
          id={`${targetPrefix}-status-code`}
          label={t('config_management.visual.sections.images.native_unsupported_model_status_code')}
          type="number"
          placeholder="400"
          value={value.unsupportedModelStatusCode}
          onChange={(event) => updateValue({ unsupportedModelStatusCode: event.target.value })}
          disabled={disabled}
          hint={t(
            'config_management.visual.sections.images.native_unsupported_model_status_code_hint'
          )}
          error={statusCodeError}
        />
        <Input
          label={t('config_management.visual.sections.images.native_unsupported_model_message')}
          value={value.unsupportedModelMessage}
          onChange={(event) => updateValue({ unsupportedModelMessage: event.target.value })}
          disabled={disabled}
          hint={t('config_management.visual.sections.images.native_unsupported_model_message_hint')}
        />
      </SectionGrid>
    </ConfigDisclosure>
  );
}

export function ImagesStreamFlushSettings({
  values,
  disabled,
  intervalError,
  minBytesError,
  onChange,
}: {
  values: VisualConfigValues;
  disabled?: boolean;
  intervalError?: string;
  minBytesError?: string;
  onChange: VisualConfigEditorProps['onChange'];
}) {
  const { t } = useTranslation();

  return (
    <>
      <SectionGrid>
        <Input
          label={t('config_management.visual.sections.images.stream_flush_interval_ms')}
          type="number"
          placeholder="0"
          value={values.images.streamFlushIntervalMs}
          onChange={(event) =>
            onChange({
              images: {
                ...values.images,
                streamFlushIntervalMs: event.target.value,
              },
            })
          }
          disabled={disabled}
          hint={t('config_management.visual.sections.images.stream_flush_interval_ms_hint')}
          error={intervalError}
        />
        <Input
          label={t('config_management.visual.sections.images.stream_flush_min_bytes')}
          type="number"
          placeholder="0"
          value={values.images.streamFlushMinBytes}
          onChange={(event) =>
            onChange({
              images: {
                ...values.images,
                streamFlushMinBytes: event.target.value,
              },
            })
          }
          disabled={disabled}
          hint={t('config_management.visual.sections.images.stream_flush_min_bytes_hint')}
          error={minBytesError}
        />
      </SectionGrid>
      <SectionGrid>
        <ToggleRow
          title={t('config_management.visual.sections.images.enable_stream_flush')}
          description={t('config_management.visual.sections.images.enable_stream_flush_desc')}
          checked={values.images.enableStreamFlush}
          disabled={disabled}
          onChange={(enableStreamFlush) =>
            onChange({
              images: {
                ...values.images,
                enableStreamFlush,
              },
            })
          }
        />
      </SectionGrid>
    </>
  );
}

export function LegacyImagesSettings({
  values,
  disabled,
  unsupportedStatusCodeError,
  onChange,
}: {
  values: VisualConfigValues;
  disabled?: boolean;
  unsupportedStatusCodeError?: string;
  onChange: VisualConfigEditorProps['onChange'];
}) {
  const { t } = useTranslation();

  return (
    <>
      <SectionGrid>
        <Input
          label={t('config_management.visual.sections.images.codex_model')}
          placeholder="gpt-5.4"
          value={values.images.codexModel}
          onChange={(event) =>
            onChange({
              images: {
                ...values.images,
                codexModel: event.target.value,
              },
            })
          }
          disabled={disabled}
          hint={t('config_management.visual.sections.images.codex_model_hint')}
        />
        <Input
          label={t('config_management.visual.sections.images.image_model')}
          placeholder="gpt-image-2"
          value={values.images.imageModel}
          onChange={(event) =>
            onChange({
              images: {
                ...values.images,
                imageModel: event.target.value,
              },
            })
          }
          disabled={disabled}
          hint={t('config_management.visual.sections.images.image_model_hint')}
        />
        <div id="config-images-tool-models" tabIndex={-1}>
          <FieldShell
            label={t('config_management.visual.sections.images.image_models')}
            hint={t('config_management.visual.sections.images.image_models_hint')}
            compactHint
          >
            <StringListEditor
              compact
              value={values.images.imageModels}
              disabled={disabled}
              placeholder="gpt-image-2.5"
              inputAriaLabel={t('config_management.visual.sections.images.image_models')}
              onChange={(imageModels) => onChange({ images: { ...values.images, imageModels } })}
            />
          </FieldShell>
        </div>
        <Input
          label={t('config_management.visual.sections.images.unsupported_status_code')}
          type="number"
          placeholder="400"
          value={values.images.unsupportedStatusCode}
          onChange={(event) =>
            onChange({
              images: {
                ...values.images,
                unsupportedStatusCode: event.target.value,
              },
            })
          }
          disabled={disabled}
          hint={t('config_management.visual.sections.images.unsupported_status_code_hint')}
          error={unsupportedStatusCodeError}
        />
      </SectionGrid>
      <SectionGrid>
        <ToggleRow
          title={t('config_management.visual.sections.images.enable_free_plan_image_model')}
          description={t(
            'config_management.visual.sections.images.enable_free_plan_image_model_desc'
          )}
          checked={values.images.enableFreePlanImageModel}
          disabled={disabled}
          onChange={(enableFreePlanImageModel) =>
            onChange({
              images: {
                ...values.images,
                enableFreePlanImageModel,
              },
            })
          }
        />
        <ToggleRow
          title={t('config_management.visual.sections.images.enable_n_aggregation')}
          description={t('config_management.visual.sections.images.enable_n_aggregation_desc')}
          checked={values.images.enableNAggregation}
          disabled={disabled}
          onChange={(enableNAggregation) =>
            onChange({
              images: {
                ...values.images,
                enableNAggregation,
              },
            })
          }
        />
        <ToggleRow
          title={t('config_management.visual.sections.images.override_response_format_url')}
          description={t(
            'config_management.visual.sections.images.override_response_format_url_desc'
          )}
          checked={values.images.overrideResponseFormatUrl}
          disabled={disabled}
          onChange={(overrideResponseFormatUrl) =>
            onChange({
              images: {
                ...values.images,
                overrideResponseFormatUrl,
              },
            })
          }
        />
        <ToggleRow
          title={t('config_management.visual.sections.images.response_format_url_data_url')}
          description={t(
            'config_management.visual.sections.images.response_format_url_data_url_desc'
          )}
          checked={values.images.responseFormatUrlDataUrl}
          disabled={disabled}
          onChange={(responseFormatUrlDataUrl) =>
            onChange({
              images: {
                ...values.images,
                responseFormatUrlDataUrl,
              },
            })
          }
        />
        <ToggleRow
          title={t('config_management.visual.sections.images.override_transparent_background')}
          description={t(
            'config_management.visual.sections.images.override_transparent_background_desc'
          )}
          checked={values.images.overrideTransparentBackground}
          disabled={disabled}
          onChange={(overrideTransparentBackground) =>
            onChange({
              images: {
                ...values.images,
                overrideTransparentBackground,
              },
            })
          }
        />
        <ToggleRow
          title={t('config_management.visual.sections.images.override_input_fidelity')}
          description={t('config_management.visual.sections.images.override_input_fidelity_desc')}
          checked={values.images.overrideInputFidelity}
          disabled={disabled}
          onChange={(overrideInputFidelity) =>
            onChange({
              images: {
                ...values.images,
                overrideInputFidelity,
              },
            })
          }
        />
      </SectionGrid>
    </>
  );
}
