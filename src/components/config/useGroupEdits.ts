import { useState, type ContextType } from 'react';
import type { TFunction } from 'i18next';
import type { useNotificationStore } from '@/stores/useNotificationStore';
import type { ClientApiKeyGroup } from '@/types/config';
import { apiKeyStateValue } from './keyGroupState';
import { KeyGroupSession, KeyUpdateInterrupted } from './KeyGroupSession';
import type { ApiKeyPriorityField } from './ApiKeyPriorityFields';
import type { useKeyGroupSnapshot } from './useKeyGroupSnapshot';

type Updates = ContextType<typeof KeyGroupSession>['updates'];
type Snapshot = ReturnType<typeof useKeyGroupSnapshot>;
type Feedback = {
  t: TFunction;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
};

export function useGroupEdits(
  {
    providerGroupsLoading,
    priorityGroups,
    serverKeys,
    targetingSupported,
    targetOptionsSupported,
    guardOptionsSupported,
    availablePriorities,
    owner,
    applyGroup,
  }: Snapshot,
  updates: Updates,
  { t, showNotification }: Feedback
) {
  const [pending, setPending] = useState<{ owner: typeof owner; apiKey: string }>();
  const providerGroupUpdating = pending?.owner === owner ? pending.apiKey : null;
  const commit = async (
    apiKey: string,
    change: Partial<ClientApiKeyGroup>,
    send: () => Promise<unknown>,
    notice?: 'priority' | 'provider'
  ) => {
    if (providerGroupsLoading || !serverKeys.has(apiKey)) return false;
    const operation = owner.begin('exclusive');
    if (!operation) return false;
    setPending({ owner, apiKey });
    try {
      await send();
      if (!operation.current()) return false;
      applyGroup(apiKey, change);
      if (notice)
        showNotification(t(`config_management.visual.api_keys.${notice}_saved`), 'success');
      return true;
    } catch (error) {
      if (!operation.current() || error instanceof KeyUpdateInterrupted) return false;
      const message = error instanceof Error ? error.message : '';
      showNotification(
        notice
          ? t(`config_management.visual.api_keys.${notice}_save_failed`, { message })
          : message || t('credential_target.failed'),
        'error'
      );
      return false;
    } finally {
      if (operation.finish()) setPending(undefined);
    }
  };
  const handleProviderToggle = (apiKey: string, provider: string, checked: boolean) => {
    const current = apiKeyStateValue(priorityGroups, apiKey)?.providers ?? [];
    const providers = checked
      ? Array.from(new Set([...current, provider]))
      : current.filter((entry) => entry !== provider);
    return commit(apiKey, { providers }, () => updates.updateGroup(apiKey, providers), 'provider');
  };
  const handleTargetingChange = (apiKey: string, enabled: boolean) => {
    if (targetingSupported)
      return commit(apiKey, { allowCredentialTargeting: enabled }, () =>
        updates.updateCredentialTargeting(apiKey, enabled)
      );
  };
  const handleTargetOptionChange = (
    apiKey: string,
    field: Parameters<Updates['updateCredentialTargetOption']>[1],
    enabled: boolean
  ) => {
    if (
      !targetOptionsSupported ||
      (field === 'credentialTargetResponseGuard' && !guardOptionsSupported)
    )
      return;
    return commit(apiKey, { [field]: enabled }, () =>
      updates.updateCredentialTargetOption(apiKey, field, enabled)
    );
  };
  const handlePriorityChange = async (
    apiKey: string,
    field: ApiKeyPriorityField,
    values: number[]
  ) => {
    if (!availablePriorities) return false;
    return commit(
      apiKey,
      { [field]: values },
      () => updates.updatePriorities(apiKey, field, values),
      'priority'
    );
  };
  return {
    providerGroupUpdating,
    applyGroup,
    handleProviderToggle,
    handleTargetingChange,
    handleTargetOptionChange,
    handlePriorityChange,
  };
}
