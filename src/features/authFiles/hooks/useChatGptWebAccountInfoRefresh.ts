import { managementErrorStatus } from '@/utils/managementError';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { accountInfoRefreshSummary, apiClient, chatGptWebApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { ChatGptWebAccountInfoRefreshResult, ChatGptWebAccountInfoRefreshTask } from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';
import {
  clearChatGptWebAccountInfoUnsupported,
  isChatGptWebAccountInfoUnsupported,
  markChatGptWebAccountInfoUnsupported,
  subscribeChatGptWebAccountInfoCapability,
} from '@/features/chatgptWeb/accountInfoCapability';
import { credentialChanged } from '../credentialChange';
import { CredentialSelectionChanged, selectedRevisions } from '@/domain/credentials/selection';
import type { AuthFileItem } from '@/types';
import { useChatGptWebRefreshTasks, type RefreshTaskControl } from './useChatGptWebRefreshTasks';

const AUTO_REFRESH_DEBOUNCE_MS = 300;

type UseChatGptWebAccountInfoRefreshOptions = {
  active: boolean;
  disabled: boolean;
  automaticRefreshEnabled?: boolean;
  connectionGenerationKey?: string;
  visibleScopeKey?: string;
  visibleNames?: string[];
  selectedNames: string[];
  selectedFiles?: AuthFileItem[];
  reloadFiles: () => Promise<unknown>;
};

type Availability = Required<
  Pick<
    UseChatGptWebAccountInfoRefreshOptions,
    'active' | 'disabled' | 'automaticRefreshEnabled' | 'connectionGenerationKey'
  >
>;
type ManualReset = 'unmount' | 'inactive' | 'connection' | 'unsupported';
type RefreshRun = RefreshTaskControl & { isLifecycleCurrent: () => boolean };

function useRefreshLifecycle(
  { active, disabled, automaticRefreshEnabled, connectionGenerationKey }: Availability,
  reloadFiles: () => Promise<unknown>,
  resetManual: (reason: ManualReset) => void
) {
  const { abortActiveRuns, dispose, runRefresh } = useChatGptWebRefreshTasks(reloadFiles);
  const mountedRef = useRef(true);
  const activeRef = useRef(active);
  const disabledRef = useRef(disabled);
  const automaticRefreshEnabledRef = useRef(automaticRefreshEnabled);
  const lifecycleGenerationRef = useRef(0);
  const connectionGenerationKeyRef = useRef(connectionGenerationKey);
  const previousConnectionRef = useRef(connectionGenerationKey);
  const initiallyUnsupported = isChatGptWebAccountInfoUnsupported(connectionGenerationKey);
  const [unsupported, setUnsupported] = useState(initiallyUnsupported);
  const unsupportedRef = useRef(initiallyUnsupported);

  // Publish only committed inputs, before passive effects and pending requests resume.
  useLayoutEffect(() => {
    activeRef.current = active;
    disabledRef.current = disabled;
    automaticRefreshEnabledRef.current = automaticRefreshEnabled;
    connectionGenerationKeyRef.current = connectionGenerationKey;
  }, [active, disabled, automaticRefreshEnabled, connectionGenerationKey]);

  const isUnsupported = useCallback(() => unsupportedRef.current, []);
  const synchronizeUnsupported = useCallback(
    (next: boolean) => {
      if (unsupportedRef.current === next) return;
      unsupportedRef.current = next;
      if (next) abortActiveRuns();
      if (mountedRef.current) {
        if (next) resetManual('unsupported');
        setUnsupported(next);
      }
    },
    [abortActiveRuns, resetManual]
  );

  const updateCapability = useCallback(
    (nextUnsupported: boolean) => {
      const key = connectionGenerationKeyRef.current;
      if (nextUnsupported) markChatGptWebAccountInfoUnsupported(key);
      else clearChatGptWebAccountInfoUnsupported(key);
      // Empty generation keys and unchanged cache entries do not emit a change.
      synchronizeUnsupported(nextUnsupported);
    },
    [synchronizeUnsupported]
  );

  const createRun = useCallback(
    (isVisibleScopeCurrent?: () => boolean): RefreshRun => {
      const lifecycleGeneration = lifecycleGenerationRef.current;
      const runConnectionGenerationKey = connectionGenerationKeyRef.current;
      const connection = apiClient.captureConnection();
      const abortController = new AbortController();
      const isLifecycleCurrent = () =>
        mountedRef.current &&
        activeRef.current &&
        !disabledRef.current &&
        lifecycleGenerationRef.current === lifecycleGeneration &&
        connectionGenerationKeyRef.current === runConnectionGenerationKey;
      return {
        connection,
        abortController,
        setUnsupported: updateCapability,
        isLifecycleCurrent,
        isCurrent: () =>
          !abortController.signal.aborted &&
          isLifecycleCurrent() &&
          !unsupportedRef.current &&
          (!isVisibleScopeCurrent ||
            (automaticRefreshEnabledRef.current && isVisibleScopeCurrent())),
      };
    },
    [updateCapability]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lifecycleGenerationRef.current += 1;
      resetManual('unmount');
      dispose();
    };
  }, [dispose, resetManual]);

  useEffect(() => {
    const key = connectionGenerationKeyRef.current;
    synchronizeUnsupported(isChatGptWebAccountInfoUnsupported(key));
    return subscribeChatGptWebAccountInfoCapability((changedKey, nextUnsupported) => {
      if (changedKey === connectionGenerationKeyRef.current)
        synchronizeUnsupported(nextUnsupported);
    });
  }, [synchronizeUnsupported]);

  useEffect(() => {
    if (active && !disabled) return;
    lifecycleGenerationRef.current += 1;
    resetManual('inactive');
    abortActiveRuns();
  }, [abortActiveRuns, active, disabled, resetManual]);

  useEffect(() => {
    if (previousConnectionRef.current === connectionGenerationKey) return;
    previousConnectionRef.current = connectionGenerationKey;
    const wasUnsupported = unsupportedRef.current;
    lifecycleGenerationRef.current += 1;
    resetManual('connection');
    abortActiveRuns();
    const cachedUnsupported = isChatGptWebAccountInfoUnsupported(
      connectionGenerationKeyRef.current
    );
    synchronizeUnsupported(cachedUnsupported);
    if (!active || disabled || !wasUnsupported || cachedUnsupported) return;

    const probeController = new AbortController();
    const probeConnection = apiClient.captureConnection();
    const isCurrent = () =>
      !probeController.signal.aborted &&
      mountedRef.current &&
      connectionGenerationKeyRef.current === connectionGenerationKey;
    void chatGptWebApi
      .getAccountInfo(probeConnection, probeController.signal)
      .then(() => {
        if (isCurrent() && activeRef.current && !disabledRef.current) updateCapability(false);
      })
      .catch((error) => {
        if (managementErrorStatus(error) === 404 && isCurrent()) updateCapability(true);
      });
    return () => probeController.abort();
  }, [
    abortActiveRuns,
    active,
    connectionGenerationKey,
    disabled,
    resetManual,
    synchronizeUnsupported,
    updateCapability,
  ]);

  return { runRefresh, createRun, abortActiveRuns, unsupported, isUnsupported };
}

