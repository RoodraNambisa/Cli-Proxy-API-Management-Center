import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { CodexImageGenerationSummary } from '@/components/providers/CodexImageGeneration';
import { CodexIdentityPreview } from '@/features/codexIdentity/CodexIdentityPreview';
import { Button } from '@/components/ui/Button';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconInfo } from '@/components/ui/icons';
import { grokAccountUpstream } from '@/utils/grokUpstream';
import { resolveCodexPlanType } from '@/utils/quota';
import { codexPlanLabel } from '../credentialPresentation';
import { CodexRenewal } from '../components/CodexRenewal';
import {
  readXaiAuthFileWebsockets,
  resolveCodexAuthModeSummary,
  resolveCodexFingerprintMode,
} from '../constants';
import type { AuthFileCardProps } from './types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

const PREMIUM_CODEX_PLAN_TYPES = new Set(['plus', 'team', 'pro', 'prolite']);

function renderRetainedNotice(file: AuthFileItem, t: TFunction) {
  const dependentCountRaw = file.dependent_count;
  const dependentCount =
    typeof dependentCountRaw === 'number'
      ? Math.max(0, dependentCountRaw)
      : Math.max(0, Number.parseInt(String(dependentCountRaw ?? '0'), 10) || 0);
  const dependentNames = Array.isArray(file.dependent_names)
    ? file.dependent_names.map((name) => String(name).trim()).filter(Boolean)
    : [];
  return (
    <div
      className={styles.retainedCodexNotice}
      title={dependentNames.length > 0 ? dependentNames.join(', ') : undefined}
    >
      <IconInfo size={14} />
      <span>
        {t('auth_files.retained_codex_notice', {
          count: dependentCount,
        })}
      </span>
    </div>
  );
}

type CodexSettings = Pick<
  AuthFileCardProps,
  | 'file'
  | 'compact'
  | 'disableControls'
  | 'codexIdentityConversionVisible'
  | 'codexIdentityConverting'
  | 'onConvertCodexAuthMode'
  | 'codexRenewalActions'
>;

export function renderCodexSettings(
  {
    file,
    compact,
    disableControls,
    codexIdentityConversionVisible,
    codexIdentityConverting = false,
    onConvertCodexAuthMode,
    codexRenewalActions,
  }: CodexSettings,
  isRetainedCodex: boolean,
  t: TFunction
) {
  const codexPlanType = resolveCodexPlanType(file);
  const codexPlanDisplay = codexPlanLabel(codexPlanType, t);
  const codexPlanValueClass = PREMIUM_CODEX_PLAN_TYPES.has(codexPlanType ?? '')
    ? `${styles.codexPlanValue} ${styles.premiumPlanValue}`
    : styles.codexPlanValue;
  const codexAuthMode = resolveCodexAuthModeSummary(file);
  const codexFingerprintMode = resolveCodexFingerprintMode(file);

  return (
    <>
      {codexPlanDisplay && (
        <div className={styles.codexPlan}>
          <span className={styles.codexPlanLabel}>{t('codex_quota.plan_label')}</span>
          <span className={codexPlanValueClass} title={codexPlanType ?? undefined}>
            {codexPlanDisplay}
          </span>
        </div>
      )}

      {codexAuthMode && (
        <div
          className={`${styles.codexAuthModePanel} ${compact ? styles.codexAuthModePanelCompact : ''}`}
        >
          <div className={styles.codexAuthModeDetails}>
            <div className={styles.codexAuthModeSummary}>
              <span>{t('auth_files.codex_identity_mode_label')}</span>
              <strong>{codexAuthMode.label}</strong>
            </div>
            <CodexImageGenerationSummary file={file} className={styles.codexAuthModeSummary} />
            {codexFingerprintMode && (
              <div className={styles.codexAuthModeSummary}>
                <span>{t('auth_files.codex_fingerprint_mode_label')}</span>
                <strong>{t(`auth_files.codex_fingerprint_modes.${codexFingerprintMode}`)}</strong>
              </div>
            )}
          </div>
          <div className={styles.codexAuthModeActions}>
            <CodexIdentityPreview
              authIndex={String(file.auth_index ?? file.authIndex ?? '')}
              disabled={disableControls}
            />
            {codexIdentityConversionVisible &&
              onConvertCodexAuthMode &&
              (codexAuthMode.canConvertToAgentIdentity || codexAuthMode.canConvertToOauth) && (
                <>
                  {codexAuthMode.canConvertToAgentIdentity && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onConvertCodexAuthMode(file, 'agentIdentity')}
                      disabled={disableControls || codexIdentityConverting}
                      loading={codexIdentityConverting}
                    >
                      {t('auth_files.codex_identity_convert_to_agent')}
                    </Button>
                  )}
                  {codexAuthMode.canConvertToOauth && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onConvertCodexAuthMode(file, 'oauth')}
                      disabled={disableControls || codexIdentityConverting}
                      loading={codexIdentityConverting}
                    >
                      {t('auth_files.codex_identity_convert_to_oauth')}
                    </Button>
                  )}
                </>
              )}
          </div>
        </div>
      )}

      <CodexRenewal file={file} actions={codexRenewalActions} />
      {isRetainedCodex && renderRetainedNotice(file, t)}
    </>
  );
}

