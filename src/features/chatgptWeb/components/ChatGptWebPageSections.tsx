import type { ChangeEventHandler, ReactNode, Ref } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconFileText, IconKey, IconSettings, IconTrash2, IconUpload } from '@/components/ui/icons';
import { formatFileSize } from '@/utils/format';
import styles from '@/styles/views/ChatGptWebPage.module.scss';

export type ChatGptWebPageMode = 'login' | 'import';

interface NavigationProps {
  t: TFunction;
  navigate: (path: string) => void;
  pageMode: ChatGptWebPageMode;
  onModeChange: (mode: ChatGptWebPageMode) => void;
  disabled: boolean;
}

export function ChatGptWebNavigationSection({
  t,
  navigate,
  pageMode,
  onModeChange,
  disabled,
}: NavigationProps) {
  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <span className={styles.eyebrow}>ChatGPT Web</span>
          <h1>{t('chatgpt_web.title')}</h1>
          <p>{t('chatgpt_web.description')}</p>
        </div>
        <div className={styles.headerActions}>
          <Button variant="secondary" onClick={() => navigate('/auth-files?provider=chatgpt-web')}>
            {t('chatgpt_web.open_auth_files')}
          </Button>
          <Button variant="secondary" onClick={() => navigate('/config/proxy-pools')}>
            {t('chatgpt_web.open_proxy_pools')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => navigate('/config?section=provider-chatgpt-web')}
          >
            <IconSettings size={16} />
            {t('chatgpt_web.open_settings')}
          </Button>
        </div>
      </header>

      <div
        className={styles.operationTabs}
        role="group"
        aria-label={t('chatgpt_web.page_mode_label')}
      >
        {(['login', 'import'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={pageMode === mode}
            disabled={disabled}
            className={pageMode === mode ? styles.operationTabActive : ''}
            onClick={() => onModeChange(mode)}
          >
            {mode === 'login' ? <IconKey size={17} /> : <IconUpload size={17} />}
            <span>
              <strong>{t(`chatgpt_web.page_modes.${mode}.label`)}</strong>
              <small>{t(`chatgpt_web.page_modes.${mode}.hint`)}</small>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

interface ImportSectionProps {
  t: TFunction;
  files: readonly Pick<File, 'name' | 'size'>[];
  inputRef: Ref<HTMLInputElement>;
  onFilesChange: ChangeEventHandler<HTMLInputElement>;
  onClear: () => void;
  names: {
    values: readonly string[];
    errors: readonly string[];
    onChange: (index: number, name: string) => void;
  };
  disabled: boolean;
  clearingDisabled: boolean;
  children: ReactNode;
}

export function ChatGptWebImportSection({
  t,
  files,
  inputRef,
  onFilesChange,
  onClear,
  names,
  disabled,
  clearingDisabled,
  children,
}: ImportSectionProps) {
  return (
    <section className={styles.uploadSection} aria-labelledby="chatgpt-web-import-title">
      <div className={styles.sectionHeading}>
        <div>
          <h2 id="chatgpt-web-import-title">{t('chatgpt_web.import_title')}</h2>
          <p>{t('chatgpt_web.import_description')}</p>
        </div>
      </div>
      <div className={styles.formatNotice}>
        <code>*.json</code>
        <span>{t('chatgpt_web.import_format_hint')}</span>
      </div>
      <div className={styles.inputPanel}>
        <div className={styles.uploadControls}>
          <label className={styles.filePicker}>
            <IconFileText size={18} />
            <span>
              {files.length > 0
                ? t('chatgpt_web.import_files_selected', { count: files.length })
                : t('chatgpt_web.choose_json_files')}
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".json,application/json"
              multiple
              onChange={onFilesChange}
              disabled={disabled}
            />
          </label>
          {files.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClear}
              disabled={clearingDisabled}
              title={t('chatgpt_web.clear_import_files')}
              aria-label={t('chatgpt_web.clear_import_files')}
            >
              <IconTrash2 size={16} />
            </Button>
          ) : null}
        </div>
        {files.length > 0 ? (
          <div className={styles.selectedFileList}>
            {files.map((selectedFile, index) => (
              <div
                className={styles.selectedFileItem}
                key={`${selectedFile.name}-${selectedFile.size}-${index}`}
              >
                <div className={styles.selectedFileMeta}>
                  <span title={selectedFile.name}>{selectedFile.name}</span>
                  <small>{formatFileSize(selectedFile.size)}</small>
                </div>
                <Input
                  label={t('chatgpt_web.custom_name_label')}
                  hint={t('chatgpt_web.custom_name_short_hint')}
                  error={names.errors[index] || undefined}
                  value={names.values[index] ?? ''}
                  placeholder={t('chatgpt_web.custom_name_placeholder')}
                  onChange={(event) => names.onChange(index, event.target.value)}
                  disabled={disabled}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className={styles.submitRow}>{children}</div>
      <p className={styles.securityHint}>{t('chatgpt_web.import_security_hint')}</p>
    </section>
  );
}
