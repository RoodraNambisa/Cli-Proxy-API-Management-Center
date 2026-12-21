import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconFileText, IconKey, IconTrash2, IconUpload } from '@/components/ui/icons';
import { ChatGptWebMutationTaskPanel } from '@/features/chatgptWeb/components/ChatGptWebMutationTaskPanel';
import {
  ChatGptWebImportSection,
  ChatGptWebNavigationSection,
  type ChatGptWebPageMode,
} from '@/features/chatgptWeb/components/ChatGptWebPageSections';
import { ChatGptWebTaskSection } from '@/features/chatgptWeb/components/ChatGptWebTaskSection';
import { chatGptWebApi } from '@/services/api';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { ChatGptWebLoginResult, ChatGptWebLoginTask, ChatGptWebMutationTask } from '@/types';
import { isChatGptWebLoginTaskTerminal, isChatGptWebMutationTaskTerminal } from '@/types';
import { formatFileSize } from '@/utils/format';
import {
  getChatGptWebErrorDiagnosticMessages,
  getChatGptWebErrorDiagnostics,
  getChatGptWebErrorMessage,
  isChatGptWebSentinelBusyError,
} from '@/utils/chatgptWeb';
import styles from '@/styles/views/ChatGptWebPage.module.scss';

const POLL_INTERVAL_MS = 1500;

const normalizeTargetName = (value: string): string => {
  const name = value.trim();
  if (!name) return '';
  return name.toLowerCase().endsWith('.json') ? name : `${name}.json`;
};

const isInvalidTargetName = (value: string): boolean => {
  const name = normalizeTargetName(value);
  return Boolean(
    name &&
    (new TextEncoder().encode(name).byteLength > 255 ||
      name.includes('/') ||
      name.includes('\\') ||
      name.includes('\0'))
  );
};

type AccountInputMode = 'manual' | 'file';

