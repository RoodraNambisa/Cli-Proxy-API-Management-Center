import { credentialChanged } from '../credentialChange';
import { captureTargets, targetsMatch, unchangedNames, retryableSource } from '../selectionTargets';
import { useCredentialTask } from './useCredentialTask';
import { useCredentialActionScope } from './useAuthFilesList';
import { patchCredentialEntries } from '@/features/providerCredentials/operations';
import { selectedRevisions } from '@/domain/credentials/selection';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { chatGptWebApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem, ChatGptWebMutationTask, CodexFingerprintMode } from '@/types';
import { isChatGptWebMutationTaskTerminal } from '@/types';
import type { AuthFileBatchFailure, AuthFileFieldsPatch } from '@/services/api/authFiles';
import {
  isRuntimeOnlyAuthFile,
  parseDisableCoolingValue,
  parseExcludedModelsText,
  parsePriorityValue,
  normalizeProviderKey,
  resolveCodexAuthModeSummary,
} from '@/features/authFiles/constants';
import {
  parseHeadersText,
  type AuthFileHeaders,
  type AuthFileHeadersErrorKey,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';

export type AuthFilesBatchSettingsBooleanValue = '' | 'true' | 'false';
export type AuthFilesBatchSettingsFingerprintValue = '' | CodexFingerprintMode;

export type AuthFilesBatchSettingsField =
  | 'prefix'
  | 'proxyUrl'
  | 'priority'
  | 'weight'
  | 'weightMode'
  | 'excludedModelsText'
  | 'headersText'
  | 'disableCooling'
  | 'note'
  | 'usingApi'
  | 'websockets'
  | 'codexFingerprintMode'
  | 'createChatGptWebCopy';

export type AuthFilesBatchSettingsState = {
  open: boolean;
  names: string[];
  approved?: ReadonlyMap<string, string>;
  saving: boolean;
  prefix: string;
  proxyUrl: string;
  priority: string;
  weight: string;
  weightMode: '' | 'set' | 'inherit';
  excludedModelsText: string;
  headersText: string;
  headersError: string | null;
  disableCooling: string;
  note: string;
  usingApi: AuthFilesBatchSettingsBooleanValue;
  websockets: AuthFilesBatchSettingsBooleanValue;
  codexFingerprintMode: AuthFilesBatchSettingsFingerprintValue;
  codexNames: string[];
  createChatGptWebCopy: boolean;
  failures: AuthFileBatchFailure[];
};

export type UseAuthFilesBatchSettingsOptions = {
  files: AuthFileItem[];
  disableControls: boolean;
  loadFiles: () => Promise<void>;
  deselectAll: () => void;
  replaceSelection: (names: string[]) => void;
};

export type UseAuthFilesBatchSettingsResult = {
  batchSettings: AuthFilesBatchSettingsState;
  batchSettingsDirty: boolean;
  conversionTask: ChatGptWebMutationTask | null;
  conversionRefreshing: boolean;
  conversionCanceling: boolean;
  openBatchSettings: (names: string[]) => void;
  closeBatchSettings: () => void;
  handleBatchSettingsChange: (field: AuthFilesBatchSettingsField, value: string) => void;
  saveBatchSettings: () => Promise<void>;
  refreshConversionTask: () => Promise<void>;
  cancelConversionTask: () => Promise<void>;
};

type BatchSettingsPatch = AuthFileFieldsPatch & { headers?: AuthFileHeaders };

const createEmptyBatchSettingsState = (): AuthFilesBatchSettingsState => ({
  open: false,
  names: [],
  saving: false,
  prefix: '',
  proxyUrl: '',
  priority: '',
  weight: '',
  weightMode: '',
  excludedModelsText: '',
  headersText: '',
  headersError: null,
  disableCooling: '',
  note: '',
  usingApi: '',
  websockets: '',
  codexFingerprintMode: '',
  codexNames: [],
  createChatGptWebCopy: false,
  failures: [],
});

const resolveTargetFiles = (names: string[], files: AuthFileItem[]): AuthFileItem[] => {
  const fileMap = new Map(files.map((file) => [file.name, file]));
  const seen = new Set<string>();
  const targets: AuthFileItem[] = [];

  names.forEach((name) => {
    const normalized = String(name ?? '').trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    const file = fileMap.get(normalized);
    if (!file || isRuntimeOnlyAuthFile(file)) return;
    targets.push(file);
  });

  return targets;
};

const hasPatchFields = (patch: BatchSettingsPatch): boolean => Object.keys(patch).length > 0;

const isCodexAuthFile = (file: AuthFileItem): boolean =>
  normalizeProviderKey(String(file.provider ?? file.type ?? '')) === 'codex' &&
  resolveCodexAuthModeSummary(file) !== null &&
  file.retained_for_dependents !== true &&
  file.deletion_state !== 'retained_for_dependents';

export const buildBatchSettingsPatch = (
  state: AuthFilesBatchSettingsState
): {
  patch: BatchSettingsPatch;
  errorKey: AuthFileHeadersErrorKey | 'ai_providers.weight_invalid' | null;
} => {
  const patch: BatchSettingsPatch = {};

  if (state.prefix.trim()) {
    patch.prefix = state.prefix;
  }
  if (state.proxyUrl.trim()) {
    patch.proxy_url = state.proxyUrl;
  }

  if (state.weightMode === 'inherit') patch.weight = null;
  if (state.weightMode === 'set') {
    const weight = Number(state.weight);
    if (!state.weight.trim() || !isValidCredentialWeight(weight)) {
      return { patch: {}, errorKey: 'ai_providers.weight_invalid' };
    }
    patch.weight = weight;
  }
  if (state.priority.trim()) {
    if (state.priority.trim().toLowerCase() === 'null') {
      patch.priority = null;
    } else {
      const parsedPriority = parsePriorityValue(state.priority);
      if (parsedPriority !== undefined) {
        patch.priority = parsedPriority;
      }
    }
  }

  if (state.excludedModelsText.trim()) {
    const excludedModels = parseExcludedModelsText(state.excludedModelsText);
    if (excludedModels.length > 0) {
      patch.excluded_models = excludedModels;
    }
  }

  if (state.headersText.trim()) {
    const { value: parsedHeaders, errorKey } = parseHeadersText(state.headersText);
    if (errorKey) {
      return { patch, errorKey };
    }
    if (parsedHeaders) {
      patch.headers = parsedHeaders;
    }
  }

  if (state.disableCooling.trim()) {
    const parsedDisableCooling = parseDisableCoolingValue(state.disableCooling);
    if (parsedDisableCooling !== undefined) {
      patch.disable_cooling = parsedDisableCooling;
    }
  }

  if (state.note.trim()) {
    patch.note = state.note;
  }

  if (state.usingApi !== '') {
    patch.using_api = state.usingApi === 'true';
  }

  if (state.websockets !== '') {
    patch.websockets = state.websockets === 'true';
  }

  if (state.codexFingerprintMode !== '') {
    patch.codex_fingerprint_mode = state.codexFingerprintMode;
  }

  return { patch, errorKey: null };
};

export const buildBatchSettingsRequests = (
  targets: AuthFileItem[],
  patch: BatchSettingsPatch
): Array<{ names: string[]; patch: BatchSettingsPatch }> => {
  if (!patch.codex_fingerprint_mode) {
    return targets.length > 0 && hasPatchFields(patch)
      ? [{ names: targets.map((file) => file.name), patch }]
      : [];
  }

  const sharedPatch = { ...patch };
  delete sharedPatch.codex_fingerprint_mode;
  const codexTargets = targets.filter(isCodexAuthFile);
  const otherTargets = targets.filter((file) => !isCodexAuthFile(file));
  const requests: Array<{ names: string[]; patch: BatchSettingsPatch }> = [];

  if (codexTargets.length > 0) {
    requests.push({ names: codexTargets.map((file) => file.name), patch });
  }
  if (otherTargets.length > 0 && hasPatchFields(sharedPatch)) {
    requests.push({ names: otherTargets.map((file) => file.name), patch: sharedPatch });
  }
  return requests;
};

async function applySettingsGroups(
  targets: AuthFileItem[],
  patchRequests: ReturnType<typeof buildBatchSettingsRequests>,
  isCurrent: () => boolean,
  fallbackMessage: string
) {
  const result = {
    updated: 0,
    failed: [] as AuthFileBatchFailure[],
  };
  for (const request of patchRequests) {
    if (!isCurrent()) return null;
    try {
      const partial = await patchCredentialEntries(request.names, targets, request.patch);
      result.updated += partial.updated;
      result.failed.push(...partial.failed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? '');
      result.failed.push(
        ...request.names.map((name) => ({
          name,
          error: message || fallbackMessage,
        }))
      );
    }
  }

  return result;
}

export function useAuthFilesBatchSettings(
  options: UseAuthFilesBatchSettingsOptions
): UseAuthFilesBatchSettingsResult {
  const { files, disableControls, loadFiles, deselectAll, replaceSelection } = options;
  const isCurrent = useCredentialActionScope();
  const submitting = useRef(false);
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [batchSettings, setBatchSettings] = useState<AuthFilesBatchSettingsState>(
    createEmptyBatchSettingsState
  );
  const {
    conversionTask,
    conversionRefreshing,
    conversionCanceling,
    refreshConversionTask,
    cancelConversionTask,
    applyConversionTask,
    resetConversion,
    startConversion,
  } = useBatchConversion(options, t, showNotification, isCurrent, batchSettings.approved);

  const batchSettingsDirty = useMemo(
    () =>
      Boolean(
        batchSettings.prefix.trim() ||
        batchSettings.proxyUrl.trim() ||
        batchSettings.priority.trim() ||
        batchSettings.weightMode ||
        batchSettings.excludedModelsText.trim() ||
        batchSettings.headersText.trim() ||
        batchSettings.disableCooling.trim() ||
        batchSettings.note.trim() ||
        batchSettings.usingApi ||
        batchSettings.websockets ||
        batchSettings.codexFingerprintMode ||
        batchSettings.createChatGptWebCopy
      ),
    [batchSettings]
  );

  const closeBatchSettings = () => {
    if (
      batchSettings.saving ||
      (conversionTask && !isChatGptWebMutationTaskTerminal(conversionTask.state))
    ) {
      return;
    }
    setBatchSettings(createEmptyBatchSettingsState());
    resetConversion();
  };

  const openBatchSettings = (names: string[]) => {
    if (disableControls) return;
    const targets = resolveTargetFiles(names, files);
    if (targets.length === 0) {
      showNotification(t('auth_files.batch_settings_no_targets'), 'warning');
      return;
    }
    setBatchSettings({
      ...createEmptyBatchSettingsState(),
      open: true,
      names: targets.map((file) => file.name),
      approved: captureTargets(targets),
      codexNames: targets.filter(isCodexAuthFile).map((file) => file.name),
    });
    resetConversion();
  };

  const handleBatchSettingsChange = (field: AuthFilesBatchSettingsField, value: string) => {
    setBatchSettings((prev) => {
      if (field === 'weightMode') {
        if (value !== '' && value !== 'set' && value !== 'inherit') return prev;
        return { ...prev, weightMode: value, failures: [] };
      }
      if (field === 'createChatGptWebCopy') {
        return {
          ...prev,
          createChatGptWebCopy: value === 'true',
          failures: [],
        };
      }
      if (field === 'headersText') {
        const headersText = String(value);
        const { errorKey } = parseHeadersText(headersText);
        return {
          ...prev,
          headersText,
          headersError: errorKey ? t(errorKey) : null,
          failures: [],
        };
      }
      return { ...prev, [field]: String(value), failures: [] };
    });
  };

  const saveBatchSettings = async () => {
    if (disableControls || batchSettings.saving || submitting.current || !isCurrent()) return;

    const targets = resolveTargetFiles(batchSettings.names, files);
    if (targets.length === 0) {
      showNotification(t('auth_files.batch_settings_no_targets'), 'warning');
      return;
    }

    if (
      !batchSettings.approved ||
      !targetsMatch(batchSettings.approved, targets, batchSettings.names)
    ) {
      showNotification(t('credential_desk.edit_changed'), 'warning');
      return;
    }
    const { patch, errorKey } = buildBatchSettingsPatch(batchSettings);
    if (errorKey) {
      showNotification(t(errorKey), 'error');
      return;
    }
    const shouldCreateWebCopies =
      batchSettings.createChatGptWebCopy && batchSettings.codexNames.length > 0;
    const patchRequests = buildBatchSettingsRequests(targets, patch);
    const shouldPatchFields = patchRequests.length > 0;
    if (!shouldPatchFields && !shouldCreateWebCopies) {
      showNotification(t('auth_files.batch_settings_no_fields'), 'warning');
      return;
    }

    submitting.current = true;
    setBatchSettings((prev) => ({ ...prev, saving: true, failures: [] }));

    try {
      const result = await applySettingsGroups(
        targets,
        patchRequests,
        isCurrent,
        t('auth_files.batch_settings_request_failed')
      );
      if (!result || !isCurrent()) return;
      const failedNames = result.failed.map((failure) => failure.name).filter(Boolean);

      const keepForRetry = (retry: string[] = []) => {
        const pending = Array.from(new Set([...retry, ...failedNames]));
        const names = pending.length ? pending : targets.map((file) => file.name);
        const invalid = new Set(result.failed.filter(credentialChanged).map((f) => f.name));
        replaceSelection(names.filter((name) => !invalid.has(name)));
        setBatchSettings((prev) => ({ ...prev, names, saving: false, failures: result.failed }));
        if (result.updated > 0) void loadFiles().catch(() => {});
      };

      if (shouldCreateWebCopies) {
        // The copy can proceed after a field-validation error. Never run it
        // for a source that disappeared or whose identity is no longer certain.
        const blocked = new Set(
          result.failed.filter((entry) => entry.status !== 400).map((entry) => entry.name)
        );
        const conversionNames = targets
          .filter((file) => isCodexAuthFile(file) && !blocked.has(file.name))
          .map((file) => file.name);
        if (conversionNames.length === 0) {
          keepForRetry();
          showNotification(
            result.failed.some(credentialChanged)
              ? t('credential_desk.edit_changed')
              : blocked.size
                ? t('auth_files.batch_settings_failed', { failed: result.failed.length })
                : t('auth_files.chatgpt_web_conversion_no_sources'),
            'warning'
          );
          return;
        }

        let nextTask: ChatGptWebMutationTask;
        try {
          const revisions = selectedRevisions(
            conversionNames,
            new Map(targets.map((f) => [f.name, f])),
            t('codex_renewal.changed')
          );
          nextTask = revisions
            ? await chatGptWebApi.startConversionTask(conversionNames, revisions)
            : await chatGptWebApi.startConversionTask(conversionNames);
          if (!isCurrent()) return;
        } catch (error) {
          if (!isCurrent()) return;
          keepForRetry(conversionNames);
          const message = error instanceof Error ? error.message : '';
          showNotification(
            t('auth_files.chatgpt_web_conversion_start_failed', { message }),
            'error'
          );
          return;
        }
        startConversion(
          nextTask,
          result.failed
            .filter((f) => !credentialChanged(f))
            .map((f) => f.name)
            .filter(Boolean)
        );
        setBatchSettings({
          ...createEmptyBatchSettingsState(),
          open: true,
          names: Array.from(new Set([...conversionNames, ...failedNames])),
          approved: batchSettings.approved,
          codexNames: conversionNames,
          failures: result.failed,
        });
        deselectAll();
        if (isChatGptWebMutationTaskTerminal(nextTask.state)) {
          applyConversionTask(nextTask);
        }
        if (result.updated > 0) void loadFiles().catch(() => {});

        if (result.failed.length > 0) {
          showNotification(
            t('auth_files.batch_settings_partial', {
              success: result.updated,
              failed: result.failed.length,
            }),
            'warning'
          );
        }
        showNotification(
          t('auth_files.chatgpt_web_conversion_started', { count: conversionNames.length }),
          'success'
        );
        return;
      }

      if (result.failed.length === 0) {
        deselectAll();
        setBatchSettings(createEmptyBatchSettingsState());
        void loadFiles().catch(() => {});
        showNotification(
          t('auth_files.batch_settings_success', { count: result.updated }),
          'success'
        );
        return;
      }

      keepForRetry();
      showNotification(
        result.updated > 0
          ? t('auth_files.batch_settings_partial', {
              success: result.updated,
              failed: result.failed.length,
            })
          : t('auth_files.batch_settings_failed', { failed: result.failed.length }),
        result.updated > 0 ? 'warning' : 'error'
      );
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setBatchSettings((prev) => ({ ...prev, saving: false }));
      const message = err instanceof Error ? err.message : '';
      showNotification(
        `${t('auth_files.batch_settings_failed', { failed: targets.length })}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      submitting.current = false;
    }
  };

  return {
    batchSettings,
    batchSettingsDirty,
    conversionTask,
    conversionRefreshing,
    conversionCanceling,
    openBatchSettings,
    closeBatchSettings,
    handleBatchSettingsChange,
    saveBatchSettings,
    refreshConversionTask,
    cancelConversionTask,
  };
}

function useBatchConversion(
  { replaceSelection, deselectAll, loadFiles, files }: UseAuthFilesBatchSettingsOptions,
  t: ReturnType<typeof useTranslation>['t'],
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'],
  isCurrent: () => boolean,
  approved?: ReadonlyMap<string, string>
) {
  const [conversionTask, setConversionTask] = useState<ChatGptWebMutationTask | null>(null);
  const handledConversionTaskIdRef = useRef('');
  const conversionFieldFailureNamesRef = useRef<string[]>([]);

  function resetConversion() {
    setConversionTask(null);
    handledConversionTaskIdRef.current = '';
    conversionFieldFailureNamesRef.current = [];
  }
  function startConversion(nextTask: ChatGptWebMutationTask, failedNames: string[]) {
    handledConversionTaskIdRef.current = '';
    conversionFieldFailureNamesRef.current = failedNames;
    setConversionTask(nextTask);
  }
  const applyConversionTask = useCallback(
    (nextTask: ChatGptWebMutationTask) => {
      setConversionTask(nextTask);
      if (
        !isChatGptWebMutationTaskTerminal(nextTask.state) ||
        handledConversionTaskIdRef.current === nextTask.id
      ) {
        return;
      }

      handledConversionTaskIdRef.current = nextTask.id;
      const failedNames = Array.from(
        new Set([
          ...conversionFieldFailureNamesRef.current,
          ...nextTask.results
            .filter(retryableSource)
            .map((result) => String(result.source_name ?? '').trim())
            .filter(Boolean),
        ])
      );
      const retry = unchangedNames(failedNames, approved, files);
      if (retry.length > 0) {
        replaceSelection(retry);
      } else {
        deselectAll();
      }
      void loadFiles().catch(() => {});

      if (nextTask.failed > 0 || nextTask.canceled > 0) {
        showNotification(
          t('auth_files.chatgpt_web_conversion_completed_with_errors', {
            succeeded: nextTask.succeeded,
            failed: nextTask.failed,
            canceled: nextTask.canceled,
          }),
          'warning'
        );
      } else {
        showNotification(
          t('auth_files.chatgpt_web_conversion_completed', {
            count: nextTask.succeeded,
          }),
          'success'
        );
      }
    },
    [approved, files, deselectAll, loadFiles, replaceSelection, showNotification, t]
  );

  const {
    refreshing: conversionRefreshing,
    canceling: conversionCanceling,
    refresh: refreshConversionTask,
    cancel: cancelConversionTask,
  } = useCredentialTask({
    task: conversionTask,
    terminal: !!conversionTask && isChatGptWebMutationTaskTerminal(conversionTask.state),
    cancelRequested: conversionTask?.state === 'canceling',
    prefix: 'auth_files.chatgpt_web_conversion',
    isCurrent,
    read: (id, signal) => chatGptWebApi.getConversionTask(id, signal),
    onUnavailable: resetConversion,
    requestCancel: (id) => chatGptWebApi.cancelConversionTask(id),
    onTask: applyConversionTask,
  });
  return {
    conversionTask,
    conversionRefreshing,
    conversionCanceling,
    refreshConversionTask,
    cancelConversionTask,
    applyConversionTask,
    resetConversion,
    startConversion,
  };
}
