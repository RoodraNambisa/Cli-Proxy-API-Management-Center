import { act, renderHook } from '@testing-library/react';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { overlapsVisualEdits } from '@/features/config/document/snapshot';
import { configApi } from '@/services/api/config';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useConfigStore } from '@/stores/useConfigStore';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import { getVisualConfigValidationErrors, useVisualConfig } from '@/hooks/useVisualConfig';
import {
  normalizeStorageHistory,
  normalizeStartupStatus,
  normalizeUsagePruneTask,
} from '@/services/api/historyStorage';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { startupMutationsBlocked } from '@/stores/useStartupStatusStore';
import enLocale from '@/i18n/locales/en.json';
import ruLocale from '@/i18n/locales/ru.json';
import zhCNLocale from '@/i18n/locales/zh-CN.json';
import zhTWLocale from '@/i18n/locales/zh-TW.json';

describe('usage memory configuration', () => {
  const initial = useConfigStore.getState();
  const supported = { 'usage-memory-retention-supported': true };
  const count = 'usage-statistics-memory-max-details';
  const days = 'usage-statistics-memory-retention-days';
  afterEach(() => useConfigStore.setState(initial));

  function editor(yaml: string, raw: Record<string, unknown> = supported) {
    useConfigStore.setState({ config: normalizeConfigResponse(raw) });
    const { result } = renderHook(() => useVisualConfig());
    act(() => {
      expect(result.current.loadVisualValuesFromYaml(yaml)).toEqual({ ok: true });
    });
    return result;
  }

  test('normalizes effective limits and caches the two management settings independently', async () => {
    for (const raw of [supported, { ...supported, [count]: 0, [days]: 0 }]) {
      expect(normalizeConfigResponse(raw)).toMatchObject({
        usageStatisticsMemoryMaxDetails: 1000000,
        usageStatisticsMemoryRetentionDays: 0,
      });
    }
    const config = normalizeConfigResponse({ ...supported, [count]: '42', [days]: 3 });
    const read = vi.spyOn(configApi, 'getConfig').mockResolvedValue(config);
    const store = useConfigStore.getState();
    await expect(store.fetchConfig(count, true)).resolves.toBe(42);
    await expect(store.fetchConfig(days)).resolves.toBe(3);
    expect(read).toHaveBeenCalledOnce();
    store.updateConfigValue(days, 5);
    expect(useConfigStore.getState().config).toMatchObject({
      usageStatisticsMemoryMaxDetails: 42,
      usageStatisticsMemoryRetentionDays: 5,
    });
  });

  test('keeps defaults implicit and tracks conflicts for each limit separately', () => {
    const yaml =
      'usage-statistics-enabled: true\n# snapshots\nusage-statistics-persistence-enabled: false\n';
    const result = editor(yaml);
    const before = result.current.baselineValues;
    expect(before.usageStatisticsMemoryMaxDetails).toBe('1000000');
    expect(before.usageStatisticsMemoryRetentionDays).toBe('0');
    expect(result.current.applyVisualChangesToYaml(yaml)).toBe(yaml);
    act(() => result.current.setVisualValues({ usageStatisticsMemoryMaxDetails: '0' }));
    expect(result.current.visualDirty).toBe(false);
    act(() => result.current.setVisualValues({ usageStatisticsMemoryRetentionDays: '7' }));
    const edited = result.current.visualDirtyFields;
    expect(edited).toEqual(['usageStatisticsMemoryRetentionDays']);
    expect(result.current.applyVisualChangesToYaml(yaml)).toBe(yaml + days + ': 7\n');
    expect(overlapsVisualEdits(yaml + count + ': 1\n', before, edited)).toBe(false);
    expect(overlapsVisualEdits(yaml + days + ': 10\n', before, edited)).toBe(true);
    act(() => result.current.setVisualValues({ usageStatisticsMemoryRetentionDays: '0' }));
    expect(result.current.visualDirty).toBe(false);
    act(() => result.current.setVisualValues({ usageStatisticsPersistenceEnabled: true }));
    expect(result.current.applyVisualChangesToYaml(yaml)).not.toContain('usage-statistics-memory-');
  });

  test('shows the effective default for zero without rewriting the original spelling', () => {
    const yaml = count + ': 0 # default\n';
    const result = editor(yaml);
    expect(result.current.visualValues.usageStatisticsMemoryMaxDetails).toBe('1000000');
    act(() => result.current.setVisualValues({ usageStatisticsEnabled: true }));
    expect(result.current.applyVisualChangesToYaml(yaml)).toBe(
      yaml + 'usage-statistics-enabled: true\n'
    );
  });

  test('does not expose, validate or write unsupported memory settings', () => {
    const yaml = days + ': 99999 # unknown on this server\n';
    const result = editor(yaml, { [days]: 7 });
    expect(
      result.current.visualValidationErrors.usageStatisticsMemoryRetentionDays
    ).toBeUndefined();
    act(() => result.current.setVisualValues({ usageStatisticsMemoryMaxDetails: '1' }));
    expect(result.current.visualDirty).toBe(false);
    act(() => result.current.setVisualValues({ usageStatisticsEnabled: true }));
    expect(result.current.applyVisualChangesToYaml(yaml)).toBe(
      yaml + 'usage-statistics-enabled: true\n'
    );
  });

  test('keeps grouped integers, aliases and disk settings unchanged on a partial edit', () => {
    const yaml = [
      'rows: &cap 1_000_000',
      count + ': *cap # default',
      'usage-statistics-persistence-enabled: false',
      'logs-retention-days: 7',
      '',
    ].join('\n');
    const result = editor(yaml);
    expect(result.current.visualValues.usageStatisticsMemoryMaxDetails).toBe('1000000');
    expect(result.current.visualValidationErrors.usageStatisticsMemoryMaxDetails).toBeUndefined();
    act(() => result.current.setVisualValues({ usageStatisticsMemoryRetentionDays: '1' }));
    expect(result.current.visualDirtyFields).toEqual(['usageStatisticsMemoryRetentionDays']);
    expect(result.current.applyVisualChangesToYaml(yaml, { strict: true })).toBe(
      yaml + days + ': 1\n'
    );
  });

  test.each(['1.0', '1e0', '"1"', '!!str 1'])(
    'repairs a non-integer scalar %s as an integer',
    (raw) => {
      const yaml = days + ': ' + raw + ' # keep\n';
      const result = editor(yaml);
      expect(result.current.visualValidationErrors.usageStatisticsMemoryRetentionDays).toBeTruthy();
      act(() => result.current.setVisualValues({ usageStatisticsMemoryRetentionDays: '1' }));
      expect(result.current.applyVisualChangesToYaml(yaml, { strict: true })).toBe(
        days + ': 1 # keep\n'
      );
    }
  );

  test('retains comments, shared defaults and later documents on explicit zero overrides', () => {
    const tail = '---\r\n# opaque\r\n' + days + ': 92399\r\n';
    const yaml =
      [
        'defaults: &limits',
        '  ' + days + ': 5 # shared',
        '<<: *limits',
        'requests: &count 42',
        count + ': *count # memory',
        'logs-retention-days: *count # logs',
        '',
      ].join('\r\n') + tail;
    const result = editor(yaml);
    expect(result.current.visualValues).toMatchObject({
      usageStatisticsMemoryMaxDetails: '42',
      usageStatisticsMemoryRetentionDays: '5',
    });
    act(() =>
      result.current.setVisualValues({
        usageStatisticsMemoryMaxDetails: '0',
        usageStatisticsMemoryRetentionDays: '0',
      })
    );
    const next = result.current.applyVisualChangesToYaml(yaml, { strict: true });
    expect(next.endsWith(tail)).toBe(true);
    expect(next).toContain(count + ': 0 # memory');
    expect(next).toContain('logs-retention-days: *count # logs');
    expect(next).toContain(days + ': 5 # shared');
    expect(parseYaml(next.slice(0, -tail.length), { merge: true })).toMatchObject({
      [count]: 0,
      [days]: 0,
      'logs-retention-days': 42,
      defaults: { [days]: 5 },
    });
  });
});