export function ChatGptWebPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const { showNotification } = useNotificationStore();
  const {
    taskActive,
    starting,
    inputMode,
    setInputMode,
    accountText,
    setAccountText,
    file,
    inputRef,
    handleFileChange,
    clearFile,
    loginTargetNameError,
    loginTargetName,
    setLoginTargetName,
    handleStart,
    hasInput,
    task,
    sortedResults,
    refreshTask,
    refreshing,
    handleCancel,
    canceling,
  } = useAccountLoginTask(t, showNotification);
  const {
    importTaskActive,
    importFiles,
    importInputRef,
    handleImportFilesChange,
    clearImportFiles,
    importTargetNames,
    importTargetNameErrors,
    setImportTargetNames,
    importStarting,
    handleImportStart,
    importNamesValid,
    importTask,
    importRefreshing,
    importCanceling,
    refreshImportTask,
    handleImportCancel,
  } = useAccountImportTask(t, showNotification);
  const [pageMode, setPageMode] = useState<ChatGptWebPageMode>('login');
  const disabled = connectionStatus !== 'connected';

  const anyTaskActive = taskActive || importTaskActive;
  const inputDisabled = disabled || starting || anyTaskActive;

  return (
    <div className={styles.container}>
      <ChatGptWebNavigationSection
        t={t}
        navigate={navigate}
        pageMode={pageMode}
        onModeChange={setPageMode}
        disabled={anyTaskActive}
      />

      {pageMode === 'login' ? (
        <section className={styles.uploadSection} aria-labelledby="chatgpt-web-upload-title">
          <div className={styles.sectionHeading}>
            <div>
              <h2 id="chatgpt-web-upload-title">{t('chatgpt_web.upload_title')}</h2>
              <p>{t('chatgpt_web.upload_description')}</p>
            </div>
          </div>
          <div className={styles.formatNotice}>
            <code>email---password---BASE32_TOTP_SECRET</code>
            <span>{t('chatgpt_web.upload_format_hint')}</span>
          </div>
          <div
            className={styles.inputModeTabs}
            role="group"
            aria-label={t('chatgpt_web.input_mode_label')}
          >
            {(['manual', 'file'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={inputMode === mode}
                disabled={inputDisabled}
                className={inputMode === mode ? styles.inputModeTabActive : ''}
                onClick={() => setInputMode(mode)}
              >
                {mode === 'manual' ? <IconFileText size={16} /> : <IconUpload size={16} />}
                {t(`chatgpt_web.input_modes.${mode}`)}
              </button>
            ))}
          </div>

          {inputMode === 'manual' ? (
            <div className={styles.inputPanel}>
              <label htmlFor="chatgpt-web-account-text" className={styles.manualInputLabel}>
                {t('chatgpt_web.manual_input_label')}
              </label>
              <textarea
                id="chatgpt-web-account-text"
                className={styles.manualInput}
                value={accountText}
                placeholder={t('chatgpt_web.manual_input_placeholder')}
                onChange={(event) => setAccountText(event.target.value)}
                disabled={inputDisabled}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                rows={7}
              />
            </div>
          ) : (
            <div className={styles.inputPanel}>
              <div className={styles.uploadControls}>
                <label className={styles.filePicker}>
                  <IconFileText size={18} />
                  <span>{file ? file.name : t('chatgpt_web.choose_file')}</span>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".txt,text/plain"
                    onChange={handleFileChange}
                    disabled={inputDisabled}
                  />
                </label>
                {file ? <span className={styles.fileMeta}>{formatFileSize(file.size)}</span> : null}
                {file ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearFile}
                    disabled={starting}
                    title={t('chatgpt_web.clear_file')}
                    aria-label={t('chatgpt_web.clear_file')}
                  >
                    <IconTrash2 size={16} />
                  </Button>
                ) : null}
              </div>
            </div>
          )}

          <div className={styles.targetNameField}>
            <Input
              label={t('chatgpt_web.custom_name_label')}
              hint={t('chatgpt_web.custom_name_hint')}
              error={loginTargetNameError || undefined}
              value={loginTargetName}
              placeholder={t('chatgpt_web.custom_name_placeholder')}
              onChange={(event) => setLoginTargetName(event.target.value)}
              disabled={inputDisabled}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className={styles.submitRow}>
            {inputMode === 'manual' && accountText ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAccountText('')}
                disabled={starting}
                title={t('chatgpt_web.clear_text')}
                aria-label={t('chatgpt_web.clear_text')}
              >
                <IconTrash2 size={16} />
              </Button>
            ) : null}
            <Button
              onClick={handleStart}
              loading={starting}
              disabled={disabled || !hasInput || Boolean(loginTargetNameError) || anyTaskActive}
            >
              <IconKey size={16} />
              {t('chatgpt_web.start_task')}
            </Button>
          </div>
          <p className={styles.securityHint}>
            {t(
              inputMode === 'manual'
                ? 'chatgpt_web.manual_security_hint'
                : 'chatgpt_web.file_security_hint'
            )}
          </p>
        </section>
      ) : (
        <ChatGptWebImportSection
          t={t}
          files={importFiles}
          inputRef={importInputRef}
          onFilesChange={handleImportFilesChange}
          onClear={clearImportFiles}
          names={{
            values: importTargetNames,
            errors: importTargetNameErrors,
            onChange: (index, value) =>
              setImportTargetNames((current) =>
                current.map((name, targetIndex) => (targetIndex === index ? value : name))
              ),
          }}
          disabled={disabled || importStarting || anyTaskActive}
          clearingDisabled={importStarting}
        >
          <Button
            onClick={handleImportStart}
            loading={importStarting}
            disabled={disabled || importFiles.length === 0 || !importNamesValid || anyTaskActive}
          >
            <IconUpload size={16} />
            {t('chatgpt_web.start_import_task')}
          </Button>
        </ChatGptWebImportSection>
      )}

      {pageMode === 'login' && task ? (
        <ChatGptWebTaskSection
          t={t}
          task={task}
          active={taskActive}
          resultCount={sortedResults.length}
          refresh={{ onClick: () => void refreshTask(task.id), loading: refreshing }}
          cancel={
            taskActive && task.state !== 'canceling'
              ? { onClick: handleCancel, loading: canceling }
              : undefined
          }
        >
          <TaskResultRows t={t} sortedResults={sortedResults} />
        </ChatGptWebTaskSection>
      ) : null}

      {pageMode === 'import' && importTask ? (
        <section className={styles.taskSection}>
          <ChatGptWebMutationTaskPanel
            task={importTask}
            kind="import"
            refreshing={importRefreshing}
            canceling={importCanceling}
            onRefresh={() => void refreshImportTask(importTask.id)}
            onCancel={() => void handleImportCancel()}
          />
        </section>
      ) : null}
    </div>
  );
}