function uniqueNames(names: string[]) {
  return Array.from(new Set(names.map((name) => name.trim()).filter(Boolean)));
}

function latestRefreshResults(tasks: ChatGptWebAccountInfoRefreshTask[]) {
  const latest = new Map<string, ChatGptWebAccountInfoRefreshResult>();
  for (const task of tasks) {
    for (const result of task.results ?? []) latest.set(result.name, result);
  }
  return latest;
}

type VisibleScope = {
  connection: string;
  key: string;
  names: Set<string>;
  refreshed: Set<string>;
};

function useVisibleAccountRefresh(
  { active, disabled, automaticRefreshEnabled, connectionGenerationKey }: Availability,
  visibleScopeKey: string,
  visibleNames: string[],
  {
    createRun,
    runRefresh,
    abortActiveRuns,
    unsupported,
  }: Pick<
    ReturnType<typeof useRefreshLifecycle>,
    'createRun' | 'runRefresh' | 'abortActiveRuns' | 'unsupported'
  >
) {
  const scopeRef = useRef<VisibleScope | null>(null);
  const visibleNamesKey = JSON.stringify(uniqueNames(visibleNames));

  useEffect(() => {
    if (!active) {
      scopeRef.current = null;
      return;
    }

    const names = JSON.parse(visibleNamesKey) as string[];
    // Freeze the first non-empty page. A reload can replace visible rows
    // without changing the scope and must not trigger a refresh cascade.
    if (
      !scopeRef.current ||
      scopeRef.current.key !== visibleScopeKey ||
      scopeRef.current.connection !== connectionGenerationKey
    ) {
      scopeRef.current = {
        connection: connectionGenerationKey,
        key: visibleScopeKey,
        names: new Set(names),
        refreshed: new Set(),
      };
    }
    const scope = scopeRef.current;
    if (scope.names.size === 0 && names.length > 0) scope.names = new Set(names);
    if (disabled || !automaticRefreshEnabled || unsupported) return;
    const pending = names.filter((name) => scope.names.has(name) && !scope.refreshed.has(name));
    if (pending.length === 0) return;

    let retired = false;
    let pendingRun: RefreshRun | undefined;
    const refreshAutomatically = async () => {
      if (retired) return;
      const run = createRun(() => !retired);
      if (!run.isCurrent()) return;
      pendingRun = run;
      try {
        const tasks = await runRefresh(pending, false, run);
        if (!run.isCurrent()) return;
        const latest = latestRefreshResults(tasks);
        for (const name of pending) {
          const result = latest.get(name);
          if (
            result?.status &&
            ['updated', 'unchanged', 'fresh', 'partial'].includes(result.status)
          ) {
            scope.refreshed.add(name);
          }
        }
      } catch {
        // The backend owns retry policy. A later scope refresh or manual action can try again.
      } finally {
        pendingRun = undefined;
      }
    };
    const timer = window.setTimeout(() => {
      void refreshAutomatically();
    }, AUTO_REFRESH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      retired = true;
      if (pendingRun) abortActiveRuns(pendingRun);
    };
  }, [
    abortActiveRuns,
    active,
    automaticRefreshEnabled,
    createRun,
    disabled,
    connectionGenerationKey,
    runRefresh,
    unsupported,
    visibleNamesKey,
    visibleScopeKey,
  ]);
}

