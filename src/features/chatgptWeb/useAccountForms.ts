import { useCallback, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { TFunction } from 'i18next';
import { chatGptWebApi } from '@/services/api';
import type { ChatGptWebLoginTask, ChatGptWebMutationTask } from '@/types';
import { isChatGptWebLoginTaskTerminal, isChatGptWebMutationTaskTerminal } from '@/types';
import { useAccountTask, type TaskAdapter } from './useAccountTask';

const login: TaskAdapter<ChatGptWebLoginTask> = {
  kind: 'login',
  terminal: isChatGptWebLoginTaskTerminal,
  read: (id, signal) => chatGptWebApi.getLoginTask(id, signal),
  cancel: (id) => chatGptWebApi.cancelLoginTask(id),
};
const imports: TaskAdapter<ChatGptWebMutationTask> = {
  kind: 'import',
  terminal: isChatGptWebMutationTaskTerminal,
  read: (id, signal) => chatGptWebApi.getImportTask(id, signal),
  cancel: (id) => chatGptWebApi.cancelImportTask(id),
};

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

export function useAccountLoginTask(t: TFunction) {
  const {
    task,
    active: taskActive,
    starting,
    refreshing,
    canceling,
    start,
    refresh: refreshTask,
    cancel: handleCancel,
  } = useAccountTask(login);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<AccountInputMode>('manual');
  const [accountText, setAccountText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loginTargetName, setLoginTargetName] = useState('');
  const clearFile = useCallback(() => {
    setFile(null);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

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
    if (loginTargetNameError) return;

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
    await start(startRequest, () => {
      setAccountText('');
      setLoginTargetName('');
      clearFile();
    });
  };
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

export function useAccountImportTask(t: TFunction) {
  const {
    task: importTask,
    active: importTaskActive,
    starting: importStarting,
    refreshing: importRefreshing,
    canceling: importCanceling,
    start,
    refresh: refreshImportTask,
    cancel: handleImportCancel,
  } = useAccountTask(imports);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importTargetNames, setImportTargetNames] = useState<string[]>([]);
  const clearImportFiles = useCallback(() => {
    setImportFiles([]);
    setImportTargetNames([]);
    if (importInputRef.current) importInputRef.current.value = '';
  }, []);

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
  const importNamesValid = importTargetNameErrors.every((error) => !error);
  const handleImportStart = async () => {
    if (importStarting || importFiles.length === 0) return;
    const selectedFiles = [...importFiles];
    if (!importNamesValid) return;
    const submittedTargetNames = importTargetNames.some((name) => name.trim())
      ? [...importTargetNames]
      : undefined;
    await start(
      () =>
        submittedTargetNames
          ? chatGptWebApi.startImportTask(selectedFiles, submittedTargetNames)
          : chatGptWebApi.startImportTask(selectedFiles),
      clearImportFiles
    );
  };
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
