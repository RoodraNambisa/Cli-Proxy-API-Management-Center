import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconPlus,
  IconTrash2,
  IconX,
} from '@/components/ui/icons';
import type {
  ProxyHealthCheckConfig,
  ProxyHealthCheckRuntime,
  ProxyHealthEndpointTestResult,
} from '@/types';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

type PoolHealthSettingsProps = {
  sectionRef: RefObject<HTMLElement | null>;
  healthConfig: ProxyHealthCheckConfig;
  setHealthConfig: Dispatch<SetStateAction<ProxyHealthCheckConfig>>;
  healthRuntime: ProxyHealthCheckRuntime | null;
  endpointTestResults: ProxyHealthEndpointTestResult[];
  disabled: boolean;
  savingHealth: boolean;
  testingEndpoints: boolean;
  healthDirty: boolean;
  testHealthEndpoints: () => Promise<void>;
  saveHealthCheck: () => Promise<void>;
};

export function PoolHealthSettings({
  sectionRef,
  healthConfig,
  setHealthConfig,
  healthRuntime,
  endpointTestResults,
  disabled,
  savingHealth,
  testingEndpoints,
  healthDirty,
  testHealthEndpoints,
  saveHealthCheck,
}: PoolHealthSettingsProps) {
  const { t } = useTranslation();
  const updateHealthEndpoint = (
    index: number,
    patch: Partial<ProxyHealthCheckConfig['endpoints'][number]>
  ) => {
    setHealthConfig((current) => ({
      ...current,
      endpoints: current.endpoints.map((endpoint, endpointIndex) =>
        endpointIndex === index ? { ...endpoint, ...patch } : endpoint
      ),
    }));
  };

  const moveHealthEndpoint = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setHealthConfig((current) => {
      if (!current.endpoints[index] || !current.endpoints[target]) return current;
      const endpoints = [...current.endpoints];
      [endpoints[index], endpoints[target]] = [endpoints[target], endpoints[index]];
      return { ...current, endpoints };
    });
  };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={t('proxy_pools.health_settings.title')}
      className={styles.healthSettingsCard}
    >
      <div className={styles.sectionHeader}>
        <div>
          <h2>{t('proxy_pools.health_settings.title')}</h2>
          {healthDirty && <span className={styles.draftMark}>{t('proxy_workspace.unsaved')}</span>}
        </div>
        <div className={styles.rowActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void testHealthEndpoints()}
            loading={testingEndpoints}
            disabled={disabled || savingHealth}
          >
            <IconCheck size={14} />
            {t('proxy_pools.health_settings.test_endpoints')}
          </Button>
          <Button
            size="sm"
            onClick={() => void saveHealthCheck()}
            loading={savingHealth}
            disabled={disabled || !healthDirty}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
      <div className={styles.healthSettingsGrid}>
        <Input
          label={t('proxy_pools.health_settings.concurrency')}
          type="number"
          min="1"
          step="1"
          value={healthConfig.concurrency}
          onChange={(event) =>
            setHealthConfig((current) => ({
              ...current,
              concurrency: Number(event.target.value),
            }))
          }
          disabled={disabled}
        />
        <Input
          label={t('proxy_pools.health_settings.timeout')}
          type="number"
          min="1"
          step="1"
          value={healthConfig['endpoint-timeout-seconds']}
          onChange={(event) =>
            setHealthConfig((current) => ({
              ...current,
              'endpoint-timeout-seconds': Number(event.target.value),
            }))
          }
          disabled={disabled}
        />
        <Input
          label={t('proxy_pools.health_settings.failure_threshold')}
          type="number"
          min="1"
          step="1"
          value={healthConfig['failure-threshold']}
          onChange={(event) =>
            setHealthConfig((current) => ({
              ...current,
              'failure-threshold': Number(event.target.value),
            }))
          }
          disabled={disabled}
        />
        <HealthRuntime healthRuntime={healthRuntime} concurrency={healthConfig.concurrency} />
      </div>
      <div className={styles.endpointHeader}>
        <div>
          <h3>{t('proxy_pools.health_settings.endpoints')}</h3>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            setHealthConfig((current) => ({
              ...current,
              endpoints: [...current.endpoints, { name: '', url: '', mode: 'http-status' }],
            }))
          }
          disabled={disabled}
        >
          <IconPlus size={14} />
          {t('proxy_pools.health_settings.add_endpoint')}
        </Button>
      </div>
      <div className={styles.endpointList}>
        {healthConfig.endpoints.map((endpoint, index) => {
          const testResult = endpointTestResults.find((result) => result.name === endpoint.name);
          return (
            <div key={index} className={styles.endpointItem}>
              <div className={styles.endpointOrderControls}>
                <span className={styles.endpointOrder}>{index + 1}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => moveHealthEndpoint(index, -1)}
                  disabled={disabled || index === 0}
                  title={t('common.move_up')}
                  aria-label={t('common.move_up')}
                >
                  <IconChevronUp size={13} />
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => moveHealthEndpoint(index, 1)}
                  disabled={disabled || index === healthConfig.endpoints.length - 1}
                  title={t('common.move_down')}
                  aria-label={t('common.move_down')}
                >
                  <IconChevronDown size={13} />
                </Button>
              </div>
              <Input
                label={t('proxy_pools.health_settings.endpoint_name')}
                value={endpoint.name}
                onChange={(event) => updateHealthEndpoint(index, { name: event.target.value })}
                disabled={disabled}
              />
              <Input
                label={t('proxy_pools.health_settings.endpoint_url')}
                value={endpoint.url}
                onChange={(event) => updateHealthEndpoint(index, { url: event.target.value })}
                disabled={disabled}
              />
              <div className={styles.endpointMode}>
                <label>{t('proxy_pools.health_settings.endpoint_mode')}</label>
                <Select
                  ariaLabel={t('proxy_pools.health_settings.endpoint_mode')}
                  value={endpoint.mode}
                  options={[
                    {
                      value: 'cloudflare-trace',
                      label: t('proxy_pools.health_settings.modes.cloudflare_trace'),
                    },
                    {
                      value: 'http-status',
                      label: t('proxy_pools.health_settings.modes.http_status'),
                    },
                  ]}
                  onChange={(value) =>
                    updateHealthEndpoint(index, {
                      mode: value as ProxyHealthCheckConfig['endpoints'][number]['mode'],
                    })
                  }
                  disabled={disabled}
                />
              </div>
              {!healthDirty && testResult ? (
                <span className={testResult.ok ? styles.checkOk : styles.checkFailed}>
                  {testResult.ok ? <IconCheck size={13} /> : <IconX size={13} />}
                  {testResult.elapsed_ms} ms
                  {!testResult.ok
                    ? ` · ${t(
                        `proxy_pools.health_settings.test_errors.${testResult.error ?? 'unknown'}`
                      )}`
                    : null}
                </span>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setHealthConfig((current) => ({
                    ...current,
                    endpoints: current.endpoints.filter((_, itemIndex) => itemIndex !== index),
                  }))
                }
                disabled={disabled || healthConfig.endpoints.length <= 1}
                title={t('common.delete')}
                aria-label={t('common.delete')}
              >
                <IconTrash2 size={14} />
              </Button>
            </div>
          );
        })}
      </div>
      <details className={styles.help}>
        <summary>{t('proxy_workspace.health_help')}</summary>
        {[
          'description',
          'concurrency_hint',
          'timeout_hint',
          'failure_threshold_hint',
          'endpoints_hint',
        ].map((key) => (
          <p key={key}>{t('proxy_pools.health_settings.' + key)}</p>
        ))}
      </details>
    </section>
  );
}

function HealthRuntime({
  healthRuntime,
  concurrency,
}: {
  healthRuntime: ProxyHealthCheckRuntime | null;
  concurrency: ProxyHealthCheckConfig['concurrency'];
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.healthRuntime}>
      <span>
        {t('proxy_workspace.activity', {
          active: healthRuntime?.active ?? '—',
          limit: healthRuntime?.limit ?? concurrency,
          queued: healthRuntime?.queued ?? '—',
        })}
      </span>
      <details className={styles.help}>
        <summary>{t('proxy_pools.health_settings.runtime')}</summary>

        <span>
          {t('proxy_pools.health_settings.runtime_value', {
            active: healthRuntime?.active ?? 0,
            limit: healthRuntime?.limit ?? concurrency,
            queued: healthRuntime?.queued ?? 0,
            peak: healthRuntime?.peak_active ?? 0,
            peakQueued: healthRuntime?.peak_queued ?? 0,
            completed: healthRuntime?.completed ?? 0,
            succeeded: healthRuntime?.succeeded ?? 0,
            failed: healthRuntime?.failed ?? 0,
          })}
        </span>
      </details>
    </div>
  );
}