function manualRefreshFeedback(
  names: string[],
  tasks: ChatGptWebAccountInfoRefreshTask[],
  t: TFunction
) {
  const latest = latestRefreshResults(tasks);
  const results = names
    .map((name) => latest.get(name))
    .filter((result): result is ChatGptWebAccountInfoRefreshResult => result !== undefined);
  const taskFailed = tasks.some((task) => {
    const { status } = accountInfoRefreshSummary(task);
    return status === 'failed' || status === 'completed_with_errors';
  });
  if (
    !taskFailed &&
    results.length === names.length &&
    results.every((result) => ['updated', 'unchanged', 'fresh'].includes(result.status))
  ) {
    return {
      message: t('auth_files.chatgpt_web_account_refresh_success', { count: names.length }),
      type: 'success',
    } as const;
  }
  if (results.some((result) => result.status === 'partial')) {
    return {
      message: t('auth_files.chatgpt_web_account_refresh_partial'),
      type: 'warning',
    } as const;
  }
  if (taskFailed || results.some((result) => result.status !== 'canceled')) {
    return { message: t('auth_files.chatgpt_web_account_refresh_failed'), type: 'error' } as const;
  }
  return null;
}

export function useChatGptWebAccountInfoRefresh({
  active,
  disabled,
  automaticRefreshEnabled = true,
  connectionGenerationKey = '',
  visibleScopeKey = '',
  visibleNames = [],
  selectedNames,
  selectedFiles,
  reloadFiles,
}: UseChatGptWebAccountInfoRefreshOptions) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const manualRun = useRef<RefreshRun | null>(null);
  const [manualRefreshingNames, setManualRefreshingNames] = useState<string[]>([]);
  const [manualLiveMessage, setManualLiveMessage] = useState('');
  const resetManual = useCallback((reason: ManualReset) => {
    // A missing route stops progress, but its originating run still owns the warning.
    if (reason !== 'unsupported') manualRun.current = null;
    if (reason !== 'unmount') setManualRefreshingNames([]);
    if (reason === 'connection') setManualLiveMessage('');
  }, []);

  const availability = { active, disabled, automaticRefreshEnabled, connectionGenerationKey };
  const lifecycle = useRefreshLifecycle(availability, reloadFiles, resetManual);
  const { createRun, runRefresh, unsupported, isUnsupported } = lifecycle;
  useVisibleAccountRefresh(availability, visibleScopeKey, visibleNames, lifecycle);

  const refreshNames = useCallback(
    async (names: string[], files?: AuthFileItem[]) => {
      const targetNames = uniqueNames(names);
      if (manualRun.current || !active || disabled || isUnsupported() || targetNames.length === 0)
        return;
      const control = createRun();
      manualRun.current = control;
      setManualLiveMessage('');
      setManualRefreshingNames(targetNames);
      try {
        const revisions = files
          ? (selectedRevisions(targetNames, new Map(files.map((file) => [file.name, file]))) ??
            null)
          : undefined;
        const tasks = await runRefresh(targetNames, true, control, revisions);
        if (!control.isCurrent() || tasks.length === 0) return;
        const feedback = manualRefreshFeedback(targetNames, tasks, t);
        if (feedback) {
          setManualLiveMessage(feedback.message);
          showNotification(feedback.message, feedback.type);
        }
      } catch (error) {
        if (!control.isLifecycleCurrent() || manualRun.current !== control) return;
        if (credentialChanged(error) || error instanceof CredentialSelectionChanged) {
          const message = t('credential_desk.edit_changed');
          setManualLiveMessage(message);
          showNotification(message, 'warning');
          return;
        }
        const routeUnsupported = isUnsupported();
        const message = routeUnsupported
          ? t('auth_files.chatgpt_web_account_refresh_unsupported')
          : `${t('auth_files.chatgpt_web_account_refresh_failed')}: ${getChatGptWebErrorMessage(error, t)}`;
        setManualLiveMessage(message);
        showNotification(message, routeUnsupported ? 'warning' : 'error');
      } finally {
        if (manualRun.current === control) {
          manualRun.current = null;
          setManualRefreshingNames([]);
        }
      }
    },
    [active, createRun, disabled, isUnsupported, runRefresh, showNotification, t]
  );

  const refreshSelected = useCallback(async () => {
    await refreshNames(selectedNames, selectedFiles);
  }, [refreshNames, selectedNames, selectedFiles]);

  return {
    manualRefreshing: manualRefreshingNames.length > 0,
    manualRefreshingNames,
    manualLiveMessage,
    unsupported,
    refreshNames,
    refreshSelected,
  };
}
