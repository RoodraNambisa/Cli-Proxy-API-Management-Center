import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type SetStateAction,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ProxyBindingsPanel } from '@/features/proxyIp/ProxyBindingsPanel';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import { validProxyRegion } from '@/features/proxyIp/settings';
import { ProxyIPPanel } from '@/features/proxyIp/ProxyIPPanel';
import { ProxyEntriesTransfer } from '@/components/proxyPools/ProxyEntriesTransfer';
import { PoolEditor } from '@/components/proxyPools/PoolEditor';
import { PoolHealthSettings } from '@/components/proxyPools/PoolHealthSettings';
import { PoolList } from '@/components/proxyPools/PoolList';
import { PoolRules } from '@/components/proxyPools/PoolRules';
import { PoolTasks, PoolTaskWatcher, type TaskFilter } from '@/components/proxyPools/PoolTasks';
import type { ListFilter } from '@/components/proxyPools/PoolSearch';
import {
  createPool,
  clonePool,
  containsMaskedSecret,
  normalizeCheckSample,
  taskIsActive,
  checkConflict,
  poolRequestFailure,
  poolTask,
  type PoolTask,
  updateTaskList,
  type PoolEditorState,
  type PoolFocusTarget,
} from '@/components/proxyPools/poolView';
import {
  normalizeRule,
  normalizeRuleTargets,
  ruleTargetsAreValid,
  toRuleDraft,
  type ProxyRuleDraft,
} from '@/components/proxyPools/proxyRuleDraft';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { IconPlus, IconRefreshCw } from '@/components/ui/icons';
import { proxyPoolsApi } from '@/services/api';
import { useAuthStore, useNotificationStore } from '@/stores';
import type {
  ApiError,
  ProxyCheckResult,
  ProxyHealthCheckConfig,
  ProxyHealthCheckRuntime,
  ProxyHealthEndpointTestResult,
  ProxyPool,
  ProxyPoolStatus,
  ProxyRule,
} from '@/types';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import styles from './ProxyPoolsPage.module.scss';

const views = ['pools', 'tasks', 'rules', 'bindings', 'ip'] as const;
type ViewId = (typeof views)[number];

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

const errorStatus = (error: unknown): number | undefined => (error as ApiError | undefined)?.status;

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error ?? '');

function watchVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
}

type ReadIssue = 'missing' | 'stale' | 'lost';

export function ProxyPoolsPage() {
  const generation = useAuthStore((state) => state.connectionGeneration);
  return <ProxyPoolsWorkspace key={generation} generation={generation} />;
}