describe('startup and history storage configuration', () => {
  const initial = useConfigStore.getState();
  afterEach(() => useConfigStore.setState(initial));

  test('loads camel aliases and saves canonical kebab keys without legacy duplicates on old servers', () => {
    useConfigStore.setState({ config: normalizeConfigResponse({}) });
    const yaml = [
      'usage-statistics-enabled: true',
      'usageStatisticsPersistenceEnabled: false',
      'usageStatisticsPersistIntervalSeconds: 15',
      'usageStatisticsDetailRetentionDays: 7',
      'usageStatisticsMaxStorageMegabytes: 256',
      'logsMaxTotalSizeMb: 128',
      'logsRetentionDays: 3',
      '',
    ].join('\n');
    const { result } = renderHook(() => useVisualConfig());

    act(() => {
      expect(result.current.loadVisualValuesFromYaml(yaml)).toEqual({ ok: true });
    });
    expect(result.current.visualValues).toMatchObject({
      usageStatisticsPersistenceEnabled: false,
      usageStatisticsPersistIntervalSeconds: '15',
      usageStatisticsDetailRetentionDays: '7',
      usageStatisticsMaxStorageMegabytes: '256',
      logsMaxTotalSizeMb: '128',
      logsRetentionDays: '3',
    });

    act(() => {
      result.current.setVisualValues({
        usageStatisticsPersistenceEnabled: true,
        usageStatisticsDetailRetentionDays: '14',
      });
    });
    const saved = parseYaml(result.current.applyVisualChangesToYaml(yaml)) as Record<
      string,
      unknown
    >;
    expect(saved).toMatchObject({
      'usage-statistics-persistence-enabled': true,
      'usage-statistics-persist-interval-seconds': 15,
      'usage-statistics-detail-retention-days': 14,
      'usage-statistics-max-storage-megabytes': 256,
      'logs-max-total-size-mb': 128,
      'logs-retention-days': 3,
    });
    for (const alias of [
      'usageStatisticsPersistenceEnabled',
      'usageStatisticsPersistIntervalSeconds',
      'usageStatisticsDetailRetentionDays',
      'usageStatisticsMaxStorageMegabytes',
      'logsMaxTotalSizeMb',
      'logsRetentionDays',
    ]) {
      expect(Object.keys(saved)).not.toContain(alias);
    }
  });

  test('keeps legacy persistence enabled by default and rejects negative policies', () => {
    useConfigStore.setState({ config: normalizeConfigResponse({}) });
    const { result } = renderHook(() => useVisualConfig());
    act(() => {
      result.current.loadVisualValuesFromYaml('usage-statistics-enabled: true\n');
    });
    expect(result.current.visualValues.usageStatisticsPersistenceEnabled).toBe(true);

    const values = {
      ...DEFAULT_VISUAL_VALUES,
      logsRetentionDays: '-1',
      usageStatisticsDetailRetentionDays: '-2',
      usageStatisticsMaxStorageMegabytes: '-3',
    };
    expect(getVisualConfigValidationErrors(values)).toMatchObject({
      logsRetentionDays: 'non_negative_integer',
      usageStatisticsDetailRetentionDays: 'non_negative_integer',
      usageStatisticsMaxStorageMegabytes: 'non_negative_integer',
    });
  });

  test('indexes the complete storage policy in configuration search', () => {
    const usage = CONFIG_SEARCH_DEFINITIONS.find((item) => item.id === 'config-usage-statistics');
    const logs = CONFIG_SEARCH_DEFINITIONS.find((item) => item.id === 'config-logging');
    expect(usage?.yamlKeys).toEqual(
      expect.arrayContaining([
        'usage-statistics-persistence-enabled',
        'usage-statistics-detail-retention-days',
        'usage-statistics-max-storage-megabytes',
      ])
    );
    expect(logs?.yamlKeys).toContain('logs-retention-days');
  });

  test('normalizes missing and malformed management snapshots without NaN values', () => {
    expect(normalizeStartupStatus({ phase: 'ready', ready: true, stages: null })).toMatchObject({
      phase: 'ready',
      status: 'ready',
      ready: true,
      degraded: false,
      issues: [],
      stages: [],
    });
    const history = normalizeStorageHistory({
      usage: { detail_count: '12', meta: { total_requests: '90' }, storage: null },
      logs: { storage: { file_count: '3', total_bytes: '4096' } },
    });
    expect(history.usage.detail_count).toBe(12);
    expect(history.usage.total_requests).toBe(90);
    expect(history.usage.storage.total_bytes).toBe(0);
    expect(history.usage.prune_tasks).toEqual({ active: null, recent: [] });
    expect(history.logs.storage.file_count).toBe(3);
    expect(history.logs.storage.total_bytes).toBe(4096);
  });

  test('normalizes degraded startup reports and asynchronous cleanup tasks safely', () => {
    expect(
      normalizeStartupStatus({
        phase: 'ready',
        status: 'degraded',
        ready: true,
        degraded: true,
        issues: [{ stage: 'auth_store_load', code: 'auth_records_skipped', severity: 'warning' }],
        stages: [{ name: 'auth_store_load', skipped: '3' }],
      })
    ).toMatchObject({
      status: 'degraded',
      degraded: true,
      issues: [{ code: 'auth_records_skipped' }],
      stages: [{ skipped: 3 }],
    });
    expect(
      normalizeUsagePruneTask({
        task_id: 'task-1',
        status: 'running',
        policy: { older_than_days: '7', max_storage_megabytes: '128' },
        processed: '12',
      })
    ).toMatchObject({
      task_id: 'task-1',
      status: 'running',
      policy: { older_than_days: 7, max_storage_megabytes: 128 },
      processed: 12,
      safe_error_code: '',
    });
  });

  test('blocks management mutations only for known non-ready startup states', () => {
    const initializing = normalizeStartupStatus({ status: 'initializing', ready: false });
    const failed = normalizeStartupStatus({ status: 'failed', ready: false });
    const degraded = normalizeStartupStatus({ status: 'degraded', ready: true, degraded: true });
    expect(startupMutationsBlocked(initializing)).toBe(true);
    expect(startupMutationsBlocked(failed)).toBe(true);
    expect(startupMutationsBlocked(degraded)).toBe(false);
    expect(startupMutationsBlocked(null)).toBe(false);
  });

  test('ships configuration and management copy in every supported locale', () => {
    for (const locale of [enLocale, ruLocale, zhCNLocale, zhTWLocale]) {
      const system = locale.config_management.visual.sections.system;
      expect(system.usage_statistics_memory_max_details).toBeTruthy();
      expect(system.usage_statistics_memory_max_details_desc).toBeTruthy();
      expect(system.usage_statistics_memory_retention_days).toBeTruthy();
      expect(system.usage_statistics_memory_retention_days_desc).toContain('24');
      expect(system.usage_memory_upgrade).toBeTruthy();
      expect(locale.observability_workspace.memory_policy).toBeTruthy();
      expect(locale.system_info.history_storage.no_expiry).toBeTruthy();
      expect(locale.config_management.visual.validation.integer_range_0_36500).toBeTruthy();
      expect(locale.config_management.visual.validation.integer_range_0_2147483647).toBeTruthy();
      expect(system.usage_statistics_persistence).toBeTruthy();
      expect(system.usage_statistics_retention_days).toBeTruthy();
      expect(system.usage_statistics_max_storage).toBeTruthy();
      expect(system.logs_retention_days).toBeTruthy();
      expect(locale.dashboard.usage_statistics_shutdown_only).toBeTruthy();
      expect(locale.system_info.startup.title).toBeTruthy();
      expect(locale.system_info.startup.global.degraded.title).toBeTruthy();
      expect(locale.system_info.history_storage.cleanup_usage).toBeTruthy();
      expect(locale.system_info.history_storage.usage_storage_caveat).toBeTruthy();
      expect(locale.system_info.history_storage.task_status.running).toBeTruthy();
    }
  });
});
