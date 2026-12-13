import { useMemo } from 'react';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import {
  CODEX_FINGERPRINT_MODES,
  MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
  MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
  type CodexFingerprintDefaultMode,
  type CodexTurnStatePolicy,
} from '@/types/config';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import {
  ToggleRow,
  SectionGrid,
  PageGroup,
  FieldShell,
  SettingInput,
} from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CodexRuntimeSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  codexIdentitySupported,
  countErrors,
}: SettingsSectionProps) {
  const { t } = useTranslation();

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

  const codexFingerprintSessionIdentityPoolSizeError = getValidationMessage(
    t,
    validationErrors?.codexFingerprintSessionIdentityPoolSize
  );
  return (
    <>
      <PageGroup active={activePageId === 'provider-codex'}>
        <SettingsDisclosure
          id="config-codex-fingerprint"
          title={t('config_management.settings_center.subsections.codex_transport')}
          description={t('config_management.settings_center.subsections.codex_transport_desc')}
          focusTarget={focusTarget}
          targetIds={[
            'config-codex-base-url',
            'config-codex-headers',
            'config-codex-turn-state-policy',
            'config-codex-fingerprint-default-mode',
            'config-codex-fingerprint-session-identity-pool-size',
          ]}
          dirty={hasDirtyConfigField(dirtyFields, [
            'codexBaseUrl',
            'codexIdentityConfuseRequireSessionAffinity',
            'codexIdentityConfuseRestoreResponse',
            'codexIdentityConfuse',
            'codexSpoofSessionIdentity',
            'codexTurnStatePolicy',
            'codexFingerprintDefaultMode',
            'codexFingerprintSessionIdentityPoolSize',
            'codexFingerprintJA3',
            'codexFingerprintForceHTTP1',
            'codexFingerprintImagesForceHTTP1',
            'codexEnforceSoftwareIdentity',
            'codexHeaderDefaultsUserAgent',
            'codexHeaderDefaultsBetaFeatures',
            'codexHeaderDefaultsOriginator',
          ])}
          errorCount={countErrors(['codexBaseUrl', 'codexFingerprintSessionIdentityPoolSize'])}
        >
          <SettingInput
            id="config-codex-base-url"
            label={t('codex_upstream.global_label')}
            hint={t('codex_upstream.global_hint')}
            placeholder="https://chatgpt.com/backend-api/codex"
            value={values.codexBaseUrl}
            disabled={disabled}
            error={getValidationMessage(t, validationErrors?.codexBaseUrl)}
            onChange={(event) => onChange({ codexBaseUrl: event.target.value })}
          />
          <SectionGrid>
            <ToggleRow
              title={t('config_management.visual.sections.network.codex_identity_confuse')}
              description={t(
                'config_management.visual.sections.network.codex_identity_confuse_desc'
              )}
              checked={values.codexIdentityConfuse}
              disabled={disabled}
              onChange={(codexIdentityConfuse) => onChange({ codexIdentityConfuse })}
            />
            {codexIdentitySupported && (
              <>
                <ToggleRow
                  title={t('codex_identity.identity-confuse-require-session-affinity')}
                  description={t('codex_identity.migration')}
                  checked={values.codexIdentityConfuseRequireSessionAffinity}
                  disabled={disabled}
                  onChange={(codexIdentityConfuseRequireSessionAffinity) =>
                    onChange({ codexIdentityConfuseRequireSessionAffinity })
                  }
                />
                <ToggleRow
                  title={t('codex_identity.identity-confuse-restore-response')}
                  description={t('codex_identity.restore_hint')}
                  checked={values.codexIdentityConfuseRestoreResponse}
                  disabled={disabled}
                  onChange={(codexIdentityConfuseRestoreResponse) =>
                    onChange({ codexIdentityConfuseRestoreResponse })
                  }
                />
              </>
            )}
            <ToggleRow
              title={t('config_management.visual.sections.network.codex_spoof_session_identity')}
              description={t(
                'config_management.visual.sections.network.codex_spoof_session_identity_desc'
              )}
              checked={values.codexSpoofSessionIdentity}
              disabled={disabled}
              onChange={(codexSpoofSessionIdentity) => onChange({ codexSpoofSessionIdentity })}
            />
          </SectionGrid>
          <SectionGrid>
            <FieldShell
              label={t('config_management.visual.sections.network.codex_turn_state_policy')}
              htmlFor="config-codex-turn-state-policy"
              compactHint
              hintId="config-codex-turn-state-policy-hint"
              hint={codexTurnStatePolicyHint}
            >
              <Select
                id="config-codex-turn-state-policy"
                ariaDescribedBy="config-codex-turn-state-policy-hint"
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
              label={t('config_management.visual.sections.network.codex_fingerprint_default_mode')}
              htmlFor="config-codex-fingerprint-default-mode"
              compactHint
              hintId="config-codex-fingerprint-default-mode-hint"
              hint={t(
                'config_management.visual.sections.network.codex_fingerprint_default_mode_desc'
              )}
            >
              <Select
                id="config-codex-fingerprint-default-mode"
                ariaDescribedBy="config-codex-fingerprint-default-mode-hint"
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
            <SettingInput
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
          </SectionGrid>
          <SectionGrid>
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
              title={t('config_management.visual.sections.network.codex_fingerprint_force_http1')}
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
                  ...(codexFingerprintImagesForceHTTP1 ? { codexFingerprintJA3: false } : {}),
                })
              }
            />
          </SectionGrid>

          <div id="config-codex-headers" className={styles.sectionStack}>
            <ToggleRow
              title={t('config_management.visual.sections.network.codex_enforce_software_identity')}
              description={t(
                'config_management.visual.sections.network.codex_enforce_software_identity_desc'
              )}
              checked={values.codexEnforceSoftwareIdentity}
              disabled={disabled}
              onChange={(codexEnforceSoftwareIdentity) =>
                onChange({ codexEnforceSoftwareIdentity })
              }
            />
            <SectionGrid>
              <SettingInput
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
              <SettingInput
                label={t(
                  'config_management.visual.sections.network.codex_header_defaults_beta_features'
                )}
                value={values.codexHeaderDefaultsBetaFeatures}
                onChange={(e) => onChange({ codexHeaderDefaultsBetaFeatures: e.target.value })}
                disabled={disabled}
              />
              <SettingInput
                label={t(
                  'config_management.visual.sections.network.codex_header_defaults_originator'
                )}
                value={values.codexHeaderDefaultsOriginator}
                onChange={(e) => onChange({ codexHeaderDefaultsOriginator: e.target.value })}
                disabled={disabled}
              />
            </SectionGrid>
          </div>
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
