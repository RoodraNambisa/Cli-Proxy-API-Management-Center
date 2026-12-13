import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveCodexPlanType } from '@/utils/quota';
import {
  getAuthFileStatusMessage,
  hasAuthFileStatusMessage,
  normalizeProviderKey,
  parsePriorityValue,
} from '../constants';
import {
  ALL_PLAN_FILTER,
  ALL_PRIORITY_FILTER,
  normalizeAuthFilePriorityFilter,
  getAvailablePlanFilters,
  getAvailablePriorityFilters,
  matchesAuthFilePlanFilter,
  matchesAuthFileRecovery,
  matchesAuthFilePriorityFilter,
} from '../linkedFilters';
import { RECOVERY_STATES, type CredentialDesk } from './useCredentialDesk';
import type { UseAuthFilesDataResult } from './useAuthFilesData';

const escapeWildcardSearchSegment = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildWildcardSearch = (value: string): RegExp | null => {
  if (!value.includes('*')) return null;
  const pattern = value.split('*').map(escapeWildcardSearchSegment).join('.*');
  return new RegExp(pattern, 'i');
};

const stringifySearchValue = (value: unknown): string => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

export function useCredentialResults(
  desk: CredentialDesk,
  {
    files,
    filesTotal,
    filesFacets,
    filesPagination,
    filesLoadedAtMs,
  }: Pick<
    UseAuthFilesDataResult,
    'files' | 'filesTotal' | 'filesFacets' | 'filesPagination' | 'filesLoadedAtMs'
  >,
  serverPagination: boolean
) {
  const { t } = useTranslation();
  const { page, pageSize, source, sortMode, fillOrderSupported, sourceUnavailable } = desk;
  const {
    filter,
    problemOnly,
    enabledOnly,
    disabledOnly,
    recoveryFilter,
    priorityFilter,
    planFilter,
    search,
  } = desk.filters;
  const sourceFiles = useMemo(() => {
    if (sourceUnavailable) return [];
    if (serverPagination || source === 'all') return files;
    return files.filter(
      (file) => (file.config_ref || file.entry_kind === 'api' ? 'api' : 'file') === source
    );
  }, [files, serverPagination, source, sourceUnavailable]);
  const existingTypes = useMemo(() => {
    const types = new Set<string>(['all']);
    if (serverPagination) {
      filesFacets?.providers?.forEach((facet) => types.add(facet.value));
    } else {
      sourceFiles.forEach((file) => {
        if (file.type) {
          types.add(file.type);
        }
      });
    }
    types.add(filter);
    return Array.from(types);
  }, [filter, sourceFiles, filesFacets?.providers, serverPagination]);

  const filesMatchingStatusFilters = useMemo(
    () =>
      serverPagination
        ? files
        : sourceFiles.filter((file) => {
            if (problemOnly && !hasAuthFileStatusMessage(file)) return false;
            if (enabledOnly && file.disabled === true) return false;
            if (disabledOnly && file.disabled !== true) return false;
            return matchesAuthFileRecovery(file, recoveryFilter);
          }),
    [disabledOnly, enabledOnly, files, sourceFiles, problemOnly, recoveryFilter, serverPagination]
  );

  const availablePlanFilters = useMemo(
    () =>
      serverPagination
        ? (filesFacets?.plans?.map((facet) => facet.value) ?? [])
        : getAvailablePlanFilters(filesMatchingStatusFilters, priorityFilter),
    [filesFacets?.plans, filesMatchingStatusFilters, priorityFilter, serverPagination]
  );

  const planFilterOptions = useMemo(() => {
    return [
      { value: ALL_PLAN_FILTER, label: t('auth_files.plan_filter_all') },
      ...Array.from(new Set([...availablePlanFilters, planFilter]))
        .filter((plan) => plan !== ALL_PLAN_FILTER)
        .map((planType) => {
          const key = `codex_quota.plan_${planType}`;
          const translated = t(key);
          return {
            value: planType,
            label: translated === key ? planType : translated,
          };
        }),
    ];
  }, [availablePlanFilters, planFilter, t]);

  const availablePriorityFilters = useMemo(
    () =>
      serverPagination
        ? [
            ...new Set(
              filesFacets?.priorities?.map((facet) =>
                normalizeAuthFilePriorityFilter(facet.value)
              ) ?? []
            ),
          ].sort((a, b) => Number(b) - Number(a))
        : getAvailablePriorityFilters(filesMatchingStatusFilters),
    [filesFacets?.priorities, filesMatchingStatusFilters, serverPagination]
  );

  const priorityFilterOptions = useMemo(() => {
    return [
      { value: ALL_PRIORITY_FILTER, label: t('auth_files.priority_filter_all') },
      ...Array.from(new Set([...availablePriorityFilters, priorityFilter]))
        .filter((priority) => priority !== ALL_PRIORITY_FILTER)
        .map((priority) => ({
          value: priority,
          label: t('auth_files.priority_filter_value', { priority }),
        })),
    ];
  }, [availablePriorityFilters, priorityFilter, t]);

  const recoveryFilterOptions = useMemo(
    () => [
      { value: 'all', label: t('auth_files.chatgpt_web_recovery_filter_all') },
      ...RECOVERY_STATES.map((state) => ({
        value: state,
        label: t(`auth_files.chatgpt_web_recovery_states.${state}`),
      })),
    ],
    [t]
  );

  const changePriority = (value: string) => {
    const priority = value || ALL_PRIORITY_FILTER;
    const resetPlan =
      planFilter !== ALL_PLAN_FILTER &&
      (serverPagination ||
        !getAvailablePlanFilters(filesMatchingStatusFilters, priority).includes(planFilter));
    desk.update({ priorityFilter: priority, planFilter: resetPlan ? ALL_PLAN_FILTER : planFilter });
  };
  const sortOptions = useMemo(
    () => [
      { value: 'default', label: t('auth_files.sort_default') },
      { value: 'az', label: t('auth_files.sort_az') },
      { value: 'priority', label: t('auth_files.sort_priority') },
      ...(fillOrderSupported ? [{ value: 'fill-order', label: t('fill_order.title') }] : []),
    ],
    [t, fillOrderSupported]
  );

  const typeCounts = useMemo<Partial<Record<string, number>>>(() => {
    if (!filesLoadedAtMs || sourceUnavailable) return {};
    if (serverPagination) {
      const counts: Record<string, number> = {};
      const providers = filesFacets?.providers;
      if (!providers?.length) {
        // A filtered total cannot tell us how many records other providers have.
        counts[filter] = filesTotal;
        return counts;
      }
      counts.all = 0;
      providers.forEach((facet) => {
        counts[facet.value] = facet.count;
        counts.all += facet.count;
      });
      return counts;
    }
    const counts: Record<string, number> = { all: filesMatchingStatusFilters.length };
    filesMatchingStatusFilters.forEach((file) => {
      if (!file.type) return;
      counts[file.type] = (counts[file.type] || 0) + 1;
    });
    return counts;
  }, [
    filesFacets?.providers,
    filesMatchingStatusFilters,
    filesLoadedAtMs,
    filesTotal,
    filter,
    serverPagination,
    sourceUnavailable,
  ]);

  const normalizedSearch = serverPagination ? '' : search.trim();
  const wildcardSearch = useMemo(() => buildWildcardSearch(normalizedSearch), [normalizedSearch]);

  const filtered = useMemo(() => {
    if (serverPagination) return sourceFiles;
    const normalizedTerm = normalizedSearch.toLowerCase();

    return filesMatchingStatusFilters.filter((item) => {
      const matchType = filter === 'all' || item.type === filter;
      const itemPlanType = resolveCodexPlanType(item);
      const matchPlan = matchesAuthFilePlanFilter(item, planFilter);
      const matchPriority = matchesAuthFilePriorityFilter(item, priorityFilter);
      const matchSearch =
        !normalizedSearch ||
        [
          item.name,
          item.auth_index ?? item.authIndex,
          item.display_name,
          item.config_ref?.parent_name,
          item.email,
          item.type,
          item.provider,
          itemPlanType,
          item.status,
          item.note,
          item.error,
          item['error_message'],
          item['last_error'],
          item.lastError,
          item.account_info_recovery_state,
          item.account_info_recovery_stop_reason,
          item.account_info_last_failure,
          getAuthFileStatusMessage(item),
        ].some((value) => {
          const content = stringifySearchValue(value);
          return wildcardSearch
            ? wildcardSearch.test(content)
            : content.toLowerCase().includes(normalizedTerm);
        });
      return matchType && matchPlan && matchPriority && matchSearch;
    });
  }, [
    filesMatchingStatusFilters,
    sourceFiles,
    filter,
    normalizedSearch,
    planFilter,
    priorityFilter,
    wildcardSearch,
    serverPagination,
  ]);

  const sorted = useMemo(() => {
    if (serverPagination) return sourceFiles;
    const copy = [...filtered];
    if (sortMode === 'default') {
      copy.sort((a, b) => {
        const providerA = normalizeProviderKey(String(a.provider ?? a.type ?? 'unknown'));
        const providerB = normalizeProviderKey(String(b.provider ?? b.type ?? 'unknown'));
        const providerCompare = providerA.localeCompare(providerB);
        if (providerCompare !== 0) return providerCompare;
        return a.name.localeCompare(b.name);
      });
    } else if (sortMode === 'az') {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortMode === 'fill-order') {
      copy.sort((a, b) => {
        const priority =
          (parsePriorityValue(b.priority) ?? 0) - (parsePriorityValue(a.priority) ?? 0);
        if (priority) return priority;
        const left = BigInt(a.fill_order?.position ?? '0');
        const right = BigInt(b.fill_order?.position ?? '0');
        return left < right ? -1 : left > right ? 1 : 0;
      });
    } else if (sortMode === 'priority') {
      copy.sort((a, b) => {
        const pa = parsePriorityValue(a.priority ?? a['priority']) ?? 0;
        const pb = parsePriorityValue(b.priority ?? b['priority']) ?? 0;
        return pb - pa; // 高优先级排前面
      });
    }
    return copy;
  }, [sourceFiles, filtered, serverPagination, sortMode]);

  const totalPages = serverPagination
    ? Math.max(1, Number(filesPagination?.total_pages) || 1)
    : Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = serverPagination
    ? Math.min(Number(filesPagination?.page) || page, totalPages)
    : Math.min(page, totalPages);
  const start = serverPagination ? 0 : (currentPage - 1) * pageSize;
  const pageItems = useMemo(
    () => (serverPagination ? sorted : sorted.slice(start, start + pageSize)),
    [pageSize, serverPagination, sorted, start]
  );

  return {
    existingTypes,
    typeCounts,
    planFilterOptions,
    priorityFilterOptions,
    recoveryFilterOptions,
    sortOptions,
    changePriority,
    sorted,
    currentPage,
    totalPages,
    pageItems,
    count: sourceUnavailable ? 0 : serverPagination ? filesTotal : sorted.length,
  };
}

export type CredentialResults = ReturnType<typeof useCredentialResults>;
