import { useTierSupport } from '@/hooks/useTierSupport';
import { TierSelect } from '@/components/providers/ServiceTierPolicy';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { ChatGptWebImageRefill } from '@/features/chatgptWeb/components/ChatGptWebImageRefill';
import { ChatGptWebImageAggregation } from '@/features/chatgptWeb/components/ChatGptWebImageAggregation';
import { ChatGptWebGIFAspectRatio } from '@/features/chatgptWeb/components/ChatGptWebGIFAspectRatio';
import { ChatGptWebImageFormatsEditor } from '@/features/chatgptWeb/components/ChatGptWebImageFormatsEditor';
import { NetworkSettingsEditor } from '@/features/network/NetworkSettingsEditor';
import { useNetworkSupport, useOpenAIVideoSupport } from '@/features/network/useNetworkSupport';
import { CodexIdentityEditor, useCodexIdentitySupport } from '@/features/codexIdentity/CodexIdentityEditor';
import trafficStyles from '@/features/traffic/Traffic.module.scss';
import { QueueFields } from '@/features/traffic/QueueFields';
import { useAdmissionOptions } from '@/features/traffic/useTraffic';
import { readTrafficVisibility } from '@/features/traffic/visibility';
import { defaultRoutingAdmission, emptyQueue } from '@/features/traffic/types';
import { ModelCatalogSources } from './ModelCatalogSources';
import { CodexServiceTiersEditor } from './CodexServiceTiersEditor';
import { AuthImagePriorityFields } from './AuthImagePriorityFields';
import { PayloadReplaceEditor } from './PayloadReplaceEditor';
import { clientToolSupported, type CodexClientTools } from '@/utils/codexClientTools';
import { useConfigStore } from '@/stores/useConfigStore';
import { AUTH_IMAGE_PRIORITY_CAPABILITY, authImagePriorityScope } from '@/utils/authModelExclusions';
import { GlobalProxyRegionEditor } from '@/features/proxyIp/ProxyRegionFields';
import { ChatGptWebTLSSwitch } from '@/features/chatgptWeb/components/ChatGptWebTLSSwitch';
import { TimeContextEditor } from '@/features/proxyIp/TimeContextEditor';
import { CodexAutoCookieEditor } from './CodexAutoCookieEditor';
import { CodexResponseGuardEditor } from './CodexResponseGuardEditor';
import { RoutingCredentialPicker } from './RoutingCredentialPicker';
import { CodexStateEditor } from './CodexStateEditor';
import { CodexQuotaAutoDisableEditor } from './CodexQuotaAutoDisableEditor';
import { ChatGptWebLibraryCleanup } from './ChatGptWebLibraryCleanup';
import { GrokConfigEditor } from './GrokConfigEditor';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ResponseModelRewriteEditor } from './ResponseModelRewriteEditor';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  IconCode,
  IconDiamond,
  IconExternalLink,
  IconEye,
  IconKey,
  IconSatellite,
  IconSearch,
  IconSettings,
  IconShield,
  IconTimer,
  IconTrendingUp,
  type IconProps,
} from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigFocusContext } from '@/components/config/configFocus';
import { useSettingsDisclosure } from '@/components/config/useSettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import { OAuthSettingsEditor } from '@/components/config/OAuthSettingsEditor';
import { OAuthRequestScopedErrorsEditor } from '@/components/config/OAuthRequestScopedErrorsEditor';
import { CodexLiveMediaEditor } from '@/components/config/CodexLiveMediaEditor';
import { matchConfigSearch, normalizeConfigSearchQuery } from '@/components/config/configSearch';
import {
  CONFIG_PAGE_DEFINITIONS,
  CONFIG_SEARCH_DEFINITIONS,
  DEFAULT_CONFIG_PAGE_ID,
  configPageHasDirtyFields,
  isConfigPageId,
  resolveConfigSection,
  type ConfigPageDefinition,
  type ConfigPageGroupId,
  type ConfigPageId,
} from '@/components/config/configCatalog';
import type {
  AuthModelExclusionVisualEntry,
  CodexCustomModelValidationErrors,
  ErrorResponseRewriteVisualEntry,
  FixedErrorCooldownScope,
  FixedErrorCooldownVisualEntry,
  NativeImageEndpointVisualConfig,
  NonRetryableErrorVisualEntry,
  PayloadFilterRule,
  PayloadParamValidationErrorCode,
  PayloadRule,
  RoutingPriorityOverrideStrategy,
  RoutingPriorityOverrideVisualEntry,
  RoutingSubscriptionOverrideVisualEntry,
  VisualConfigFieldPath,
  VisualConfigValidationErrorCode,
  VisualConfigValidationErrors,
  VisualConfigValues,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import {
  CODEX_FINGERPRINT_MODES,
  MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
  MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
  type CodexFingerprintDefaultMode,
  type CodexTurnStatePolicy,
} from '@/types/config';
import { configApi, type ProxyUrlCheckResult } from '@/services/api/config';
import { chatGptWebApi } from '@/services/api/chatgptWeb';
import { useFrontendFeatureStore } from '@/stores';
import {
  isAuthModelExclusionAllMode,
  normalizeAuthModelExclusionModels,
} from '@/utils/authModelExclusions';
import {
  ApiKeysCardEditor,
  CodexCustomModelsEditor,
  PayloadFilterRulesEditor,
  PayloadRulesEditor,
  StringListEditor,
  TagListEditor,
} from './VisualConfigEditorBlocks';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import styles from './VisualConfigEditor.module.scss';

type VisualPage = ConfigPageDefinition & {
  title: string;
  description: string;
  icon: ComponentType<IconProps>;
  errorCount: number;
  dirty: boolean;
};

const CONFIG_PAGE_ICONS: Record<ConfigPageId, ComponentType<IconProps>> = {
  'global-basics': IconSettings,
  'global-interface': IconEye,
  'global-credentials': IconKey,
  'global-network': IconTrendingUp,
  'global-request': IconTimer,
  'global-observability': IconDiamond,
  'global-streaming': IconSatellite,
  'provider-codex': IconCode,
  'provider-antigravity': IconShield,
  'provider-chatgpt-web': IconCode,
  'provider-grok': IconSatellite,
  'advanced-payload': IconCode,
};

const CONFIG_PAGE_GROUPS: ConfigPageGroupId[] = ['global', 'providers', 'advanced'];

interface VisualConfigEditorProps {
  sourceYaml?: string;
  values: VisualConfigValues;
  baselineValues: VisualConfigValues;
  validationErrors?: VisualConfigValidationErrors;
  codexCustomModelValidationErrors?: CodexCustomModelValidationErrors;
  hasPayloadValidationErrors?: boolean;
  disabled?: boolean;
  dirtyFields?: string[];
  requestBodyDirty?: boolean;
  requestBodyErrorCount?: number;
  chatGptWebSentinelDirty?: boolean;
  chatGptWebSentinelErrorCount?: number;
  chatGptWebConnectionGenerationKey?: string;
  renderRequestBodyPanels?: (options: { focusTarget?: string }) => ReactNode;
  renderChatGptWebSentinel?: (options: { active: boolean; focusTarget?: string }) => ReactNode;
  onChange: (values: Partial<VisualConfigValues>) => void;
}

const CHATGPT_WEB_AUTO_DELETE_STATS_POLL_MS = 15_000;

function getValidationMessage(
  t: ReturnType<typeof useTranslation>['t'],
  errorCode?: VisualConfigValidationErrorCode | PayloadParamValidationErrorCode
) {
  if (!errorCode) return undefined;
  return t(`config_management.visual.validation.${errorCode}`);
}

function limitOverrideSummary(value: string | undefined, t: ReturnType<typeof useTranslation>['t']) {
  if (!value?.trim()) return '';
  return Number(value) === 0 ? t('traffic.unlimited') : value;
}

type ToggleRowProps = {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
};

function ToggleRow({ title, description, checked, disabled, onChange }: ToggleRowProps) {
  return (
    <div className={styles.toggleRow}>
      <div className={styles.toggleCopy}>
        <div className={styles.toggleTitle}>{title}</div>
        {description ? <ConfigHelp title={title} text={description} /> : null}
      </div>
      <ToggleSwitch checked={checked} onChange={onChange} disabled={disabled} ariaLabel={title} />
    </div>
  );
}

function SectionGrid({ children }: { children: ReactNode }) {
  return <div className={styles.sectionGrid}>{children}</div>;
}

function SectionStack({ children }: { children: ReactNode }) {
  return <div className={styles.sectionStack}>{children}</div>;
}

function PageGroup({
  active,
  id,
  children,
}: {
  active: boolean;
  id?: string;
  children: ReactNode;
}) {
  if (!active) return null;
  return (
    <div id={id} className={styles.pageGroup}>
      {children}
    </div>
  );
}

function Divider() {
  return <div className={styles.divider} />;
}

function SectionSubsection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.subsection}>
      <div className={styles.subsectionHeader}>
        <h4 className={styles.subsectionTitle}>{title}</h4>
        {description ? <p className={styles.subsectionDescription}>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}


function hasDirtyConfigField(dirtyFields: string[], prefixes: string[]) {
  return dirtyFields.some((field) =>
    prefixes.some((prefix) => field === prefix || field.startsWith(`${prefix}.`))
  );
}

function FieldShell({
  label,
  labelId,
  htmlFor,
  hint,
  hintId,
  compactHint = false,
  error,
  errorId,
  children,
}: {
  label: string;
  labelId?: string;
  htmlFor?: string;
  hint?: string;
  hintId?: string;
  compactHint?: boolean;
  error?: string;
  errorId?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.fieldShell}>
      <label id={labelId} htmlFor={htmlFor} className={styles.fieldLabel}>
        {label}
      </label>
      {children}
      {error ? (
        <div id={errorId} className="error-box">
          {error}
        </div>
      ) : null}
      {hint ? (
        <div id={hintId} className={styles.fieldHint}>
          {compactHint ? <ConfigHelp title={label} text={hint} /> : hint}
        </div>
      ) : null}
    </div>
  );
}