function ProxyPoolsWorkspace({ generation }: { generation: number }) {
  const isCurrentConnection = useCallback(() => {
    const state = useAuthStore.getState();
    return state.connectionGeneration === generation && state.connectionStatus === 'connected';
  }, [generation]);
  const { runtime } = useChannelProviders();
  const providerOptions = runtime.map((provider) => provider.value);
  const regionSupported = useProxyRegionCapability();
  const { t } = useTranslation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const { showNotification, showConfirmation } = useNotificationStore();
  const [view, setView] = useState<ViewId>('pools');
  const [pools, setPools] = useState<ProxyPool[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ProxyPoolStatus>>({});
  const [rules, setRules] = useState<ProxyRuleDraft[]>([]);
  const [baselineRules, setBaselineRules] = useState<ProxyRule[]>([]);
  const [rulesSchemaVersion, setRulesSchemaVersion] = useState(1);
  const [rulesEditable, setRulesEditable] = useState(true);
  const [bindingRevision, setBindingRevision] = useState(0);
  const [checkResults, setCheckResults] = useState<Record<string, ProxyCheckResult[]>>({});
  const [taskHistory, setTaskHistory] = useState<Record<string, PoolTask[]>>({});
  const [taskReads, setTaskReads] = useState(0);
  const [taskIssues, setTaskIssues] = useState<Record<string, ReadIssue>>({});
  const requestedHistory = useRef(new Set<string>());
  const unsupportedRoutes = useRef(new Set<string>());
  const asyncCapability = useRef<boolean | null>(null);
  const currentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const visible = useSyncExternalStore(
    watchVisibility,
    () => !document.hidden && document.visibilityState !== 'hidden'
  );
  const pageActive = visible && currentLayer && connectionStatus === 'connected';
  const tasksVisible = pageActive && (view === 'pools' || view === 'tasks');
  const [poolFilter, setPoolFilter] = useState<ListFilter>({ query: '', scope: 'all' });
  const [taskFilter, setTaskFilter] = useState<TaskFilter>({ query: '', scope: 'all' });
  const settingsRef = useRef<HTMLElement>(null);
  const tabId = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const [asyncTasksSupported, setAsyncTasksSupported] = useState<boolean | null>(null);
  const submissions = useRef(new Set<string>());
  const [checkingPools, setCheckingPools] = useState<ReadonlySet<string>>(new Set());
  const [checkSamples, setCheckSamples] = useState<Record<string, string>>({});
  const focusProblem = useRef<(target: PoolFocusTarget) => void>(null);
  const [editor, setEditor] = useState<PoolEditorState | null>(null);
  const [initialTransfer, setInitialTransfer] = useState<'import' | null>(null);
  const [copyPool, setCopyPool] = useState<ProxyPool | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPool, setSavingPool] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [error, setError] = useState('');
  const [healthConfig, setHealthConfig] = useState<ProxyHealthCheckConfig>(
    cloneHealthCheck(DEFAULT_HEALTH_CHECK)
  );
  const [baselineHealthConfig, setBaselineHealthConfig] = useState<ProxyHealthCheckConfig>(
    cloneHealthCheck(DEFAULT_HEALTH_CHECK)
  );
  const [healthRuntime, setHealthRuntime] = useState<ProxyHealthCheckRuntime | null>(null);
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
  const notifiedTasks = useRef(new Set<string>());
  const followedTasks = useRef(new Set<string>());
  const firstLoad = useRef(false);
  const listRevision = useRef(0);
  const taskVersions = useRef(new Map<string, number>());
  const disabled = connectionStatus !== 'connected';

  const loadHealthCheck = useCallback(async () => {
    const read = ++healthRead.current;
    const version = healthDraftVersion.current;
    setReadingHealth(true);
    try {
      const response = await proxyPoolsApi.getHealthCheck();
      if (read !== healthRead.current || version !== healthDraftVersion.current) return;
      const normalized = cloneHealthCheck(response.config);
      setHealthConfig(normalized);
      setBaselineHealthConfig(cloneHealthCheck(normalized));
      setEndpointTestResults([]);
      setHealthRuntime(response.runtime ?? null);
      setHealthSupported(true);
    } catch (loadError) {
      if (read !== healthRead.current || version !== healthDraftVersion.current) return;
      if ([404, 405].includes(errorStatus(loadError) ?? 0)) {
        setHealthSupported(false);
        return;
      }
      throw loadError;
    } finally {
      if (read === healthRead.current) setReadingHealth(false);
    }
  }, []);

  const markAsync = useCallback((supported: boolean) => {
    if (asyncCapability.current === true && !supported) return;
    asyncCapability.current = supported;
    setAsyncTasksSupported(supported);
  }, []);

  const reportRead = useCallback((name: string, issue?: ReadIssue) => {
    setTaskIssues((current) => {
      if (current[name] === issue) return current;
      const next = { ...current };
      if (issue) next[name] = issue;
      else delete next[name];
      return next;
    });
  }, []);

  const rememberTask = useCallback(
    (task: PoolTask) => {
      const name = task.pool;
      taskVersions.current.set(name, (taskVersions.current.get(name) ?? 0) + 1);
      markAsync(true);
      reportRead(name);
      setTaskHistory((current) => ({
        ...current,
        [name]: updateTaskList(current[name] ?? [], task),
      }));
    },
    [markAsync, reportRead]
  );

  // One history read per visible pool per refresh, also shared with the tasks tab.
  const ensureHistory = useCallback(
    (name: string) => {
      if (!tasksVisible || requestedHistory.current.has(name)) return;
      requestedHistory.current.add(name);
      const revision = listRevision.current;
      const version = taskVersions.current.get(name);
      setTaskReads((count) => count + 1);
      void proxyPoolsApi
        .getCheckTasks(name)
        .then((items) => {
          if (revision !== listRevision.current) return;
          const tasks = items.map((item) => poolTask(name, item));
          const newer = taskVersions.current.get(name) !== version;
          markAsync(true);
          if (!newer) reportRead(name);
          setTaskHistory((current) => {
            const active = current[name]?.[0];
            // A slower list must not override a submission or a newer poll of this ID.
            const tracked = taskIsActive(active)
              ? (tasks.find((task) => task.id === active.id) ?? active)
              : tasks.find(taskIsActive);
            const latest = newer ? active : tracked;
            return { ...current, [name]: latest ? updateTaskList(tasks, latest) : tasks };
          });
        })
        .catch((error) => {
          if (revision !== listRevision.current || taskVersions.current.get(name) !== version)
            return;
          const failure = poolRequestFailure(error);
          if (failure === 'unsupported' && asyncCapability.current !== true) {
            unsupportedRoutes.current.add(name);
            if (unsupportedRoutes.current.size === pools.length) markAsync(false);
            return;
          }
          reportRead(name, failure === 'missing' ? 'missing' : 'stale');
        })
        .finally(() => {
          if (revision === listRevision.current) setTaskReads((count) => count - 1);
        });
    },
    [tasksVisible, markAsync, reportRead, pools]
  );

  useEffect(() => {
    if (tasksVisible && (view === 'tasks' || poolFilter.scope !== 'all')) {
      for (const { name } of pools) {
        if (view === 'tasks' && taskFilter.pool && taskFilter.pool !== name) continue;
        ensureHistory(name);
      }
    }
  }, [tasksVisible, view, poolFilter.scope, taskFilter.pool, pools, ensureHistory]);

  const loadStatuses = useCallback(async (nextPools: ProxyPool[]) => {
    const settled = await Promise.allSettled(
      nextPools.map(
        async (pool) => [pool.name, await proxyPoolsApi.getPoolStatus(pool.name)] as const
      )
    );
    const nextStatuses: Record<string, ProxyPoolStatus> = {};
    settled.forEach((result) => {
      if (result.status === 'fulfilled') nextStatuses[result.value[0]] = result.value[1];
    });
    setStatuses(nextStatuses);
  }, []);

  const loadAll = useCallback(
    async (keepHealthDraft = false) => {
      setLoading(true);
      setError('');
      try {
        const [nextPools, nextRulesConfig] = await Promise.all([
          proxyPoolsApi.getPools(),
          proxyPoolsApi.getRulesConfig(),
        ]);
        if (!isCurrentConnection()) return;
        const effectiveSchemaVersion = nextRulesConfig.legacyTargetsUnsupported
          ? 2
          : nextRulesConfig.schemaVersion;
        const nextRules = nextRulesConfig.rules.map(toRuleDraft);
        const normalizedRules = nextRules.map((rule) =>
          normalizeRule(rule, effectiveSchemaVersion)
        );
        listRevision.current++;
        requestedHistory.current.clear();
        unsupportedRoutes.current.clear();
        setTaskReads(0);
        const names = new Set(nextPools.map((pool) => pool.name));
        setTaskHistory((current) =>
          Object.fromEntries(Object.entries(current).filter(([name]) => names.has(name)))
        );
        setTaskIssues((current) =>
          Object.fromEntries(Object.entries(current).filter(([name]) => names.has(name)))
        );
        setPools([...nextPools]);
        setRules(nextRules);
        setBaselineRules(normalizedRules);
        setRulesSchemaVersion(effectiveSchemaVersion);
        setRulesEditable(!nextRulesConfig.legacyTargetsUnsupported);
        setBindingRevision((n) => n + 1);
        void loadStatuses(nextPools);
        setCheckResults((results) =>
          Object.fromEntries(Object.entries(results).filter(([name]) => names.has(name)))
        );
        if (!keepHealthDraft)
          void loadHealthCheck().catch((loadError) => {
            setError(getErrorMessage(loadError));
          });
      } catch (loadError) {
        setError(getErrorMessage(loadError));
      } finally {
        setLoading(false);
      }
    },
    [isCurrentConnection, loadHealthCheck, loadStatuses]
  );

  useEffect(() => {
    if (!pageActive || firstLoad.current) return;
    firstLoad.current = true;
    void loadAll();
  }, [loadAll, pageActive]);

  useEffect(() => {
    if (
      !pageActive ||
      view !== 'pools' ||
      healthSupported !== true ||
      readingHealth ||
      savingHealth
    )
      return;
    let canceled = false;
    let timer: number;
    const refreshRuntime = async () => {
      try {
        const response = await proxyPoolsApi.getHealthCheck();
        if (!canceled) setHealthRuntime(response.runtime ?? null);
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
  }, [pageActive, view, healthSupported, readingHealth, savingHealth]);

  const activeTasks = Object.values(taskHistory)
    .map((tasks) => tasks[0])
    .filter((task) => taskIsActive(task) && !checkingPools.has(task.pool));
  const notifyCompletion = (task: PoolTask) => {
    const key = JSON.stringify([task.pool, task.id]);
    if (notifiedTasks.current.has(key)) return;
    notifiedTasks.current.add(key);
    const followed = followedTasks.current.delete(key);
    if (task.error) {
      showNotification(
        t('management_tasks_api.' + task.error.code, {
          defaultValue: t('management_tasks_api.proxy_check_failed'),
        }),
        'warning'
      );
    } else if (task.status === 'completed') {
      if (followed)
        showNotification(t('proxy_workspace.conflict_finished', { id: task.id }), 'info');
      else showNotification(t('proxy_pools.check_complete'), 'success');
    } else {
      showNotification(t('proxy_workspace.' + task.status), 'warning');
    }
  };
  const applyCheckTask = (task: PoolTask) => {
    if (!isCurrentConnection()) return;
    rememberTask(task);
    if (!task.terminal) return;
    notifyCompletion(task);
    void proxyPoolsApi
      .getPoolStatus(task.pool)
      .then((status) => {
        setStatuses((current) => ({ ...current, [task.pool]: status }));
      })
      .catch(() => {
        // A finished task remains useful if a status refresh races a pool change.
      });
  };
  const handlePollFailure = (pool: string, id: string, cause: unknown) => {
    if (!isCurrentConnection()) return false;
    if (errorStatus(cause) !== 404 && errorStatus(cause) !== 405) {
      reportRead(pool, 'stale');
      return true;
    }
    taskVersions.current.set(pool, (taskVersions.current.get(pool) ?? 0) + 1);
    setTaskHistory((current) => ({
      ...current,
      [pool]: (current[pool] ?? []).filter((task) => task.id !== id),
    }));
    const key = JSON.stringify([pool, id]);
    if (followedTasks.current.delete(key)) {
      showNotification(t('proxy_workspace.conflict_unavailable', { id }), 'warning');
    }
    reportRead(pool, poolRequestFailure(cause) === 'missing' ? 'missing' : 'lost');
    return false;
  };

  const normalizedRules = useMemo(
    () => rules.map((rule) => normalizeRule(rule, rulesSchemaVersion)),
    [rules, rulesSchemaVersion]
  );
  const rulesDirty = JSON.stringify(normalizedRules) !== JSON.stringify(baselineRules);
  const healthDirty = JSON.stringify(healthConfig) !== JSON.stringify(baselineHealthConfig);

  const validateHealthConfig = (): string => {
    const integerFields = [
      healthConfig.concurrency,
      healthConfig['endpoint-timeout-seconds'],
      healthConfig['failure-threshold'],
    ];
    if (integerFields.some((value) => !Number.isSafeInteger(value) || value < 1)) {
      return t('proxy_pools.health_settings.validation_positive_integer');
    }
    if (healthConfig.endpoints.length === 0) {
      return t('proxy_pools.health_settings.validation_endpoint_required');
    }
    const names = new Set<string>();
    for (const endpoint of healthConfig.endpoints) {
      const name = endpoint.name.trim().toLowerCase();
      if (!name || !endpoint.url.trim()) {
        return t('proxy_pools.health_settings.validation_endpoint_required');
      }
      if (names.has(name)) return t('proxy_pools.health_settings.validation_endpoint_duplicate');
      names.add(name);
      try {
        const url = new URL(endpoint.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsupported protocol');
      } catch {
        return t('proxy_pools.health_settings.validation_endpoint_url');
      }
    }
    return '';
  };

  const saveHealthCheck = async () => {
    if (disabled || healthSupported !== true || !healthDirty || savingHealth) return;
    const validationError = validateHealthConfig();
    if (validationError) {
      showNotification(validationError, 'error');
      return;
    }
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
      setHealthConfig(cloneHealthCheck(normalized));
      setBaselineHealthConfig(cloneHealthCheck(normalized));
      setHealthSupported(true);
      showNotification(t('proxy_pools.health_settings.saved'), 'success');
      await loadHealthCheck();
    } catch (saveError) {
      showNotification(
        `${t('proxy_pools.health_settings.save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingHealth(false);
    }
  };

  const testHealthEndpoints = async () => {
    if (disabled || healthSupported !== true || savingHealth || testingEndpoints) return;
    if (healthDirty) {
      showNotification(t('proxy_pools.health_settings.save_before_test'), 'warning');
      return;
    }
    setTestingEndpoints(true);
    try {
      const results = await proxyPoolsApi.testHealthEndpoints();
      setEndpointTestResults(results);
      showNotification(
        results.every((result) => result.ok)
          ? t('proxy_pools.health_settings.test_success')
          : t('proxy_pools.health_settings.test_partial'),
        results.every((result) => result.ok) ? 'success' : 'warning'
      );
    } catch (testError) {
      showNotification(
        `${t('proxy_pools.health_settings.test_failed')}: ${getErrorMessage(testError)}`,
        'error'
      );
    } finally {
      setTestingEndpoints(false);
    }
  };

  const openCreatePool = () => {
    setInitialTransfer(null);
    setEditor({ original: null, draft: createPool() });
  };
  const openEditPool = (pool: ProxyPool, mode?: 'import') => {
    setInitialTransfer(mode ?? null);
    setEditor({ original: clonePool(pool), draft: clonePool(pool) });
  };

  const updatePoolDraft = (patch: Partial<ProxyPool>) => {
    setEditor((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current
    );
  };

  const validatePool = ({ draft, original }: PoolEditorState): string => {
    const invalid = (key: string, target: PoolFocusTarget) => {
      focusProblem.current?.(target);
      return t(key);
    };
    if (!validProxyRegion(draft.region ?? {}))
      return invalid('proxy_ip.manual_invalid', { field: 'region' });
    const regionIndex = draft.entries.findIndex((entry) => !validProxyRegion(entry.region ?? {}));
    if (regionIndex !== -1)
      return invalid('proxy_ip.manual_invalid', { index: regionIndex, field: 'region' });
    if (!draft.name.trim()) return invalid('proxy_pools.validation_name', { field: 'name' });
    if (draft.entries.length === 0)
      return invalid('proxy_pools.validation_entries', { field: 'add' });
    const entryIds = new Set<string>();
    for (const [index, entry] of draft.entries.entries()) {
      const id = entry.id.trim().toLowerCase();
      const urlTemplate = entry['url-template'].trim();
      if (!id || !urlTemplate)
        return invalid('proxy_pools.validation_entry_required', {
          index,
          field: id ? 'url' : 'id',
        });
      if (entryIds.has(id))
        return invalid('proxy_pools.validation_entry_duplicate', { index, field: 'id' });
      entryIds.add(id);
      if (containsMaskedSecret(urlTemplate)) {
        const originalEntry = original?.entries.find((item) => item.id.trim().toLowerCase() === id);
        if (!originalEntry || originalEntry['url-template'].trim() !== urlTemplate)
          return invalid('proxy_pools.validation_masked_url', { index, field: 'url' });
      }
    }
    return '';
  };

  const savePool = async () => {
    if (!editor || disabled || savingPool) return;
    if (rulesDirty) {
      showNotification(t('proxy_pools.save_rules_before_pool_change'), 'warning');
      return;
    }
    const validationError = validatePool(editor);
    if (validationError) {
      showNotification(validationError, 'error');
      return;
    }
    setSavingPool(true);
    try {
      const draft: ProxyPool = {
        ...editor.draft,
        name: editor.draft.name.trim(),
        'placeholder-charset': editor.draft['placeholder-charset']?.trim() || undefined,
        entries: editor.draft.entries.map((entry) => ({
          id: entry.id.trim(),
          region: entry.region,
          'url-template': entry['url-template'].trim(),
          ports: entry.ports?.trim() || undefined,
        })),
      };
      if (editor.original) {
        const nextIds = new Set(draft.entries.map((entry) => entry.id.toLowerCase()));
        await proxyPoolsApi.updatePool(editor.original.name, {
          name: draft.name,
          region: draft.region,
          'placeholder-charset': draft['placeholder-charset'] ?? '',
          'check-interval-seconds': draft['check-interval-seconds'] ?? 0,
          'bind-attempts': draft['bind-attempts'] ?? 0,
          'spread-bindings': Boolean(draft['spread-bindings']),
          entries: draft.entries,
          'delete-entry-ids': editor.original.entries
            .filter((entry) => !nextIds.has(entry.id.toLowerCase()))
            .map((entry) => entry.id),
        });
      } else {
        await proxyPoolsApi.createPool(draft);
      }
      setEditor(null);
      showNotification(t('proxy_pools.pool_saved'), 'success');
      await loadAll(healthDirty);
    } catch (saveError) {
      showNotification(
        `${t('proxy_pools.pool_save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingPool(false);
    }
  };

  const deletePool = (pool: ProxyPool) => {
    if (rulesDirty) {
      showNotification(t('proxy_pools.save_rules_before_pool_change'), 'warning');
      return;
    }
    showConfirmation({
      title: t('proxy_pools.delete_pool_title'),
      message: t('proxy_pools.delete_pool_message', { name: pool.name }),
      confirmText: t('common.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await proxyPoolsApi.deletePool(pool.name);
          showNotification(t('proxy_pools.pool_deleted'), 'success');
          await loadAll(healthDirty);
        } catch (deleteError) {
          showNotification(
            `${t('proxy_pools.pool_delete_failed')}: ${getErrorMessage(deleteError)}`,
            'error'
          );
        }
      },
    });
  };

  const followConflict = async (pool: string, error: unknown) => {
    const conflict = checkConflict(pool, error);
    if (!conflict) {
      showNotification(t('proxy_workspace.conflict_unresolved'), 'warning');
      return;
    }
    const { id } = conflict;
    markAsync(true);
    try {
      let task = conflict.snapshot;
      if (!task && conflict.legacy) {
        // Older ID-only responses can be reconciled against history, never by position.
        const match = (await proxyPoolsApi.getCheckTasks(pool)).find((item) => item.task_id === id);
        if (!isCurrentConnection()) return;
        if (match) task = poolTask(pool, match, id);
      }
      if (!task) {
        task = {
          ...poolTask(pool, await proxyPoolsApi.getCheckTask(pool, id), id),
          deferPoll: true,
        };
      }
      if (!isCurrentConnection()) return;
      if (!task.terminal) followedTasks.current.add(JSON.stringify([pool, id]));
      rememberTask(task);
      showNotification(
        task.terminal
          ? t('proxy_workspace.conflict_finished', { id })
          : t('proxy_pools.check_task_reused'),
        'warning'
      );
    } catch {
      if (!isCurrentConnection()) return;
      // Preserve the submission conflict even if the exact task can no longer be read.
      showNotification(t('proxy_workspace.conflict_unavailable', { id }), 'warning');
    }
  };

  const checkPool = async (pool: ProxyPool) => {
    const name = pool.name;
    if (disabled || submissions.current.has(name) || taskIsActive(taskHistory[name]?.[0])) return;
    submissions.current.add(name);
    setCheckingPools(new Set(submissions.current));
    try {
      const sample = normalizeCheckSample(checkSamples[name]);
      if (asyncCapability.current !== false) {
        try {
          const snapshot = await proxyPoolsApi.createCheckTask(name, sample);
          if (!isCurrentConnection()) return;
          const task = poolTask(name, snapshot);
          rememberTask(task);
          if (!task.terminal) showNotification(t('proxy_pools.check_task_started'), 'success');
          else notifyCompletion(task);
          return;
        } catch (taskError) {
          if (!isCurrentConnection()) return;
          if (errorStatus(taskError) === 409) {
            await followConflict(name, taskError);
            return;
          }
          const failure = poolRequestFailure(taskError);
          if (failure === 'missing') {
            taskVersions.current.set(name, (taskVersions.current.get(name) ?? 0) + 1);
            reportRead(name, 'missing');
            showNotification(t('proxy_workspace.pool_missing', { pool: name }), 'warning');
            return;
          }
          if (failure !== 'unsupported' || asyncCapability.current === true) throw taskError;
          markAsync(false);
        }
      }
      const results = await proxyPoolsApi.checkPool(name, sample);
      if (!isCurrentConnection()) return;
      setCheckResults((current) => ({ ...current, [name]: results }));
      const status = await proxyPoolsApi.getPoolStatus(name);
      if (!isCurrentConnection()) return;
      setStatuses((current) => ({ ...current, [name]: status }));
      showNotification(
        t('proxy_pools.check_complete'),
        results.some((result) => !result.ok) ? 'warning' : 'success'
      );
    } catch (checkError) {
      if (!isCurrentConnection()) return;
      showNotification(
        [t('proxy_pools.check_failed'), getErrorMessage(checkError)].filter(Boolean).join(' '),
        'error'
      );
    } finally {
      submissions.current.delete(name);
      setCheckingPools(new Set(submissions.current));
    }
  };

  const saveRules = async () => {
    if (disabled || !rulesEditable || savingRules || !rulesDirty) return;
    const normalized = rules.map((rule) => normalizeRule(rule, rulesSchemaVersion));
    const names = new Set<string>();
    for (const rule of normalized) {
      const hasTargets =
        rulesSchemaVersion >= 2
          ? Array.isArray(rule.targets) && rule.targets.length > 0
          : Boolean(rule.pool);
      if (!rule.name || !hasTargets) {
        showNotification(t('proxy_pools.validation_rule_required'), 'error');
        return;
      }
      if (rulesSchemaVersion >= 2 && !ruleTargetsAreValid(rule.targets ?? [])) {
        showNotification(t('proxy_pools.validation_rule_targets'), 'error');
        return;
      }
      const key = rule.name.toLowerCase();
      if (names.has(key)) {
        showNotification(t('proxy_pools.validation_rule_duplicate'), 'error');
        return;
      }
      names.add(key);
    }
    setSavingRules(true);
    try {
      await proxyPoolsApi.saveRules(normalized, rulesSchemaVersion);
      setRules((current) =>
        current.map((rule) => {
          const normalizedRule = normalizeRule(rule, rulesSchemaVersion);
          return {
            ...rule,
            name: normalizedRule.name,
            providers: normalizedRule.providers,
            priorities: normalizedRule.priorities,
            targets: normalizeRuleTargets(normalizedRule),
          };
        })
      );
      setBaselineRules(normalized);
      showNotification(t('proxy_pools.rules_saved'), 'success');
    } catch (saveError) {
      showNotification(
        `${t('proxy_pools.rules_save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingRules(false);
    }
  };

  const reload = () => {
    if (!rulesDirty && !healthDirty) {
      void loadAll();
      return;
    }
    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('proxy_workspace.reload_warning'),
      confirmText: t('common.refresh'),
      variant: 'danger',
      onConfirm: () => loadAll(),
    });
  };

  const goToView = (next: ViewId) => {
    setView(next);
    tabs.current?.querySelector<HTMLButtonElement>('[data-view="' + next + '"]')?.focus();
  };
  const handleTabKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = views.indexOf(view);
    const target =
      event.key === 'ArrowRight'
        ? (index + 1) % views.length
        : event.key === 'ArrowLeft'
          ? (index + views.length - 1) % views.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? views.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    goToView(views[target]);
  };
  const openSettings = () => {
    settingsRef.current?.focus({ preventScroll: true });
    settingsRef.current?.scrollIntoView({ block: 'start' });
  };
  const busy = loading || savingPool || savingRules || savingHealth;
  const tasks = useMemo(() => Object.values(taskHistory).flat(), [taskHistory]);
  const issues = Object.entries(taskIssues).filter(
    ([name]) => view !== 'tasks' || !taskFilter.pool || taskFilter.pool === name
  );

  return (
    <div className={styles.container}>
      {tasksVisible &&
        activeTasks.map(({ pool, id, deferPoll }) => (
          <PoolTaskWatcher
            key={JSON.stringify([pool, id])}
            pool={pool}
            id={id}
            onSnapshot={applyCheckTask}
            onFailure={handlePollFailure}
            delayFirstRead={Boolean(deferPoll)}
          />
        ))}
      <header className={styles.pageHeader}>
        <h1>{t('proxy_workspace.title')}</h1>
        <div className={styles.rowActions}>
          <Button
            size="sm"
            variant="ghost"
            onClick={reload}
            disabled={disabled || busy}
            loading={loading}
          >
            {!loading && <IconRefreshCw size={15} />} {t('common.refresh')}
          </Button>
          {view === 'pools' && (
            <Button size="sm" onClick={openCreatePool} disabled={disabled || busy}>
              <IconPlus size={15} />
              {t('proxy_pools.add_pool')}
            </Button>
          )}
        </div>
      </header>
      <div
        className={styles.viewTabs}
        ref={tabs}
        role="tablist"
        aria-label={t('proxy_workspace.title')}
      >
        {views.map((item) => {
          const label =
            item === 'ip'
              ? t('proxy_ip.title')
              : item === 'tasks'
                ? t('proxy_workspace.tasks')
                : t('proxy_pools.tabs.' + item);
          const changed = (item === 'rules' && rulesDirty) || (item === 'pools' && healthDirty);
          return (
            <button
              key={item}
              type="button"
              role="tab"
              id={tabId + '-' + item}
              aria-label={label}
              data-view={item}
              tabIndex={view === item ? 0 : -1}
              aria-selected={view === item}
              aria-controls={tabId + '-panel'}
              onClick={() => setView(item)}
              onKeyDown={handleTabKeys}
            >
              {label}
              {item === 'tasks' && activeTasks.length > 0 && (
                <span className={styles.activeCount} title={t('proxy_workspace.active')}>
                  {activeTasks.length}
                </span>
              )}
              {changed && <span className={styles.draftMark}>{t('proxy_workspace.unsaved')}</span>}
            </button>
          );
        })}
      </div>
      {error && (
        <div role="alert" className="error-box">
          {error}
        </div>
      )}
      <div
        role="tabpanel"
        id={tabId + '-panel'}
        aria-labelledby={tabId + '-' + view}
        className={styles.viewSection}
      >
        {tasksVisible && issues.length > 0 && (
          <div className={styles.compatibilityNotice} role="alert">
            {issues.map(([pool, issue]) => (
              <div key={pool}>
                {t(
                  issue === 'missing'
                    ? 'proxy_workspace.pool_missing'
                    : issue === 'lost'
                      ? 'proxy_workspace.task_lost'
                      : 'proxy_workspace.tasks_stale',
                  { pool }
                )}
              </div>
            ))}
          </div>
        )}
        {view === 'pools' && (
          <>
            <PoolList
              pools={pools}
              tasks={taskHistory}
              statuses={statuses}
              samples={checkSamples}
              results={checkResults}
              checkingPools={checkingPools}
              onVisible={tasksVisible ? ensureHistory : undefined}
              disabled={disabled || busy}
              loading={loading}
              unsupported={asyncTasksSupported === false}
              filter={poolFilter}
              setFilter={setPoolFilter}
              onSettings={healthSupported ? openSettings : undefined}
              onSample={(name, value) =>
                setCheckSamples((current) => ({ ...current, [name]: value }))
              }
              onViewTasks={(name) => {
                setTaskFilter({ scope: 'all', query: '', pool: name });
                goToView('tasks');
              }}
              onCheck={checkPool}
              onCopy={(pool) => setCopyPool(clonePool(pool))}
              onDelete={deletePool}
              onEdit={openEditPool}
            />
            {healthSupported === false ? (
              <div className={styles.compatibilityNotice}>
                {t('proxy_pools.health_settings.legacy_backend')}
              </div>
            ) : (
              healthSupported === true && (
                <PoolHealthSettings
                  sectionRef={settingsRef}
                  healthConfig={healthConfig}
                  setHealthConfig={updateHealthDraft}
                  healthRuntime={healthRuntime}
                  endpointTestResults={endpointTestResults}
                  savingHealth={savingHealth}
                  testingEndpoints={testingEndpoints}
                  healthDirty={healthDirty}
                  disabled={disabled || busy}
                  saveHealthCheck={saveHealthCheck}
                  testHealthEndpoints={testHealthEndpoints}
                />
              )
            )}
          </>
        )}
        {view === 'tasks' && (
          <PoolTasks
            tasks={tasks}
            legacyResults={checkResults}
            filter={taskFilter}
            setFilter={setTaskFilter}
            loading={loading || taskReads > 0}
            readFailed={issues.length > 0}
            unsupported={asyncTasksSupported === false}
          />
        )}
        {view === 'rules' && (
          <PoolRules
            rules={rules}
            setRules={setRules}
            pools={pools}
            rulesSchemaVersion={rulesSchemaVersion}
            rulesEditable={rulesEditable}
            rulesDirty={rulesDirty}
            savingRules={savingRules}
            providerOptions={providerOptions}
            disabled={disabled || busy}
            saveRules={saveRules}
          />
        )}
        {view === 'bindings' && (
          <ProxyBindingsPanel
            revision={bindingRevision}
            onRebound={() => void loadStatuses(pools)}
          />
        )}
        {view === 'ip' && <ProxyIPPanel />}
      </div>
      <Modal
        open={Boolean(editor)}
        title={editor?.original ? t('proxy_pools.edit_pool') : t('proxy_pools.add_pool')}
        onClose={() => !savingPool && setEditor(null)}
        closeDisabled={savingPool}
        width={900}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditor(null)} disabled={savingPool}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void savePool()} disabled={disabled} loading={savingPool}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        {editor ? (
          <PoolEditor
            ref={focusProblem}
            draft={editor.draft}
            initialTransfer={initialTransfer}
            regionSupported={regionSupported}
            disabled={savingPool || disabled}
            updatePoolDraft={updatePoolDraft}
          />
        ) : null}
      </Modal>
      <Modal
        open={Boolean(copyPool)}
        title={
          copyPool ? `${t('proxy_transfer.copy')} · ${copyPool.name}` : t('proxy_transfer.copy')
        }
        onClose={() => setCopyPool(null)}
        width={760}
      >
        {copyPool && (
          <ProxyEntriesTransfer mode="copy" entries={copyPool.entries} disabled={disabled} />
        )}
      </Modal>
    </div>
  );
}
