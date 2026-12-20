import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import { proxyPoolsApi } from '@/services/api';
import type {
  ProxyHealthCheckConfig,
  ProxyHealthCheckRuntime,
  ProxyHealthEndpointTestResult,
} from '@/types';
import { errorStatus, getErrorMessage, type PoolFeedback } from './usePoolSession';

const DEFAULT_HEALTH_CHECK: ProxyHealthCheckConfig = {
  concurrency: 8,
  'endpoint-timeout-seconds': 8,
  'failure-threshold': 1,
  endpoints: [
    {
      name: 'cloudflare',
      url: 'https://cloudflare.com/cdn-cgi/trace',
      mode: 'cloudflare-trace',
    },
  ],
};

const cloneHealthCheck = (value: ProxyHealthCheckConfig): ProxyHealthCheckConfig => ({
  ...value,
  endpoints: value.endpoints.map((endpoint) => ({ ...endpoint })),
});

function validateHealthConfig(healthConfig: ProxyHealthCheckConfig) {
  const integerFields = [
    healthConfig.concurrency,
    healthConfig['endpoint-timeout-seconds'],
    healthConfig['failure-threshold'],
  ];
  if (integerFields.some((value) => !Number.isSafeInteger(value) || value < 1)) {
    return 'proxy_pools.health_settings.validation_positive_integer';
  }
  if (healthConfig.endpoints.length === 0) {
    return 'proxy_pools.health_settings.validation_endpoint_required';
  }
  const names = new Set<string>();
  for (const endpoint of healthConfig.endpoints) {
    const name = endpoint.name.trim().toLowerCase();
    if (!name || !endpoint.url.trim()) {
      return 'proxy_pools.health_settings.validation_endpoint_required';
    }
    if (names.has(name)) return 'proxy_pools.health_settings.validation_endpoint_duplicate';
    names.add(name);
    try {
      const url = new URL(endpoint.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsupported protocol');
    } catch {
      return 'proxy_pools.health_settings.validation_endpoint_url';
    }
  }
  return null;
}

function useHealthRuntime(active: boolean, isCurrentConnection: () => boolean) {
  const [healthRuntime, setHealthRuntime] = useState<ProxyHealthCheckRuntime | null>(null);
  useEffect(() => {
    if (!active) return;
    let canceled = false;
    let timer: number;
    const refreshRuntime = async () => {
      if (!isCurrentConnection()) return;
      try {
        const response = await proxyPoolsApi.getHealthCheck();
        if (!canceled && isCurrentConnection()) setHealthRuntime(response.runtime ?? null);
      } catch {
        // Keep the latest runtime snapshot when a transient management read fails.
      } finally {
        if (!canceled) timer = window.setTimeout(() => void refreshRuntime(), 5000);
      }
    };
    timer = window.setTimeout(() => void refreshRuntime(), 5000);
    return () => {
      canceled = true;
      window.clearTimeout(timer);
    };
  }, [active, isCurrentConnection]);
  return { healthRuntime, setHealthRuntime };
}

export function usePoolHealth(
  active: boolean,
  isCurrentConnection: () => boolean,
  { t, showNotification }: PoolFeedback
) {
  const [healthConfig, setHealthConfig] = useState(() => cloneHealthCheck(DEFAULT_HEALTH_CHECK));
  const [baseline, setBaseline] = useState(() => JSON.stringify(DEFAULT_HEALTH_CHECK));
  const healthDirty = useMemo(
    () => JSON.stringify(healthConfig) !== baseline,
    [healthConfig, baseline]
  );
  const dirty = useRef(false);
  useLayoutEffect(() => {
    dirty.current = healthDirty;
  }, [healthDirty]);
  const [healthSupported, setHealthSupported] = useState<boolean | null>(null);
  const healthRead = useRef(0);
  const healthDraftVersion = useRef(0);
  const [readingHealth, setReadingHealth] = useState(false);
  const updateHealthDraft = useCallback((change: SetStateAction<ProxyHealthCheckConfig>) => {
    healthDraftVersion.current++;
    setHealthConfig(change);
  }, []);
  const [savingHealth, setSavingHealth] = useState(false);
  const [testingEndpoints, setTestingEndpoints] = useState(false);
  const [endpointTestResults, setEndpointTestResults] = useState<ProxyHealthEndpointTestResult[]>(
    []
  );

  const { healthRuntime, setHealthRuntime } = useHealthRuntime(
    active && healthSupported === true && !readingHealth && !savingHealth,
    isCurrentConnection
  );

  const loadHealthCheck = useCallback(
    async (preserveDraft = false) => {
      if (!isCurrentConnection() || (preserveDraft && dirty.current)) return;
      const read = ++healthRead.current;
      const version = healthDraftVersion.current;
      const current = () =>
        isCurrentConnection() &&
        read === healthRead.current &&
        version === healthDraftVersion.current;
      setReadingHealth(true);
      try {
        const response = await proxyPoolsApi.getHealthCheck();
        if (!current()) return;
        const normalized = cloneHealthCheck(response.config);
        setHealthConfig(normalized);
        setBaseline(JSON.stringify(normalized));
        setEndpointTestResults([]);
        setHealthRuntime(response.runtime ?? null);
        setHealthSupported(true);
      } catch (loadError) {
        if (!current()) return;
        if ([404, 405].includes(errorStatus(loadError) ?? 0)) {
          setHealthSupported(false);
          return;
        }
        throw loadError;
      } finally {
        if (read === healthRead.current) setReadingHealth(false);
      }
    },
    [isCurrentConnection, setHealthRuntime]
  );

  const saveHealthCheck = async () => {
    if (!isCurrentConnection() || healthSupported !== true || !healthDirty || savingHealth) return;
    const issue = validateHealthConfig(healthConfig);
    if (issue) {
      showNotification(t(issue), 'error');
      return;
    }
    const version = healthDraftVersion.current;
    setSavingHealth(true);
    try {
      const normalized: ProxyHealthCheckConfig = {
        ...healthConfig,
        endpoints: healthConfig.endpoints.map((endpoint) => ({
          ...endpoint,
          name: endpoint.name.trim(),
          url: endpoint.url.trim(),
        })),
      };
      await proxyPoolsApi.updateHealthCheck(normalized);
      if (!isCurrentConnection()) return;
      setBaseline(JSON.stringify(normalized));
      showNotification(t('proxy_pools.health_settings.saved'), 'success');
      if (version !== healthDraftVersion.current) return;
      setHealthConfig(normalized);
      await loadHealthCheck();
    } catch (saveError) {
      if (!isCurrentConnection()) return;
      showNotification(
        `${t('proxy_pools.health_settings.save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingHealth(false);
    }
  };

  const testHealthEndpoints = async () => {
    if (!isCurrentConnection() || healthSupported !== true || savingHealth || testingEndpoints)
      return;
    if (healthDirty) {
      showNotification(t('proxy_pools.health_settings.save_before_test'), 'warning');
      return;
    }
    const read = healthRead.current;
    setTestingEndpoints(true);
    try {
      const results = await proxyPoolsApi.testHealthEndpoints();
      if (!isCurrentConnection() || read !== healthRead.current) return;
      setEndpointTestResults(results);
      const ok = results.every((result) => result.ok);
      showNotification(
        ok
          ? t('proxy_pools.health_settings.test_success')
          : t('proxy_pools.health_settings.test_partial'),
        ok ? 'success' : 'warning'
      );
    } catch (testError) {
      if (!isCurrentConnection() || read !== healthRead.current) return;
      showNotification(
        `${t('proxy_pools.health_settings.test_failed')}: ${getErrorMessage(testError)}`,
        'error'
      );
    } finally {
      setTestingEndpoints(false);
    }
  };

  return {
    healthSupported,
    loadHealthCheck,
    settings: {
      healthConfig,
      setHealthConfig: updateHealthDraft,
      healthRuntime,
      endpointTestResults,
      savingHealth,
      testingEndpoints,
      healthDirty,
      saveHealthCheck,
      testHealthEndpoints,
    },
  };
}