function NativeImageEndpointEditor({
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
  const { expanded, setExpanded: handleExpandedChange } = useSettingsDisclosure({ storageKey,
    focusTarget, focusMatches: Boolean(focusTarget?.startsWith(targetPrefix)),
    dirty, errorCount: statusCodeError ? 1 : 0, defaultExpanded: value.enabled });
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

function ImagesStreamFlushSettings({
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

function LegacyImagesSettings({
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

export function VisualConfigEditor({
  sourceYaml,
  values,
  baselineValues,
  validationErrors,
  codexCustomModelValidationErrors,
  hasPayloadValidationErrors = false,
  disabled = false,
  dirtyFields = [],
  requestBodyDirty = false,
  requestBodyErrorCount = 0,
  chatGptWebSentinelDirty = false,
  chatGptWebSentinelErrorCount = 0,
  chatGptWebConnectionGenerationKey = '',
  renderRequestBodyPanels,
  renderChatGptWebSentinel,
  onChange,
}: VisualConfigEditorProps) {
  const { runtime: providerOptions } = useChannelProviders();
  const errorSources = [{ value: 'local', label: 'Local' }, ...providerOptions];
  const { t } = useTranslation();
  const navigate = useNavigate();
  const routingPlanTypeSuggestionOptions = useMemo(
    () => [
      {
        value: 'free',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_free'
        ),
      },
      {
        value: 'plus',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_plus'
        ),
      },
      {
        value: 'pro',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_pro'
        ),
      },
      {
        value: 'team',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_team'
        ),
      },
      {
        value: 'business',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_business'
        ),
      },
      {
        value: 'enterprise',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise'
        ),
      },
      {
        value: 'go',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_go'
        ),
      },
      {
        value: 'k12',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_k12'
        ),
      },
      {
        value: 'free_workspace',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_free_workspace'
        ),
      },
      {
        value: 'prolite',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_prolite'
        ),
      },
      {
        value: 'education',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_education'
        ),
      },
      {
        value: 'edu',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu'
        ),
      },
      {
        value: 'edu_plus',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu_plus'
        ),
      },
      {
        value: 'edu_pro',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu_pro'
        ),
      },
      {
        value: 'enterprise_cbp_automation',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise_cbp_automation'
        ),
      },
      {
        value: 'enterprise_cbp_usage_based',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise_cbp_usage_based'
        ),
      },
      {
        value: 'finserv',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_finserv'
        ),
      },
      {
        value: 'hc',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_hc'
        ),
      },
      {
        value: 'quorum',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_quorum'
        ),
      },
      {
        value: 'sci',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_sci'
        ),
      },
    ],
    [t]
  );
  const codexAgentIdentityConversionVisible = useFrontendFeatureStore(
    (state) => state.visibility.codexAgentIdentityConversion
  );
  const setFrontendFeatureVisible = useFrontendFeatureStore((state) => state.setFeatureVisible);
  const trafficVisibility = values.trafficVisibility ?? readTrafficVisibility(undefined);
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const [activePageId, setActivePageId] = useState<ConfigPageId>(() => {
    const resolvedSection = resolveConfigSection(sectionParam);
    if (resolvedSection) return resolvedSection.pageId;
    const persisted = localStorage.getItem('config-management:visual-page');
    return isConfigPageId(persisted) ? persisted : DEFAULT_CONFIG_PAGE_ID;
  });
  const [chatGptWebAutoDeletedCount, setChatGptWebAutoDeletedCount] = useState<number | null>(null);
  const [configSearchQuery, setConfigSearchQuery] = useState('');
  const [focusTarget, setFocusTarget] = useState<string | undefined>(
    () => resolveConfigSection(sectionParam)?.targetId
  );
  const [focusRequest, setFocusRequest] = useState(0);
  const routingStrategyLabelId = useId();
  const routingStrategyHintId = `${routingStrategyLabelId}-hint`;
  const maintenanceDeleteStatusCodesInputId = useId();
  const maintenanceDeleteStatusCodesHintId = `${maintenanceDeleteStatusCodesInputId}-hint`;
  const maintenanceDeleteStatusCodesErrorId = `${maintenanceDeleteStatusCodesInputId}-error`;
  const noCooldownStatusCodesInputId = useId();
  const noCooldownStatusCodesHintId = `${noCooldownStatusCodesInputId}-hint`;
  const noCooldownStatusCodesErrorId = `${noCooldownStatusCodesInputId}-error`;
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
  const [proxyCheckLoading, setProxyCheckLoading] = useState(false);
  const [proxyCheckResult, setProxyCheckResult] = useState<ProxyUrlCheckResult | null>(null);
  const [proxyCheckError, setProxyCheckError] = useState('');

  useEffect(() => {
    setChatGptWebAutoDeletedCount(null);
    if (
      disabled ||
      activePageId !== 'provider-chatgpt-web' ||
      chatGptWebConnectionGenerationKey.trim() === ''
    ) {
      return;
    }

    const controller = new AbortController();
    let disposed = false;
    let loadingStats = false;
    const loadStats = async () => {
      if (loadingStats) return;
      loadingStats = true;
      try {
        const stats = await chatGptWebApi.getAutoDeleteDeadStats(controller.signal);
        if (disposed) return;
        const count = Number(stats.deleted_count);
        setChatGptWebAutoDeletedCount(Number.isSafeInteger(count) && count >= 0 ? count : null);
      } catch {
        if (!disposed) setChatGptWebAutoDeletedCount(null);
      } finally {
        loadingStats = false;
      }
    };
    void loadStats();
    const timer = window.setInterval(() => void loadStats(), CHATGPT_WEB_AUTO_DELETE_STATS_POLL_MS);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activePageId, chatGptWebConnectionGenerationKey, disabled]);
  const proxyUrlDirty = values.proxyUrl !== baselineValues.proxyUrl;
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
  const { expanded: legacyImagesExpanded, setExpanded: setLegacyImagesExpanded } = useSettingsDisclosure({
    storageKey: 'config-management:images-legacy-expanded', focusTarget, focusRequest,
    focusMatches: focusTarget === 'config-images-legacy' || focusTarget === 'config-images-tool-models',
    dirty: legacyImagesDirty, errorCount: validationErrors?.['images.unsupportedStatusCode'] ? 1 : 0,
    defaultExpanded: !collapseLegacyImagesSettings,
  });
  const fixedErrorCooldownScopeOptions = useMemo(
    () => [
      {
        value: 'model',
        label: t('config_management.visual.sections.quota.fixed_error_cooldowns_scope_model'),
      },
      {
        value: 'auth',
        label: t('config_management.visual.sections.quota.fixed_error_cooldowns_scope_auth'),
      },
    ],
    [t]
  );
  const routingPriorityOverrideStrategyOptions = useMemo(
    () => [
      {
        value: '',
        label: t('config_management.visual.sections.network.priority_overrides_strategy_inherit'),
      },
      {
        value: 'round-robin',
        label: t('config_management.visual.sections.network.strategy_round_robin'),
      },
      {
        value: 'weighted-round-robin',
        label: t('config_management.visual.sections.network.strategy_weighted_round_robin'),
      },
      {
        value: 'fill-first',
        label: t('config_management.visual.sections.network.strategy_fill_first'),
      },
      {
        value: 'random',
        label: t('config_management.visual.sections.network.strategy_random'),
      },
    ],
    [t]
  );
  const disabledImageGenerationToolActionOptions = useMemo(
    () => [
      {
        value: 'remove',
        label: t('config_management.visual.sections.auth.disabled_image_tool_action_remove'),
      },
      {
        value: 'error',
        label: t('config_management.visual.sections.auth.disabled_image_tool_action_error'),
      },
    ],
    [t]
  );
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
  const managementDiagnosticsDetailOptions = useMemo(
    () => [
      {
        value: 'safe',
        label: t('config_management.visual.sections.remote.diagnostics_detail_safe'),
      },
      {
        value: 'full',
        label: t('config_management.visual.sections.remote.diagnostics_detail_full'),
      },
    ],
    [t]
  );
  const codexTurnStatePolicyOptions = useMemo(
    () => [
      {
        value: 'passthrough',
        label: t('config_management.visual.sections.network.codex_turn_state_policy_passthrough'),
      },
      {
        value: 'guard-cross-account',
        label: t(
          'config_management.visual.sections.network.codex_turn_state_policy_guard_cross_account'
        ),
      },
      {
        value: 'same-account-only',
        label: t(
          'config_management.visual.sections.network.codex_turn_state_policy_same_account_only'
        ),
      },
      {
        value: 'strip',
        label: t('config_management.visual.sections.network.codex_turn_state_policy_strip'),
      },
    ],
    [t]
  );
  const codexFingerprintDefaultModeOptions = useMemo(
    () =>
      CODEX_FINGERPRINT_MODES.map((mode) => ({
        value: mode,
        label: t(`auth_files.codex_fingerprint_modes.${mode}`),
      })),
    [t]
  );
  const codexTurnStatePolicyHint = {
    passthrough: t(
      'config_management.visual.sections.network.codex_turn_state_policy_passthrough_desc'
    ),
    'guard-cross-account': t(
      'config_management.visual.sections.network.codex_turn_state_policy_guard_cross_account_desc'
    ),
    'same-account-only': t(
      'config_management.visual.sections.network.codex_turn_state_policy_same_account_only_desc'
    ),
    strip: t('config_management.visual.sections.network.codex_turn_state_policy_strip_desc'),
  }[values.codexTurnStatePolicy];

  const portError = getValidationMessage(t, validationErrors?.port);
  const rmAccessPathError = getValidationMessage(t, validationErrors?.rmAccessPath);
  const logsMaxSizeError = getValidationMessage(t, validationErrors?.logsMaxTotalSizeMb);
  const logsRetentionDaysError = getValidationMessage(t, validationErrors?.logsRetentionDays);
  const usageStatisticsPersistIntervalError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsPersistIntervalSeconds
  );
  const usageStatisticsDetailRetentionDaysError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsDetailRetentionDays
  );
  const usageStatisticsMaxStorageMegabytesError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsMaxStorageMegabytes
  );
  const requestRetryError = getValidationMessage(t, validationErrors?.requestRetry);
  const maxRetryCredentialsError = getValidationMessage(t, validationErrors?.maxRetryCredentials);
  const maxRetryIntervalError = getValidationMessage(t, validationErrors?.maxRetryInterval);
  const codexFingerprintSessionIdentityPoolSizeError = getValidationMessage(
    t,
    validationErrors?.codexFingerprintSessionIdentityPoolSize
  );
  const routingFillFirstRangeError = getValidationMessage(
    t,
    validationErrors?.routingFillFirstRange
  );
  const routingFillFirstPerAuthRpmError = getValidationMessage(
    t,
    validationErrors?.routingFillFirstPerAuthRpm
  );
  const admissionOptions = useAdmissionOptions();
  const admissionSupported = admissionOptions?.admission === true;
  const steeringSupported = useConfigStore(
    (state) => typeof state.config?.codex?.responseSteering === 'boolean'
  );
  const streamTimeoutSupported = useConfigStore(
    (state) => typeof state.config?.codex?.streamBootstrapTimeout === 'string'
  );
  const networkSupported = useNetworkSupport();
  const videosSupported = useOpenAIVideoSupport();
  const codexIdentitySupported = useCodexIdentitySupport();
  const clientRaw = useConfigStore((state) => state.config?.raw);
  const showReplacements = clientRaw?.['payload-replace-supported'] === true;
  const showToolSearch = clientToolSupported(clientRaw, 'toolSearch');
  const showApplyPatch = clientToolSupported(clientRaw, 'applyPatch');
  const showSessionInstructions = clientToolSupported(clientRaw, 'disableSessionInstructions');
  const showSearchCache = clientToolSupported(clientRaw, 'cacheEnabled');
  const clientTools = values.codexClientTools;
  const changeClientTools = (patch: Partial<CodexClientTools>) =>
    onChange({ codexClientTools: { ...clientTools, ...patch } });
  const rebindSupported = useConfigStore(state => state.config?.raw?.['session-affinity-rebind-supported'] === true);
  const cooldownSupported = useConfigStore(state => state.config?.raw?.['cooldown-policy-supported'] === true);
  const oauthSettingsSupported = useConfigStore((state) => state.config?.raw?.['oauth-settings-supported'] === true);
  const usageIdsSupported = useConfigStore(
    (state) => typeof state.config?.raw?.['usage-correlation-id-mode'] === 'string'
  );
  const tierSupported = useTierSupport();
  const spilloverSupported = useConfigStore(state => state.config?.raw?.['session-affinity-capacity-spillover-supported'] === true);
  const catalogSourcesSupported = useConfigStore(state => state.config?.raw?.['model-catalog-management-supported'] === true);
  const credentialImagesSupported = useCodexImageSupport();
  const imagePrioritySupported = useConfigStore(state => state.config?.raw?.[AUTH_IMAGE_PRIORITY_CAPABILITY] === true);
  const routingAdmission = values.routingAdmission ?? defaultRoutingAdmission();
  const routingPerAuthRequestLimitError = getValidationMessage(
    t,
    validationErrors?.routingPerAuthRequestLimit
  );
  const routingPerAuthRequestWindowMinutesError = getValidationMessage(
    t,
    validationErrors?.routingPerAuthRequestWindowMinutes
  );
  const noCooldownStatusCodesError = getValidationMessage(
    t,
    validationErrors?.noCooldownStatusCodes
  );
  const chatGptWebAutoDeleteDeadPrioritiesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoDeleteDeadPriorities
  );
  const chatGptWebAutoReloginWorkersError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoReloginWorkers
  );
  const chatGptWebAutoReloginQueueSizeError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoReloginQueueSize
  );
  const chatGptWebManualReloginConcurrencyError = getValidationMessage(
    t,
    validationErrors?.chatgptWebManualReloginConcurrency
  );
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
  const chatGptWebImageMaxInFlightError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageMaxInFlight
  );
  const chatGptWebImageAdmissionQueueSizeError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageAdmissionQueueSize
  );
  const chatGptWebImageAdmissionWaitMillisecondsError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageAdmissionWaitMilliseconds
  );
  const chatGptWebImageMaxFinalizersError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageMaxFinalizers
  );
  const chatGptWebImageCompletionReserveMegabytesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageCompletionReserveMegabytes
  );
  const chatGptWebImageMemoryCapacityMegabytesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageMemoryCapacityMegabytes
  );
  const chatGptWebImagePollConcurrencyError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImagePollConcurrency
  );
  const chatGptWebImagePollStallSecondsError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImagePollStallSeconds
  );
  const chatGptWebImageRequestTimeoutSecondsError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageRequestTimeoutSeconds
  );
  const chatGptWebImageBootstrapTimeoutError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageBootstrapTimeoutSeconds
  );
  const chatGptWebImageBootstrapRetriesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageBootstrapRetries
  );
  const chatGptWebImageMemoryFinalizerConcurrencyError = getValidationMessage(
    t,
    validationErrors?.chatgptWebImageMemoryFinalizerConcurrency
  );
  const fixedErrorCooldownsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('fixedErrorCooldowns.'))
        .length,
    [validationErrors]
  );
  const nonRetryableErrorsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('nonRetryableErrors.'))
        .length,
    [validationErrors]
  );
  const errorResponseRewritesErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('errorResponseRewrites.'))
        .length,
    [validationErrors]
  );
  const oauthRequestScopedErrorsErrorCount = useMemo(
    () => Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('oauthRequestScopedErrors.')).length,
    [validationErrors]
  );
  const authModelExclusionsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('authModelExclusions.'))
        .length,
    [validationErrors]
  );
  const disabledImageGenerationToolStatusCodeError = getValidationMessage(
    t,
    validationErrors?.['disabledImageGenerationToolError.statusCode']
  );
  const routingPriorityOverridesErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) =>
        key.startsWith('routingPriorityOverrides.')
      ).length,
    [validationErrors]
  );
  const credentialAccessDirty = hasDirtyConfigField(dirtyFields, ['rmSecretKey', 'authDir']);
  const apiKeysDirty = hasDirtyConfigField(dirtyFields, ['apiKeysText', 'apiKeyNames']);
  const authModelExclusionsDirty = hasDirtyConfigField(dirtyFields, ['authModelExclusions']);
  const proxySettingsDirty = hasDirtyConfigField(dirtyFields, ['proxyUrl']);
  const retrySettingsDirty = hasDirtyConfigField(dirtyFields, [
    'requestRetry',
    'maxRetryCredentials',
    'maxRetryInterval',
  ]);
  const routingSettingsDirty = hasDirtyConfigField(dirtyFields, [
    'routingServiceTierPolicy',
    'routingStrategy',
    'routingFillFirstRange',
    'routingFillFirstPerAuthRpm',
    'routingAdmission',
    'routingPerAuthRequestLimit',
    'routingPerAuthRequestWindowMinutes',
  ]);
  const routingPriorityOverridesDirty = hasDirtyConfigField(dirtyFields, [
    'routingPriorityOverrides',
  ]);
  const sessionSettingsDirty = hasDirtyConfigField(dirtyFields, [
    'routingSessionAffinity',
    'routingSessionAffinityUseHistory',
    'routingSessionAffinityAcrossPriorities',
    'routingRebind', 'routingNeverModels',
    'routingSessionAffinityCapacitySpillover',
    'routingSessionAffinitySubagents',
    'routingSessionAffinityLCP',
    'routingSessionAffinityFailover',
    'routingSessionAffinityTTL',
    'forceModelPrefix',
    'wsAuth',
  ]);
  const nonRetryableErrorsDirty = hasDirtyConfigField(dirtyFields, ['nonRetryableErrors']);
  const errorResponseRewritesDirty = hasDirtyConfigField(dirtyFields, ['errorResponseRewrites']);
  const fixedErrorCooldownsDirty = hasDirtyConfigField(dirtyFields, ['fixedErrorCooldowns']);
  const noCooldownStatusCodesDirty = hasDirtyConfigField(dirtyFields, ['noCooldownStatusCodes']);
  const chatGptWebRemoteImageDirty = hasDirtyConfigField(dirtyFields, [
    'chatgptWebRemoteImageUrlEnabled',
    'chatgptWebRemoteImageUrlDownloadMode',
    'chatgptWebNormalizeRemoteImageMime',
  ]);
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
  const chatGptWebImageCapacityDirty = hasDirtyConfigField(dirtyFields, [
    'chatgptWebImageMaxInFlight',
    'chatgptWebImageAdmissionQueueSize',
    'chatgptWebImageAdmissionWaitMilliseconds',
    'chatgptWebImageMaxFinalizers',
    'chatgptWebImageCompletionReserveMegabytes',
    'chatgptWebImageMemoryCapacityMegabytes',
    'chatgptWebImagePollConcurrency',
    'chatgptWebImagePollStallBreakerEnabled',
    'chatgptWebImagePollStallSeconds',
    'chatgptWebImageRequestTimeoutSeconds',
    'chatgptWebImageBootstrapTimeoutSeconds',
    'chatgptWebImageBootstrapRetries',
    'chatgptWebImageMemoryFinalizerConcurrency',
  ]);
  const chatGptWebImageCapacityErrorCount = [
    chatGptWebImageMaxInFlightError,
    chatGptWebImageAdmissionQueueSizeError,
    chatGptWebImageAdmissionWaitMillisecondsError,
    chatGptWebImageMaxFinalizersError,
    chatGptWebImageCompletionReserveMegabytesError,
    chatGptWebImageMemoryCapacityMegabytesError,
    chatGptWebImagePollConcurrencyError,
    chatGptWebImagePollStallSecondsError,
    chatGptWebImageRequestTimeoutSecondsError,
    chatGptWebImageBootstrapTimeoutError,
    chatGptWebImageBootstrapRetriesError,
    chatGptWebImageMemoryFinalizerConcurrencyError,
  ].filter(Boolean).length;
  const retrySettingsErrorCount = [
    requestRetryError,
    maxRetryCredentialsError,
    maxRetryIntervalError,
  ].filter(Boolean).length;
  const routingSettingsErrorCount = [
    validationErrors?.routingAdmission,
    routingFillFirstRangeError,
    routingFillFirstPerAuthRpmError,
    routingPerAuthRequestLimitError,
    routingPerAuthRequestWindowMinutesError,
  ].filter(Boolean).length;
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
  const authMaintenanceScanIntervalError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.scanIntervalSeconds']
  );
  const authMaintenanceDeleteIntervalError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.deleteIntervalSeconds']
  );
  const authMaintenanceDeleteStatusCodesError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.deleteStatusCodes']
  );
  const authMaintenanceQuotaStrikeThresholdError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.quotaStrikeThreshold']
  );
  const authMaintenanceDisableQuotaStrikeThresholdError = getValidationMessage(
    t,
    validationErrors?.['authMaintenance.disableQuotaStrikeThreshold']
  );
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

  const handleApiKeysTextChange = useCallback(
    (apiKeysText: string, apiKeyNames?: Record<string, string>) => onChange({ apiKeysText, ...(apiKeyNames ? { apiKeyNames } : {}) }),
    [onChange]
  );
  const handleCodexCustomModelsChange = useCallback(
    (codexCustomModels: VisualConfigValues['codexCustomModels']) => onChange({ codexCustomModels }),
    [onChange]
  );
  const handlePayloadDefaultRulesChange = useCallback(
    (payloadDefaultRules: PayloadRule[]) => onChange({ payloadDefaultRules }),
    [onChange]
  );
  const handlePayloadDefaultRawRulesChange = useCallback(
    (payloadDefaultRawRules: PayloadRule[]) => onChange({ payloadDefaultRawRules }),
    [onChange]
  );
  const handlePayloadOverrideRulesChange = useCallback(
    (payloadOverrideRules: PayloadRule[]) => onChange({ payloadOverrideRules }),
    [onChange]
  );
  const handlePayloadOverrideRawRulesChange = useCallback(
    (payloadOverrideRawRules: PayloadRule[]) => onChange({ payloadOverrideRawRules }),
    [onChange]
  );
  const handlePayloadFilterRulesChange = useCallback(
    (payloadFilterRules: PayloadFilterRule[]) => onChange({ payloadFilterRules }),
    [onChange]
  );
  const handleFixedErrorCooldownsChange = useCallback(
    (fixedErrorCooldowns: FixedErrorCooldownVisualEntry[]) => onChange({ fixedErrorCooldowns }),
    [onChange]
  );
  const handleNonRetryableErrorsChange = useCallback(
    (nonRetryableErrors: NonRetryableErrorVisualEntry[]) => onChange({ nonRetryableErrors }),
    [onChange]
  );
  const handleErrorResponseRewritesChange = useCallback(
    (errorResponseRewrites: ErrorResponseRewriteVisualEntry[]) =>
      onChange({ errorResponseRewrites }),
    [onChange]
  );
  const handleAuthModelExclusionsChange = useCallback(
    (authModelExclusions: AuthModelExclusionVisualEntry[]) => onChange({ authModelExclusions }),
    [onChange]
  );
  const handleRoutingPriorityOverridesChange = useCallback(
    (routingPriorityOverrides: RoutingPriorityOverrideVisualEntry[]) =>
      onChange({ routingPriorityOverrides }),
    [onChange]
  );
  const addRoutingPriorityOverride = useCallback(() => {
    handleRoutingPriorityOverridesChange([
      ...values.routingPriorityOverrides,
      {
        clientId: makeClientId(),
        priority: '',
        strategy: '',
        maxRetryCredentials: '',
        fillFirstRange: '',
        fillFirstPerAuthRpm: '',
        perAuthRequestLimit: '',
        perAuthRequestWindowMinutes: '',
        subscriptionOverrides: [],
      },
    ]);
  }, [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]);
  const updateRoutingPriorityOverride = useCallback(
    (clientId: string, patch: Partial<RoutingPriorityOverrideVisualEntry>) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );
  const removeRoutingPriorityOverride = useCallback(
    (clientId: string) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );
  const addRoutingSubscriptionOverride = useCallback(
    (priorityClientId: string) => {
      const subscriptionOverride: RoutingSubscriptionOverrideVisualEntry = {
        clientId: makeClientId(),
        providers: [],
        planTypes: [],
        perAuthRequestLimit: '',
        perAuthRequestWindowMinutes: '',
      };
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: [...rule.subscriptionOverrides, subscriptionOverride],
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );
  const updateRoutingSubscriptionOverride = useCallback(
    (
      priorityClientId: string,
      subscriptionClientId: string,
      patch: Partial<RoutingSubscriptionOverrideVisualEntry>
    ) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: rule.subscriptionOverrides.map((subscriptionRule) =>
                  subscriptionRule.clientId === subscriptionClientId
                    ? { ...subscriptionRule, ...patch }
                    : subscriptionRule
                ),
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );
  const removeRoutingSubscriptionOverride = useCallback(
    (priorityClientId: string, subscriptionClientId: string) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: rule.subscriptionOverrides.filter(
                  (subscriptionRule) => subscriptionRule.clientId !== subscriptionClientId
                ),
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );
  const getRoutingPriorityOverrideError = useCallback(
    (
      clientId: string,
      field:
        | 'priority'
        | 'maxRetryCredentials'
        | 'fillFirstRange'
        | 'fillFirstPerAuthRpm'
        | 'perAuthRequestLimit'
        | 'perAuthRequestWindowMinutes'
    ) =>
      getValidationMessage(t, validationErrors?.[`routingPriorityOverrides.${clientId}.${field}`]),
    [t, validationErrors]
  );
  const getRoutingSubscriptionOverrideError = useCallback(
    (
      priorityClientId: string,
      subscriptionClientId: string,
      field: 'planTypes' | 'credentials' | 'perAuthRequestLimit' | 'perAuthRequestWindowMinutes'
    ) =>
      getValidationMessage(
        t,
        validationErrors?.[
          `routingPriorityOverrides.${priorityClientId}.subscriptionOverrides.${subscriptionClientId}.${field}`
        ]
      ),
    [t, validationErrors]
  );
  const addFixedErrorCooldown = useCallback(() => {
    handleFixedErrorCooldownsChange([
      ...values.fixedErrorCooldowns,
      {
        clientId: makeClientId(),
        statusCode: '',
        messageContains: '',
        cooldownSeconds: '',
        scope: 'model',
      },
    ]);
  }, [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]);
  const updateFixedErrorCooldown = useCallback(
    (clientId: string, patch: Partial<FixedErrorCooldownVisualEntry>) => {
      handleFixedErrorCooldownsChange(
        values.fixedErrorCooldowns.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]
  );
  const removeFixedErrorCooldown = useCallback(
    (clientId: string) => {
      handleFixedErrorCooldownsChange(
        values.fixedErrorCooldowns.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]
  );
  const getFixedErrorCooldownError = useCallback(
    (clientId: string, field: 'statusCode' | 'messageContains' | 'cooldownSeconds') =>
      getValidationMessage(t, validationErrors?.[`fixedErrorCooldowns.${clientId}.${field}`]),
    [t, validationErrors]
  );
  const addNonRetryableError = useCallback(() => {
    handleNonRetryableErrorsChange([
      ...values.nonRetryableErrors,
      {
        clientId: makeClientId(),
        statusCode: '',
        type: '',
        code: '',
        messageContains: '',
      },
    ]);
  }, [handleNonRetryableErrorsChange, values.nonRetryableErrors]);
  const updateNonRetryableError = useCallback(
    (clientId: string, patch: Partial<NonRetryableErrorVisualEntry>) => {
      handleNonRetryableErrorsChange(
        values.nonRetryableErrors.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleNonRetryableErrorsChange, values.nonRetryableErrors]
  );
  const removeNonRetryableError = useCallback(
    (clientId: string) => {
      handleNonRetryableErrorsChange(
        values.nonRetryableErrors.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleNonRetryableErrorsChange, values.nonRetryableErrors]
  );
  const getNonRetryableError = useCallback(
    (clientId: string, field: 'statusCode' | 'match') =>
      getValidationMessage(t, validationErrors?.[`nonRetryableErrors.${clientId}.${field}`]),
    [t, validationErrors]
  );
  const addErrorResponseRewrite = useCallback(() => {
    handleErrorResponseRewritesChange([
      ...values.errorResponseRewrites,
      {
        clientId: makeClientId(),
        sources: [],
        authPriorities: [],
        statusCode: '',
        messageContains: '',
        responseStatusCode: '',
        responseBodyEnabled: false,
        responseBody: '{}',
      },
    ]);
  }, [handleErrorResponseRewritesChange, values.errorResponseRewrites]);
  const updateErrorResponseRewrite = useCallback(
    (clientId: string, patch: Partial<ErrorResponseRewriteVisualEntry>) => {
      handleErrorResponseRewritesChange(
        values.errorResponseRewrites.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleErrorResponseRewritesChange, values.errorResponseRewrites]
  );
  const removeErrorResponseRewrite = useCallback(
    (clientId: string) => {
      handleErrorResponseRewritesChange(
        values.errorResponseRewrites.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleErrorResponseRewritesChange, values.errorResponseRewrites]
  );
  const getErrorResponseRewriteError = useCallback(
    (
      clientId: string,
      field:
        | 'authPriorities'
        | 'statusCode'
        | 'messageContains'
        | 'responseStatusCode'
        | 'responseBody'
    ) => getValidationMessage(t, validationErrors?.[`errorResponseRewrites.${clientId}.${field}`]),
    [t, validationErrors]
  );
  const addAuthModelExclusion = useCallback(() => {
    handleAuthModelExclusionsChange([
      ...values.authModelExclusions,
      {
        clientId: makeClientId(),
        providers: [],
        models: [''],
        priorities: [],
        keywordContains: [],
        disableImageGeneration: false,
      },
    ]);
  }, [handleAuthModelExclusionsChange, values.authModelExclusions]);
  const updateAuthModelExclusion = useCallback(
    (clientId: string, patch: Partial<AuthModelExclusionVisualEntry>) => {
      handleAuthModelExclusionsChange(
        values.authModelExclusions.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleAuthModelExclusionsChange, values.authModelExclusions]
  );
  const removeAuthModelExclusion = useCallback(
    (clientId: string) => {
      handleAuthModelExclusionsChange(
        values.authModelExclusions.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleAuthModelExclusionsChange, values.authModelExclusions]
  );
  const getAuthModelExclusionError = useCallback(
    (clientId: string, field: 'models' | 'priorities' | 'match' | 'disableImageGenerationPriorities') =>
      getValidationMessage(t, validationErrors?.[`authModelExclusions.${clientId}.${field}`]),
    [t, validationErrors]
  );
  const handleProxyCheck = useCallback(async () => {
    if (disabled || proxyCheckLoading) return;
    setProxyCheckLoading(true);
    setProxyCheckError('');
    try {
      const result = proxyUrlDirty
        ? await configApi.checkProxyUrl(values.proxyUrl)
        : await configApi.checkSavedProxyUrl();
      setProxyCheckResult(result);
    } catch (error: unknown) {
      setProxyCheckResult(null);
      setProxyCheckError(
        error instanceof Error
          ? error.message
          : t('config_management.visual.sections.network.proxy_check_failed')
      );
    } finally {
      setProxyCheckLoading(false);
    }
  }, [disabled, proxyCheckLoading, proxyUrlDirty, t, values.proxyUrl]);

  useEffect(() => {
    setProxyCheckResult(null);
    setProxyCheckError('');
  }, [values.proxyUrl]);

  const countErrors = useCallback(
    (fields: VisualConfigFieldPath[]) =>
      fields.reduce((total, field) => total + (validationErrors?.[field] ? 1 : 0), 0),
    [validationErrors]
  );
  const authSectionErrorCount = useMemo(
    () =>
      Object.values(codexCustomModelValidationErrors ?? {}).reduce(
        (total, entry) => total + (entry.id ? 1 : 0) + (entry.groups ? 1 : 0),
        0
      ),
    [codexCustomModelValidationErrors]
  );

  const pageErrorCounts = useMemo<Record<ConfigPageId, number>>(
    () => ({
      'global-basics': countErrors(['port', 'rmAccessPath']),
      'global-interface': 0,
      'global-credentials': authModelExclusionsErrorCount + countErrors(['oauthSettings']),
      'global-network':
        countErrors([
          'network',
          'requestRetry',
          'maxRetryCredentials',
          'maxRetryInterval',
          'routingFillFirstRange',
          'routingFillFirstPerAuthRpm',
          'routingAdmission',
    'routingPerAuthRequestLimit',
          'routingPerAuthRequestWindowMinutes',
        ]) + routingPriorityOverridesErrorCount,
      'global-request':
        countErrors(['responseModelRewrite']) +
        nonRetryableErrorsErrorCount +
        oauthRequestScopedErrorsErrorCount +
        errorResponseRewritesErrorCount +
        fixedErrorCooldownsErrorCount +
        countErrors(['noCooldownStatusCodes','cooldownSeconds']) +
        requestBodyErrorCount,
      'global-observability': countErrors([
        'logsMaxTotalSizeMb',
        'logsRetentionDays',
        'usageStatisticsPersistIntervalSeconds',
        'usageStatisticsDetailRetentionDays',
        'usageStatisticsMaxStorageMegabytes',
        'authMaintenance.scanIntervalSeconds',
        'authMaintenance.deleteIntervalSeconds',
        'authMaintenance.deleteStatusCodes',
        'authMaintenance.quotaStrikeThreshold',
        'authMaintenance.disableQuotaStrikeThreshold',
      ]),
      'global-streaming': countErrors([
        'streaming.keepaliveSeconds',
        'streaming.bootstrapRetries',
        'streaming.streamFlushIntervalMs',
        'streaming.streamFlushMinBytes',
        'streaming.nonstreamKeepaliveInterval',
      ]),
      'provider-codex':
        authSectionErrorCount +
        countErrors([
          'codexClientTools.cacheTTL',
          'codexClientTools.cacheLimit',
          'codexServiceTierRules',
          'codexStreamBootstrapTimeout',
          'codexQuotaAutoDisable',
          'codexAutoCookie',
          'codexStateOverride',
          'codexResponseGuard',
          'codexFingerprintSessionIdentityPoolSize',
          'disabledImageGenerationToolError.statusCode',
          'images.unsupportedStatusCode',
          'images.codexRequestTimeoutSeconds',
          'images.streamFlushIntervalMs',
          'images.streamFlushMinBytes',
          'images.native.generations.unsupportedModelStatusCode',
          'images.native.edits.unsupportedModelStatusCode',
        ]),
      'provider-antigravity': 0,
      'provider-chatgpt-web':
        chatGptWebSentinelErrorCount +
        countErrors([
          'chatgptWebAutoDeleteDeadPriorities',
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
          'chatgptWebImageMaxInFlight',
          'chatgptWebImageAdmissionQueueSize',
          'chatgptWebImageAdmissionWaitMilliseconds',
          'chatgptWebImageMaxFinalizers',
          'chatgptWebImageCompletionReserveMegabytes',
          'chatgptWebImageMemoryCapacityMegabytes',
          'chatgptWebImagePollConcurrency',
          'chatgptWebImagePollStallSeconds',
          'chatgptWebImageRequestTimeoutSeconds',
          'chatgptWebImageBootstrapTimeoutSeconds',
          'chatgptWebImageBootstrapRetries',
          'chatgptWebImageMemoryFinalizerConcurrency',
        ]),
      'provider-grok': countErrors(['videoBindingTTL']),
      'advanced-payload': hasPayloadValidationErrors ? 1 : 0,
    }),
    [
      authModelExclusionsErrorCount,
      authSectionErrorCount,
      countErrors,
      errorResponseRewritesErrorCount,
      fixedErrorCooldownsErrorCount,
      hasPayloadValidationErrors,
      nonRetryableErrorsErrorCount,
      oauthRequestScopedErrorsErrorCount,
      routingPriorityOverridesErrorCount,
      requestBodyErrorCount,
      chatGptWebSentinelErrorCount,
    ]
  );

  const pages = useMemo<VisualPage[]>(
    () =>
      CONFIG_PAGE_DEFINITIONS.map((page) => ({
        ...page,
        title: t(page.titleKey),
        description: t(page.descriptionKey),
        icon: CONFIG_PAGE_ICONS[page.id],
        errorCount: pageErrorCounts[page.id],
        dirty:
          configPageHasDirtyFields(page, dirtyFields) ||
          (page.id === 'global-request' && requestBodyDirty) ||
          (page.id === 'provider-chatgpt-web' && chatGptWebSentinelDirty),
      })),
    [chatGptWebSentinelDirty, dirtyFields, pageErrorCounts, requestBodyDirty, t]
  );

  const activePage = pages.find((page) => page.id === activePageId) ?? pages[0];
  const ActivePageIcon = activePage?.icon;
  const hasValidationIssues = pages.some((page) => page.errorCount > 0);

  useEffect(() => {
    const resolvedSection = resolveConfigSection(sectionParam);
    if (resolvedSection) {
      if (resolvedSection.pageId !== activePageId) setActivePageId(resolvedSection.pageId);
      if (resolvedSection.targetId !== focusTarget) setFocusTarget(resolvedSection.targetId);
      localStorage.setItem('config-management:visual-page', resolvedSection.pageId);
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('section', activePageId);
    setSearchParams(nextParams, { replace: true });
  }, [activePageId, focusTarget, searchParams, sectionParam, setSearchParams]);

  useEffect(() => {
    if (!focusTarget) return undefined;
    let highlightedTarget: HTMLElement | undefined;
    let highlightTimer: number | undefined;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(focusTarget);
      if (!target) return;
      const focusable = target.matches('input, textarea, select, button')
        ? target
        : target.querySelector<HTMLElement>('input, textarea, select, button, [tabindex]');
      const visibleTarget =
        target.getClientRects().length > 0
          ? target
          : (focusable ?? (target.firstElementChild as HTMLElement | null) ?? target);
      visibleTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      focusable?.focus({ preventScroll: true });
      visibleTarget.classList.add(styles.searchTargetHighlight);
      highlightedTarget = visibleTarget;
      highlightTimer = window.setTimeout(
        () => visibleTarget.classList.remove(styles.searchTargetHighlight),
        1400
      );
    }, 60);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(highlightTimer);
      highlightedTarget?.classList.remove(styles.searchTargetHighlight);
    };
  }, [activePageId, focusTarget, focusRequest]);

  const handlePageChange = useCallback(
    (pageId: ConfigPageId, targetId?: string) => {
      setActivePageId(pageId);
      setFocusTarget(targetId);
      if (targetId) setFocusRequest((request) => request + 1);
      localStorage.setItem('config-management:visual-page', pageId);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('section', targetId ?? pageId);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const previousErrorCountsRef = useRef(pageErrorCounts);
  useEffect(() => {
    const previous = previousErrorCountsRef.current;
    previousErrorCountsRef.current = pageErrorCounts;
    const newlyInvalidPage = pages.find((page) => page.errorCount > (previous[page.id] ?? 0));
    if (newlyInvalidPage && newlyInvalidPage.id !== activePageId) {
      handlePageChange(newlyInvalidPage.id);
    }
  }, [activePageId, handlePageChange, pageErrorCounts, pages]);

  const normalizedConfigSearchQuery = normalizeConfigSearchQuery(configSearchQuery);
  const configSearchResults = useMemo(() => {
    if (!normalizedConfigSearchQuery) return [];
    const pageMap = new Map(pages.map((page) => [page.id, page]));
    return CONFIG_SEARCH_DEFINITIONS.flatMap((item) => {
      if (!credentialImagesSupported && item.id === 'config-codex-credential-images') return [];
      if (!streamTimeoutSupported && item.id === 'config-codex-stream-timeout') return [];
      if (!steeringSupported && item.id === 'config-codex-response-steering') return [];
      if (item.id === 'config-payload-replace' && !showReplacements) return [];
      if (item.id === 'config-codex-tool-search' && !showToolSearch) return [];
      if (item.id === 'config-codex-apply-patch' && !showApplyPatch) return [];
      if (item.id === 'config-codex-session-instructions' && !showSessionInstructions) return [];
      if (item.id === 'config-codex-search-cache' && !showSearchCache) return [];
      if (item.id === 'config-network-settings' && !networkSupported) return [];
      if (item.id === 'config-grok-videos' && !videosSupported) return [];
      const page = pageMap.get(item.pageId);
      if (!page) return [];
      const label = t(item.labelKey);
      const match = matchConfigSearch(item, normalizedConfigSearchQuery, [
        label,
        page.title,
        page.description,
      ]);
      if (!match) return [];
      const targetId = match.rank < 3 ? (item.fieldTargets?.[match.yamlKey] ?? item.id) : item.id;
      return [{ item, page, label, targetId, ...match }];
    })
      .sort((a, b) => a.rank - b.rank || (a.rank === 3 ? b.yamlKey.length - a.yamlKey.length : 0))
      .slice(0, 12);
  }, [normalizedConfigSearchQuery, pages, networkSupported, videosSupported, steeringSupported, streamTimeoutSupported, credentialImagesSupported, t, showReplacements, showToolSearch, showApplyPatch, showSearchCache, showSessionInstructions]);

  const mobilePageOptions = pages.map((page) => {
    const status = [
      page.dirty ? t('config_management.status_dirty_short') : '',
      page.errorCount > 0
        ? `${t('config_management.visual.validation_blocked_short')} (${page.errorCount})`
        : '',
    ].filter(Boolean);
    return {
      value: page.id,
      label: `${t(`config_management.settings_center.groups.${page.group}`)} / ${page.title}${
        status.length > 0 ? ` - ${status.join(', ')}` : ''
      }`,
    };
  });

  const navContent = (
    <nav className={styles.settingsNav} aria-label={t('config_management.settings_center.nav')}>
      {CONFIG_PAGE_GROUPS.map((group) => (
        <div key={group} className={styles.navGroup}>
          <div className={styles.navGroupLabel}>
            {t(`config_management.settings_center.groups.${group}`)}
          </div>
          <div className={styles.navList}>
            {pages
              .filter((page) => page.group === group)
              .map((page) => {
                const Icon = page.icon;
                return (
                  <button
                    key={page.id}
                    type="button"
                    className={`${styles.navButton} ${
                      activePageId === page.id ? styles.navButtonActive : ''
                    }`}
                    onClick={() => handlePageChange(page.id)}
                  >
                    <span className={styles.navIcon}>
                      <Icon size={15} />
                    </span>
                    <span className={styles.navLabel}>{page.title}</span>
                    {page.dirty || page.errorCount > 0 ? (
                      <span className={styles.navMeta}>
                        {page.dirty ? (
                          <span className={styles.navDirty} aria-label="modified" />
                        ) : null}
                        {page.errorCount > 0 ? (
                          <span className={styles.navBadge}>{page.errorCount}</span>
                        ) : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <ConfigFocusContext.Provider value={focusRequest}>
    <div className={styles.visualEditor}>
      <div className={styles.settingsToolbar}>
        <div className={styles.configSearch}>
          <IconSearch size={16} className={styles.configSearchIcon} />
          <input
            type="search"
            value={configSearchQuery}
            onChange={(event) => setConfigSearchQuery(event.target.value)}
            placeholder={t('config_management.settings_center.search_placeholder')}
            aria-label={t('config_management.settings_center.search_placeholder')}
          />
          {normalizedConfigSearchQuery ? (
            <div className={styles.configSearchResults}>
              {configSearchResults.length > 0 ? (
                configSearchResults.map(({ item, page, label, targetId, yamlKey }) => (
                  <button
                    key={item.id}
                    type="button"
                    className={styles.configSearchResult}
                    onClick={() => {
                      handlePageChange(item.pageId, targetId);
                      setConfigSearchQuery('');
                    }}
                  >
                    <span className={styles.configSearchResultPath}>
                      {t(`config_management.settings_center.groups.${page?.group}`)} / {page?.title}
                    </span>
                    <span className={styles.configSearchResultLabel}>{label}</span>
                    <code title={yamlKey}>{yamlKey}</code>
                  </button>
                ))
              ) : (
                <div className={styles.configSearchEmpty}>
                  {t('config_management.settings_center.search_empty')}
                </div>
              )}
            </div>
          ) : null}
        </div>
        {hasValidationIssues ? (
          <span className={styles.validationStatus}>
            {t('config_management.visual.validation.validation_blocked')}
          </span>
        ) : null}
        <div className={styles.mobilePagePicker}>
          <Select
            value={activePageId}
            options={mobilePageOptions}
            ariaLabel={t('config_management.settings_center.nav')}
            onChange={(pageId) => handlePageChange(pageId as ConfigPageId)}
          />
        </div>
      </div>

      <div className={styles.workspace}>
        <aside className={styles.sidebar}>{navContent}</aside>
        <main className={styles.settingsContent}>
          {activePage ? (
            <header className={styles.activePageHeader}>
              <div className={styles.activePageIcon}>
                {ActivePageIcon ? <ActivePageIcon size={17} /> : null}
              </div>
              <div className={styles.activePageCopy}>
                <span className={styles.activePageEyebrow}>
                  {t(`config_management.settings_center.groups.${activePage.group}`)}
                </span>
                <h2>{activePage.title}</h2>
                <p>{activePage.description}</p>
              </div>
              <div className={styles.activePageMeta}>
                {activePage.dirty ? <span>{t('config_management.status_dirty_short')}</span> : null}
                {activePage.errorCount > 0 ? (
                  <span className={styles.activePageError}>{activePage.errorCount}</span>
                ) : null}
              </div>
            </header>
          ) : null}
          <div className={styles.sections}>
            <ConfigSection
              id="config-traffic-visibility"
              hidden={activePageId !== 'global-interface'}
              icon={<IconEye size={16} />}
              title={t('traffic.visibility_title')}
              description={t('traffic.visibility_server')}
            >
              <SectionStack>
                <ToggleRow
                  title={t('traffic.show_keys')}
                  description={t('traffic.visibility_hint')}
                  checked={trafficVisibility.apiKeyTraffic}
                  disabled={disabled}
                  onChange={visible => onChange({ trafficVisibility: { ...trafficVisibility, apiKeyTraffic: visible } })}
                />
                <ToggleRow
                  title={t('traffic.show_credentials')}
                  description={t('traffic.visibility_hint')}
                  checked={trafficVisibility.credentialTraffic}
                  disabled={disabled}
                  onChange={visible => onChange({ trafficVisibility: { ...trafficVisibility, credentialTraffic: visible } })}
                />
              </SectionStack>
            </ConfigSection>
            <ConfigSection
              id="config-frontend-features"
              hidden={activePageId !== 'global-interface'}
              icon={<IconEye size={16} />}
              title={t('config_management.settings_center.frontend_features.title')}
              description={t('config_management.settings_center.frontend_features.description')}
            >
              <SectionStack>
                <div className={styles.localPreferenceNotice}>
                  {t('config_management.settings_center.frontend_features.local_only')}
                </div>
                <ToggleRow
                  title={t(
                    'config_management.settings_center.frontend_features.codex_agent_identity'
                  )}
                  description={t(
                    'config_management.settings_center.frontend_features.codex_agent_identity_description'
                  )}
                  checked={codexAgentIdentityConversionVisible}
                  onChange={(visible) =>
                    setFrontendFeatureVisible('codexAgentIdentityConversion', visible)
                  }
                />
              </SectionStack>
            </ConfigSection>

            <div className={styles.requestBodyPanels} hidden={activePageId !== 'global-request'}>
              {renderRequestBodyPanels?.({ focusTarget })}
            </div>

            <section
              id="config-chatgpt-web-auto-relogin"
              className={styles.providerHub}
              hidden={activePageId !== 'provider-chatgpt-web'}
              aria-labelledby="chatgpt-web-provider-hub-title"
            >
              <div className={styles.providerHubHeader}>
                <div>
                  <h3 id="chatgpt-web-provider-hub-title">
                    {t('config_management.settings_center.chatgpt_web.title')}
                  </h3>
                  <p>{t('config_management.settings_center.chatgpt_web.description')}</p>
                </div>
              </div>
              <ChatGptWebTLSSwitch
                enabled={values.chatgptWebTLSTrustAnchorsEnabled}
                disabled={disabled}
                active={activePageId === 'provider-chatgpt-web'}
                connectionKey={chatGptWebConnectionGenerationKey}
                onChange={(chatgptWebTLSTrustAnchorsEnabled) => onChange({ chatgptWebTLSTrustAnchorsEnabled })}
              />
              <ToggleRow
                title={t('config_management.settings_center.chatgpt_web.auto_relogin')}
                description={t(
                  'config_management.settings_center.chatgpt_web.auto_relogin_description'
                )}
                checked={values.chatgptWebAutoRelogin}
                disabled={disabled}
                onChange={(chatgptWebAutoRelogin) => onChange({ chatgptWebAutoRelogin })}
              />
              <SettingsDisclosure
                id="config-chatgpt-web-auto-relogin-capacity"
                title={t(
                  'config_management.settings_center.chatgpt_web.auto_relogin_capacity_title'
                )}
                description={t(
                  'config_management.settings_center.chatgpt_web.auto_relogin_capacity_description'
                )}
                summary={t(
                  'config_management.settings_center.chatgpt_web.auto_relogin_capacity_summary',
                  {
                    workers: values.chatgptWebAutoReloginWorkers,
                    queue: values.chatgptWebAutoReloginQueueSize,
                    manual: values.chatgptWebManualReloginConcurrency,
                  }
                )}
                focusTarget={focusTarget}
                targetIds={[
                  'config-chatgpt-web-auto-relogin-workers',
                  'config-chatgpt-web-auto-relogin-queue-size',
                  'config-chatgpt-web-manual-relogin-concurrency',
                ]}
                dirty={hasDirtyConfigField(dirtyFields, [
                  'chatgptWebAutoReloginWorkers',
                  'chatgptWebAutoReloginQueueSize',
                  'chatgptWebManualReloginConcurrency',
                ])}
                errorCount={
                  Number(Boolean(chatGptWebAutoReloginWorkersError)) +
                  Number(Boolean(chatGptWebAutoReloginQueueSizeError)) +
                  Number(Boolean(chatGptWebManualReloginConcurrencyError))
                }
              >
                <SectionGrid>
                  <Input
                    id="config-chatgpt-web-auto-relogin-workers"
                    type="number"
                    min={1}
                    max={256}
                    step={1}
                    label={t('config_management.settings_center.chatgpt_web.auto_relogin_workers')}
                    hint={t(
                      'config_management.settings_center.chatgpt_web.auto_relogin_workers_description'
                    )}
                    error={chatGptWebAutoReloginWorkersError}
                    value={values.chatgptWebAutoReloginWorkers}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ chatgptWebAutoReloginWorkers: event.target.value })
                    }
                  />
                  <Input
                    id="config-chatgpt-web-auto-relogin-queue-size"
                    type="number"
                    min={1}
                    max={1_000_000}
                    step={1}
                    label={t(
                      'config_management.settings_center.chatgpt_web.auto_relogin_queue_size'
                    )}
                    hint={t(
                      'config_management.settings_center.chatgpt_web.auto_relogin_queue_size_description'
                    )}
                    error={chatGptWebAutoReloginQueueSizeError}
                    value={values.chatgptWebAutoReloginQueueSize}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ chatgptWebAutoReloginQueueSize: event.target.value })
                    }
                  />
                  <Input
                    id="config-chatgpt-web-manual-relogin-concurrency"
                    type="number"
                    min={1}
                    step={1}
                    label={t(
                      'config_management.settings_center.chatgpt_web.manual_relogin_concurrency'
                    )}
                    hint={t(
                      'config_management.settings_center.chatgpt_web.manual_relogin_concurrency_description'
                    )}
                    error={chatGptWebManualReloginConcurrencyError}
                    value={values.chatgptWebManualReloginConcurrency}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ chatgptWebManualReloginConcurrency: event.target.value })
                    }
                  />
                </SectionGrid>
              </SettingsDisclosure>
              <div id="config-chatgpt-web-api798-auto-login">
                <ToggleRow
                  title={t('config_management.settings_center.chatgpt_web.api798_auto_login')}
                  description={t(
                    'config_management.settings_center.chatgpt_web.api798_auto_login_description'
                  )}
                  checked={values.chatgptWebApi798AutoLoginEnabled}
                  disabled={disabled}
                  onChange={(chatgptWebApi798AutoLoginEnabled) =>
                    onChange({ chatgptWebApi798AutoLoginEnabled })
                  }
                />
              </div>
              <div id="config-chatgpt-web-session-cookie-refresh-on-token-failure">
                <ToggleRow
                  title={t(
                    'config_management.settings_center.chatgpt_web.session_cookie_refresh_on_token_failure'
                  )}
                  description={t(
                    'config_management.settings_center.chatgpt_web.session_cookie_refresh_on_token_failure_description'
                  )}
                  checked={values.chatgptWebSessionCookieRefreshOnTokenFailure}
                  disabled={disabled}
                  onChange={(chatgptWebSessionCookieRefreshOnTokenFailure) =>
                    onChange({ chatgptWebSessionCookieRefreshOnTokenFailure })
                  }
                />
              </div>
              <div id="config-chatgpt-web-force-session-refresh-on-import">
                <ToggleRow
                  title={t(
                    'config_management.settings_center.chatgpt_web.force_session_refresh_on_import'
                  )}
                  description={t(
                    'config_management.settings_center.chatgpt_web.force_session_refresh_on_import_description'
                  )}
                  checked={values.chatgptWebForceSessionRefreshOnImport}
                  disabled={disabled}
                  onChange={(chatgptWebForceSessionRefreshOnImport) =>
                    onChange({ chatgptWebForceSessionRefreshOnImport })
                  }
                />
              </div>
              <div id="config-chatgpt-web-auto-delete-dead">
                <ToggleRow
                  title={t('config_management.settings_center.chatgpt_web.auto_delete_dead_auths')}
                  description={t(
                    'config_management.settings_center.chatgpt_web.auto_delete_dead_auths_description'
                  )}
                  checked={values.chatgptWebAutoDeleteDeadAuths}
                  disabled={disabled}
                  onChange={(chatgptWebAutoDeleteDeadAuths) =>
                    onChange({ chatgptWebAutoDeleteDeadAuths })
                  }
                />
                <div id="config-chatgpt-web-invalid-passkey-response-as-dead">
                  <ToggleRow
                    title={t(
                      'config_management.settings_center.chatgpt_web.invalid_passkey_response_as_dead'
                    )}
                    description={t(
                      'config_management.settings_center.chatgpt_web.invalid_passkey_response_as_dead_description'
                    )}
                    checked={values.chatgptWebInvalidPasskeyResponseAsDead}
                    disabled={disabled}
                    onChange={(chatgptWebInvalidPasskeyResponseAsDead) =>
                      onChange({ chatgptWebInvalidPasskeyResponseAsDead })
                    }
                  />
                </div>
                <div className={styles.autoDeleteRuntimeCount} role="status" aria-live="polite">
                  <span>
                    {t(
                      'config_management.settings_center.chatgpt_web.auto_delete_dead_runtime_count'
                    )}
                  </span>
                  <strong>
                    {chatGptWebAutoDeletedCount === null
                      ? '—'
                      : chatGptWebAutoDeletedCount.toLocaleString()}
                  </strong>
                  <small>
                    {t(
                      'config_management.settings_center.chatgpt_web.auto_delete_dead_runtime_count_hint'
                    )}
                  </small>
                </div>
                <div id="config-chatgpt-web-auto-delete-dead-priorities">
                  <FieldShell
                    label={t(
                      'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities'
                    )}
                    hint={t(
                      'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_description'
                    )}
                    error={chatGptWebAutoDeleteDeadPrioritiesError}
                  >
                    <TagListEditor
                      value={values.chatgptWebAutoDeleteDeadPriorities}
                      disabled={disabled}
                      placeholder={t(
                        'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_placeholder'
                      )}
                      emptyLabel={t(
                        'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_empty'
                      )}
                      onChange={(chatgptWebAutoDeleteDeadPriorities) =>
                        onChange({ chatgptWebAutoDeleteDeadPriorities })
                      }
                    />
                  </FieldShell>
                </div>
              </div>
              <div className={styles.webImageModelGrid}>
                <FieldShell
                  htmlFor="config-chatgpt-web-image-reasoning-mode"
                  label={t('config_management.settings_center.chatgpt_web.image_reasoning_mode')}
                  hint={t(
                    'config_management.settings_center.chatgpt_web.image_reasoning_mode_description'
                  )}
                  hintId="config-chatgpt-web-image-reasoning-mode-hint"
                  error={getValidationMessage(t, validationErrors?.chatgptWebImageReasoningMode)}
                  compactHint
                >
                  <Select
                    id="config-chatgpt-web-image-reasoning-mode"
                    value={values.chatgptWebImageReasoningMode}
                    disabled={disabled}
                    aria-describedby="config-chatgpt-web-image-reasoning-mode-hint"
                    aria-invalid={Boolean(validationErrors?.chatgptWebImageReasoningMode)}
                    options={[
                      {
                        value: 'auto',
                        label: t('config_management.settings_center.chatgpt_web.image_reasoning_auto'),
                      },
                      {
                        value: 'instant',
                        label: t('config_management.settings_center.chatgpt_web.image_reasoning_instant'),
                      },
                      ...['low', 'medium', 'high', 'xhigh'].map((value) => ({
                        value,
                        label: t(`config_management.settings_center.chatgpt_web.image_reasoning_${value}`),
                      })),
                    ]}
                    onChange={(chatgptWebImageReasoningMode) =>
                      onChange({ chatgptWebImageReasoningMode })
                    }
                  />
                </FieldShell>
                <FieldShell
                  htmlFor="config-chatgpt-web-image-upstream-model"
                  label={t('config_management.settings_center.chatgpt_web.image_upstream_model')}
                  hint={t(
                    'config_management.settings_center.chatgpt_web.image_upstream_model_description'
                  )}
                  hintId="config-chatgpt-web-image-upstream-model-hint"
                  compactHint
                >
                  <input
                    id="config-chatgpt-web-image-upstream-model"
                    className="input"
                    aria-describedby="config-chatgpt-web-image-upstream-model-hint"
                    placeholder="auto"
                    value={values.chatgptWebImageUpstreamModel}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ chatgptWebImageUpstreamModel: event.target.value })
                    }
                  />
                </FieldShell>
                <div id="config-chatgpt-web-image-models" className={styles.webImageAliases} tabIndex={-1}>
                  <FieldShell
                    label={t('config_management.settings_center.chatgpt_web.image_models')}
                    hint={t(
                      'config_management.settings_center.chatgpt_web.image_models_description'
                    )}
                    compactHint
                  >
                    <ChatGptWebImageFormatsEditor
                      key={chatGptWebConnectionGenerationKey}
                      models={values.chatgptWebImageModels}
                      overrides={values.chatgptWebModelOutputFormats}
                      usageProfiles={values.chatgptWebImageUsageModelProfiles}
                      legacyModel={values.images.imageModel}
                      connectionKey={chatGptWebConnectionGenerationKey}
                      active={activePageId === 'provider-chatgpt-web'}
                      disabled={disabled}
                      onChange={onChange}
                    />
                  </FieldShell>
                </div>
              </div>
              <ToggleRow
                title={t(
                  'config_management.settings_center.chatgpt_web.ignore_unsupported_image_params'
                )}
                description={t(
                  'config_management.settings_center.chatgpt_web.ignore_unsupported_image_params_description'
                )}
                checked={values.chatgptWebIgnoreUnsupportedImageParams}
                disabled={disabled}
                onChange={(chatgptWebIgnoreUnsupportedImageParams) =>
                  onChange({ chatgptWebIgnoreUnsupportedImageParams })
                }
              />
              <div id="config-chatgpt-web-sanitize-image-errors">
                <ToggleRow
                  title={t(
                    'config_management.settings_center.chatgpt_web.sanitize_error_responses'
                  )}
                  description={t(
                    'config_management.settings_center.chatgpt_web.sanitize_error_responses_description'
                  )}
                  checked={values.chatgptWebSanitizeErrorResponses}
                  disabled={disabled}
                  onChange={(chatgptWebSanitizeErrorResponses) =>
                    onChange({ chatgptWebSanitizeErrorResponses })
                  }
                />
              </div>
              <SettingsDisclosure
                id="config-chatgpt-web-library-cleanup"
                title={t('library_cleanup.title')}
                description={t('library_cleanup.description')}
                focusTarget={focusTarget}
                targetIds={['config-chatgpt-web-auto-library-cleanup']}
                dirty={values.chatgptWebAutoCleanupLibraryOnFull !== baselineValues.chatgptWebAutoCleanupLibraryOnFull}
              >
                <SectionStack>
                  <div id="config-chatgpt-web-auto-library-cleanup">
                    <ToggleRow
                      title={t('config_management.settings_center.chatgpt_web.auto_cleanup_library_on_full')}
                      description={t('config_management.settings_center.chatgpt_web.auto_cleanup_library_on_full_description')}
                      checked={values.chatgptWebAutoCleanupLibraryOnFull}
                      disabled={disabled}
                      onChange={(chatgptWebAutoCleanupLibraryOnFull) => onChange({ chatgptWebAutoCleanupLibraryOnFull })}
                    />
                  </div>
                  {activePageId === 'provider-chatgpt-web' && <ChatGptWebLibraryCleanup
                    key={chatGptWebConnectionGenerationKey} disabled={disabled}
                  />}
                </SectionStack>
              </SettingsDisclosure>
              <div id="config-chatgpt-web-normalize-image-mime">
                <ToggleRow
                  title={t(
                    'config_management.settings_center.chatgpt_web.normalize_mismatched_image_mime'
                  )}
                  description={t(
                    'config_management.settings_center.chatgpt_web.normalize_mismatched_image_mime_description'
                  )}
                  checked={values.chatgptWebNormalizeMismatchedImageMime}
                  disabled={disabled}
                  onChange={(chatgptWebNormalizeMismatchedImageMime) =>
                    onChange({ chatgptWebNormalizeMismatchedImageMime })
                  }
                />
              </div>
              <SettingsDisclosure
                id="config-chatgpt-web-remote-image-url"
                title={t('config_management.settings_center.chatgpt_web.remote_image_url_title')}
                description={t(
                  'config_management.settings_center.chatgpt_web.remote_image_url_description'
                )}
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
                      title={t(
                        'config_management.settings_center.chatgpt_web.remote_image_url_enabled'
                      )}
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
                    label={t(
                      'config_management.settings_center.chatgpt_web.remote_image_url_download_mode'
                    )}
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
                      title={t(
                        'config_management.settings_center.chatgpt_web.normalize_remote_image_mime'
                      )}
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
                    {t(
                      'config_management.settings_center.chatgpt_web.remote_image_url_security_notice'
                    )}
                  </div>
                </SectionStack>
              </SettingsDisclosure>
              <SettingsDisclosure
                id="config-chatgpt-web-image-size"
                title={t('config_management.settings_center.chatgpt_web.image_size_title')}
                description={t(
                  'config_management.settings_center.chatgpt_web.image_size_description'
                )}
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
                      {t(
                        'config_management.settings_center.chatgpt_web.image_size_status_max_n'
                      )}{' '}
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
                      title={t(
                        'config_management.settings_center.chatgpt_web.adapt_size_to_aspect_ratio'
                      )}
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
                      label={t(
                        'config_management.settings_center.chatgpt_web.max_resize_edge_pixels'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.max_resize_edge_pixels_description'
                      )}
                      error={chatGptWebMaxResizeEdgePixelsError}
                      value={values.chatgptWebMaxResizeEdgePixels}
                      disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
                      onChange={(event) =>
                        onChange({ chatgptWebMaxResizeEdgePixels: event.target.value })
                      }
                    />
                  </SectionGrid>
                  <ChatGptWebGIFAspectRatio
                    connectionKey={chatGptWebConnectionGenerationKey}
                    active={activePageId === 'provider-chatgpt-web'}
                    disabled={disabled || !values.chatgptWebAdaptSizeToAspectRatio}
                    enabled={values.chatgptWebGIFAllowAspectRatioMismatch}
                    tolerance={values.chatgptWebGIFAspectRatioMaxErrorPercent}
                    error={getValidationMessage(
                      t, validationErrors?.chatgptWebGIFAspectRatioMaxErrorPercent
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
                      title={t(
                        'config_management.settings_center.chatgpt_web.resize_to_requested_size'
                      )}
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
                  <SectionGrid>
                    <FieldShell
                      label={t('config_management.settings_center.chatgpt_web.resize_filter')}
                      htmlFor="config-chatgpt-web-resize-filter"
                      hint={t(
                        'config_management.settings_center.chatgpt_web.resize_filter_description'
                      )}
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
                      label={t(
                        'config_management.settings_center.chatgpt_web.max_image_response_megabytes'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.max_image_response_megabytes_description'
                      )}
                      error={chatGptWebMaxImageResponseMegabytesError}
                      value={values.chatgptWebMaxImageResponseMegabytes}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebMaxImageResponseMegabytes: event.target.value })
                      }
                    />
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
                    <ChatGptWebImageAggregation
                      value={values.chatgptWebNAggregationConcurrency}
                      error={getValidationMessage(t, validationErrors?.chatgptWebNAggregationConcurrency)}
                      onChange={chatgptWebNAggregationConcurrency => onChange({ chatgptWebNAggregationConcurrency })}
                      connectionKey={chatGptWebConnectionGenerationKey}
                      active={activePageId === 'provider-chatgpt-web'}
                      disabled={disabled}
                      enabled={Number(values.chatgptWebMaxN) > 1}
                    />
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
                  </SectionGrid>
                </SectionStack>
              </SettingsDisclosure>
              <SettingsDisclosure
                id="config-chatgpt-web-image-capacity"
                title={t('config_management.settings_center.chatgpt_web.image_capacity_title')}
                description={t(
                  'config_management.settings_center.chatgpt_web.image_capacity_description'
                )}
                summary={t('config_management.settings_center.chatgpt_web.image_capacity_summary', {
                  inFlight: values.chatgptWebImageMaxInFlight,
                  queue: values.chatgptWebImageAdmissionQueueSize,
                })}
                focusTarget={focusTarget}
                targetIds={[
                  'config-chatgpt-web-image-max-in-flight',
                  'config-chatgpt-web-image-admission-queue-size',
                  'config-chatgpt-web-image-admission-wait-milliseconds',
                  'config-chatgpt-web-image-max-finalizers',
                  'config-chatgpt-web-image-completion-reserve-megabytes',
                  'config-chatgpt-web-image-memory-capacity-megabytes',
                  'config-chatgpt-web-image-poll-concurrency',
                  'config-chatgpt-web-image-poll-stall-breaker-enabled',
                  'config-chatgpt-web-image-poll-stall-seconds',
                  'config-chatgpt-web-image-request-timeout-seconds',
                  'config-chatgpt-web-image-bootstrap-timeout-seconds',
                  'config-chatgpt-web-image-bootstrap-retries',
                  'config-chatgpt-web-image-memory-finalizer-concurrency',
                ]}
                dirty={chatGptWebImageCapacityDirty}
                errorCount={chatGptWebImageCapacityErrorCount}
              >
                <SectionStack>
                  <SectionGrid>
                    <Input
                      id="config-chatgpt-web-image-memory-capacity-megabytes"
                      type="number"
                      min={1}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_memory_capacity_megabytes'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_memory_capacity_megabytes_description'
                      )}
                      error={chatGptWebImageMemoryCapacityMegabytesError}
                      value={values.chatgptWebImageMemoryCapacityMegabytes}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({
                          chatgptWebImageMemoryCapacityMegabytes: event.target.value,
                        })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-max-in-flight"
                      type="number"
                      min={1}
                      step={1}
                      label={t('config_management.settings_center.chatgpt_web.image_max_in_flight')}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_max_in_flight_description'
                      )}
                      error={chatGptWebImageMaxInFlightError}
                      value={values.chatgptWebImageMaxInFlight}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageMaxInFlight: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-poll-concurrency"
                      type="number"
                      min={1}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_poll_concurrency'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_poll_concurrency_description'
                      )}
                      error={chatGptWebImagePollConcurrencyError}
                      value={values.chatgptWebImagePollConcurrency}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImagePollConcurrency: event.target.value })
                      }
                    />
                    <div id="config-chatgpt-web-image-poll-stall-breaker-enabled">
                      <ToggleRow
                        title={t(
                          'config_management.settings_center.chatgpt_web.image_poll_stall_breaker_enabled'
                        )}
                        description={t(
                          'config_management.settings_center.chatgpt_web.image_poll_stall_breaker_enabled_description'
                        )}
                        checked={values.chatgptWebImagePollStallBreakerEnabled}
                        disabled={disabled}
                        onChange={(chatgptWebImagePollStallBreakerEnabled) =>
                          onChange({ chatgptWebImagePollStallBreakerEnabled })
                        }
                      />
                    </div>
                    <Input
                      id="config-chatgpt-web-image-poll-stall-seconds"
                      type="number"
                      min={30}
                      max={3600}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_poll_stall_seconds'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_poll_stall_seconds_description'
                      )}
                      error={chatGptWebImagePollStallSecondsError}
                      value={values.chatgptWebImagePollStallSeconds}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImagePollStallSeconds: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-request-timeout-seconds"
                      type="number"
                      min={0}
                      max={86400}
                      step={1}
                      placeholder="0"
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_request_timeout_seconds'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_request_timeout_seconds_description'
                      )}
                      error={chatGptWebImageRequestTimeoutSecondsError}
                      value={values.chatgptWebImageRequestTimeoutSeconds}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageRequestTimeoutSeconds: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-bootstrap-timeout-seconds"
                      type="number"
                      min={0}
                      max={3600}
                      step={1}
                      placeholder="0"
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_bootstrap_timeout_seconds'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_bootstrap_timeout_seconds_description'
                      )}
                      error={chatGptWebImageBootstrapTimeoutError}
                      value={values.chatgptWebImageBootstrapTimeoutSeconds}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageBootstrapTimeoutSeconds: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-bootstrap-retries"
                      type="number"
                      min={0}
                      max={5}
                      step={1}
                      placeholder="0"
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_bootstrap_retries'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_bootstrap_retries_description'
                      )}
                      error={chatGptWebImageBootstrapRetriesError}
                      value={values.chatgptWebImageBootstrapRetries}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageBootstrapRetries: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-admission-queue-size"
                      type="number"
                      min={0}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_admission_queue_size'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_admission_queue_size_description'
                      )}
                      error={chatGptWebImageAdmissionQueueSizeError}
                      value={values.chatgptWebImageAdmissionQueueSize}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageAdmissionQueueSize: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-admission-wait-milliseconds"
                      type="number"
                      min={0}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_admission_wait_milliseconds'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_admission_wait_milliseconds_description'
                      )}
                      error={chatGptWebImageAdmissionWaitMillisecondsError}
                      value={values.chatgptWebImageAdmissionWaitMilliseconds}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({
                          chatgptWebImageAdmissionWaitMilliseconds: event.target.value,
                        })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-max-finalizers"
                      type="number"
                      min={1}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_max_finalizers'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_max_finalizers_description'
                      )}
                      error={chatGptWebImageMaxFinalizersError}
                      value={values.chatgptWebImageMaxFinalizers}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({ chatgptWebImageMaxFinalizers: event.target.value })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-completion-reserve-megabytes"
                      type="number"
                      min={0}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_completion_reserve_megabytes'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_completion_reserve_megabytes_description'
                      )}
                      error={chatGptWebImageCompletionReserveMegabytesError}
                      value={values.chatgptWebImageCompletionReserveMegabytes}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({
                          chatgptWebImageCompletionReserveMegabytes: event.target.value,
                        })
                      }
                    />
                    <Input
                      id="config-chatgpt-web-image-memory-finalizer-concurrency"
                      type="number"
                      min={1}
                      step={1}
                      label={t(
                        'config_management.settings_center.chatgpt_web.image_memory_finalizer_concurrency'
                      )}
                      hint={t(
                        'config_management.settings_center.chatgpt_web.image_memory_finalizer_concurrency_description'
                      )}
                      error={chatGptWebImageMemoryFinalizerConcurrencyError}
                      value={values.chatgptWebImageMemoryFinalizerConcurrency}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({
                          chatgptWebImageMemoryFinalizerConcurrency: event.target.value,
                        })
                      }
                    />
                  </SectionGrid>
                </SectionStack>
              </SettingsDisclosure>
              <div className={styles.providerHubActions}>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => navigate('/ai-providers/chatgpt-web')}
                >
                  {t('config_management.settings_center.chatgpt_web.login_tasks')}
                  <IconExternalLink size={15} />
                </Button>
              </div>
            </section>

            <div
              className={styles.providerSidecarPanels}
              hidden={activePageId !== 'provider-chatgpt-web'}
            >
              {renderChatGptWebSentinel?.({
                active: activePageId === 'provider-chatgpt-web',
                focusTarget,
              })}
            </div>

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

            <div
              className={styles.providerHub}
              hidden={activePageId !== 'provider-grok'}
            >
              {videosSupported && (
                <SettingsDisclosure
                  id="config-grok-videos" title={t('openai_videos.title')}
                  description={t('openai_videos.description')} focusTarget={focusTarget}
                  dirty={hasDirtyConfigField(dirtyFields, ['videoBindingTTL'])}
                  errorCount={countErrors(['videoBindingTTL'])}
                >
                  <Input label={t('openai_videos.ttl')} hint={t('openai_videos.hint')}
                    placeholder="3h" disabled={disabled} value={values.videoBindingTTL}
                    error={getValidationMessage(t, validationErrors?.videoBindingTTL)}
                    onChange={(event) => onChange({ videoBindingTTL: event.target.value })} />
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
                    {t('ai_providers.xai_title')}<IconExternalLink size={15} />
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

            <ConfigSection
              id="server"
              hidden={activePageId !== 'global-basics'}
              icon={<IconSettings size={16} />}
              title={t('config_management.visual.sections.server.title')}
              description={t('config_management.visual.sections.server.description')}
            >
              <SectionGrid>
                <Input
                  id="config-host"
                  label={t('config_management.visual.sections.server.host')}
                  placeholder="0.0.0.0"
                  value={values.host}
                  onChange={(e) => onChange({ host: e.target.value })}
                  disabled={disabled}
                />
                <Input
                  id="config-port"
                  label={t('config_management.visual.sections.server.port')}
                  type="number"
                  placeholder="8317"
                  value={values.port}
                  onChange={(e) => onChange({ port: e.target.value })}
                  disabled={disabled}
                  error={portError}
                />
              </SectionGrid>
            </ConfigSection>

            <ConfigSection
              id="config-tls"
              hidden={activePageId !== 'global-basics'}
              icon={<IconShield size={16} />}
              title={t('config_management.visual.sections.tls.title')}
              description={t('config_management.visual.sections.tls.description')}
            >
              <SectionStack>
                <ToggleRow
                  title={t('config_management.visual.sections.tls.enable')}
                  description={t('config_management.visual.sections.tls.enable_desc')}
                  checked={values.tlsEnable}
                  disabled={disabled}
                  onChange={(tlsEnable) => onChange({ tlsEnable })}
                />

                {values.tlsEnable ? (
                  <>
                    <Divider />
                    <SectionGrid>
                      <Input
                        label={t('config_management.visual.sections.tls.cert')}
                        placeholder="/path/to/cert.pem"
                        value={values.tlsCert}
                        onChange={(e) => onChange({ tlsCert: e.target.value })}
                        disabled={disabled}
                      />
                      <Input
                        label={t('config_management.visual.sections.tls.key')}
                        placeholder="/path/to/key.pem"
                        value={values.tlsKey}
                        onChange={(e) => onChange({ tlsKey: e.target.value })}
                        disabled={disabled}
                      />
                    </SectionGrid>
                  </>
                ) : null}
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="config-remote-management"
              hidden={activePageId !== 'global-basics'}
              icon={<IconSatellite size={16} />}
              title={t('config_management.visual.sections.remote.title')}
              description={t('config_management.visual.sections.remote.description')}
            >
              <SectionStack>
                <ToggleRow
                  title={t('config_management.visual.sections.remote.allow_remote')}
                  description={t('config_management.visual.sections.remote.allow_remote_desc')}
                  checked={values.rmAllowRemote}
                  disabled={disabled}
                  onChange={(rmAllowRemote) => onChange({ rmAllowRemote })}
                />
                <ToggleRow
                  title={t('config_management.visual.sections.remote.disable_panel')}
                  description={t('config_management.visual.sections.remote.disable_panel_desc')}
                  checked={values.rmDisableControlPanel}
                  disabled={disabled}
                  onChange={(rmDisableControlPanel) => onChange({ rmDisableControlPanel })}
                />
                <ToggleRow
                  title={t('config_management.visual.sections.remote.auth_files_pagination')}
                  description={t(
                    'config_management.visual.sections.remote.auth_files_pagination_desc'
                  )}
                  checked={values.rmAuthFilesPagination}
                  disabled={disabled}
                  onChange={(rmAuthFilesPagination) => onChange({ rmAuthFilesPagination })}
                />
                <ToggleRow
                  title={t('config_management.visual.sections.remote.live_logs')}
                  description={t('config_management.visual.sections.remote.live_logs_desc')}
                  checked={values.rmLiveLogs}
                  disabled={disabled}
                  onChange={(rmLiveLogs) => onChange({ rmLiveLogs })}
                />
                <FieldShell
                  label={t('config_management.visual.sections.remote.diagnostics_detail_level')}
                  htmlFor="config-management-diagnostics-detail-level"
                  hint={t('config_management.visual.sections.remote.diagnostics_detail_level_desc')}
                >
                  <Select
                    id="config-management-diagnostics-detail-level"
                    value={values.rmDiagnosticsDetailLevel}
                    options={managementDiagnosticsDetailOptions}
                    disabled={disabled}
                    onChange={(rmDiagnosticsDetailLevel) =>
                      onChange({
                        rmDiagnosticsDetailLevel:
                          rmDiagnosticsDetailLevel === 'full' ? 'full' : 'safe',
                      })
                    }
                  />
                </FieldShell>
                {values.rmDiagnosticsDetailLevel === 'full' ? (
                  <div className={styles.diagnosticsRiskNotice}>
                    {t('config_management.visual.sections.remote.diagnostics_detail_full_warning')}
                  </div>
                ) : null}
                <SectionGrid>
                  <Input
                    label={t('config_management.visual.sections.remote.access_path')}
                    placeholder={t(
                      'config_management.visual.sections.remote.access_path_placeholder'
                    )}
                    value={values.rmAccessPath}
                    onChange={(e) => onChange({ rmAccessPath: e.target.value })}
                    disabled={disabled}
                    hint={t('config_management.visual.sections.remote.access_path_hint')}
                    error={rmAccessPathError}
                  />
                  <Input
                    label={t('config_management.visual.sections.remote.panel_repo')}
                    placeholder="https://github.com/router-for-me/Cli-Proxy-API-Management-Center"
                    value={values.rmPanelRepo}
                    onChange={(e) => onChange({ rmPanelRepo: e.target.value })}
                    disabled={disabled}
                  />
                </SectionGrid>
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="auth"
              hideHeading={activePageId === 'provider-codex'}
              hidden={!['global-credentials', 'provider-codex'].includes(activePageId)}
              icon={<IconKey size={16} />}
              title={t(
                activePageId === 'provider-codex'
                  ? 'config_management.settings_center.subsections.codex_models_tools'
                  : 'config_management.visual.sections.auth.title'
              )}
              description={t(
                activePageId === 'provider-codex'
                  ? 'config_management.settings_center.subsections.codex_models_tools_desc'
                  : 'config_management.visual.sections.auth.description'
              )}
            >
              <SectionStack>
                <PageGroup active={activePageId === 'global-credentials'}>
                  <SettingsDisclosure
                    id="config-credential-access"
                    title={t(
                      'config_management.settings_center.disclosures.credential_access.title'
                    )}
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
                        placeholder={t(
                          'config_management.visual.sections.remote.secret_key_placeholder'
                        )}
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
                    description={t(
                      'config_management.settings_center.disclosures.api_keys.description'
                    )}
                    focusTarget={focusTarget}
                    dirty={apiKeysDirty}
                  >
                    <ApiKeysCardEditor
                      value={values.apiKeysText}
                      names={values.apiKeyNames}
                      savedValue={baselineValues.apiKeysText}
                      disabled={disabled}
                      active={activePageId === 'global-credentials'}
                      onChange={handleApiKeysTextChange}
                    />
                  </SettingsDisclosure>
                </PageGroup>
                <PageGroup active={activePageId === 'provider-codex'}>
                  <CodexResponseGuardEditor value={values.codexResponseGuard} onChange={codexResponseGuard=>onChange({codexResponseGuard})} disabled={disabled} dirty={hasDirtyConfigField(dirtyFields,['codexResponseGuard'])} focusTarget={focusTarget}/>
                  <TimeContextEditor value={values.codexTimeContext} onChange={codexTimeContext=>onChange({codexTimeContext})} disabled={disabled} dirty={hasDirtyConfigField(dirtyFields,['codexTimeContext'])} focusTarget={focusTarget} />
                  <CodexAutoCookieEditor
                    enabled={values.codexAutoCookie}
                    override={values.codexAutoCookieOverride}
                    state={values.codexStateOverride}
                    onChange={onChange}
                    disabled={disabled}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexAutoCookie', 'codexAutoCookieOverride'])}
                    focusTarget={focusTarget}
                  />
                  <CodexStateEditor value={values.codexStateOverride} onChange={codexStateOverride=>onChange({codexStateOverride})} disabled={disabled} dirty={hasDirtyConfigField(dirtyFields,['codexStateOverride'])} focusTarget={focusTarget} strip={values.codexTurnStatePolicy==='strip'}/>
                  <SettingsDisclosure id="config-model-catalog-fields" title={t('common.model_catalog_label')}
                    description={t('config_management.settings_center.codex_groups.catalog_desc')}
                    focusTarget={focusTarget} targetIds={['config-codex-alpha-search']}
                  >
                    {catalogSourcesSupported && activePageId === 'provider-codex' && (
                      <ModelCatalogSources
                        values={values}
                        onChange={onChange}
                        disabled={disabled}
                        dirty={hasDirtyConfigField(dirtyFields, ['modelCatalogSource', 'codexCatalogSource', 'devinCatalogSource'])}
                      />
                    )}
                    <ConfigHelp title={t('common.model_catalog_label')} text={[
                      t('common.model_display_name_hint'), t('common.model_context_length_hint'),
                      t('model_thinking.hint'), t('model_compatibility.hint'), t('model_input_modalities.hint'),
                    ].join('\n\n')} />
                    <div className={styles.providerHubActions}>
                      <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/ai-providers?provider=codex&section=models')}>
                        {t('common.model_catalog_manage')}<IconExternalLink size={14} />
                      </Button>
                      <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/auth-files/oauth-model-alias?provider=codex')}>
                        {t('common.oauth_model_display_name_manage')}<IconExternalLink size={14} />
                      </Button>
                    </div>
                    <div id="config-codex-alpha-search">
                      <ConfigHelp title={t('ai_providers.codex_alpha_search_label')} text={t('ai_providers.codex_alpha_search_hint')} />
                      <div className={styles.providerHubActions}>
                        <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/ai-providers?provider=codex&section=alpha-search')}>
                          {t('ai_providers.codex_alpha_search_manage')}<IconExternalLink size={14} />
                        </Button>
                      </div>
                    </div>
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-custom-models" focusTarget={focusTarget}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexCustomModels'])} errorCount={authSectionErrorCount}
                    summary={t('config_management.settings_center.rules_summary', { count: values.codexCustomModels.length })}
                    title={t('config_management.visual.codex_custom_models.title')}
                    description={t('config_management.visual.codex_custom_models.description')}
                  >
                    <div>
                      <CodexCustomModelsEditor
                        value={values.codexCustomModels}
                        validationErrors={codexCustomModelValidationErrors}
                        disabled={disabled}
                        onChange={handleCodexCustomModelsChange}
                      />
                    </div>
                  </SettingsDisclosure>
                </PageGroup>
                <PageGroup active={activePageId === 'global-credentials'}>
                  {oauthSettingsSupported && (
                    <SettingsDisclosure
                      id="config-oauth-settings"
                      title={t('oauth_model_alias.windows_title')}
                      description={t('oauth_model_alias.windows_hint')}
                      focusTarget={focusTarget}
                      dirty={hasDirtyConfigField(dirtyFields, ['oauthSettings'])}
                      errorCount={validationErrors?.oauthSettings ? 1 : 0}
                      summary={t('config_management.settings_center.rules_summary', { count: values.oauthSettings.length })}
                    >
                      <OAuthSettingsEditor
                        value={values.oauthSettings}
                        disabled={disabled}
                        onChange={(oauthSettings) => onChange({ oauthSettings })}
                      />
                    </SettingsDisclosure>
                  )}
                  <SettingsDisclosure
                    id="config-auth-model-exclusions"
                    title={t('config_management.visual.sections.auth.auth_model_exclusions')}
                    description={t(
                      'config_management.visual.sections.auth.auth_model_exclusions_desc'
                    )}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: values.authModelExclusions.length,
                    })}
                    focusTarget={focusTarget}
                    dirty={authModelExclusionsDirty}
                    errorCount={authModelExclusionsErrorCount}
                  >
                    <div className={styles.blockHeaderRow}>
                      <ConfigHelp title={t('config_management.visual.sections.auth.auth_model_exclusions')}
                        text={t('config_management.visual.sections.auth.auth_model_exclusions_hint')} />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={addAuthModelExclusion}
                        disabled={disabled}
                      >
                        {t('config_management.visual.sections.auth.auth_model_exclusions_add')}
                      </Button>
                    </div>
                    {values.authModelExclusions.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t('config_management.visual.sections.auth.auth_model_exclusions_empty')}
                      </div>
                    ) : (
                      <ConfigTable numbered label={t('config_management.visual.sections.auth.auth_model_exclusions')} columns={[
                        t('config_management.visual.common.rule_column'),
                        t('config_management.visual.common.match_column'),
                        t('config_management.visual.common.effect_column'),
                        t('config_management.visual.common.actions'),
                      ]}>
                        {values.authModelExclusions.map((rule, index) => {
                          const modelsError = getAuthModelExclusionError(rule.clientId, 'models');
                          const prioritiesError = getAuthModelExclusionError(
                            rule.clientId,
                            'priorities'
                          );
                          const matchError = getAuthModelExclusionError(rule.clientId, 'match');
                          const modelTags = normalizeAuthModelExclusionModels(rule.models);
                          const allModelMode = isAuthModelExclusionAllMode(modelTags);
                          const matchedPriorities = rule.priorities.length
                            ? t('auth_image_priority.priority', { priority: rule.priorities.join('、') })
                            : t('auth_image_priority.all');
                          const imagePriorities = authImagePriorityScope(rule) === 'selected'
                            ? rule.disableImageGenerationPriorities?.length
                              ? t('auth_image_priority.priority', { priority: rule.disableImageGenerationPriorities.join('、') })
                              : t('auth_image_priority.empty')
                            : matchedPriorities;

                          return (
                            <ConfigTableRow key={rule.clientId}
                                title={t('config_management.visual.sections.auth.auth_model_exclusions_rule', { index: index + 1 })}
                                initialExpanded={!baselineValues.authModelExclusions.some((saved) => saved.clientId === rule.clientId)}
                                invalid={Object.entries(validationErrors ?? {}).some(([key, error]) => Boolean(error) && key.startsWith(`authModelExclusions.${rule.clientId}.`))}
                                labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                                cells={[
                                  <strong>#{index + 1}</strong>,
                                  <ConfigSummary entries={[
                                    ['providers', rule.providers.join(', ')],
                                    ['priorities', rule.priorities.join(', ')],
                                    ['keyword-contains', rule.keywordContains.join(', ')],
                                  ]} />,
                                  <div><ConfigSummary entries={[
                                    ['models', modelTags.join(', ')],
                                  ]} />
                                  {modelTags.length > 0 && <div>{t('auth_image_priority.models_summary', { priorities: matchedPriorities })}</div>}
                                  {rule.disableImageGeneration && <strong>{t('auth_image_priority.image_summary', { priorities: imagePriorities })}</strong>}</div>,
                                ]}
                                actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                  className={styles.destructiveAction} onClick={() => removeAuthModelExclusion(rule.clientId)}
                                >{t('config_management.visual.common.delete')}</Button>}
                              >
                              <ToggleRow
                                title={t(
                                  'config_management.visual.sections.auth.auth_model_exclusions_disable_image_generation'
                                )}
                                description={t(
                                  imagePrioritySupported
                                    ? 'auth_image_priority.description'
                                    : 'config_management.visual.sections.auth.auth_model_exclusions_disable_image_generation_desc'
                                )}
                                checked={rule.disableImageGeneration}
                                disabled={disabled}
                                onChange={(disableImageGeneration) =>
                                  updateAuthModelExclusion(rule.clientId, {
                                    disableImageGeneration,
                                  })
                                }
                              />
                              {rule.disableImageGeneration && imagePrioritySupported && (
                                <AuthImagePriorityFields
                                  rule={rule}
                                  disabled={disabled}
                                  error={getAuthModelExclusionError(rule.clientId, 'disableImageGenerationPriorities')}
                                  onChange={patch => updateAuthModelExclusion(rule.clientId, patch)}
                                />
                              )}
                              {rule.disableImageGeneration && !imagePrioritySupported && authImagePriorityScope(rule) === 'selected' && (
                                <div className="error-box" role="alert">{t('auth_image_priority.upgrade')}</div>
                              )}
                              <FieldShell
                                label={t(
                                  'config_management.visual.sections.auth.auth_model_exclusions_models'
                                )}
                                hint={t(
                                  rule.disableImageGeneration
                                    ? imagePrioritySupported
                                      ? 'auth_image_priority.models_hint'
                                      : 'config_management.visual.sections.auth.auth_model_exclusions_models_hint_disable_image'
                                    : 'config_management.visual.sections.auth.auth_model_exclusions_models_hint'
                                )}
                                error={modelsError}
                              >
                                <TagListEditor
                                  value={modelTags}
                                  disabled={disabled}
                                  placeholder={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_models_placeholder'
                                  )}
                                  emptyLabel={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_models_empty'
                                  )}
                                  onChange={(models) =>
                                    updateAuthModelExclusion(rule.clientId, {
                                      models: normalizeAuthModelExclusionModels(models),
                                    })
                                  }
                                />
                                {allModelMode ? (
                                  <div className={styles.fieldHint}>
                                    {t(
                                      'config_management.visual.sections.auth.auth_model_exclusions_models_all_mode_hint'
                                    )}
                                  </div>
                                ) : null}
                              </FieldShell>
                              <FieldShell
                                label={t(
                                  'config_management.visual.sections.auth.auth_model_exclusions_providers'
                                )}
                                hint={t(
                                  'config_management.visual.sections.auth.auth_model_exclusions_providers_hint'
                                )}
                                error={matchError}
                              >
                                <TagListEditor
                                  value={rule.providers}
                                  suggestionOptions={providerOptions}
                                  disabled={disabled}
                                  placeholder={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_providers_placeholder'
                                  )}
                                  emptyLabel={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_providers_empty'
                                  )}
                                  onChange={(providers) =>
                                    updateAuthModelExclusion(rule.clientId, { providers })
                                  }
                                />
                              </FieldShell>
                              <div className={styles.authModelExclusionGrid}>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_priorities'
                                  )}
                                  hint={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_priorities_hint'
                                  )}
                                  error={prioritiesError}
                                >
                                  <TagListEditor
                                    value={rule.priorities}
                                    disabled={disabled}
                                    placeholder={t(
                                      'config_management.visual.sections.auth.auth_model_exclusions_priorities_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.auth.auth_model_exclusions_priorities_empty'
                                    )}
                                    onChange={(priorities) =>
                                      updateAuthModelExclusion(rule.clientId, { priorities })
                                    }
                                  />
                                </FieldShell>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains'
                                  )}
                                  hint={t(
                                    'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_hint'
                                  )}
                                >
                                  <TagListEditor
                                    value={rule.keywordContains}
                                    disabled={disabled}
                                    placeholder={t(
                                      'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_empty'
                                    )}
                                    onChange={(keywordContains) =>
                                      updateAuthModelExclusion(rule.clientId, { keywordContains })
                                    }
                                  />
                                </FieldShell>
                              </div>
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </SettingsDisclosure>
                </PageGroup>
                <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-image-tool" title={t('config_management.visual.sections.auth.disabled_image_tool_policy')} description={t('config_management.visual.sections.auth.disabled_image_tool_policy_desc')}
                    focusTarget={focusTarget} targetIds={['config-codex-credential-images']}
                    dirty={hasDirtyConfigField(dirtyFields, ['disabledImageGenerationToolFallback', 'disabledImageGenerationToolAction', 'disabledImageGenerationToolError'])} errorCount={countErrors(['disabledImageGenerationToolError.statusCode'])}
                  >
                    {credentialImagesSupported && (
                      <div id="config-codex-credential-images">
                        <ConfigHelp title={t('codex_image_policy.label')} text={t('codex_image_policy.manage_hint')} />
                        <div className={styles.providerHubActions}>
                          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/auth-files?provider=codex')}>
                            {t('codex_image_policy.files')}<IconExternalLink size={14} />
                          </Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/ai-providers?provider=codex&section=image-generation')}>
                            {t('codex_image_policy.channels')}<IconExternalLink size={14} />
                          </Button>
                        </div>
                      </div>
                    )}
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.auth.disabled_image_tool_fallback'
                      )}
                      description={t(
                        'config_management.visual.sections.auth.disabled_image_tool_fallback_desc'
                      )}
                      checked={values.disabledImageGenerationToolFallback}
                      disabled={disabled}
                      onChange={(disabledImageGenerationToolFallback) =>
                        onChange({ disabledImageGenerationToolFallback })
                      }
                    />
                    <SectionGrid>
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.auth.disabled_image_tool_action'
                        )}
                        hint={t(
                          'config_management.visual.sections.auth.disabled_image_tool_action_hint'
                        )}
                      >
                        <Select
                          value={values.disabledImageGenerationToolAction}
                          options={disabledImageGenerationToolActionOptions}
                          disabled={disabled}
                          ariaLabel={t(
                            'config_management.visual.sections.auth.disabled_image_tool_action'
                          )}
                          onChange={(disabledImageGenerationToolAction) =>
                            onChange({
                              disabledImageGenerationToolAction:
                                disabledImageGenerationToolAction as VisualConfigValues['disabledImageGenerationToolAction'],
                            })
                          }
                        />
                      </FieldShell>
                    </SectionGrid>
                    {values.disabledImageGenerationToolAction === 'error' ? (
                      <SectionGrid>
                        <Input
                          label={t(
                            'config_management.visual.sections.auth.disabled_image_tool_error_status_code'
                          )}
                          type="number"
                          placeholder="400"
                          value={values.disabledImageGenerationToolError.statusCode}
                          onChange={(event) =>
                            onChange({
                              disabledImageGenerationToolError: {
                                ...values.disabledImageGenerationToolError,
                                statusCode: event.target.value,
                              },
                            })
                          }
                          disabled={disabled}
                          error={disabledImageGenerationToolStatusCodeError}
                        />
                        <Input
                          label={t(
                            'config_management.visual.sections.auth.disabled_image_tool_error_type'
                          )}
                          placeholder="image_generation_disabled"
                          value={values.disabledImageGenerationToolError.type}
                          onChange={(event) =>
                            onChange({
                              disabledImageGenerationToolError: {
                                ...values.disabledImageGenerationToolError,
                                type: event.target.value,
                              },
                            })
                          }
                          disabled={disabled}
                        />
                        <Input
                          label={t(
                            'config_management.visual.sections.auth.disabled_image_tool_error_code'
                          )}
                          placeholder="image_generation_disabled"
                          value={values.disabledImageGenerationToolError.code}
                          onChange={(event) =>
                            onChange({
                              disabledImageGenerationToolError: {
                                ...values.disabledImageGenerationToolError,
                                code: event.target.value,
                              },
                            })
                          }
                          disabled={disabled}
                        />
                        <Input
                          label={t(
                            'config_management.visual.sections.auth.disabled_image_tool_error_message'
                          )}
                          placeholder="image_generation tool is disabled for this credential"
                          value={values.disabledImageGenerationToolError.message}
                          onChange={(event) =>
                            onChange({
                              disabledImageGenerationToolError: {
                                ...values.disabledImageGenerationToolError,
                                message: event.target.value,
                              },
                            })
                          }
                          disabled={disabled}
                        />
                      </SectionGrid>
                    ) : null}

                  </SettingsDisclosure>
                </PageGroup>
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="system"
              hidden={activePageId !== 'global-observability'}
              icon={<IconDiamond size={16} />}
              title={t('config_management.visual.sections.system.title')}
              description={t('config_management.visual.sections.system.description')}
            >
              <SectionStack>
                <SectionGrid>
                  <div id="config-system-mode" className={styles.pageGroup}>
                    <ToggleRow
                      title={t('config_management.visual.sections.system.debug')}
                      description={t('config_management.visual.sections.system.debug_desc')}
                      checked={values.debug}
                      disabled={disabled}
                      onChange={(debug) => onChange({ debug })}
                    />
                    <ToggleRow
                      title={t('config_management.visual.sections.system.commercial_mode')}
                      description={t(
                        'config_management.visual.sections.system.commercial_mode_desc'
                      )}
                      checked={values.commercialMode}
                      disabled={disabled}
                      onChange={(commercialMode) => onChange({ commercialMode })}
                    />
                  </div>
                  <div id="config-logging" className={styles.pageGroup}>
                    <ToggleRow
                      title={t('config_management.visual.sections.system.logging_to_file')}
                      description={t(
                        'config_management.visual.sections.system.logging_to_file_desc'
                      )}
                      checked={values.loggingToFile}
                      disabled={disabled}
                      onChange={(loggingToFile) => onChange({ loggingToFile })}
                    />
                  </div>
                  <div id="config-usage-statistics" className={styles.pageGroup}>
                    <ToggleRow
                      title={t('config_management.visual.sections.system.usage_statistics')}
                      description={t(
                        'config_management.visual.sections.system.usage_statistics_desc'
                      )}
                      checked={values.usageStatisticsEnabled}
                      disabled={disabled}
                      onChange={(usageStatisticsEnabled) => onChange({ usageStatisticsEnabled })}
                    />
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.system.usage_statistics_persistence'
                      )}
                      description={t(
                        'config_management.visual.sections.system.usage_statistics_persistence_desc'
                      )}
                      checked={values.usageStatisticsPersistenceEnabled}
                      disabled={disabled}
                      onChange={(usageStatisticsPersistenceEnabled) =>
                        onChange({ usageStatisticsPersistenceEnabled })
                      }
                    />
                    {usageIdsSupported && (
                      <FieldShell
                        label={t('config_management.visual.sections.system.usage_id_mode')}
                        hint={t('config_management.visual.sections.system.usage_id_hint')}
                      >
                        <Select
                          ariaLabel={t('config_management.visual.sections.system.usage_id_mode')}
                          value={values.usageCorrelationIdMode}
                          options={['masked', 'raw', 'off'].map((value) => ({
                            value,
                            label: t(`config_management.visual.sections.system.usage_id_${value}`),
                          }))}
                          disabled={disabled}
                          onChange={(value) => onChange({
                            usageCorrelationIdMode: value as VisualConfigValues['usageCorrelationIdMode'],
                          })}
                        />
                      </FieldShell>
                    )}
                  </div>
                  <div id="config-pprof" className={styles.pageGroup}>
                    <ToggleRow
                      title={t('config_management.visual.sections.system.pprof_enable')}
                      description={t('config_management.visual.sections.system.pprof_enable_desc')}
                      checked={values.pprofEnable}
                      disabled={disabled}
                      onChange={(pprofEnable) => onChange({ pprofEnable })}
                    />
                  </div>
                </SectionGrid>

                <SectionGrid>
                  <Input
                    label={t('config_management.visual.sections.system.logs_max_size')}
                    type="number"
                    min={0}
                    placeholder="0"
                    value={values.logsMaxTotalSizeMb}
                    onChange={(e) => onChange({ logsMaxTotalSizeMb: e.target.value })}
                    disabled={disabled}
                    error={logsMaxSizeError}
                  />
                  <Input
                    label={t('config_management.visual.sections.system.logs_retention_days')}
                    type="number"
                    min={0}
                    placeholder="0"
                    value={values.logsRetentionDays}
                    onChange={(e) => onChange({ logsRetentionDays: e.target.value })}
                    disabled={disabled}
                    hint={t('config_management.visual.sections.system.logs_retention_days_desc')}
                    error={logsRetentionDaysError}
                  />
                  <Input
                    label={t('config_management.visual.sections.system.usage_statistics_persist')}
                    type="number"
                    min={0}
                    placeholder="0"
                    value={values.usageStatisticsPersistIntervalSeconds}
                    onChange={(e) =>
                      onChange({ usageStatisticsPersistIntervalSeconds: e.target.value })
                    }
                    disabled={disabled}
                    hint={t(
                      'config_management.visual.sections.system.usage_statistics_persist_desc'
                    )}
                    error={usageStatisticsPersistIntervalError}
                  />
                  <Input
                    label={t(
                      'config_management.visual.sections.system.usage_statistics_retention_days'
                    )}
                    type="number"
                    min={0}
                    placeholder="0"
                    value={values.usageStatisticsDetailRetentionDays}
                    onChange={(e) =>
                      onChange({ usageStatisticsDetailRetentionDays: e.target.value })
                    }
                    disabled={disabled}
                    hint={t(
                      'config_management.visual.sections.system.usage_statistics_retention_days_desc'
                    )}
                    error={usageStatisticsDetailRetentionDaysError}
                  />
                  <Input
                    label={t(
                      'config_management.visual.sections.system.usage_statistics_max_storage'
                    )}
                    type="number"
                    min={0}
                    placeholder="0"
                    value={values.usageStatisticsMaxStorageMegabytes}
                    onChange={(e) =>
                      onChange({ usageStatisticsMaxStorageMegabytes: e.target.value })
                    }
                    disabled={disabled}
                    hint={t(
                      'config_management.visual.sections.system.usage_statistics_max_storage_desc'
                    )}
                    error={usageStatisticsMaxStorageMegabytesError}
                  />
                  <Input
                    label={t('config_management.visual.sections.system.pprof_addr')}
                    placeholder="127.0.0.1:8316"
                    value={values.pprofAddr}
                    onChange={(e) => onChange({ pprofAddr: e.target.value })}
                    disabled={disabled || !values.pprofEnable}
                    hint={t('config_management.visual.sections.system.pprof_addr_desc')}
                  />
                </SectionGrid>
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="network"
              hideHeading={activePageId === 'provider-codex'}
              hidden={
                !['global-network', 'global-request', 'provider-codex'].includes(activePageId)
              }
              icon={<IconTrendingUp size={16} />}
              title={t(
                activePageId === 'provider-codex'
                  ? 'config_management.settings_center.subsections.codex_transport'
                  : activePageId === 'global-request'
                    ? 'config_management.settings_center.subsections.request_error_rules'
                    : 'config_management.visual.sections.network.title'
              )}
              description={t(
                activePageId === 'provider-codex'
                  ? 'config_management.settings_center.subsections.codex_transport_desc'
                  : activePageId === 'global-request'
                    ? 'config_management.settings_center.subsections.request_error_rules_desc'
                    : 'config_management.visual.sections.network.description'
              )}
            >
              <SectionStack>
                <PageGroup active={activePageId === 'global-network'}>
                  {networkSupported && (
                    <NetworkSettingsEditor value={values.network} onChange={(network) => onChange({ network })}
                      disabled={disabled} dirty={hasDirtyConfigField(dirtyFields, ['network'])} focusTarget={focusTarget} />
                  )}
                  <SettingsDisclosure
                    id="config-network-proxy"
                    title={t('config_management.settings_center.disclosures.proxy.title')}
                    description={t(
                      'config_management.settings_center.disclosures.proxy.description'
                    )}
                    focusTarget={focusTarget}
                    targetIds={['config-proxy-url', 'config-proxy-pools']}
                    dirty={proxySettingsDirty}
                  >
                    <SectionGrid>
                      <div className={styles.proxyCheckPanel}>
                        <div className={styles.proxyCheckRow}>
                          <Input
                            id="config-proxy-url"
                            label={t('config_management.visual.sections.network.proxy_url')}
                            placeholder="socks5://user:pass@127.0.0.1:1080/"
                            value={values.proxyUrl}
                            onChange={(e) => onChange({ proxyUrl: e.target.value })}
                            disabled={disabled}
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleProxyCheck()}
                            loading={proxyCheckLoading}
                            disabled={disabled}
                            className={styles.proxyCheckButton}
                          >
                            {t('config_management.visual.sections.network.proxy_check')}
                          </Button>
                        </div>
                        <GlobalProxyRegionEditor disabled={disabled}/>
 {(proxyCheckResult || proxyCheckError) && (
                          <div
                            className={`${styles.proxyCheckResult} ${
                              proxyCheckResult?.ok
                                ? styles.proxyCheckResultOk
                                : styles.proxyCheckResultError
                            }`}
                          >
                            {proxyCheckResult && (
                              <>
                                <div className={styles.proxyCheckStatus}>
                                  {t(
                                    `config_management.visual.sections.network.proxy_check_mode_${proxyCheckResult.mode}`,
                                    { defaultValue: proxyCheckResult.mode }
                                  )}
                                </div>
                                {proxyCheckResult.ok ? (
                                  <div className={styles.proxyCheckMetrics}>
                                    {proxyCheckResult.ip && (
                                      <span>
                                        {t(
                                          'config_management.visual.sections.network.proxy_check_ip'
                                        )}
                                        : {proxyCheckResult.ip}
                                      </span>
                                    )}
                                    {proxyCheckResult.loc && (
                                      <span>
                                        {t(
                                          'config_management.visual.sections.network.proxy_check_loc'
                                        )}
                                        : {proxyCheckResult.loc}
                                      </span>
                                    )}
                                    {proxyCheckResult.colo && (
                                      <span>Colo: {proxyCheckResult.colo}</span>
                                    )}
                                    {proxyCheckResult.http && (
                                      <span>HTTP: {proxyCheckResult.http}</span>
                                    )}
                                    {proxyCheckResult.tls && (
                                      <span>TLS: {proxyCheckResult.tls}</span>
                                    )}
                                    {proxyCheckResult.elapsedMs !== null && (
                                      <span>{proxyCheckResult.elapsedMs}ms</span>
                                    )}
                                  </div>
                                ) : (
                                  <div className={styles.proxyCheckMessage}>
                                    {[proxyCheckResult.error, proxyCheckResult.message]
                                      .filter(Boolean)
                                      .join(' - ') ||
                                      t(
                                        'config_management.visual.sections.network.proxy_check_failed'
                                      )}
                                  </div>
                                )}
                              </>
                            )}
                            {proxyCheckError && (
                              <div className={styles.proxyCheckMessage}>{proxyCheckError}</div>
                            )}
                          </div>
                        )}
                        <div id="config-proxy-pools" className={styles.providerHubActions}>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => navigate('/config/proxy-pools')}
                          >
                            {t('proxy_pools.title')}
                            <IconExternalLink size={14} />
                          </Button>
                        </div>
                      </div>
                    </SectionGrid>
                  </SettingsDisclosure>
                  <SettingsDisclosure
                    id="config-network-retry"
                    title={t('config_management.settings_center.disclosures.retry.title')}
                    description={t(
                      'config_management.settings_center.disclosures.retry.description'
                    )}
                    focusTarget={focusTarget}
                    targetIds={[
                      'config-request-retry',
                      'config-credential-request-retry',
                      'config-max-retry-credentials',
                      'config-max-retry-interval',
                    ]}
                    dirty={retrySettingsDirty}
                    errorCount={retrySettingsErrorCount}
                  >
                    <SectionGrid>
                      <Input
                        id="config-request-retry"
                        label={t('config_management.visual.sections.network.request_retry')}
                        type="number"
                        placeholder="3"
                        value={values.requestRetry}
                        onChange={(e) => onChange({ requestRetry: e.target.value })}
                        disabled={disabled}
                        hint={t('config_management.visual.sections.network.request_retry_hint')}
                        error={requestRetryError}
                      />
                      <Input
                        id="config-max-retry-credentials"
                        label={t('config_management.visual.sections.network.max_retry_credentials')}
                        type="number"
                        placeholder="0"
                        value={values.maxRetryCredentials}
                        onChange={(e) => onChange({ maxRetryCredentials: e.target.value })}
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.max_retry_credentials_hint'
                        )}
                        error={maxRetryCredentialsError}
                      />
                      <Input
                        id="config-max-retry-interval"
                        label={t('config_management.visual.sections.network.max_retry_interval')}
                        type="number"
                        placeholder="30"
                        value={values.maxRetryInterval}
                        onChange={(e) => onChange({ maxRetryInterval: e.target.value })}
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.max_retry_interval_hint'
                        )}
                        error={maxRetryIntervalError}
                      />
                    </SectionGrid>
                    <div id="config-credential-request-retry" className={styles.providerHubActions}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate('/ai-providers')}
                      >
                        {t('ai_providers.request_retry_manage')}
                        <IconExternalLink size={14} />
                      </Button>
                    </div>
                  </SettingsDisclosure>
                  <SettingsDisclosure
                    id="config-network-routing"
                    title={t('config_management.settings_center.disclosures.routing.title')}
                    description={t(
                      'config_management.settings_center.disclosures.routing.description'
                    )}
                    focusTarget={focusTarget}
                    targetIds={[
                      'config-service-tier-policy',
                      'config-routing',
                      'config-routing-per-auth-request-limit',
                      'config-routing-per-auth-request-window-minutes',
                    ]}
                    dirty={routingSettingsDirty}
                    errorCount={routingSettingsErrorCount}
                  >
                    <SectionGrid>
                      {tierSupported && (
                        <div id="config-service-tier-policy" className={styles.pageGroup}>
                          <FieldShell label={t('tier_policy.title')} labelId="routing-tier-title" hint={t('tier_policy.global_hint')} hintId="routing-tier-hint">
                            <TierSelect value={values.routingServiceTierPolicy} disabled={disabled}
                              inheritLabel={t('tier_policy.inherit_legacy')}
                              onChange={routingServiceTierPolicy => onChange({routingServiceTierPolicy})} />
                          </FieldShell>
                        </div>
                      )}
                      <div id="config-routing" className={styles.pageGroup}>
                        <FieldShell
                          label={t('config_management.visual.sections.network.routing_strategy')}
                          labelId={routingStrategyLabelId}
                          hint={t(
                            'config_management.visual.sections.network.routing_strategy_hint'
                          )}
                          hintId={routingStrategyHintId}
                        >
                          <Select
                            value={values.routingStrategy}
                            options={[
                              {
                                value: 'weighted-round-robin',
                                label: t('config_management.visual.sections.network.strategy_weighted_round_robin'),
                              },
                              {
                                value: 'round-robin',
                                label: t(
                                  'config_management.visual.sections.network.strategy_round_robin'
                                ),
                              },
                              {
                                value: 'fill-first',
                                label: t(
                                  'config_management.visual.sections.network.strategy_fill_first'
                                ),
                              },
                              {
                                value: 'random',
                                label: t(
                                  'config_management.visual.sections.network.strategy_random'
                                ),
                              },
                            ]}
                            id={`${routingStrategyLabelId}-select`}
                            disabled={disabled}
                            ariaLabelledBy={routingStrategyLabelId}
                            ariaDescribedBy={routingStrategyHintId}
                            onChange={(nextValue) =>
                              onChange({
                                routingStrategy: nextValue as VisualConfigValues['routingStrategy'],
                              })
                            }
                          />
                        </FieldShell>
                      </div>
                      {admissionSupported && <Input label={t('traffic.credential_limit')} type="number" min={0} value={routingAdmission.concurrency} disabled={disabled} error={getValidationMessage(t, validationErrors?.routingAdmission)} hint={t('traffic.zero_unlimited')} onChange={e => onChange({ routingAdmission: { ...routingAdmission, concurrency: Number(e.target.value) } })} />}
                      {admissionSupported && <div style={{ gridColumn: '1 / -1', display: 'grid', gap: 20 }}>
                        <QueueFields value={routingAdmission.queue} disabled={disabled} onChange={queue => onChange({ routingAdmission: { ...routingAdmission, queue: queue ?? emptyQueue() } })} />
                        <div className={trafficStyles.fields}>
                          <Input label={t('traffic.process_requests')} type="number" min={0} value={routingAdmission.maxQueuedRequests} disabled={disabled} hint={t('traffic.process_defaults')} onChange={e => onChange({ routingAdmission: { ...routingAdmission, maxQueuedRequests: Number(e.target.value) } })} />
                          <Input label={t('traffic.process_bytes')} type="number" min={0} value={routingAdmission.maxQueuedBytes} disabled={disabled} onChange={e => onChange({ routingAdmission: { ...routingAdmission, maxQueuedBytes: Number(e.target.value) } })} />
                        </div>
                      </div>}
                      <Input
                        id="config-routing-per-auth-request-limit"
                        label={t(
                          'config_management.visual.sections.network.routing_per_auth_request_limit'
                        )}
                        type="number"
                        min={0}
                        placeholder="0"
                        value={values.routingPerAuthRequestLimit}
                        onChange={(event) =>
                          onChange({ routingPerAuthRequestLimit: event.target.value })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.routing_per_auth_request_limit_hint'
                        )}
                        error={routingPerAuthRequestLimitError}
                      />
                      <Input
                        id="config-routing-per-auth-request-window-minutes"
                        label={t(
                          'config_management.visual.sections.network.routing_per_auth_request_window_minutes'
                        )}
                        type="number"
                        min={1}
                        placeholder="1"
                        value={values.routingPerAuthRequestWindowMinutes}
                        onChange={(event) =>
                          onChange({ routingPerAuthRequestWindowMinutes: event.target.value })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.routing_per_auth_request_window_minutes_hint'
                        )}
                        error={routingPerAuthRequestWindowMinutesError}
                      />
                      {values.routingStrategy === 'fill-first' && (
                        <>
                          <Input
                            label={t(
                              'config_management.visual.sections.network.routing_fill_first_range'
                            )}
                            type="number"
                            min={1}
                            placeholder="1"
                            value={values.routingFillFirstRange}
                            onChange={(e) => onChange({ routingFillFirstRange: e.target.value })}
                            disabled={disabled}
                            hint={t(
                              'config_management.visual.sections.network.routing_fill_first_range_hint'
                            )}
                            error={routingFillFirstRangeError}
                          />
                          <Input
                            label={t(
                              'config_management.visual.sections.network.routing_fill_first_per_auth_rpm'
                            )}
                            type="number"
                            min={0}
                            placeholder="0"
                            value={values.routingFillFirstPerAuthRpm}
                            onChange={(e) =>
                              onChange({ routingFillFirstPerAuthRpm: e.target.value })
                            }
                            disabled={disabled}
                            hint={`${t(
                              'config_management.visual.sections.network.routing_fill_first_per_auth_rpm_hint'
                            )}${
                              Number(values.routingPerAuthRequestLimit) > 0
                                ? ` ${t(
                                    'config_management.visual.sections.network.routing_generic_limit_precedence'
                                  )}`
                                : ''
                            }`}
                            error={routingFillFirstPerAuthRpmError}
                          />
                        </>
                      )}
                    </SectionGrid>
                  </SettingsDisclosure>

                  <SettingsDisclosure
                    id="config-routing-priority-overrides"
                    title={t('config_management.visual.sections.network.priority_overrides')}
                    description={t(
                      'config_management.visual.sections.network.priority_overrides_desc'
                    )}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: values.routingPriorityOverrides.length,
                    })}
                    focusTarget={focusTarget}
                    dirty={routingPriorityOverridesDirty}
                    errorCount={routingPriorityOverridesErrorCount}
                  >
                    <div className={styles.blockHeaderRow}>
                      <ConfigHelp title={t('config_management.visual.sections.network.priority_overrides')}
                        text={t('config_management.visual.sections.network.priority_overrides_hint')} />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={addRoutingPriorityOverride}
                        disabled={disabled}
                      >
                        {t('config_management.visual.sections.network.priority_overrides_add')}
                      </Button>
                    </div>
                    {values.routingPriorityOverrides.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t('config_management.visual.sections.network.priority_overrides_empty')}
                      </div>
                    ) : (
                      <ConfigTable numbered label={t('config_management.visual.sections.network.priority_overrides')} columns={[
                        t('config_management.visual.common.rule_column'),
                        t('config_management.visual.common.match_column'),
                        t('config_management.visual.common.effect_column'),
                        t('config_management.visual.common.actions'),
                      ]}>
                        {values.routingPriorityOverrides.map((rule, index) => {
                          const priorityError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'priority'
                          );
                          const maxRetryCredentialsError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'maxRetryCredentials'
                          );
                          const fillFirstRangeError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'fillFirstRange'
                          );
                          const fillFirstPerAuthRpmError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'fillFirstPerAuthRpm'
                          );
                          const perAuthRequestLimitError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'perAuthRequestLimit'
                          );
                          const perAuthRequestWindowMinutesError = getRoutingPriorityOverrideError(
                            rule.clientId,
                            'perAuthRequestWindowMinutes'
                          );
                          const strategyLabelId = `routing-priority-${rule.clientId}-strategy-label`;
                          const effectiveStrategy = rule.strategy || values.routingStrategy;
                          const effectivePerAuthRequestLimit = Number(
                            rule.perAuthRequestLimit.trim()
                              ? rule.perAuthRequestLimit
                              : values.routingPerAuthRequestLimit
                          );

                          return (
                            <ConfigTableRow key={rule.clientId}
                                title={t('config_management.visual.sections.network.priority_overrides_rule', { index: index + 1 })}
                                initialExpanded={!baselineValues.routingPriorityOverrides.some((saved) => saved.clientId === rule.clientId)}
                                invalid={Object.entries(validationErrors ?? {}).some(([key, error]) => Boolean(error) && key.startsWith(`routingPriorityOverrides.${rule.clientId}.`))}
                                labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                                cells={[
                                  <strong>#{index + 1}</strong>,
                                  <ConfigSummary entries={[['priority', rule.priority]]} />,
                                  <ConfigSummary empty={t('config_management.visual.common.inherit_global')} entries={[
                                    ['strategy', rule.strategy],
                                    [t('tier_policy.title'), tierSupported && rule.serviceTierPolicy ? t('tier_policy.' + rule.serviceTierPolicy) : ''],
                                    [t('fill_order.spillover'), rule.sessionAffinityCapacitySpillover === undefined ? '' : t(rule.sessionAffinityCapacitySpillover ? 'codex_identity.on' : 'codex_identity.off')],
                                    ['Codex', codexIdentitySupported && rule.codex && Object.keys(rule.codex).length ? t('codex_identity.overridden', {count:Object.keys(rule.codex).length}) : ''],
                                    ['max-retry-credentials', rule.maxRetryCredentials],
                                    ['fill-first-range', rule.fillFirstRange],
                                    ['fill-first-per-auth-rpm', rule.fillFirstPerAuthRpm],
                                    ['per-auth-request-limit', limitOverrideSummary(rule.perAuthRequestLimit, t)],
                                    ['per-auth-request-window-minutes', effectivePerAuthRequestLimit > 0 ? rule.perAuthRequestWindowMinutes : ''],
                                    ['per-auth-concurrency', limitOverrideSummary(rule.perAuthConcurrency, t)],
                                    ['subscription-overrides', rule.subscriptionOverrides.length ? t('config_management.settings_center.rules_summary', { count: rule.subscriptionOverrides.length }) : ''],
                                  ]} />,
                                ]}
                                actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                  className={styles.destructiveAction} onClick={() => removeRoutingPriorityOverride(rule.clientId)}
                                >{t('config_management.visual.common.delete')}</Button>}
                              >
                              {codexIdentitySupported && <CodexIdentityEditor id={`codex-identity-${rule.clientId}`} value={rule.codex} error={getValidationMessage(t,validationErrors?.[`routingPriorityOverrides.${rule.clientId}.codex`])} disabled={disabled} onChange={codex=>updateRoutingPriorityOverride(rule.clientId,{codex})}/>}
                              <div
                                className={`${styles.priorityOverrideGrid} ${
                                  effectiveStrategy === 'fill-first'
                                    ? styles.priorityOverrideGridWithFill
                                    : ''
                                }`}
                              >
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_overrides_priority'
                                  )}
                                  type="number"
                                  placeholder="0"
                                  value={rule.priority}
                                  onChange={(event) =>
                                    updateRoutingPriorityOverride(rule.clientId, {
                                      priority: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  error={priorityError}
                                />
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.priority_overrides_strategy'
                                  )}
                                  labelId={strategyLabelId}
                                >
                                  <Select
                                    value={rule.strategy}
                                    options={routingPriorityOverrideStrategyOptions}
                                    disabled={disabled}
                                    ariaLabelledBy={strategyLabelId}
                                    onChange={(strategy) =>
                                      updateRoutingPriorityOverride(rule.clientId, {
                                        strategy: strategy as RoutingPriorityOverrideStrategy,
                                      })
                                    }
                                  />
                                </FieldShell>
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_overrides_max_retry_credentials'
                                  )}
                                  type="number"
                                  placeholder={t(
                                    'config_management.visual.sections.network.priority_overrides_inherit_global'
                                  )}
                                  value={rule.maxRetryCredentials}
                                  onChange={(event) =>
                                    updateRoutingPriorityOverride(rule.clientId, {
                                      maxRetryCredentials: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  error={maxRetryCredentialsError}
                                />
                                {tierSupported && (
                                  <FieldShell label={t('tier_policy.title')} labelId={'tier-' + rule.clientId}>
                                    <TierSelect disabled={disabled} value={rule.serviceTierPolicy}
                                      inheritLabel={values.routingServiceTierPolicy === 'inherit' ? t('tier_policy.inherit_legacy') : t('tier_policy.inherit')+' · '+t('tier_policy.'+values.routingServiceTierPolicy)}
                                      onChange={(value) => updateRoutingPriorityOverride(rule.clientId, {
                                        serviceTierPolicy: value === 'inherit' ? undefined : value,
                                      })}
                                    />
                                  </FieldShell>
                                )}
                                {spilloverSupported && <FieldShell label={t('fill_order.spillover')} labelId={`spillover-${rule.clientId}`}><Select ariaLabelledBy={`spillover-${rule.clientId}`} value={rule.sessionAffinityCapacitySpillover === undefined ? '' : String(rule.sessionAffinityCapacitySpillover)} options={[{value:'',label:t('traffic.inherit')},{value:'true',label:t('codex_identity.on')},{value:'false',label:t('codex_identity.off')}]} disabled={disabled} onChange={value => updateRoutingPriorityOverride(rule.clientId,{sessionAffinityCapacitySpillover:value === '' ? undefined : value === 'true'})}/></FieldShell>}
                                {admissionSupported && <><Input label={t('traffic.credential_limit')} type="number" min={0} value={rule.perAuthConcurrency ?? ''} placeholder={t('traffic.inherit')} disabled={disabled} onChange={e => updateRoutingPriorityOverride(rule.clientId, { perAuthConcurrency: e.target.value })} /><QueueFields inherit value={rule.queue} disabled={disabled} onChange={queue => updateRoutingPriorityOverride(rule.clientId, { queue })} /></>}
<Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_overrides_per_auth_request_limit'
                                  )}
                                  type="number"
                                  min={0}
                                  placeholder={t(
                                    'config_management.visual.sections.network.priority_overrides_inherit_global'
                                  )}
                                  value={rule.perAuthRequestLimit}
                                  onChange={(event) =>
                                    updateRoutingPriorityOverride(rule.clientId, {
                                      perAuthRequestLimit: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_overrides_per_auth_request_limit_hint'
                                  )}
                                  error={perAuthRequestLimitError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes'
                                  )}
                                  type="number"
                                  min={1}
                                  placeholder={t(
                                    'config_management.visual.sections.network.priority_overrides_inherit_global'
                                  )}
                                  value={rule.perAuthRequestWindowMinutes}
                                  onChange={(event) =>
                                    updateRoutingPriorityOverride(rule.clientId, {
                                      perAuthRequestWindowMinutes: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes_hint'
                                  )}
                                  error={perAuthRequestWindowMinutesError}
                                />
                                {effectiveStrategy === 'fill-first' && (
                                  <>
                                    <Input
                                      label={t(
                                        'config_management.visual.sections.network.priority_overrides_fill_first_range'
                                      )}
                                      type="number"
                                      min={1}
                                      placeholder={t(
                                        'config_management.visual.sections.network.priority_overrides_inherit_global'
                                      )}
                                      value={rule.fillFirstRange}
                                      onChange={(event) =>
                                        updateRoutingPriorityOverride(rule.clientId, {
                                          fillFirstRange: event.target.value,
                                        })
                                      }
                                      disabled={disabled}
                                      hint={t(
                                        'config_management.visual.sections.network.priority_overrides_fill_first_range_hint'
                                      )}
                                      error={fillFirstRangeError}
                                    />
                                    <Input
                                      label={t(
                                        'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm'
                                      )}
                                      type="number"
                                      min={0}
                                      placeholder={t(
                                        'config_management.visual.sections.network.priority_overrides_inherit_global'
                                      )}
                                      value={rule.fillFirstPerAuthRpm}
                                      onChange={(event) =>
                                        updateRoutingPriorityOverride(rule.clientId, {
                                          fillFirstPerAuthRpm: event.target.value,
                                        })
                                      }
                                      disabled={disabled}
                                      hint={`${t(
                                        'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm_hint'
                                      )}${
                                        effectivePerAuthRequestLimit > 0
                                          ? ` ${t(
                                              'config_management.visual.sections.network.routing_generic_limit_precedence'
                                            )}`
                                          : ''
                                      }`}
                                      error={fillFirstPerAuthRpmError}
                                    />
                                  </>
                                )}
                              </div>
                              <div className={styles.subscriptionOverrideSection}>
                                <div className={styles.blockHeaderRow}>
                                  <div>
                                    <div className={styles.blockLabel}>
                                      {t(
                                        'config_management.visual.sections.network.priority_subscription_overrides'
                                      )}
                                    </div>
                                    <div className={styles.fieldHint}>
                                      {t(
                                        'config_management.visual.sections.network.priority_subscription_overrides_hint'
                                      )}
                                    </div>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => addRoutingSubscriptionOverride(rule.clientId)}
                                    disabled={disabled}
                                  >
                                    {t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_add'
                                    )}
                                  </Button>
                                </div>
                                {rule.subscriptionOverrides.length === 0 ? (
                                  <div className={styles.emptyState}>
                                    {t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_empty'
                                    )}
                                  </div>
                                ) : (
                                  <ConfigTable numbered label={t('config_management.visual.sections.network.priority_subscription_overrides')} columns={[
                                    t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'),
                                    t('config_management.visual.common.effect_column'), t('config_management.visual.common.actions'),
                                  ]}>
                                    {rule.subscriptionOverrides.map(
                                      (subscriptionRule, subscriptionIndex) => {
                                        const planTypesError = getRoutingSubscriptionOverrideError(
                                          rule.clientId,
                                          subscriptionRule.clientId,
                                          'planTypes'
                                        );
                                        const subscriptionLimitError =
                                          getRoutingSubscriptionOverrideError(
                                            rule.clientId,
                                            subscriptionRule.clientId,
                                            'perAuthRequestLimit'
                                          );
                                        const subscriptionWindowError =
                                          getRoutingSubscriptionOverrideError(
                                            rule.clientId,
                                            subscriptionRule.clientId,
                                            'perAuthRequestWindowMinutes'
                                          );
                                        const credentialsError = getRoutingSubscriptionOverrideError(
                                          rule.clientId,
                                          subscriptionRule.clientId,
                                          'credentials'
                                        );
                                        const planTypesInputId = `routing-subscription-${subscriptionRule.clientId}-plan-types`;
                                        const planTypesHintId = `${planTypesInputId}-hint`;
                                        const planTypesErrorId = `${planTypesInputId}-error`;
                                        const providersInputId = `routing-subscription-${subscriptionRule.clientId}-providers`;
                                        const providersHintId = `${providersInputId}-hint`;
                                        return (
                                          <ConfigTableRow
                                            key={subscriptionRule.clientId}
                                            title={t('config_management.visual.sections.network.priority_subscription_overrides_rule', { index: subscriptionIndex + 1 })}
                                            initialExpanded={!baselineValues.routingPriorityOverrides.some((saved) => saved.subscriptionOverrides.some((entry) => entry.clientId === subscriptionRule.clientId))}
                                            invalid={Boolean(planTypesError || credentialsError || subscriptionLimitError || subscriptionWindowError)}
                                            labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                                            cells={[
                                              <strong>#{subscriptionIndex + 1}</strong>,
                                              <ConfigSummary entries={[
                                                [t('routing_credentials.label'), (subscriptionRule.credentials ?? []).join(', ')],
                                                ['providers', subscriptionRule.providers.join(', ')], ['plan-types', subscriptionRule.planTypes.join(', ') || t('config_management.visual.sections.network.priority_subscription_overrides_plan_types_empty')],
                                              ]} />,
                                              <ConfigSummary entries={[
                                                ['per-auth-request-limit', limitOverrideSummary(subscriptionRule.perAuthRequestLimit, t)],
                                                ['per-auth-request-window-minutes', subscriptionRule.perAuthRequestLimit.trim() && Number(subscriptionRule.perAuthRequestLimit) === 0 ? '' : subscriptionRule.perAuthRequestWindowMinutes],
                                                ['per-auth-concurrency', limitOverrideSummary(subscriptionRule.perAuthConcurrency, t)],
                                              ]} empty={t('config_management.visual.sections.network.priority_subscription_overrides_inherit_priority')} />,
                                            ]}
                                            actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                              className={styles.destructiveAction} onClick={() => removeRoutingSubscriptionOverride(rule.clientId, subscriptionRule.clientId)}
                                            >{t('config_management.visual.common.delete')}</Button>}
                                          >
                                            <div className={styles.subscriptionOverrideGrid}>
                                              <div className={styles.subscriptionCredentialPicker}>
                                                <RoutingCredentialPicker
                                                  value={subscriptionRule.credentials ?? []}
                                                  priority={rule.priority}
                                                  disabled={disabled}
                                                  error={credentialsError}
                                                  onChange={(credentials) => updateRoutingSubscriptionOverride(
                                                    rule.clientId, subscriptionRule.clientId, { credentials }
                                                  )}
                                                />
                                              </div>
                                              <FieldShell
                                                label={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_plan_types'
                                                )}
                                                htmlFor={planTypesInputId}
                                                hint={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_plan_types_hint'
                                                )}
                                                hintId={planTypesHintId}
                                                error={planTypesError}
                                                errorId={planTypesErrorId}
                                              >
                                                <TagListEditor
                                                  value={subscriptionRule.planTypes}
                                                  disabled={disabled}
                                                  inputId={planTypesInputId}
                                                  inputAriaLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types'
                                                  )}
                                                  ariaDescribedBy={`${planTypesHintId}${
                                                    planTypesError ? ` ${planTypesErrorId}` : ''
                                                  }`}
                                                  ariaInvalid={Boolean(planTypesError)}
                                                  placeholder={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_placeholder'
                                                  )}
                                                  emptyLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_empty'
                                                  )}
                                                  suggestionOptions={
                                                    routingPlanTypeSuggestionOptions
                                                  }
                                                  suggestionButtonLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose'
                                                  )}
                                                  suggestionTitle={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose_title'
                                                  )}
                                                  suggestionDescription={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose_desc'
                                                  )}
                                                  onChange={(planTypes) =>
                                                    updateRoutingSubscriptionOverride(
                                                      rule.clientId,
                                                      subscriptionRule.clientId,
                                                      { planTypes }
                                                    )
                                                  }
                                                />
                                              </FieldShell>
                                              <FieldShell
                                                label={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_providers'
                                                )}
                                                htmlFor={providersInputId}
                                                hint={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_providers_hint'
                                                )}
                                                hintId={providersHintId}
                                              >
                                                <TagListEditor
                                                  value={subscriptionRule.providers}
                                                  disabled={disabled}
                                                  inputId={providersInputId}
                                                  inputAriaLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers'
                                                  )}
                                                  ariaDescribedBy={providersHintId}
                                                  placeholder={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_placeholder'
                                                  )}
                                                  emptyLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_empty'
                                                  )}
                                                  suggestionOptions={providerOptions}
                                                  suggestionButtonLabel={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_choose'
                                                  )}
                                                  suggestionTitle={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_choose_title'
                                                  )}
                                                  suggestionDescription={t(
                                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_choose_desc'
                                                  )}
                                                  onChange={(providers) =>
                                                    updateRoutingSubscriptionOverride(
                                                      rule.clientId,
                                                      subscriptionRule.clientId,
                                                      { providers }
                                                    )
                                                  }
                                                />
                                              </FieldShell>
                                              {admissionSupported && <Input label={t('traffic.credential_limit')} type="number" min={0} value={subscriptionRule.perAuthConcurrency ?? ''} placeholder={t('traffic.inherit')} disabled={disabled} onChange={e => updateRoutingSubscriptionOverride(rule.clientId, subscriptionRule.clientId, { perAuthConcurrency: e.target.value })} />}