function useAccountLoginTask(
  t: ReturnType<typeof useTranslation>['t'],
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification']
) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<AccountInputMode>('manual');
  const [accountText, setAccountText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loginTargetName, setLoginTargetName] = useState('');
  const [task, setTask] = useState<ChatGptWebLoginTask | null>(null);
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const clearFile = useCallback(() => {
    setFile(null);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const refreshTask = useCallback(
    async (taskId: string, quiet = false) => {
      if (!quiet) setRefreshing(true);
      try {
        const nextTask = await chatGptWebApi.getLoginTask(taskId);
        setTask(nextTask);
        return nextTask;
      } catch (error) {
        if (!quiet) {
          showNotification(
            `${t('chatgpt_web.task_refresh_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
            'error'
          );
        }
        return null;
      } finally {
        if (!quiet) setRefreshing(false);
      }
    },
    [showNotification, t]
  );

  const activeTaskId = task?.id ?? '';
  const activeTaskState = task?.state;

  useEffect(() => {
    if (!activeTaskId || !activeTaskState || isChatGptWebLoginTaskTerminal(activeTaskState)) {
      return undefined;
    }
    let disposed = false;
    let timer: number | undefined;

    const poll = async () => {
      const nextTask = await refreshTask(activeTaskId, true);
      if (disposed || (nextTask && isChatGptWebLoginTaskTerminal(nextTask.state))) return;
      timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };

    timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeTaskId, activeTaskState, refreshTask]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0] ?? null);
  };
  const manualAccountCount = useMemo(
    () => accountText.split(/\r?\n/).filter((line) => line.trim()).length,
    [accountText]
  );
  const loginTargetNameError = useMemo(() => {
    if (!loginTargetName.trim()) return '';
    if (isInvalidTargetName(loginTargetName)) return t('chatgpt_web.custom_name_invalid');
    if (inputMode === 'manual' && manualAccountCount !== 1) {
      return t('chatgpt_web.custom_name_single_account');
    }
    return '';
  }, [inputMode, loginTargetName, manualAccountCount, t]);
  const handleStart = async () => {
    if (starting) return;

    const targetName = loginTargetName.trim();
    const startRequest = (() => {
      if (inputMode === 'manual') {
        if (!accountText.trim()) return null;
        const submittedText = accountText;
        return targetName
          ? () => chatGptWebApi.startLoginTaskText(submittedText, targetName)
          : () => chatGptWebApi.startLoginTaskText(submittedText);
      }
      if (!file) return null;
      const selectedFile = file;
      return targetName
        ? () => chatGptWebApi.startLoginTask(selectedFile, targetName)
        : () => chatGptWebApi.startLoginTask(selectedFile);
    })();

    if (!startRequest) return;
    setStarting(true);
    try {
      const nextTask: ChatGptWebLoginTask = await startRequest();
      setAccountText('');
      setLoginTargetName('');
      clearFile();
      setTask(nextTask);
      showNotification(t('chatgpt_web.task_started'), 'success');
    } catch (error) {
      showNotification(
        `${t('chatgpt_web.task_start_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
        'error'
      );
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async () => {
    if (
      !task ||
      task.state === 'canceling' ||
      isChatGptWebLoginTaskTerminal(task.state) ||
      canceling
    ) {
      return;
    }
    setCanceling(true);
    try {
      const nextTask = await chatGptWebApi.cancelLoginTask(task.id);
      setTask(nextTask);
      showNotification(t('chatgpt_web.task_cancel_requested'), 'info');
    } catch (error) {
      showNotification(
        `${t('chatgpt_web.task_cancel_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
        'error'
      );
    } finally {
      setCanceling(false);
    }
  };
  const taskActive = Boolean(task && !isChatGptWebLoginTaskTerminal(task.state));
  const hasInput = inputMode === 'manual' ? Boolean(accountText.trim()) : Boolean(file);
  const sortedResults = useMemo(
    () => [...(task?.results ?? [])].sort((left, right) => left.line - right.line),
    [task?.results]
  );
  return {
    taskActive,
    starting,
    inputMode,
    setInputMode,
    accountText,
    setAccountText,
    file,
    inputRef,
    handleFileChange,
    clearFile,
    loginTargetNameError,
    loginTargetName,
    setLoginTargetName,
    handleStart,
    hasInput,
    task,
    sortedResults,
    refreshTask,
    refreshing,
    handleCancel,
    canceling,
  };
}

function useAccountImportTask(
  t: ReturnType<typeof useTranslation>['t'],
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification']
) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const importPollErrorNotifiedRef = useRef(false);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importTargetNames, setImportTargetNames] = useState<string[]>([]);
  const [importTask, setImportTask] = useState<ChatGptWebMutationTask | null>(null);
  const [importStarting, setImportStarting] = useState(false);
  const [importRefreshing, setImportRefreshing] = useState(false);
  const [importCanceling, setImportCanceling] = useState(false);
  const clearImportFiles = useCallback(() => {
    setImportFiles([]);
    setImportTargetNames([]);
    if (importInputRef.current) importInputRef.current.value = '';
  }, []);

  const refreshImportTask = useCallback(
    async (taskId: string, quiet = false) => {
      if (!quiet) setImportRefreshing(true);
      try {
        const nextTask = await chatGptWebApi.getImportTask(taskId);
        importPollErrorNotifiedRef.current = false;
        setImportTask(nextTask);
        return nextTask;
      } catch (error) {
        if (!quiet || !importPollErrorNotifiedRef.current) {
          showNotification(
            `${t('chatgpt_web.import_task_refresh_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
            'error'
          );
          importPollErrorNotifiedRef.current = true;
        }
        return null;
      } finally {
        if (!quiet) setImportRefreshing(false);
      }
    },
    [showNotification, t]
  );

  const activeImportTaskId = importTask?.id ?? '';
  const activeImportTaskState = importTask?.state;

  useEffect(() => {
    if (
      !activeImportTaskId ||
      !activeImportTaskState ||
      isChatGptWebMutationTaskTerminal(activeImportTaskState)
    ) {
      return undefined;
    }
    let disposed = false;
    let timer: number | undefined;

    const poll = async () => {
      const nextTask = await refreshImportTask(activeImportTaskId, true);
      if (disposed || (nextTask && isChatGptWebMutationTaskTerminal(nextTask.state))) return;
      timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };

    timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeImportTaskId, activeImportTaskState, refreshImportTask]);
  const handleImportFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files ?? []);
    setImportFiles(selectedFiles);
    setImportTargetNames(selectedFiles.map(() => ''));
  };
  const importTargetNameErrors = useMemo(() => {
    const normalized = importTargetNames.map(normalizeTargetName);
    const counts = new Map<string, number>();
    normalized.forEach((name) => {
      if (!name) return;
      const key = name.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return importTargetNames.map((name, index) => {
      if (isInvalidTargetName(name)) return t('chatgpt_web.custom_name_invalid');
      const normalizedName = normalized[index];
      if (normalizedName && (counts.get(normalizedName.toLowerCase()) ?? 0) > 1) {
        return t('chatgpt_web.custom_name_duplicate');
      }
      return '';
    });
  }, [importTargetNames, t]);
  const handleImportStart = async () => {
    if (importStarting || importFiles.length === 0) return;
    const selectedFiles = [...importFiles];
    setImportStarting(true);
    try {
      const submittedTargetNames = importTargetNames.some((name) => name.trim())
        ? [...importTargetNames]
        : undefined;
      const nextTask = submittedTargetNames
        ? await chatGptWebApi.startImportTask(selectedFiles, submittedTargetNames)
        : await chatGptWebApi.startImportTask(selectedFiles);
      importPollErrorNotifiedRef.current = false;
      clearImportFiles();
      setImportTask(nextTask);
      showNotification(t('chatgpt_web.import_task_started'), 'success');
    } catch (error) {
      showNotification(
        `${t('chatgpt_web.import_task_start_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
        'error'
      );
    } finally {
      setImportStarting(false);
    }
  };

  const handleImportCancel = async () => {
    if (
      !importTask ||
      importTask.state === 'canceling' ||
      isChatGptWebMutationTaskTerminal(importTask.state) ||
      importCanceling
    ) {
      return;
    }
    setImportCanceling(true);
    try {
      const nextTask = await chatGptWebApi.cancelImportTask(importTask.id);
      setImportTask(nextTask);
      showNotification(t('chatgpt_web.import_task_cancel_requested'), 'info');
    } catch (error) {
      showNotification(
        `${t('chatgpt_web.import_task_cancel_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
        'error'
      );
    } finally {
      setImportCanceling(false);
    }
  };
  const importTaskActive = Boolean(
    importTask && !isChatGptWebMutationTaskTerminal(importTask.state)
  );
  const importNamesValid = importTargetNameErrors.every((error) => !error);
  return {
    importTaskActive,
    importFiles,
    importInputRef,
    handleImportFilesChange,
    clearImportFiles,
    importTargetNames,
    importTargetNameErrors,
    setImportTargetNames,
    importStarting,
    handleImportStart,
    importNamesValid,
    importTask,
    importRefreshing,
    importCanceling,
    refreshImportTask,
    handleImportCancel,
  };
}

function TaskResultRows({
  t,
  sortedResults,
}: {
  t: TFunction;
  sortedResults: readonly ChatGptWebLoginResult[];
}) {
  return (
    <tbody>
      {sortedResults.map((result) => {
        const sentinelBusy = isChatGptWebSentinelBusyError(result, result.http_status);
        const diagnostics = getChatGptWebErrorDiagnostics(result);
        const categorized =
          diagnostics.category === 'cloudflare_challenge' ||
          diagnostics.category === 'password_reset_required' ||
          diagnostics.category === 'incorrect_code' ||
          diagnostics.category === 'login_proxy_invalid';
        const message = sentinelBusy
          ? t('chatgpt_web.errors.sentinel_sdk_busy')
          : categorized
            ? getChatGptWebErrorMessage(result, t)
            : result.error || diagnostics.category;
        const diagnosticMessages = getChatGptWebErrorDiagnosticMessages(result, t);
        return (
          <tr key={`${result.line}-${result.email}`}>
            <td>{result.line}</td>
            <td className={styles.accountCell}>{result.email}</td>
            <td>
              <span className={styles.resultStatus} data-status={result.status}>
                {t(`chatgpt_web.result_states.${result.status}`)}
              </span>
            </td>
            <td>{sentinelBusy ? '-' : result.lifecycle_state || '-'}</td>
            <td className={styles.messageCell}>
              {message || diagnosticMessages.length > 0
                ? [
                    result.http_status ? `HTTP ${result.http_status}` : '',
                    message,
                    ...diagnosticMessages,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : result.name || '-'}
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}
