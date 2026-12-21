import { useState } from 'react';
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
import { useAccountLoginTask, useAccountImportTask } from '@/features/chatgptWeb/useAccountForms';
import { useAuthStore } from '@/stores';
import type { ChatGptWebLoginResult } from '@/types';
import { formatFileSize } from '@/utils/format';
import {
  getChatGptWebErrorDiagnosticMessages,
  getChatGptWebErrorDiagnostics,
  getChatGptWebErrorMessage,
  isChatGptWebSentinelBusyError,
} from '@/utils/chatgptWeb';
import styles from '@/styles/views/ChatGptWebPage.module.scss';

export function ChatGptWebPage() {
  const { t } = useTranslation();
  const serverMismatch = useAuthStore((state) => state.serverIdMismatch);
  const navigate = useNavigate();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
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
  } = useAccountLoginTask(t);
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
  } = useAccountImportTask(t);
  const [pageMode, setPageMode] = useState<ChatGptWebPageMode>('login');
  const disabled = connectionStatus !== 'connected' || serverMismatch;

  const anyTaskActive = taskActive || importTaskActive || starting || importStarting;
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
