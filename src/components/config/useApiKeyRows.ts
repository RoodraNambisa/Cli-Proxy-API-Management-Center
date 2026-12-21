import { useContext, useEffect, useMemo } from 'react';
import type { TFunction } from 'i18next';
import { KeyGroupSession } from '@/components/config/KeyGroupSession';
import { useTrafficBatch } from '@/features/traffic/useTraffic';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import type { ClientApiKeyGroup } from '@/types/config';
import { maskApiKey } from '@/utils/format';
import { useApiKeyPage } from './useApiKeyPage';

export function apiKeyStateValue<T>(
  state: Record<string, T> | undefined,
  key: string
): T | undefined {
  return state && Object.prototype.hasOwnProperty.call(state, key) ? state[key] : undefined;
}

type RowSource = {
  keyIds: Record<string, string>;
  serverKeys: ReadonlySet<string>;
  lastUsed?: Record<string, string>;
  admissionSupported: boolean;
  availablePriorities?: number[];
  priorityGroups: Record<string, ClientApiKeyGroup>;
  providerGroups: Record<string, string[]>;
  providerGroupsLoaded: boolean;
  providerGroupsError: string;
  providerGroupsUnsupported: boolean;
};

export function useApiKeyRows(
  apiKeys: string[],
  names: Record<string, string> | undefined,
  active: boolean,
  {
    keyIds,
    serverKeys,
    lastUsed,
    admissionSupported,
    availablePriorities,
    priorityGroups,
    providerGroups,
    providerGroupsLoaded,
    providerGroupsError,
    providerGroupsUnsupported,
  }: RowSource,
  t: TFunction
) {
  const currentNames = useMemo(
    () =>
      names ??
      Object.fromEntries(
        Object.values(priorityGroups)
          .filter((group) => group.name)
          .map((group) => [group.apiKey, group.name!])
      ),
    [names, priorityGroups]
  );
  const nameForKey = (key: string) => apiKeyStateValue(currentNames, key) ?? '';
  const list = useApiKeyPage(apiKeys, currentNames);
  const { setPending, updates, conflict } = useContext(KeyGroupSession);
  useEffect(() => {
    setPending?.(list.drafts.size);
  }, [setPending, list.drafts.size]);
  const traffic = useTrafficBatch(
    'api-keys',
    list.visibleIndexes.flatMap((index) => {
      const id = apiKeyStateValue(keyIds, apiKeys[index]);
      return id ? [id] : [];
    }),
    active && admissionSupported
  );
  const { runtime: baseProviderOptions } = useChannelProviders();

  const providerOptions = useMemo(() => {
    const options = [...baseProviderOptions];
    const known = new Set(options.map((option) => option.value));
    Object.values(providerGroups).forEach((providers) => {
      providers.forEach((provider) => {
        if (known.has(provider)) return;
        known.add(provider);
        options.push({ value: provider, label: provider });
      });
    });
    return options;
  }, [baseProviderOptions, providerGroups]);

  // Build summaries only for visible rows and drafts kept mounted by useApiKeyPage.
  function describeRow(index: number) {
    const key = apiKeys[index];
    const keyLastUsed = apiKeyStateValue(lastUsed, key);
    const keyProviders = apiKeyStateValue(providerGroups, key) ?? [];
    const keyPriorities = apiKeyStateValue(priorityGroups, key);
    const title =
      nameForKey(key) || `${t('config_management.visual.api_keys.input_label')} #${index + 1}`;
    const restrictionsKnown =
      providerGroupsLoaded &&
      !providerGroupsError &&
      !providerGroupsUnsupported &&
      serverKeys.has(key);
    const providers =
      keyProviders.length === 0
        ? t('config_management.visual.api_keys.provider_unrestricted')
        : keyProviders
            .map(
              (provider) =>
                providerOptions.find((option) => option.value === provider)?.label ?? provider
            )
            .join(', ');

    return {
      keyProviders,
      keyPriorities,
      summary: {
        title,
        hidden: !list.visible.has(index),
        reveal: list.filterDrafts ? 1 : undefined,
        pending: list.drafts.has(key),
        maskedKey: maskApiKey(key),
        providers: restrictionsKnown ? providers : undefined,
        lastUsed: keyLastUsed,
        usageAvailable: Boolean(lastUsed),
        limits:
          restrictionsKnown && (availablePriorities !== undefined || admissionSupported)
            ? {
                allowedPriorities: keyPriorities?.allowedPriorities,
                excludedPriorities: keyPriorities?.excludedPriorities,
                concurrencyLimit: keyPriorities?.concurrencyLimit,
                rpmLimit: keyPriorities?.rpmLimit,
                admissionSupported,
              }
            : undefined,
      },
    };
  }

  return {
    list,
    currentNames,
    nameForKey,
    describeRow,
    providerOptions,
    traffic,
    updates,
    conflict,
  };
}
