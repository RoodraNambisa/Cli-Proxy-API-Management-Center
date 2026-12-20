import { ChatGptWebImageRefill } from '@/features/chatgptWeb/components/ChatGptWebImageRefill';
import { ChatGptWebImageAggregation } from '@/features/chatgptWeb/components/ChatGptWebImageAggregation';
import { ChatGptWebGIFAspectRatio } from '@/features/chatgptWeb/components/ChatGptWebGIFAspectRatio';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, SectionStack, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ChatImageSettings(props: SettingsSectionProps) {
  const {
    values,
    validationErrors,
    disabled,
    dirtyFields,
    chatGptWebConnectionGenerationKey,
    onChange,
    activePageId,
    focusTarget,
  } = props;
  const { t } = useTranslation();

  const chatGptWebAspectRatioMaxErrorPercentError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAspectRatioMaxErrorPercent
  );

  const chatGptWebStrictSizeError = getValidationMessage(t, validationErrors?.chatgptWebStrictSize);

  const chatGptWebMaxResizeEdgePixelsError = getValidationMessage(
    t,
    validationErrors?.chatgptWebMaxResizeEdgePixels
  );

  const chatGptWebResizeToRequestedSizeError = getValidationMessage(
    t,
    validationErrors?.chatgptWebResizeToRequestedSize
  );

  const chatGptWebResizeFilterError = getValidationMessage(
    t,
    validationErrors?.chatgptWebResizeFilter
  );

  const chatGptWebMaxImageResponseMegabytesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebMaxImageResponseMegabytes
  );

  const chatGptWebMaxNError = getValidationMessage(t, validationErrors?.chatgptWebMaxN);

  const chatGptWebImageSizeDirty = hasDirtyConfigField(dirtyFields, [
    'chatgptWebAdaptSizeToAspectRatio',
    'chatgptWebStrictSize',
    'chatgptWebGIFAllowAspectRatioMismatch',
    'chatgptWebGIFAspectRatioMaxErrorPercent',
    'chatgptWebAspectRatioMaxErrorPercent',
    'chatgptWebMaxResizeEdgePixels',
    'chatgptWebResizeToRequestedSize',
    'chatgptWebResizeFilter',
    'chatgptWebMaxImageResponseMegabytes',
    'chatgptWebMaxN',
    'chatgptWebNAggregationMaxRetries',
    'chatgptWebNAggregationReturnPartial',
    'chatgptWebNAggregationConcurrency',
  ]);

  const chatGptWebImageSizeErrorCount = [
    chatGptWebStrictSizeError,
    chatGptWebAspectRatioMaxErrorPercentError,
    validationErrors?.chatgptWebGIFAspectRatioMaxErrorPercent,
    chatGptWebMaxResizeEdgePixelsError,
    chatGptWebResizeToRequestedSizeError,
    chatGptWebResizeFilterError,
    chatGptWebMaxImageResponseMegabytesError,
    chatGptWebMaxNError,
    validationErrors?.chatgptWebNAggregationConcurrency,
    validationErrors?.chatgptWebNAggregationMaxRetries,
  ].filter(Boolean).length;
  return (
    <>
      <RemoteImageSettings {...props} />
      <SettingsDisclosure
        id="config-chatgpt-web-image-size"
        title={t('config_management.settings_center.chatgpt_web.image_size_title')}
        description={t('config_management.settings_center.chatgpt_web.image_size_description')}
        summary={
          <>
            <span>
              {t(
                values.chatgptWebStrictSize
                  ? 'config_management.settings_center.chatgpt_web.image_size_status_strict'
                  : values.chatgptWebAdaptSizeToAspectRatio
                    ? 'config_management.settings_center.chatgpt_web.image_size_status_adapted'
                    : 'config_management.settings_center.status_disabled'
              )}
            </span>
            <span>
              {' · '}
              {t('config_management.settings_center.chatgpt_web.image_size_status_max_n')}{' '}
              {values.chatgptWebMaxN}
            </span>
          </>
        }
        focusTarget={focusTarget}
        targetIds={[
          'config-chatgpt-web-adapt-size-to-aspect-ratio',
          'config-chatgpt-web-strict-size',
          'config-chatgpt-web-gif-allow-aspect-ratio-mismatch',
          'config-chatgpt-web-gif-aspect-ratio-max-error-percent',
          'config-chatgpt-web-aspect-ratio-max-error-percent',
          'config-chatgpt-web-max-resize-edge-pixels',
          'config-chatgpt-web-resize-to-requested-size',
          'config-chatgpt-web-resize-filter',
          'config-chatgpt-web-max-image-response-megabytes',
          'config-chatgpt-web-max-n',
          'config-chatgpt-web-n-aggregation-concurrency',
          'config-chatgpt-web-n-aggregation-max-retries',
          'config-chatgpt-web-n-aggregation-return-partial',
        ]}
        dirty={chatGptWebImageSizeDirty}
        errorCount={chatGptWebImageSizeErrorCount}
      >
        <SectionStack>
          <div id="config-chatgpt-web-adapt-size-to-aspect-ratio">
            <ToggleRow
              title={t('config_management.settings_center.chatgpt_web.adapt_size_to_aspect_ratio')}
              description={t(
                'config_management.settings_center.chatgpt_web.adapt_size_to_aspect_ratio_description'
              )}
              checked={values.chatgptWebAdaptSizeToAspectRatio}
              disabled={disabled}
              onChange={(chatgptWebAdaptSizeToAspectRatio) =>
                onChange({
                  chatgptWebAdaptSizeToAspectRatio,
                  ...(chatgptWebAdaptSizeToAspectRatio
                    ? {}
                    : {
                        chatgptWebStrictSize: false,
                        chatgptWebResizeToRequestedSize: false,
                      }),
                })
              }
            />
          </div>
          <div id="config-chatgpt-web-strict-size">
            <ToggleRow
              title={t('config_management.settings_center.chatgpt_web.strict_size')}
              description={t(
                'config_management.settings_center.chatgpt_web.strict_size_description'
              )}
              checked={values.chatgptWebStrictSize}
              disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
              onChange={(chatgptWebStrictSize) => onChange({ chatgptWebStrictSize })}
            />
            {chatGptWebStrictSizeError ? (
              <div className="error-box">{chatGptWebStrictSizeError}</div>
            ) : null}
          </div>
          <SectionGrid>
            <Input
              id="config-chatgpt-web-aspect-ratio-max-error-percent"
              type="number"
              min={0}
              max={10}
              step={0.1}
              label={t(
                'config_management.settings_center.chatgpt_web.aspect_ratio_max_error_percent'
              )}
              hint={t(
                'config_management.settings_center.chatgpt_web.aspect_ratio_max_error_percent_description'
              )}
              error={chatGptWebAspectRatioMaxErrorPercentError}
              value={values.chatgptWebAspectRatioMaxErrorPercent}
              disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
              onChange={(event) =>
                onChange({ chatgptWebAspectRatioMaxErrorPercent: event.target.value })
              }
            />
            <Input
              id="config-chatgpt-web-max-resize-edge-pixels"
              type="number"
              min={1}
              max={3840}
              step={1}
              label={t('config_management.settings_center.chatgpt_web.max_resize_edge_pixels')}
              hint={t(
                'config_management.settings_center.chatgpt_web.max_resize_edge_pixels_description'
              )}
              error={chatGptWebMaxResizeEdgePixelsError}
              value={values.chatgptWebMaxResizeEdgePixels}
              disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
              onChange={(event) => onChange({ chatgptWebMaxResizeEdgePixels: event.target.value })}
            />
          </SectionGrid>
          <ChatGptWebGIFAspectRatio
            connectionKey={chatGptWebConnectionGenerationKey}
            active={activePageId === 'provider-chatgpt-web'}
            disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
            enabled={values.chatgptWebGIFAllowAspectRatioMismatch}
            tolerance={values.chatgptWebGIFAspectRatioMaxErrorPercent}
            error={getValidationMessage(
              t,
              validationErrors?.chatgptWebGIFAspectRatioMaxErrorPercent
            )}
            onEnabledChange={(chatgptWebGIFAllowAspectRatioMismatch) =>
              onChange({ chatgptWebGIFAllowAspectRatioMismatch })
            }
            onToleranceChange={(chatgptWebGIFAspectRatioMaxErrorPercent) =>
              onChange({ chatgptWebGIFAspectRatioMaxErrorPercent })
            }
          />
          <div id="config-chatgpt-web-resize-to-requested-size">
            <ToggleRow
              title={t('config_management.settings_center.chatgpt_web.resize_to_requested_size')}
              description={t(
                'config_management.settings_center.chatgpt_web.resize_to_requested_size_description'
              )}
              checked={values.chatgptWebResizeToRequestedSize}
              disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
              onChange={(chatgptWebResizeToRequestedSize) =>
                onChange({ chatgptWebResizeToRequestedSize })
              }
            />
            {chatGptWebResizeToRequestedSizeError ? (
              <div className="error-box">{chatGptWebResizeToRequestedSizeError}</div>
            ) : null}
          </div>
          <ImageResizeOutputSettings
            {...props}
            chatGptWebResizeFilterError={chatGptWebResizeFilterError}
            chatGptWebMaxImageResponseMegabytesError={chatGptWebMaxImageResponseMegabytesError}
          />
          <SectionGrid>
            <Input
              id="config-chatgpt-web-max-n"
              type="number"
              min={1}
              max={10}
              step={1}
              label={t('config_management.settings_center.chatgpt_web.max_n')}
              hint={t('config_management.settings_center.chatgpt_web.max_n_description')}
              error={chatGptWebMaxNError}
              value={values.chatgptWebMaxN}
              disabled={disabled}
              onChange={(event) => onChange({ chatgptWebMaxN: event.target.value })}
            />
            <ChatGptWebImageAggregation
              value={values.chatgptWebNAggregationConcurrency}
              error={getValidationMessage(t, validationErrors?.chatgptWebNAggregationConcurrency)}
              onChange={(chatgptWebNAggregationConcurrency) =>
                onChange({ chatgptWebNAggregationConcurrency })
              }
              connectionKey={chatGptWebConnectionGenerationKey}
              active={activePageId === 'provider-chatgpt-web'}
              disabled={disabled}
              enabled={Number(values.chatgptWebMaxN) > 1}
            />
          </SectionGrid>
          <ChatGptWebImageRefill
            retries={values.chatgptWebNAggregationMaxRetries}
            partial={values.chatgptWebNAggregationReturnPartial}
            onRetriesChange={(chatgptWebNAggregationMaxRetries) =>
              onChange({ chatgptWebNAggregationMaxRetries })
            }
            onPartialChange={(chatgptWebNAggregationReturnPartial) =>
              onChange({ chatgptWebNAggregationReturnPartial })
            }
            connectionKey={chatGptWebConnectionGenerationKey}
            active={activePageId === 'provider-chatgpt-web'}
            disabled={disabled}
            error={getValidationMessage(t, validationErrors?.chatgptWebNAggregationMaxRetries)}
          />
        </SectionStack>
      </SettingsDisclosure>
    </>
  );
}