type XaiSettings = Pick<
  AuthFileCardProps,
  | 'file'
  | 'compact'
  | 'disableControls'
  | 'xaiFieldsUpdating'
  | 'onOpenPrefixProxyEditor'
  | 'onToggleXaiField'
>;

export function renderXaiSettings(
  {
    file,
    compact,
    disableControls,
    xaiFieldsUpdating,
    onOpenPrefixProxyEditor,
    onToggleXaiField,
  }: XaiSettings,
  t: TFunction
) {
  const xaiUpstream = grokAccountUpstream(file.base_url);
  const xaiUpstreamMode = file.upstream_mode ?? (xaiUpstream === 'inherit' ? 'cli' : xaiUpstream);
  const xaiWebsockets = readXaiAuthFileWebsockets(file);
  const xaiWebsocketsUpdating = xaiFieldsUpdating[file.name]?.websockets === true;
  return (
    <div
      className={`${styles.xaiCredentialSettings} ${compact ? styles.xaiCredentialSettingsCompact : ''}`}
    >
      <div className={styles.xaiCredentialSetting}>
        <div className={styles.xaiCredentialSettingText}>
          <span className={styles.xaiCredentialSettingLabel}>
            {t('grok_upstream.account_label')}
          </span>
          <span className={styles.xaiCredentialSettingHint}>
            {xaiUpstream === 'inherit'
              ? t('grok_upstream.inherited', {
                  mode: t(`grok_upstream.modes.${xaiUpstreamMode}`),
                })
              : t(`grok_upstream.modes.${xaiUpstream}`)}
            {!compact && file.upstream_base_url && (
              <span className={styles.xaiUpstreamUrl}>{file.upstream_base_url}</span>
            )}
          </span>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={disableControls}
          onClick={() => onOpenPrefixProxyEditor(file)}
        >
          {t('grok_upstream.edit')}
        </Button>
      </div>
      <div className={styles.xaiCredentialSetting}>
        <div className={styles.xaiCredentialSettingText}>
          <span className={styles.xaiCredentialSettingLabel}>
            {t('auth_files.websockets_label')}
          </span>
          {!compact && (
            <span className={styles.xaiCredentialSettingHint}>
              {t('auth_files.websockets_hint')}
            </span>
          )}
        </div>
        <ToggleSwitch
          ariaLabel={t('auth_files.websockets_label')}
          checked={xaiWebsockets}
          disabled={disableControls || xaiWebsocketsUpdating}
          onChange={(value) => onToggleXaiField(file, 'websockets', value)}
        />
      </div>
    </div>
  );
}
