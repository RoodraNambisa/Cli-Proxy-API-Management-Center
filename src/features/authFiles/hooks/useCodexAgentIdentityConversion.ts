import type { AuthFileItem } from '@/types';
import {
  captureTargets,
  selectedTargets,
  targetsMatch,
  unchangedNames,
  retryableSource,
} from '../selectionTargets';
import { selectedRevisions } from '@/domain/credentials/selection';
import { useCredentialTask } from './useCredentialTask';
import { useCredentialActionScope } from './useAuthFilesList';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { codexAgentIdentityApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { CodexAgentIdentityTask, CodexAuthMode } from '@/types';
import { isCodexAgentIdentityTaskTerminal } from '@/types';

export type CodexAgentIdentityConversionSource = 'names' | 'access_tokens';

export type CodexAgentIdentityConversionState = {
  open: boolean;
  source: CodexAgentIdentityConversionSource;
  names: string[];
  approved?: ReadonlyMap<string, string>;
  targetMode: CodexAuthMode;
  accessTokenText: string;
  task: CodexAgentIdentityTask | null;
  starting: boolean;
  refreshing: boolean;
  canceling: boolean;
};

export type UseCodexAgentIdentityConversionOptions = {
  files?: AuthFileItem[];
  loadFiles: () => Promise<void>;
  deselectAll: () => void;
  replaceSelection: (names: string[]) => void;
};

const createInitialState = (): CodexAgentIdentityConversionState => ({
  open: false,
  source: 'names',
  names: [],
  targetMode: 'agentIdentity',
  accessTokenText: '',
  task: null,
  starting: false,
  refreshing: false,
  canceling: false,
});

const normalizeNames = (names: string[]): string[] =>
  Array.from(new Set(names.map((name) => String(name ?? '').trim()).filter(Boolean)));

const parseAccessTokens = (value: string): string[] =>
  Array.from(
    new Set(
      value
        .split(/\r?\n/)
        .map((token) => token.trim())
        .filter(Boolean)
    )
  );

const taskStatusRank = (status: string): number => {
  if (status === 'queued') return 0;
  if (status === 'running') return 1;
  if (status === 'canceling') return 2;
  return isCodexAgentIdentityTaskTerminal(status) ? 3 : 1;
};

const isOlderTaskSnapshot = (
  current: CodexAgentIdentityTask | null,
  next: CodexAgentIdentityTask
): boolean => {
  if (!current || current.id !== next.id) return false;
  const currentRank = taskStatusRank(current.status);
  const nextRank = taskStatusRank(next.status);
  if (nextRank !== currentRank) return nextRank < currentRank;
  return (
    next.status === current.status &&
    Number(next.progress_percent) < Number(current.progress_percent)
  );
};

export function useCodexAgentIdentityConversion(options: UseCodexAgentIdentityConversionOptions) {
  const { loadFiles, deselectAll, replaceSelection, files } = options;
  const { t } = useTranslation();
  const showNotification = useNotificationStore((store) => store.showNotification);
  const [state, setState] = useState<CodexAgentIdentityConversionState>(createInitialState);
  const taskRef = useRef<CodexAgentIdentityTask | null>(null);
  const handledTaskIdRef = useRef('');
  const isCurrent = useCredentialActionScope();
  const starting = useRef(false);
  const sourceRef = useRef<CodexAgentIdentityConversionSource>('names');

  const active = Boolean(state.task && !isCodexAgentIdentityTaskTerminal(state.task.status));
  const accessTokenCount = useMemo(
    () => parseAccessTokens(state.accessTokenText).length,
    [state.accessTokenText]
  );

  const applyTask = useCallback(
    (task: CodexAgentIdentityTask) => {
      if (isOlderTaskSnapshot(taskRef.current, task)) return;
      taskRef.current = task;
      setState((current) => ({ ...current, task }));
      if (!isCodexAgentIdentityTaskTerminal(task.status) || handledTaskIdRef.current === task.id) {
        return;
      }

      handledTaskIdRef.current = task.id;
      if (sourceRef.current === 'names') {
        const failedNames = normalizeNames(
          task.results.filter(retryableSource).map((result) => result.source_name)
        );
        const retry = unchangedNames(failedNames, state.approved, files);
        if (retry.length > 0) {
          replaceSelection(retry);
        } else {
          deselectAll();
        }
      }
      void loadFiles().catch(() => {});

      if (task.failed > 0 || task.canceled > 0) {
        showNotification(
          t('auth_files.codex_identity_completed_with_errors', {
            succeeded: task.succeeded,
            failed: task.failed,
            canceled: task.canceled,
          }),
          'warning'
        );
      } else {
        showNotification(
          t('auth_files.codex_identity_completed', { count: task.succeeded }),
          'success'
        );
      }
    },
    [state.approved, files, deselectAll, loadFiles, replaceSelection, showNotification, t]
  );

  const openNames = useCallback(
    (names: string[], targetMode: CodexAuthMode) => {
      const normalized = normalizeNames(names);
      if (normalized.length === 0) return;
      sourceRef.current = 'names';
      taskRef.current = null;
      handledTaskIdRef.current = '';
      setState({
        ...createInitialState(),
        open: true,
        source: 'names',
        names: normalized,
        approved: files ? captureTargets(selectedTargets(normalized, files)) : undefined,
        targetMode,
      });
    },
    [files]
  );

  const openAccessTokens = useCallback(() => {
    sourceRef.current = 'access_tokens';
    taskRef.current = null;
    handledTaskIdRef.current = '';
    setState({
      ...createInitialState(),
      open: true,
      source: 'access_tokens',
      targetMode: 'agentIdentity',
    });
  }, []);

  const close = useCallback(() => {
    if (state.starting || active) return;
    setState(createInitialState());
    taskRef.current = null;
    handledTaskIdRef.current = '';
  }, [active, state.starting]);

  const setAccessTokenText = useCallback((value: string) => {
    setState((current) => ({ ...current, accessTokenText: value }));
  }, []);

  const start = useCallback(async () => {
    if (!isCurrent() || starting.current || state.starting || active || state.task) return;
    const names = normalizeNames(state.names);
    const accessTokens = parseAccessTokens(state.accessTokenText);
    if (state.source === 'names' && names.length === 0) {
      showNotification(t('auth_files.codex_identity_no_targets'), 'warning');
      return;
    }
    if (state.source === 'access_tokens' && accessTokens.length === 0) {
      showNotification(t('auth_files.codex_identity_tokens_required'), 'warning');
      return;
    }

    const targets = state.source === 'names' && files ? selectedTargets(names, files) : [];
    if (state.approved && !targetsMatch(state.approved, targets, names)) {
      showNotification(t('credential_desk.edit_changed'), 'warning');
      return;
    }
    starting.current = true;
    setState((current) => ({ ...current, starting: true }));
    try {
      const revisions = targets.length
        ? selectedRevisions(
            names,
            new Map(targets.map((f) => [f.name, f])),
            t('codex_renewal.changed')
          )
        : undefined;
      const task =
        state.source === 'names'
          ? revisions
            ? await codexAgentIdentityApi.startNamesTask(names, state.targetMode, revisions)
            : await codexAgentIdentityApi.startNamesTask(names, state.targetMode)
          : await codexAgentIdentityApi.startAccessTokensTask(accessTokens);
      if (!isCurrent()) return;
      setState((current) => ({
        ...current,
        starting: false,
        accessTokenText: '',
      }));
      applyTask(task);
      showNotification(
        t('auth_files.codex_identity_started', {
          count: state.source === 'names' ? names.length : accessTokens.length,
        }),
        'success'
      );
    } catch (error) {
      if (!isCurrent()) return;
      const message = error instanceof Error ? error.message : '';
      setState((current) => ({ ...current, starting: false }));
      showNotification(t('auth_files.codex_identity_start_failed', { message }), 'error');
    } finally {
      starting.current = false;
    }
  }, [active, applyTask, files, isCurrent, showNotification, state, t]);

  const { refresh, cancel, refreshing, canceling } = useCredentialTask({
    task: state.task,
    terminal: !!state.task && isCodexAgentIdentityTaskTerminal(state.task.status),
    cancelRequested: state.task?.status === 'canceling',
    prefix: 'auth_files.codex_identity',
    isCurrent,
    read: (id, signal) => codexAgentIdentityApi.getTask(id, signal),
    onUnavailable: () => {
      taskRef.current = null;
      handledTaskIdRef.current = '';
      setState(createInitialState());
    },
    requestCancel: (id) => codexAgentIdentityApi.cancelTask(id),
    onTask: applyTask,
  });
  return {
    state: { ...state, refreshing, canceling },
    active,
    accessTokenCount,
    openNames,
    openAccessTokens,
    close,
    setAccessTokenText,
    start,
    refresh,
    cancel,
  };
}