<Input
                                                label={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_limit'
                                                )}
                                                type="number"
                                                min={0}
                                                placeholder={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_inherit_priority'
                                                )}
                                                value={subscriptionRule.perAuthRequestLimit}
                                                onChange={(event) =>
                                                  updateRoutingSubscriptionOverride(
                                                    rule.clientId,
                                                    subscriptionRule.clientId,
                                                    {
                                                      perAuthRequestLimit: event.target.value,
                                                    }
                                                  )
                                                }
                                                disabled={disabled}
                                                hint={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_limit_hint'
                                                )}
                                                error={subscriptionLimitError}
                                              />
                                              <Input
                                                label={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_window'
                                                )}
                                                type="number"
                                                min={1}
                                                placeholder={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_inherit_priority'
                                                )}
                                                value={subscriptionRule.perAuthRequestWindowMinutes}
                                                onChange={(event) =>
                                                  updateRoutingSubscriptionOverride(
                                                    rule.clientId,
                                                    subscriptionRule.clientId,
                                                    {
                                                      perAuthRequestWindowMinutes:
                                                        event.target.value,
                                                    }
                                                  )
                                                }
                                                disabled={disabled}
                                                hint={t(
                                                  'config_management.visual.sections.network.priority_subscription_overrides_window_hint'
                                                )}
                                                error={subscriptionWindowError}
                                              />
                                            </div>
                                          </ConfigTableRow>
                                        );
                                      }
                                    )}
                                  </ConfigTable>
                                )}
                              </div>
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'global-request'}>
                  <SettingsDisclosure
                    id="config-oauth-request-scoped-errors"
                    title={t('request_scoped_errors.title')}
                    description={t('request_scoped_errors.provider_hint')}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: Object.values(values.oauthRequestScopedErrors).reduce((count, rules) => count + rules.length, 0),
                    })}
                    focusTarget={focusTarget}
                    dirty={hasDirtyConfigField(dirtyFields, ['oauthRequestScopedErrors'])}
                    errorCount={oauthRequestScopedErrorsErrorCount}
                  >
                    <OAuthRequestScopedErrorsEditor value={values.oauthRequestScopedErrors} disabled={disabled}
                      onChange={(oauthRequestScopedErrors) => onChange({ oauthRequestScopedErrors })} />
                  </SettingsDisclosure>
                  <SettingsDisclosure
                    id="config-non-retryable-errors"
                    title={t('config_management.visual.sections.network.non_retryable_errors')}
                    description={t(
                      'config_management.visual.sections.network.non_retryable_errors_desc'
                    )}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: values.nonRetryableErrors.length,
                    })}
                    focusTarget={focusTarget}
                    dirty={nonRetryableErrorsDirty}
                    errorCount={nonRetryableErrorsErrorCount}
                  >
                    <div className={styles.blockHeaderRow}>
                      <ConfigHelp title={t('config_management.visual.sections.network.non_retryable_errors')}
                        text={t('config_management.visual.sections.network.non_retryable_errors_hint')} />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={addNonRetryableError}
                        disabled={disabled}
                      >
                        {t('config_management.visual.sections.network.non_retryable_errors_add')}
                      </Button>
                    </div>
                    {values.nonRetryableErrors.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t('config_management.visual.sections.network.non_retryable_errors_empty')}
                      </div>
                    ) : (
                      <ConfigTable numbered label={t('config_management.visual.sections.network.non_retryable_errors')} columns={[
                        t('config_management.visual.common.rule_column'),
                        t('config_management.visual.common.match_column'),
                        t('config_management.visual.common.effect_column'),
                        t('config_management.visual.common.actions'),
                      ]}>
                        {values.nonRetryableErrors.map((rule, index) => {
                          const statusCodeError = getNonRetryableError(rule.clientId, 'statusCode');
                          const matchError = getNonRetryableError(rule.clientId, 'match');

                          return (
                            <ConfigTableRow key={rule.clientId}
                                title={t('config_management.visual.sections.network.non_retryable_errors_rule', { index: index + 1 })}
                                initialExpanded={!baselineValues.nonRetryableErrors.some((saved) => saved.clientId === rule.clientId)}
                                invalid={Object.entries(validationErrors ?? {}).some(([key, error]) => Boolean(error) && key.startsWith(`nonRetryableErrors.${rule.clientId}.`))}
                                labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                                cells={[
                                  <strong>#{index + 1}</strong>,
                                  <ConfigSummary entries={[
                                    ['HTTP', rule.statusCode], ['type', rule.type], ['code', rule.code], ['message-contains', rule.messageContains],
                                  ]} />,
                                  t('config_management.visual.sections.network.non_retryable_errors'),
                                ]}
                                actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                  className={styles.destructiveAction} onClick={() => removeNonRetryableError(rule.clientId)}
                                >{t('config_management.visual.common.delete')}</Button>}
                              >
                              <div className={styles.nonRetryableErrorGrid}>
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.non_retryable_errors_status_code'
                                  )}
                                  type="number"
                                  placeholder="400"
                                  value={rule.statusCode}
                                  onChange={(event) =>
                                    updateNonRetryableError(rule.clientId, {
                                      statusCode: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.non_retryable_errors_status_code_hint'
                                  )}
                                  error={statusCodeError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.non_retryable_errors_type'
                                  )}
                                  placeholder="image_generation_user_error"
                                  value={rule.type}
                                  onChange={(event) =>
                                    updateNonRetryableError(rule.clientId, {
                                      type: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.non_retryable_errors_code'
                                  )}
                                  placeholder="invalid_value"
                                  value={rule.code}
                                  onChange={(event) =>
                                    updateNonRetryableError(rule.clientId, {
                                      code: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                />
                              </div>
                              <Input
                                label={t(
                                  'config_management.visual.sections.network.non_retryable_errors_message_contains'
                                )}
                                placeholder={t(
                                  'config_management.visual.sections.network.non_retryable_errors_message_placeholder'
                                )}
                                value={rule.messageContains}
                                onChange={(event) =>
                                  updateNonRetryableError(rule.clientId, {
                                    messageContains: event.target.value,
                                  })
                                }
                                disabled={disabled}
                                hint={t(
                                  'config_management.visual.sections.network.non_retryable_errors_message_hint'
                                )}
                                error={matchError}
                              />
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'global-request'}>
                  <ResponseModelRewriteEditor value={values.responseModelRewrite} onChange={responseModelRewrite => onChange({ responseModelRewrite })}
                    disabled={disabled} focusTarget={focusTarget} dirty={hasDirtyConfigField(dirtyFields, ['responseModelRewrite'])} />
                  <SettingsDisclosure
                    id="config-error-response-rewrites"
                    title={t('config_management.visual.sections.network.error_response_rewrites')}
                    description={t(
                      'config_management.visual.sections.network.error_response_rewrites_desc'
                    )}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: values.errorResponseRewrites.length,
                    })}
                    focusTarget={focusTarget}
                    dirty={errorResponseRewritesDirty}
                    errorCount={errorResponseRewritesErrorCount}
                  >
                    <div className={styles.blockHeaderRow}>
                      <ConfigHelp title={t('config_management.visual.sections.network.error_response_rewrites')}
                        text={t('config_management.visual.sections.network.error_response_rewrites_hint')} />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={addErrorResponseRewrite}
                        disabled={disabled}
                      >
                        {t('config_management.visual.sections.network.error_response_rewrites_add')}
                      </Button>
                    </div>

                    <ConfigHelp title={t('config_management.visual.sections.network.error_response_rewrites')}
                      text={[
                        t('config_management.visual.sections.network.error_response_rewrites_streaming_notice'),
                        t('config_management.visual.sections.network.error_response_rewrites_trust_sse_notice'),
                      ].join('\n')} />

                    {values.errorResponseRewrites.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t(
                          'config_management.visual.sections.network.error_response_rewrites_empty'
                        )}
                      </div>
                    ) : (
                      <ConfigTable numbered label={t('config_management.visual.sections.network.error_response_rewrites')} columns={[
                        t('config_management.visual.common.rule_column'),
                        t('config_management.visual.common.match_column'),
                        t('config_management.visual.common.effect_column'),
                        t('config_management.visual.common.actions'),
                      ]}>
                        {values.errorResponseRewrites.map((rule, index) => {
                          const statusCodeError = getErrorResponseRewriteError(
                            rule.clientId,
                            'statusCode'
                          );
                          const authPrioritiesError = getErrorResponseRewriteError(
                            rule.clientId,
                            'authPriorities'
                          );
                          const messageContainsError = getErrorResponseRewriteError(
                            rule.clientId,
                            'messageContains'
                          );
                          const responseStatusCodeError = getErrorResponseRewriteError(
                            rule.clientId,
                            'responseStatusCode'
                          );
                          const responseBodyError = getErrorResponseRewriteError(
                            rule.clientId,
                            'responseBody'
                          );
                          const responseBodyId = `error-response-rewrite-body-${rule.clientId}`;
                          const responseBodyHintId = `${responseBodyId}-hint`;
                          const responseBodyErrorId = `${responseBodyId}-error`;
                          const sourcesInputId = `error-response-rewrite-sources-${rule.clientId}`;
                          const sourcesHintId = `${sourcesInputId}-hint`;
                          const authPrioritiesInputId = `error-response-rewrite-auth-priorities-${rule.clientId}`;
                          const authPrioritiesHintId = `${authPrioritiesInputId}-hint`;
                          const authPrioritiesErrorId = `${authPrioritiesInputId}-error`;
                          const ruleSources = rule.sources ?? [];
                          const ruleAuthPriorities = rule.authPriorities ?? [];
                          const hasLocalPriorityConflict =
                            ruleSources.some((source) => source.trim().toLowerCase() === 'local') &&
                            ruleAuthPriorities.some((priority) => priority.trim() !== '');

                          return (
                            <ConfigTableRow key={rule.clientId}
                              title={t('config_management.visual.sections.network.error_response_rewrites_rule', { index: index + 1 })}
                              initialExpanded={!baselineValues.errorResponseRewrites.some((saved) => saved.clientId === rule.clientId)}
                              invalid={Boolean(statusCodeError || authPrioritiesError || messageContainsError || responseStatusCodeError || responseBodyError)}
                              labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                              cells={[
                                <strong>#{index + 1}</strong>,
                                <ConfigSummary entries={[
                                  ['sources', ruleSources.join(', ')], ['priorities', ruleAuthPriorities.join(', ')],
                                  ['HTTP', rule.statusCode], ['message-contains', rule.messageContains],
                                ]} />,
                                <ConfigSummary entries={[
                                  ['HTTP', rule.responseStatusCode], ['JSON', rule.responseBodyEnabled ? rule.responseBody : undefined],
                                ]} />,
                              ]}
                              actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                className={styles.destructiveAction} onClick={() => removeErrorResponseRewrite(rule.clientId)}
                              >{t('config_management.visual.common.delete')}</Button>}
                            >

                              <div className={styles.errorResponseRewriteFilterGrid}>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_sources'
                                  )}
                                  htmlFor={sourcesInputId}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_sources_hint'
                                  )}
                                  hintId={sourcesHintId}
                                >
                                  <TagListEditor
                                    value={ruleSources}
                                    disabled={disabled}
                                    inputId={sourcesInputId}
                                    inputAriaLabel={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources'
                                    )}
                                    ariaDescribedBy={sourcesHintId}
                                    placeholder={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources_empty'
                                    )}
                                    suggestionOptions={errorSources}
                                    suggestionButtonLabel={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources_choose'
                                    )}
                                    suggestionTitle={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources_choose_title'
                                    )}
                                    suggestionDescription={t(
                                      'config_management.visual.sections.network.error_response_rewrites_sources_choose_desc'
                                    )}
                                    onChange={(sources) =>
                                      updateErrorResponseRewrite(rule.clientId, {
                                        sources: sources.map((source) =>
                                          source.trim().toLowerCase()
                                        ),
                                      })
                                    }
                                  />
                                </FieldShell>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_auth_priorities'
                                  )}
                                  htmlFor={authPrioritiesInputId}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_auth_priorities_hint'
                                  )}
                                  hintId={authPrioritiesHintId}
                                  error={authPrioritiesError}
                                  errorId={authPrioritiesErrorId}
                                >
                                  <TagListEditor
                                    value={ruleAuthPriorities}
                                    disabled={disabled}
                                    inputId={authPrioritiesInputId}
                                    inputAriaLabel={t(
                                      'config_management.visual.sections.network.error_response_rewrites_auth_priorities'
                                    )}
                                    ariaDescribedBy={`${authPrioritiesHintId}${
                                      authPrioritiesError ? ` ${authPrioritiesErrorId}` : ''
                                    }`}
                                    ariaInvalid={Boolean(authPrioritiesError)}
                                    placeholder={t(
                                      'config_management.visual.sections.network.error_response_rewrites_auth_priorities_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.network.error_response_rewrites_auth_priorities_empty'
                                    )}
                                    onChange={(authPriorities) =>
                                      updateErrorResponseRewrite(rule.clientId, {
                                        authPriorities,
                                      })
                                    }
                                  />
                                </FieldShell>
                              </div>

                              {hasLocalPriorityConflict ? (
                                <div className={styles.errorRewriteFilterWarning} role="note">
                                  {t(
                                    'config_management.visual.sections.network.error_response_rewrites_local_priority_warning'
                                  )}
                                </div>
                              ) : null}

                              <div className={styles.errorResponseRewriteGrid}>
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_status_code'
                                  )}
                                  type="number"
                                  min={0}
                                  max={599}
                                  placeholder="400"
                                  value={rule.statusCode}
                                  onChange={(event) =>
                                    updateErrorResponseRewrite(rule.clientId, {
                                      statusCode: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_status_code_hint'
                                  )}
                                  error={statusCodeError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_message_contains'
                                  )}
                                  placeholder={t(
                                    'config_management.visual.sections.network.error_response_rewrites_message_placeholder'
                                  )}
                                  value={rule.messageContains}
                                  onChange={(event) =>
                                    updateErrorResponseRewrite(rule.clientId, {
                                      messageContains: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_message_hint'
                                  )}
                                  error={messageContainsError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_response_status_code'
                                  )}
                                  type="number"
                                  min={0}
                                  max={599}
                                  placeholder="429"
                                  value={rule.responseStatusCode}
                                  onChange={(event) =>
                                    updateErrorResponseRewrite(rule.clientId, {
                                      responseStatusCode: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_response_status_code_hint'
                                  )}
                                  error={responseStatusCodeError}
                                />
                              </div>

                              <ToggleRow
                                title={t(
                                  'config_management.visual.sections.network.error_response_rewrites_response_body'
                                )}
                                description={t(
                                  'config_management.visual.sections.network.error_response_rewrites_response_body_toggle_hint'
                                )}
                                checked={rule.responseBodyEnabled}
                                onChange={(responseBodyEnabled) =>
                                  updateErrorResponseRewrite(rule.clientId, { responseBodyEnabled })
                                }
                                disabled={disabled}
                              />

                              {rule.responseBodyEnabled ? (
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.error_response_rewrites_response_body_json'
                                  )}
                                  htmlFor={responseBodyId}
                                  hint={t(
                                    'config_management.visual.sections.network.error_response_rewrites_response_body_hint'
                                  )}
                                  hintId={responseBodyHintId}
                                  error={responseBodyError}
                                  errorId={responseBodyErrorId}
                                >
                                  <div className={styles.fieldControl}>
                                    <textarea
                                      id={responseBodyId}
                                      className={`input ${styles.fieldTextarea} ${styles.errorResponseBodyEditor}`}
                                      value={rule.responseBody}
                                      onChange={(event) =>
                                        updateErrorResponseRewrite(rule.clientId, {
                                          responseBody: event.target.value,
                                        })
                                      }
                                      disabled={disabled}
                                      rows={5}
                                      spellCheck={false}
                                      aria-invalid={Boolean(responseBodyError)}
                                      aria-describedby={`${responseBodyHintId} ${responseBodyError ? responseBodyErrorId : ''}`.trim()}
                                    />
                                  </div>
                                </FieldShell>
                              ) : responseBodyError ? (
                                <div className="error-box">{responseBodyError}</div>
                              ) : null}
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'global-network'}>
                  <SettingsDisclosure
                    id="config-network-session"
                    title={t('config_management.settings_center.disclosures.session_access.title')}
                    description={t(
                      'config_management.settings_center.disclosures.session_access.description'
                    )}
                    focusTarget={focusTarget}
                    targetIds={[
                      'config-force-model-prefix',
                      'config-session-affinity',
                      'config-session-affinity-use-history',
                      'config-rebind-policy',
                      'config-session-affinity-capacity-spillover',
                      'config-session-affinity-across-priorities',
                      'config-session-affinity-subagents',
                      'config-session-affinity-lcp',
                      'config-ws-auth',
                    ]}
                    dirty={sessionSettingsDirty}
                  >
                    <SectionGrid>
                      <div id="config-force-model-prefix" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.force_model_prefix')}
                          description={t(
                            'config_management.visual.sections.network.force_model_prefix_desc'
                          )}
                          checked={values.forceModelPrefix}
                          disabled={disabled}
                          onChange={(forceModelPrefix) => onChange({ forceModelPrefix })}
                        />
                      </div>
                      <div id="config-session-affinity" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.session_affinity')}
                          checked={values.routingSessionAffinity}
                          disabled={disabled}
                          onChange={(routingSessionAffinity) =>
                            onChange({ routingSessionAffinity })
                          }
                        />
                        <ToggleRow
                          title={t(
                            'config_management.visual.sections.network.session_affinity_failover'
                          )}
                          description={t(
                            'config_management.visual.sections.network.session_affinity_failover_desc'
                          )}
                          checked={values.routingSessionAffinityFailover}
                          disabled={disabled}
                          onChange={(routingSessionAffinityFailover) =>
                            onChange({ routingSessionAffinityFailover })
                          }
                        />
                      </div>
                      {rebindSupported && (
                        <div id="config-rebind-policy" className={styles.pageGroup}>
                          <FieldShell
                            labelId="rebind-policy"
                            label={t('route_policy.policy')}
                            hint={t('route_policy.policy_hint')}
                          >
                            <Select
                              ariaLabelledBy="rebind-policy"
                              value={values.routingRebind}
                              options={(['any', 'quota', 'never'] as const).map((value) => ({
                                value,
                                label: t(`route_policy.${value}`),
                              }))}
                              disabled={
                                disabled ||
                                !values.routingSessionAffinity ||
                                !values.routingSessionAffinityFailover
                              }
                              onChange={(value) =>
                                onChange({ routingRebind: value as typeof values.routingRebind })
                              }
                            />
                          </FieldShell>
                          <FieldShell
                            htmlFor="never-models"
                            label={t('route_policy.models')}
                            hint={t('route_policy.models_hint')}
                          >
                            <textarea
                              className={`input ${styles.fieldTextarea}`}
                              rows={3}
                              id="never-models"
                              disabled={
                                disabled ||
                                !values.routingSessionAffinity ||
                                !values.routingSessionAffinityFailover
                              }
                              value={values.routingNeverModels}
                              onChange={(e) => onChange({ routingNeverModels: e.target.value })}
                            />
                          </FieldShell>
                        </div>
                      )}
                      {spilloverSupported && <div id="config-session-affinity-capacity-spillover" className={styles.pageGroup}><ToggleRow title={t('fill_order.spillover')} description={t('fill_order.spillover_hint')} checked={values.routingSessionAffinityCapacitySpillover} disabled={disabled} onChange={routingSessionAffinityCapacitySpillover => onChange({routingSessionAffinityCapacitySpillover})} /></div>}
                      <div id="config-session-affinity-across-priorities" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.session_affinity_across_priorities')}
                          description={t('config_management.visual.sections.network.session_affinity_across_priorities_desc')}
                          checked={values.routingSessionAffinityAcrossPriorities}
                          disabled={disabled}
                          onChange={(routingSessionAffinityAcrossPriorities) =>
                            onChange({ routingSessionAffinityAcrossPriorities })
                          }
                        />
                      </div>
                      <div id="config-session-affinity-use-history" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.session_affinity_use_history')}
                          description={t('config_management.visual.sections.network.session_affinity_use_history_desc')}
                          checked={values.routingSessionAffinityUseHistory}
                          disabled={disabled}
                          onChange={(routingSessionAffinityUseHistory) => onChange({ routingSessionAffinityUseHistory })}
                        />
                      </div>
                      <div id="config-session-affinity-subagents" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.session_affinity_subagents')}
                          description={t('config_management.visual.sections.network.session_affinity_subagents_desc')}
                          checked={values.routingSessionAffinitySubagents}
                          disabled={disabled}
                          onChange={(routingSessionAffinitySubagents) =>
                            onChange({ routingSessionAffinitySubagents })
                          }
                        />
                      </div>
                      <div
                        id="config-session-affinity-lcp"
                        className={`${styles.pageGroup} ${!values.routingSessionAffinityUseHistory ? styles.historyPolicyPaused : ''}`}
                      >
                        <ToggleRow
                          title={t('config_management.visual.sections.network.session_affinity_lcp')}
                          description={[
                            !values.routingSessionAffinityUseHistory && t('config_management.visual.sections.network.session_affinity_lcp_paused'),
                            t('config_management.visual.sections.network.session_affinity_lcp_desc'),
                          ].filter(Boolean).join(' ')}
                          checked={values.routingSessionAffinityLCP}
                          disabled={disabled || !values.routingSessionAffinityUseHistory}
                          onChange={(routingSessionAffinityLCP) => onChange({ routingSessionAffinityLCP })}
                        />
                      </div>
                      <Input
                        label={t('config_management.visual.sections.network.session_affinity_ttl')}
                        placeholder="1h"
                        value={values.routingSessionAffinityTTL}
                        onChange={(e) => onChange({ routingSessionAffinityTTL: e.target.value })}
                        disabled={disabled}
                      />
                      <div id="config-ws-auth" className={styles.pageGroup}>
                        <ToggleRow
                          title={t('config_management.visual.sections.network.ws_auth')}
                          description={t('config_management.visual.sections.network.ws_auth_desc')}
                          checked={values.wsAuth}
                          disabled={disabled}
                          onChange={(wsAuth) => onChange({ wsAuth })}
                        />
                      </div>
                    </SectionGrid>
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-request-policies"
                    title={t('config_management.settings_center.codex_groups.requests')}
                    description={t('config_management.settings_center.codex_groups.requests_desc')}
                    focusTarget={focusTarget} targetIds={['config-codex-service-tier', 'config-codex-service-tier-rules', 'config-codex-request-compression', 'config-codex-prompt-cache', 'config-codex-stream-bootstrap', 'config-codex-stream-timeout', 'config-codex-response-steering', 'config-codex-input-token-estimate', 'config-codex-quota-observation', 'config-codex-quota-auto-disable']}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexAllowClientServiceTier', 'codexServiceTierRules', 'codexUpstreamRequestCompression', 'codexPassthroughPromptCacheKey', 'codexStreamBootstrapBuffering', 'codexStreamBootstrapTimeout', 'codexResponseSteering', 'codexEstimateClaudeInputTokens', 'codexObserveQuota', 'codexQuotaAutoDisable'])}
                    errorCount={countErrors(['codexServiceTierRules', 'codexQuotaAutoDisable', 'codexStreamBootstrapTimeout'])}
                  >
                    <SectionGrid>
                      <div id="config-codex-service-tier">
                        <ToggleRow
                          title={t('config_management.visual.sections.network.codex_allow_client_service_tier')}
                          description={t('config_management.visual.sections.network.codex_allow_client_service_tier_desc')}
                          checked={values.codexAllowClientServiceTier}
                          disabled={disabled}
                          onChange={(codexAllowClientServiceTier) => onChange({ codexAllowClientServiceTier })}
                        />
                      </div>
                      <div id="config-codex-request-compression">
                        <ToggleRow
                          title={t('config_management.visual.sections.network.codex_upstream_request_compression')}
                          description={t(networkSupported ? 'network_settings.request_hint' : 'config_management.visual.sections.network.codex_upstream_request_compression_desc')}
                          checked={values.codexUpstreamRequestCompression === 'zstd'}
                          disabled={disabled}
                          onChange={(enabled) => onChange({ codexUpstreamRequestCompression: enabled ? 'zstd' : 'off' })}
                        />
                      </div>
                <div id="config-codex-prompt-cache">
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.network.codex_passthrough_prompt_cache_key'
                      )}
                      description={t(
                        'config_management.visual.sections.network.codex_passthrough_prompt_cache_key_desc'
                      )}
                      checked={values.codexPassthroughPromptCacheKey}
                      disabled={disabled}
                      onChange={(codexPassthroughPromptCacheKey) =>
                        onChange({ codexPassthroughPromptCacheKey })
                      }
                    />
                </div>

                <div id="config-codex-stream-bootstrap">
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_stream_bootstrap_buffering')}
                      description={t('config_management.visual.sections.network.codex_stream_bootstrap_buffering_desc')}
                      checked={values.codexStreamBootstrapBuffering}
                      disabled={disabled}
                      onChange={(codexStreamBootstrapBuffering) => onChange({ codexStreamBootstrapBuffering })}
                    />
                </div>

                      {streamTimeoutSupported && (
                        <Input
                          id="config-codex-stream-timeout"
                          label={t('config_management.visual.sections.network.codex_stream_bootstrap_timeout')}
                          hint={t('config_management.visual.sections.network.codex_stream_bootstrap_timeout_desc')}
                          placeholder="20s"
                          value={values.codexStreamBootstrapTimeout}
                          disabled={disabled || !values.codexStreamBootstrapBuffering}
                          error={getValidationMessage(t, validationErrors?.codexStreamBootstrapTimeout)}
                          onChange={(event) => onChange({ codexStreamBootstrapTimeout: event.target.value })}
                        />
                      )}

                      {steeringSupported && (
                        <div id="config-codex-response-steering">
                          <ToggleRow
                            title={t('config_management.visual.sections.network.codex_response_steering')}
                            description={t('config_management.visual.sections.network.codex_response_steering_desc')}
                            checked={values.codexResponseSteering}
                            disabled={disabled}
                            onChange={(codexResponseSteering) => onChange({ codexResponseSteering })}
                          />
                        </div>
                      )}

                <div id="config-codex-input-token-estimate">
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_estimate_claude_input_tokens')}
                      description={t('config_management.visual.sections.network.codex_estimate_claude_input_tokens_desc')}
                      checked={values.codexEstimateClaudeInputTokens}
                      disabled={disabled}
                      onChange={(codexEstimateClaudeInputTokens) => onChange({ codexEstimateClaudeInputTokens })}
                    />
                </div>

                <div id="config-codex-quota-observation">
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_observe_quota')}
                      description={t('config_management.visual.sections.network.codex_observe_quota_desc')}
                      checked={values.codexObserveQuota}
                      disabled={disabled}
                      onChange={(codexObserveQuota) => onChange({ codexObserveQuota })}
                    />
                </div>

                    </SectionGrid>
                    <CodexServiceTiersEditor
                      rules={values.codexServiceTierRules} enabled={values.codexAllowClientServiceTier}
                      onChange={(codexServiceTierRules) => onChange({ codexServiceTierRules })}
                      disabled={disabled} focusTarget={focusTarget}
                      dirty={hasDirtyConfigField(dirtyFields, ['codexServiceTierRules'])}
                    />
                    <CodexQuotaAutoDisableEditor
                      value={values.codexQuotaAutoDisable}
                      observing={values.codexObserveQuota}
                      onChange={codexQuotaAutoDisable => onChange({ codexQuotaAutoDisable })}
                      disabled={disabled} focusTarget={focusTarget}
                      dirty={hasDirtyConfigField(dirtyFields, ['codexQuotaAutoDisable'])}
                    />
                  </SettingsDisclosure>
                </PageGroup>

                {(showToolSearch || showApplyPatch || showSearchCache || showSessionInstructions) && (
                  <PageGroup active={activePageId === 'provider-codex'}>
                    <SettingsDisclosure
                      id="config-codex-client-tools"
                      title={t('codex_client_tools.title')}
                      description={t('codex_client_tools.description')}
                      focusTarget={focusTarget}
                      targetIds={['config-codex-tool-search', 'config-codex-apply-patch', 'config-codex-search-cache', 'config-codex-session-instructions']}
                      dirty={hasDirtyConfigField(dirtyFields, ['codexClientTools'])}
                      errorCount={countErrors(['codexClientTools.cacheTTL', 'codexClientTools.cacheLimit'])}
                    >
                      <SectionGrid>
                        {showToolSearch && (
                          <div id="config-codex-tool-search">
                            <ToggleRow title={t('codex_client_tools.search')}
                              description={t('codex_client_tools.search_hint')}
                              checked={clientTools.toolSearch} disabled={disabled}
                              onChange={(toolSearch) => changeClientTools({ toolSearch })} />
                          </div>
                        )}
                        {showApplyPatch && (
                          <div id="config-codex-apply-patch">
                            <ToggleRow title={t('codex_client_tools.patch')}
                              description={t('codex_client_tools.patch_hint')}
                              checked={clientTools.applyPatch} disabled={disabled}
                              onChange={(applyPatch) => changeClientTools({ applyPatch })} />
                          </div>
                        )}
                        {showSessionInstructions && (
                          <div id="config-codex-session-instructions">
                            <ToggleRow title={t('codex_client_tools.instructions')}
                              description={t('codex_client_tools.instructions_hint')}
                              checked={!clientTools.disableSessionInstructions} disabled={disabled}
                              onChange={(enabled) => changeClientTools({ disableSessionInstructions: !enabled })} />
                          </div>
                        )}
                        {showSearchCache && (
                          <div id="config-codex-search-cache">
                            <ToggleRow title={t('codex_client_tools.cache')}
                              description={t('codex_client_tools.cache_hint')}
                              checked={clientTools.cacheEnabled} disabled={disabled}
                              onChange={(cacheEnabled) => changeClientTools({ cacheEnabled })} />
                          </div>
                        )}
                      </SectionGrid>
                      {showSearchCache && (clientTools.cacheEnabled || validationErrors?.['codexClientTools.cacheTTL'] || validationErrors?.['codexClientTools.cacheLimit']) && (
                        <SectionGrid>
                          <Input label={t('codex_client_tools.ttl')} hint={t('codex_client_tools.ttl_hint')}
                            value={clientTools.cacheTTL} disabled={disabled} placeholder="24h"
                            error={getValidationMessage(t, validationErrors?.['codexClientTools.cacheTTL'])}
                            onChange={(event) => changeClientTools({ cacheTTL: event.target.value })} />
                          <Input label={t('codex_client_tools.limit')} hint={t('codex_client_tools.limit_hint')}
                            type="number" min={1} max={65536} value={clientTools.cacheLimit} disabled={disabled}
                            error={getValidationMessage(t, validationErrors?.['codexClientTools.cacheLimit'])}
                            onChange={(event) => changeClientTools({ cacheLimit: event.target.value })} />
                        </SectionGrid>
                      )}
                    </SettingsDisclosure>
                  </PageGroup>
                )}

                <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-collaboration"
                    title={t('config_management.settings_center.codex_groups.collaboration')}
                    description={t('config_management.settings_center.codex_groups.collaboration_desc')}
                    focusTarget={focusTarget} targetIds={['config-codex-orphan-delegation', 'config-codex-multi-agent']}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexOrphanDelegationCompatibility', 'codexOptimizeMultiAgentV2'])}
                  >
                    <SectionGrid>
                <div id="config-codex-orphan-delegation">
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_orphan_delegation_compatibility')}
                      description={t('config_management.visual.sections.network.codex_orphan_delegation_compatibility_desc')}
                      checked={values.codexOrphanDelegationCompatibility}
                      disabled={disabled}
                      onChange={(codexOrphanDelegationCompatibility) => onChange({ codexOrphanDelegationCompatibility })}
                    />
                </div>

                <div id="config-codex-multi-agent">
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_optimize_multi_agent_v2')}
                      description={t('config_management.visual.sections.network.codex_optimize_multi_agent_v2_desc')}
                      checked={values.codexOptimizeMultiAgentV2}
                      disabled={disabled}
                      onChange={(codexOptimizeMultiAgentV2) => onChange({ codexOptimizeMultiAgentV2 })}
                    />
                </div>

                    </SectionGrid>
                  </SettingsDisclosure>
                </PageGroup>

                <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-fingerprint" title={t('config_management.settings_center.subsections.codex_transport')} description={t('config_management.settings_center.subsections.codex_transport_desc')}
                    focusTarget={focusTarget} targetIds={['config-codex-base-url', 'config-codex-headers', 'config-codex-turn-state-policy', 'config-codex-fingerprint-default-mode', 'config-codex-fingerprint-session-identity-pool-size']}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexBaseUrl', 'codexIdentityConfuseRequireSessionAffinity', 'codexIdentityConfuseRestoreResponse', 'codexIdentityConfuse', 'codexSpoofSessionIdentity', 'codexTurnStatePolicy', 'codexFingerprintDefaultMode', 'codexFingerprintSessionIdentityPoolSize', 'codexFingerprintJA3', 'codexFingerprintForceHTTP1', 'codexFingerprintImagesForceHTTP1', 'codexEnforceSoftwareIdentity', 'codexHeaderDefaultsUserAgent', 'codexHeaderDefaultsBetaFeatures', 'codexHeaderDefaultsOriginator'])} errorCount={countErrors(['codexBaseUrl', 'codexFingerprintSessionIdentityPoolSize'])}
                  >
                  <SectionGrid>
                    <Input
                      id="config-codex-base-url"
                      label={t('codex_upstream.global_label')}
                      hint={t('codex_upstream.global_hint')}
                      placeholder="https://chatgpt.com/backend-api/codex"
                      value={values.codexBaseUrl}
                      disabled={disabled}
                      error={getValidationMessage(t, validationErrors?.codexBaseUrl)}
                      onChange={(event) => onChange({ codexBaseUrl: event.target.value })}
                    />
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_identity_confuse')}
                      description={t(
                        'config_management.visual.sections.network.codex_identity_confuse_desc'
                      )}
                      checked={values.codexIdentityConfuse}
                      disabled={disabled}
                      onChange={(codexIdentityConfuse) => onChange({ codexIdentityConfuse })}
                    />
                    {codexIdentitySupported && <>
                      <ToggleRow title={t('codex_identity.identity-confuse-require-session-affinity')} description={t('codex_identity.migration')} checked={values.codexIdentityConfuseRequireSessionAffinity} disabled={disabled} onChange={codexIdentityConfuseRequireSessionAffinity=>onChange({codexIdentityConfuseRequireSessionAffinity})}/>
                      <ToggleRow title={t('codex_identity.identity-confuse-restore-response')} description={t('codex_identity.restore_hint')} checked={values.codexIdentityConfuseRestoreResponse} disabled={disabled} onChange={codexIdentityConfuseRestoreResponse=>onChange({codexIdentityConfuseRestoreResponse})}/>
                    </>}
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.network.codex_spoof_session_identity'
                      )}
                      description={t(
                        'config_management.visual.sections.network.codex_spoof_session_identity_desc'
                      )}
                      checked={values.codexSpoofSessionIdentity}
                      disabled={disabled}
                      onChange={(codexSpoofSessionIdentity) =>
                        onChange({ codexSpoofSessionIdentity })
                      }
                    />
                    <FieldShell
                      label={t('config_management.visual.sections.network.codex_turn_state_policy')}
                      htmlFor="config-codex-turn-state-policy"
                      hint={codexTurnStatePolicyHint}
                    >
                      <Select
                        id="config-codex-turn-state-policy"
                        value={values.codexTurnStatePolicy}
                        options={codexTurnStatePolicyOptions}
                        disabled={disabled}
                        onChange={(codexTurnStatePolicy) =>
                          onChange({
                            codexTurnStatePolicy: codexTurnStatePolicy as CodexTurnStatePolicy,
                          })
                        }
                      />
                    </FieldShell>
                    <FieldShell
                      label={t(
                        'config_management.visual.sections.network.codex_fingerprint_default_mode'
                      )}
                      htmlFor="config-codex-fingerprint-default-mode"
                      hint={t(
                        'config_management.visual.sections.network.codex_fingerprint_default_mode_desc'
                      )}
                    >
                      <Select
                        id="config-codex-fingerprint-default-mode"
                        value={values.codexFingerprintDefaultMode}
                        options={codexFingerprintDefaultModeOptions}
                        disabled={disabled}
                        onChange={(codexFingerprintDefaultMode) =>
                          onChange({
                            codexFingerprintDefaultMode:
                              codexFingerprintDefaultMode as CodexFingerprintDefaultMode,
                          })
                        }
                      />
                    </FieldShell>
                    <Input
                      id="config-codex-fingerprint-session-identity-pool-size"
                      type="number"
                      min={MIN_CODEX_SESSION_IDENTITY_POOL_SIZE}
                      max={MAX_CODEX_SESSION_IDENTITY_POOL_SIZE}
                      step={1}
                      label={t(
                        'config_management.visual.sections.network.codex_fingerprint_session_identity_pool_size'
                      )}
                      hint={t(
                        'config_management.visual.sections.network.codex_fingerprint_session_identity_pool_size_desc'
                      )}
                      error={codexFingerprintSessionIdentityPoolSizeError}
                      value={values.codexFingerprintSessionIdentityPoolSize}
                      disabled={disabled}
                      onChange={(event) =>
                        onChange({
                          codexFingerprintSessionIdentityPoolSize: event.target.value,
                        })
                      }
                    />
                    <ToggleRow
                      title={t('config_management.visual.sections.network.codex_fingerprint_ja3')}
                      description={t(
                        'config_management.visual.sections.network.codex_fingerprint_ja3_desc'
                      )}
                      checked={values.codexFingerprintJA3}
                      disabled={disabled}
                      onChange={(codexFingerprintJA3) =>
                        onChange({
                          codexFingerprintJA3,
                          ...(codexFingerprintJA3
                            ? {
                                codexFingerprintForceHTTP1: false,
                                codexFingerprintImagesForceHTTP1: false,
                              }
                            : {}),
                        })
                      }
                    />
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.network.codex_fingerprint_force_http1'
                      )}
                      description={t(
                        'config_management.visual.sections.network.codex_fingerprint_force_http1_desc'
                      )}
                      checked={values.codexFingerprintForceHTTP1}
                      disabled={disabled || values.codexFingerprintJA3}
                      onChange={(codexFingerprintForceHTTP1) =>
                        onChange({
                          codexFingerprintForceHTTP1,
                          ...(codexFingerprintForceHTTP1 ? { codexFingerprintJA3: false } : {}),
                        })
                      }
                    />
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.network.codex_fingerprint_images_force_http1'
                      )}
                      description={t(
                        'config_management.visual.sections.network.codex_fingerprint_images_force_http1_desc'
                      )}
                      checked={values.codexFingerprintImagesForceHTTP1}
                      disabled={disabled || values.codexFingerprintJA3}
                      onChange={(codexFingerprintImagesForceHTTP1) =>
                        onChange({
                          codexFingerprintImagesForceHTTP1,
                          ...(codexFingerprintImagesForceHTTP1
                            ? { codexFingerprintJA3: false }
                            : {}),
                        })
                      }
                    />
                  </SectionGrid>

                  <div id="config-codex-headers">
                    <SectionGrid>
                      <ToggleRow
                        title={t(
                          'config_management.visual.sections.network.codex_enforce_software_identity'
                        )}
                        description={t(
                          'config_management.visual.sections.network.codex_enforce_software_identity_desc'
                        )}
                        checked={values.codexEnforceSoftwareIdentity}
                        disabled={disabled}
                        onChange={(codexEnforceSoftwareIdentity) =>
                          onChange({ codexEnforceSoftwareIdentity })
                        }
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.codex_header_defaults_user_agent'
                        )}
                        value={values.codexHeaderDefaultsUserAgent}
                        onChange={(e) => onChange({ codexHeaderDefaultsUserAgent: e.target.value })}
                        hint={t(
                          'config_management.visual.sections.network.codex_header_defaults_user_agent_hint'
                        )}
                        disabled={disabled}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.codex_header_defaults_beta_features'
                        )}
                        value={values.codexHeaderDefaultsBetaFeatures}
                        onChange={(e) =>
                          onChange({ codexHeaderDefaultsBetaFeatures: e.target.value })
                        }
                        disabled={disabled}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.codex_header_defaults_originator'
                        )}
                        value={values.codexHeaderDefaultsOriginator}
                        onChange={(e) =>
                          onChange({ codexHeaderDefaultsOriginator: e.target.value })
                        }
                        disabled={disabled}
                      />
                    </SectionGrid>
                  </div>

                  </SettingsDisclosure>
                </PageGroup>
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="codex-live"
              hideHeading
              hidden={activePageId !== 'provider-codex'}
              icon={<IconCode size={16} />}
              title={t('config_management.visual.sections.codex_live.title')}
              description={t('config_management.visual.sections.codex_live.description')}
            >
              <PageGroup active={activePageId === 'provider-codex'}>
                  <SettingsDisclosure id="config-codex-live" title={t('config_management.visual.sections.codex_live.title')} description={t('config_management.visual.sections.codex_live.description')}
                    focusTarget={focusTarget} targetIds={[]}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexLiveEnabled'])} errorCount={0}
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
                  <SettingsDisclosure id="config-codex-live-media" title={t('config_management.visual.sections.codex_media.title')} description={t('config_management.visual.sections.codex_media.description')}
                    focusTarget={focusTarget} targetIds={[]}
                    dirty={hasDirtyConfigField(dirtyFields, ['codexLiveMediaRelay'])} errorCount={Object.entries(validationErrors ?? {}).filter(([key, error]) => error && key.startsWith('codexLiveMediaRelay.')).length}
                  >
                  <CodexLiveMediaEditor value={values.codexLiveMediaRelay} disabled={disabled}
                    onChange={(codexLiveMediaRelay) => onChange({ codexLiveMediaRelay })} />

                  </SettingsDisclosure>
                </PageGroup>
            </ConfigSection>

            <ConfigSection
              id="images"
              hideHeading
              hidden={activePageId !== 'provider-codex'}
              icon={<IconDiamond size={16} />}
              title={t('config_management.visual.sections.images.title')}
              description={t('config_management.visual.sections.images.description')}
            >
              <SettingsDisclosure id="config-codex-image-endpoints" title={t('config_management.visual.sections.images.title')}
                description={t('config_management.visual.sections.images.description')} focusTarget={focusTarget}
                targetIds={['config-images-codex-request-timeout-seconds', 'images-native-generations', 'images-native-generations-models', 'images-native-generations-param-rules', 'images-native-generations-status-code', 'images-native-edits', 'images-native-edits-models', 'images-native-edits-param-rules', 'images-native-edits-status-code', 'config-images-stream-flush', 'config-images-legacy', 'config-images-tool-models']}
                dirty={hasDirtyConfigField(dirtyFields, ['images'])}
                errorCount={Object.entries(validationErrors ?? {}).filter(([key, error]) => error && key.startsWith('images.')).length}
              >
                <Input
                  id="config-images-codex-request-timeout-seconds"
                  type="number"
                  min={0}
                  max={86400}
                  step={1}
                  placeholder="0"
                  label={t(
                    'config_management.visual.sections.images.codex_request_timeout_seconds'
                  )}
                  hint={t(
                    'config_management.visual.sections.images.codex_request_timeout_seconds_hint'
                  )}
                  error={getValidationMessage(
                    t,
                    validationErrors?.['images.codexRequestTimeoutSeconds']
                  )}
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
                      description={t(
                        'config_management.visual.sections.images.native_edits_description'
                      )}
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
                    description={t(
                      'config_management.visual.sections.images.stream_flush_settings_desc'
                    )}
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
                  title={t(
                    'config_management.visual.sections.images.legacy_responses_tool_settings'
                  )}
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

            <ConfigSection
              id="quota"
              hidden={!['global-request', 'provider-antigravity'].includes(activePageId)}
              icon={<IconTimer size={16} />}
              title={t(
                activePageId === 'provider-antigravity'
                  ? 'config_management.settings_center.subsections.antigravity_credits'
                  : 'config_management.visual.sections.quota.title'
              )}
              description={t(
                activePageId === 'provider-antigravity'
                  ? 'config_management.settings_center.subsections.antigravity_credits_desc'
                  : 'config_management.visual.sections.quota.description'
              )}
            >
              <SectionStack>
                <PageGroup
                  id="config-antigravity-credits"
                  active={activePageId === 'provider-antigravity'}
                >
                  <SectionGrid>
                    <ToggleRow
                      title={t('config_management.visual.sections.quota.antigravity_credits')}
                      description={t(
                        'config_management.visual.sections.quota.antigravity_credits_desc'
                      )}
                      checked={values.quotaAntigravityCredits}
                      disabled={disabled}
                      onChange={(quotaAntigravityCredits) => onChange({ quotaAntigravityCredits })}
                    />
                  </SectionGrid>
                </PageGroup>
                <PageGroup active={activePageId === 'global-request'}>
                  <SettingsDisclosure
                    id="config-fixed-error-cooldowns"
                    title={t('config_management.visual.sections.quota.fixed_error_cooldowns')}
                    description={t(
                      'config_management.visual.sections.quota.fixed_error_cooldowns_desc'
                    )}
                    summary={t('config_management.settings_center.rules_summary', {
                      count: values.fixedErrorCooldowns.length,
                    })}
                    focusTarget={focusTarget}
                    dirty={fixedErrorCooldownsDirty}
                    errorCount={fixedErrorCooldownsErrorCount}
                  >
                    <div className={styles.blockHeaderRow}>
                      <div className={styles.fieldHint}>
                        {t('config_management.visual.sections.quota.fixed_error_cooldowns_hint')}
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={addFixedErrorCooldown}
                        disabled={disabled}
                      >
                        {t('config_management.visual.sections.quota.fixed_error_cooldowns_add')}
                      </Button>
                    </div>
                    {values.fixedErrorCooldowns.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t('config_management.visual.sections.quota.fixed_error_cooldowns_empty')}
                      </div>
                    ) : (
                      <ConfigTable numbered label={t('config_management.visual.sections.quota.fixed_error_cooldowns')} columns={[
                        t('config_management.visual.common.rule_column'),
                        t('config_management.visual.common.match_column'),
                        t('config_management.visual.common.effect_column'),
                        t('config_management.visual.common.actions'),
                      ]}>
                        {values.fixedErrorCooldowns.map((rule, index) => {
                          const statusCodeError = getFixedErrorCooldownError(
                            rule.clientId,
                            'statusCode'
                          );
                          const cooldownSecondsError = getFixedErrorCooldownError(
                            rule.clientId,
                            'cooldownSeconds'
                          );
                          const messageContainsError = getFixedErrorCooldownError(
                            rule.clientId,
                            'messageContains'
                          );

                          return (
                            <ConfigTableRow key={rule.clientId}
                              title={t('config_management.visual.sections.quota.fixed_error_cooldowns_rule', { index: index + 1 })}
                              initialExpanded={!baselineValues.fixedErrorCooldowns.some((saved) => saved.clientId === rule.clientId)}
                              invalid={Boolean(statusCodeError || cooldownSecondsError || messageContainsError)}
                              labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.common.match_column'), t('config_management.visual.common.effect_column')]}
                              cells={[
                                <strong>#{index + 1}</strong>,
                                <ConfigSummary entries={[['HTTP', rule.statusCode], ['message-contains', rule.messageContains]]} />,
                                <ConfigSummary entries={[
                                  ['cooldown-seconds', rule.cooldownSeconds],
                                  ['scope', fixedErrorCooldownScopeOptions.find((option) => option.value === rule.scope)?.label],
                                ]} />,
                              ]}
                              actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                                className={styles.destructiveAction} onClick={() => removeFixedErrorCooldown(rule.clientId)}
                              >{t('config_management.visual.common.delete')}</Button>}
                            >
                              <div className={styles.fixedCooldownGrid}>
                                <Input
                                  label={t(
                                    'config_management.visual.sections.quota.fixed_error_cooldowns_status_code'
                                  )}
                                  type="number"
                                  placeholder="401"
                                  value={rule.statusCode}
                                  onChange={(event) =>
                                    updateFixedErrorCooldown(rule.clientId, {
                                      statusCode: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  error={statusCodeError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.quota.fixed_error_cooldowns_cooldown_seconds'
                                  )}
                                  type="number"
                                  placeholder="2592000"
                                  value={rule.cooldownSeconds}
                                  onChange={(event) =>
                                    updateFixedErrorCooldown(rule.clientId, {
                                      cooldownSeconds: event.target.value,
                                    })
                                  }
                                  disabled={disabled}
                                  error={cooldownSecondsError}
                                />
                                <div className="form-group">
                                  <label>
                                    {t(
                                      'config_management.visual.sections.quota.fixed_error_cooldowns_scope'
                                    )}
                                  </label>
                                  <Select
                                    value={rule.scope}
                                    options={fixedErrorCooldownScopeOptions}
                                    disabled={disabled}
                                    ariaLabel={t(
                                      'config_management.visual.sections.quota.fixed_error_cooldowns_scope'
                                    )}
                                    onChange={(scope) =>
                                      updateFixedErrorCooldown(rule.clientId, {
                                        scope: scope as FixedErrorCooldownScope,
                                      })
                                    }
                                  />
                                </div>
                              </div>
                              <Input
                                label={t(
                                  'config_management.visual.sections.quota.fixed_error_cooldowns_message_contains'
                                )}
                                placeholder={t(
                                  'config_management.visual.sections.quota.fixed_error_cooldowns_message_placeholder'
                                )}
                                value={rule.messageContains}
                                onChange={(event) =>
                                  updateFixedErrorCooldown(rule.clientId, {
                                    messageContains: event.target.value,
                                  })
                                }
                                disabled={disabled}
                                hint={t(
                                  'config_management.visual.sections.quota.fixed_error_cooldowns_message_hint'
                                )}
                                error={messageContainsError}
                              />
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </SettingsDisclosure>
                    {cooldownSupported && (
                      <SettingsDisclosure
                        id="config-cooldown-policy"
                        title={t('route_policy.cooling')}
                        description={t('route_policy.cooling_hint')}
                        focusTarget={focusTarget}
                        dirty={hasDirtyConfigField(dirtyFields, [
                          'cooldownScopes',
                          'cooldownSeconds',
                          'cooldownPersist',
                        ])}
                        errorCount={validationErrors?.cooldownSeconds ? 1 : 0}
                      >
                        <SectionGrid>
                          <ToggleRow
                            title={t('route_policy.persist')}
                            description={t('route_policy.persist_hint')}
                            checked={values.cooldownPersist}
                            disabled={disabled}
                            onChange={(cooldownPersist) => onChange({ cooldownPersist })}
                          />
                          <FieldShell
                            htmlFor="cooldown-seconds"
                            label={t('route_policy.seconds')}
                            hint={t('route_policy.seconds_hint')}
                            error={validationErrors?.cooldownSeconds ? t('route_policy.range') : undefined}
                          >
                            <input
                              className="input"
                              type="number"
                              id="cooldown-seconds"
                              min={-1}
                              max={9223372036}
                              step={1}
                              value={values.cooldownSeconds}
                              disabled={disabled}
                              aria-invalid={Boolean(validationErrors?.cooldownSeconds)}
                              onChange={(e) => onChange({ cooldownSeconds: e.target.value })}
                            />
                          </FieldShell>
                          {Array.from(
                            new Set(['codex', 'claude', 'devin', ...Object.keys(values.cooldownScopes)])
                          ).map((provider) => (
                            <FieldShell
                              key={provider}
                              labelId={`cooling-${provider}`}
                              label={t('route_policy.scope', { provider })}
                            >
                              <Select
                                ariaLabelledBy={`cooling-${provider}`}
                                disabled={disabled}
                                value={
                                  values.cooldownScopes[provider] === undefined
                                    ? ''
                                    : String(values.cooldownScopes[provider])
                                }
                                options={[
                                  { value: '', label: t('route_policy.inherit') },
                                  { value: 'true', label: t('route_policy.model') },
                                  { value: 'false', label: t('route_policy.credential') },
                                ]}
                                onChange={(value) => {
                                  const cooldownScopes = { ...values.cooldownScopes };
                                  if (!value) delete cooldownScopes[provider];
                                  else cooldownScopes[provider] = value === 'true';
                                  onChange({ cooldownScopes });
                                }}
                              />
                            </FieldShell>
                          ))}
                        </SectionGrid>
                      </SettingsDisclosure>
                    )}
                    <SettingsDisclosure
                    id="config-no-cooldown-status-codes"
                    title={t(
                      'config_management.settings_center.disclosures.cooldown_exceptions.title'
                    )}
                    description={t(
                      'config_management.settings_center.disclosures.cooldown_exceptions.description'
                    )}
                    focusTarget={focusTarget}
                    dirty={noCooldownStatusCodesDirty}
                    errorCount={noCooldownStatusCodesError ? 1 : 0}
                  >
                    <FieldShell
                      label={t('config_management.visual.sections.quota.no_cooldown_status_codes')}
                      htmlFor={noCooldownStatusCodesInputId}
                      hint={t(
                        'config_management.visual.sections.quota.no_cooldown_status_codes_desc'
                      )}
                      hintId={noCooldownStatusCodesHintId}
                      error={noCooldownStatusCodesError}
                      errorId={noCooldownStatusCodesErrorId}
                    >
                      <div className={styles.fieldControl}>
                        <textarea
                          id={noCooldownStatusCodesInputId}
                          className={`input ${styles.fieldTextarea}`}
                          placeholder="404, 409"
                          value={values.noCooldownStatusCodes}
                          onChange={(e) => onChange({ noCooldownStatusCodes: e.target.value })}
                          disabled={disabled}
                          rows={3}
                          aria-invalid={Boolean(noCooldownStatusCodesError)}
                          aria-describedby={`${noCooldownStatusCodesHintId} ${noCooldownStatusCodesError ? noCooldownStatusCodesErrorId : ''}`.trim()}
                        />
                      </div>
                    </FieldShell>
                  </SettingsDisclosure>
                </PageGroup>
              </SectionStack>
            </ConfigSection>

            <ConfigSection
              id="config-auth-maintenance"
              hidden={activePageId !== 'global-observability'}
              icon={<IconShield size={16} />}
              title={t('config_management.visual.sections.maintenance.title')}
              description={t('config_management.visual.sections.maintenance.description')}
            >
              <SectionStack>
                <SectionGrid>
                  <ToggleRow
                    title={t('config_management.visual.sections.maintenance.enable')}
                    description={t('config_management.visual.sections.maintenance.enable_desc')}
                    checked={values.authMaintenance.enable}
                    disabled={disabled}
                    onChange={(enable) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          enable,
                        },
                      })
                    }
                  />
                  <ToggleRow
                    title={t('config_management.visual.sections.maintenance.delete_quota_exceeded')}
                    description={t(
                      'config_management.visual.sections.maintenance.delete_quota_exceeded_desc'
                    )}
                    checked={values.authMaintenance.deleteQuotaExceeded}
                    disabled={disabled}
                    onChange={(deleteQuotaExceeded) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          deleteQuotaExceeded,
                        },
                      })
                    }
                  />
                  <ToggleRow
                    title={t(
                      'config_management.visual.sections.maintenance.disable_quota_exceeded'
                    )}
                    description={t(
                      'config_management.visual.sections.maintenance.disable_quota_exceeded_desc'
                    )}
                    checked={values.authMaintenance.disableQuotaExceeded}
                    disabled={disabled}
                    onChange={(disableQuotaExceeded) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          disableQuotaExceeded,
                        },
                      })
                    }
                  />
                </SectionGrid>

                <SectionGrid>
                  <Input
                    label={t('config_management.visual.sections.maintenance.scan_interval_seconds')}
                    type="number"
                    placeholder="30"
                    value={values.authMaintenance.scanIntervalSeconds}
                    onChange={(e) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          scanIntervalSeconds: e.target.value,
                        },
                      })
                    }
                    disabled={disabled}
                    error={authMaintenanceScanIntervalError}
                  />
                  <Input
                    label={t(
                      'config_management.visual.sections.maintenance.delete_interval_seconds'
                    )}
                    type="number"
                    placeholder="5"
                    value={values.authMaintenance.deleteIntervalSeconds}
                    onChange={(e) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          deleteIntervalSeconds: e.target.value,
                        },
                      })
                    }
                    disabled={disabled}
                    error={authMaintenanceDeleteIntervalError}
                    hint={t(
                      'config_management.visual.sections.maintenance.delete_interval_seconds_desc'
                    )}
                  />
                  <Input
                    label={t(
                      'config_management.visual.sections.maintenance.quota_strike_threshold'
                    )}
                    type="number"
                    placeholder="6"
                    value={values.authMaintenance.quotaStrikeThreshold}
                    onChange={(e) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          quotaStrikeThreshold: e.target.value,
                        },
                      })
                    }
                    disabled={disabled}
                    error={authMaintenanceQuotaStrikeThresholdError}
                  />
                  <Input
                    label={t(
                      'config_management.visual.sections.maintenance.disable_quota_strike_threshold'
                    )}
                    type="number"
                    placeholder="6"
                    value={values.authMaintenance.disableQuotaStrikeThreshold}
                    onChange={(e) =>
                      onChange({
                        authMaintenance: {
                          ...values.authMaintenance,
                          disableQuotaStrikeThreshold: e.target.value,
                        },
                      })
                    }
                    disabled={disabled}
                    error={authMaintenanceDisableQuotaStrikeThresholdError}
                  />
                </SectionGrid>

                <FieldShell
                  label={t('config_management.visual.sections.maintenance.delete_status_codes')}
                  htmlFor={maintenanceDeleteStatusCodesInputId}
                  hint={t('config_management.visual.sections.maintenance.delete_status_codes_desc')}
                  hintId={maintenanceDeleteStatusCodesHintId}
                  error={authMaintenanceDeleteStatusCodesError}
                  errorId={maintenanceDeleteStatusCodesErrorId}
                >
                  <div className={styles.fieldControl}>
                    <textarea
                      id={maintenanceDeleteStatusCodesInputId}
                      className={`input ${styles.fieldTextarea}`}
                      placeholder="401, 403"
                      value={values.authMaintenance.deleteStatusCodes}
                      onChange={(e) =>
                        onChange({
                          authMaintenance: {
                            ...values.authMaintenance,
                            deleteStatusCodes: e.target.value,
                          },
                        })
                      }
                      disabled={disabled}
                      rows={3}
                      aria-invalid={Boolean(authMaintenanceDeleteStatusCodesError)}
                      aria-describedby={`${maintenanceDeleteStatusCodesHintId} ${authMaintenanceDeleteStatusCodesError ? maintenanceDeleteStatusCodesErrorId : ''}`.trim()}
                    />
                  </div>
                </FieldShell>
              </SectionStack>
            </ConfigSection>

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
                    label={t(
                      'config_management.visual.sections.streaming.stream_flush_interval_ms'
                    )}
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
                    hint={t(
                      'config_management.visual.sections.streaming.stream_flush_interval_hint'
                    )}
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
                    hint={t(
                      'config_management.visual.sections.streaming.stream_flush_min_bytes_hint'
                    )}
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
                    description={t(
                      'config_management.visual.sections.streaming.trust_upstream_sse_desc'
                    )}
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

            <ConfigSection
              id="config-payload-rules"
              hidden={activePageId !== 'advanced-payload'}
              icon={<IconCode size={16} />}
              title={t('config_management.visual.sections.payload.title')}
              description={t('config_management.visual.sections.payload.description')}
            >
              <SectionStack>
                <SectionSubsection
                  title={t('config_management.visual.sections.payload.default_rules')}
                  description={t('config_management.visual.sections.payload.default_rules_desc')}
                >
                  <PayloadRulesEditor
                    value={values.payloadDefaultRules}
                    disabled={disabled}
                    onChange={handlePayloadDefaultRulesChange}
                  />
                </SectionSubsection>

                <SectionSubsection
                  title={t('config_management.visual.sections.payload.default_raw_rules')}
                  description={t(
                    'config_management.visual.sections.payload.default_raw_rules_desc'
                  )}
                >
                  <PayloadRulesEditor
                    value={values.payloadDefaultRawRules}
                    disabled={disabled}
                    rawJsonValues
                    onChange={handlePayloadDefaultRawRulesChange}
                  />
                </SectionSubsection>

                <SectionSubsection
                  title={t('config_management.visual.sections.payload.override_rules')}
                  description={t('config_management.visual.sections.payload.override_rules_desc')}
                >
                  <PayloadRulesEditor
                    value={values.payloadOverrideRules}
                    disabled={disabled}
                    protocolFirst
                    onChange={handlePayloadOverrideRulesChange}
                  />
                </SectionSubsection>

                <SectionSubsection
                  title={t('config_management.visual.sections.payload.override_raw_rules')}
                  description={t(
                    'config_management.visual.sections.payload.override_raw_rules_desc'
                  )}
                >
                  <PayloadRulesEditor
                    value={values.payloadOverrideRawRules}
                    disabled={disabled}
                    protocolFirst
                    rawJsonValues
                    onChange={handlePayloadOverrideRawRulesChange}
                  />
                </SectionSubsection>

                {showReplacements && (
                  <div id="config-payload-replace">
                    <SectionSubsection title={t('payload_replace.title')} description={t('payload_replace.description')}>
                      <PayloadReplaceEditor value={values.payloadReplaceRules} disabled={disabled}
                        onChange={(payloadReplaceRules) => onChange({ payloadReplaceRules })} />
                    </SectionSubsection>
                  </div>
                )}

                <SectionSubsection
                  title={t('config_management.visual.sections.payload.filter_rules')}
                  description={t('config_management.visual.sections.payload.filter_rules_desc')}
                >
                  <PayloadFilterRulesEditor
                    value={values.payloadFilterRules}
                    disabled={disabled}
                    onChange={handlePayloadFilterRulesChange}
                  />
                </SectionSubsection>
              </SectionStack>
            </ConfigSection>
          </div>
        </main>
      </div>
    </div>
    </ConfigFocusContext.Provider>
  );
}
