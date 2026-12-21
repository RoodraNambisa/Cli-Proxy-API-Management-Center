import { NetworkSettingsEditor } from '@/features/network/NetworkSettingsEditor';
import { GlobalProxyRegionEditor } from '@/features/proxyIp/ProxyRegionFields';
import { useState } from 'react';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { configApi, type ProxyUrlCheckResult } from '@/services/api/config';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { SectionGrid } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

type ProxySettingsProps = Pick<
  SettingsSectionProps,
  | 'values'
  | 'baselineValues'
  | 'disabled'
  | 'dirtyFields'
  | 'onChange'
  | 'navigate'
  | 'focusTarget'
  | 'networkSupported'
>;

type CheckState =
  | { loading: true }
  | { loading: false; result?: ProxyUrlCheckResult; error?: string };

function useProxyCheck(url: string, saved: boolean, disabled: boolean) {
  const { t } = useTranslation();
  // Switching between a draft and a saved value changes the endpoint, even
  // when the displayed URL happens to be identical.
  const scope = useManagementRequest((saved ? 'saved:' : 'draft:') + url);
  const { identity } = scope;
  const [last, setState] = useState<CheckState & { identity: symbol }>();
  const state = last?.identity === identity ? last : undefined;
  const handleProxyCheck = async () => {
    if (disabled) return;
    const op = scope.begin('exclusive');
    if (!op) return;
    setState({ identity, loading: true });
    try {
      const result = saved
        ? await configApi.checkSavedProxyUrl(op.signal)
        : await configApi.checkProxyUrl(url, op.signal);
      if (op.finish()) setState({ identity, loading: false, result });
    } catch (error) {
      if (op.finish())
        setState({
          identity,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : t('config_management.visual.sections.network.proxy_check_failed'),
        });
    }
  };
  return {
    handleProxyCheck,
    proxyCheckLoading: state?.loading ?? false,
    proxyCheckError: state?.loading ? undefined : state?.error,
    proxyCheckResult: state?.loading ? undefined : state?.result,
  };
}

export function ProxySettings({
  values,
  baselineValues,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  focusTarget,
  networkSupported,
}: ProxySettingsProps) {
  const { t } = useTranslation();

  const proxySettingsDirty = hasDirtyConfigField(dirtyFields, ['proxyUrl']);
  const { handleProxyCheck, proxyCheckLoading, proxyCheckResult, proxyCheckError } = useProxyCheck(
    values.proxyUrl,
    values.proxyUrl === baselineValues.proxyUrl,
    disabled
  );
  return (
    <>
      {networkSupported && (
        <NetworkSettingsEditor
          value={values.network}
          onChange={(network) => onChange({ network })}
          disabled={disabled}
          dirty={hasDirtyConfigField(dirtyFields, ['network'])}
          focusTarget={focusTarget}
        />
      )}
      <SettingsDisclosure
        id="config-network-proxy"
        title={t('config_management.settings_center.disclosures.proxy.title')}
        description={t('config_management.settings_center.disclosures.proxy.description')}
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
            <GlobalProxyRegionEditor disabled={disabled} />
            {(proxyCheckResult || proxyCheckError) && (
              <div
                className={`${styles.proxyCheckResult} ${
                  proxyCheckResult?.ok ? styles.proxyCheckResultOk : styles.proxyCheckResultError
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
                            {t('config_management.visual.sections.network.proxy_check_ip')}:{' '}
                            {proxyCheckResult.ip}
                          </span>
                        )}
                        {proxyCheckResult.loc && (
                          <span>
                            {t('config_management.visual.sections.network.proxy_check_loc')}:{' '}
                            {proxyCheckResult.loc}
                          </span>
                        )}
                        {proxyCheckResult.colo && <span>Colo: {proxyCheckResult.colo}</span>}
                        {proxyCheckResult.http && <span>HTTP: {proxyCheckResult.http}</span>}
                        {proxyCheckResult.tls && <span>TLS: {proxyCheckResult.tls}</span>}
                        {proxyCheckResult.elapsedMs !== null && (
                          <span>{proxyCheckResult.elapsedMs}ms</span>
                        )}
                      </div>
                    ) : (
                      <div className={styles.proxyCheckMessage}>
                        {[proxyCheckResult.error, proxyCheckResult.message]
                          .filter(Boolean)
                          .join(' - ') ||
                          t('config_management.visual.sections.network.proxy_check_failed')}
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
    </>
  );
}