function RemoteImageSettings({
  values,
  disabled,
  dirtyFields,
  onChange,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const chatGptWebRemoteImageDownloadModeOptions = useMemo(
    () => [
      {
        value: 'direct',
        label: t('config_management.settings_center.chatgpt_web.remote_image_url_mode_direct'),
      },
      {
        value: 'credential-proxy',
        label: t(
          'config_management.settings_center.chatgpt_web.remote_image_url_mode_credential_proxy'
        ),
      },
    ],
    [t]
  );

  const chatGptWebRemoteImageDirty = hasDirtyConfigField(dirtyFields, [
    'chatgptWebRemoteImageUrlEnabled',
    'chatgptWebRemoteImageUrlDownloadMode',
    'chatgptWebNormalizeRemoteImageMime',
  ]);
  return (
    <SettingsDisclosure
      id="config-chatgpt-web-remote-image-url"
      title={t('config_management.settings_center.chatgpt_web.remote_image_url_title')}
      description={t('config_management.settings_center.chatgpt_web.remote_image_url_description')}
      summary={t(
        values.chatgptWebRemoteImageUrlEnabled
          ? values.chatgptWebRemoteImageUrlDownloadMode === 'credential-proxy'
            ? 'config_management.settings_center.chatgpt_web.remote_image_url_status_proxy'
            : 'config_management.settings_center.chatgpt_web.remote_image_url_status_direct'
          : 'config_management.settings_center.status_disabled'
      )}
      focusTarget={focusTarget}
      targetIds={[
        'config-chatgpt-web-remote-image-url-enabled',
        'config-chatgpt-web-remote-image-url-download-mode',
        'config-chatgpt-web-normalize-remote-image-mime',
      ]}
      dirty={chatGptWebRemoteImageDirty}
    >
      <SectionStack>
        <div id="config-chatgpt-web-remote-image-url-enabled">
          <ToggleRow
            title={t('config_management.settings_center.chatgpt_web.remote_image_url_enabled')}
            description={t(
              'config_management.settings_center.chatgpt_web.remote_image_url_enabled_description'
            )}
            checked={values.chatgptWebRemoteImageUrlEnabled}
            disabled={disabled}
            onChange={(chatgptWebRemoteImageUrlEnabled) =>
              onChange({ chatgptWebRemoteImageUrlEnabled })
            }
          />
        </div>
        <FieldShell
          label={t('config_management.settings_center.chatgpt_web.remote_image_url_download_mode')}
          htmlFor="config-chatgpt-web-remote-image-url-download-mode"
          hint={t(
            'config_management.settings_center.chatgpt_web.remote_image_url_download_mode_description'
          )}
        >
          <Select
            id="config-chatgpt-web-remote-image-url-download-mode"
            value={values.chatgptWebRemoteImageUrlDownloadMode}
            options={chatGptWebRemoteImageDownloadModeOptions}
            disabled={disabled || !values.chatgptWebRemoteImageUrlEnabled}
            onChange={(chatgptWebRemoteImageUrlDownloadMode) =>
              onChange({
                chatgptWebRemoteImageUrlDownloadMode:
                  chatgptWebRemoteImageUrlDownloadMode === 'credential-proxy'
                    ? 'credential-proxy'
                    : 'direct',
              })
            }
          />
        </FieldShell>
        <div id="config-chatgpt-web-normalize-remote-image-mime">
          <ToggleRow
            title={t('config_management.settings_center.chatgpt_web.normalize_remote_image_mime')}
            description={t(
              'config_management.settings_center.chatgpt_web.normalize_remote_image_mime_description'
            )}
            checked={values.chatgptWebNormalizeRemoteImageMime}
            disabled={disabled || !values.chatgptWebNormalizeMismatchedImageMime}
            onChange={(chatgptWebNormalizeRemoteImageMime) =>
              onChange({ chatgptWebNormalizeRemoteImageMime })
            }
          />
        </div>
        <div className={styles.localPreferenceNotice}>
          {t('config_management.settings_center.chatgpt_web.remote_image_url_security_notice')}
        </div>
      </SectionStack>
    </SettingsDisclosure>
  );
}

function ImageResizeOutputSettings({
  values,
  disabled,
  onChange,
  chatGptWebResizeFilterError,
  chatGptWebMaxImageResponseMegabytesError,
}: SettingsSectionProps & {
  chatGptWebResizeFilterError?: string;
  chatGptWebMaxImageResponseMegabytesError?: string;
}) {
  const { t } = useTranslation();
  const chatGptWebResizeFilterOptions = useMemo(
    () => [
      {
        value: 'catmull-rom',
        label: t('config_management.settings_center.chatgpt_web.resize_filter_catmull_rom'),
      },
      {
        value: 'approx-bilinear',
        label: t('config_management.settings_center.chatgpt_web.resize_filter_approx_bilinear'),
      },
    ],
    [t]
  );
  return (
    <SectionGrid>
      <FieldShell
        label={t('config_management.settings_center.chatgpt_web.resize_filter')}
        htmlFor="config-chatgpt-web-resize-filter"
        hint={t('config_management.settings_center.chatgpt_web.resize_filter_description')}
        error={chatGptWebResizeFilterError}
      >
        <Select
          id="config-chatgpt-web-resize-filter"
          value={values.chatgptWebResizeFilter}
          options={chatGptWebResizeFilterOptions}
          disabled={
            disabled ||
            !values.chatgptWebAdaptSizeToAspectRatio ||
            !values.chatgptWebResizeToRequestedSize
          }
          onChange={(chatgptWebResizeFilter) => onChange({ chatgptWebResizeFilter })}
        />
      </FieldShell>
      <Input
        id="config-chatgpt-web-max-image-response-megabytes"
        type="number"
        min={1}
        max={256}
        step={1}
        label={t('config_management.settings_center.chatgpt_web.max_image_response_megabytes')}
        hint={t(
          'config_management.settings_center.chatgpt_web.max_image_response_megabytes_description'
        )}
        error={chatGptWebMaxImageResponseMegabytesError}
        value={values.chatgptWebMaxImageResponseMegabytes}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebMaxImageResponseMegabytes: event.target.value })}
      />
    </SectionGrid>
  );
}
