import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { IconCopy, IconEdit, IconRefreshCw, IconTrash2 } from '@/components/ui/icons';
import { API_KEY_NAME_LIMIT } from '@/utils/apiKeyGroups';
import { formatDateTime } from '@/utils/format';
import type { useApiKeyPage } from './useApiKeyPage';
import { ConfigTable, ConfigTableRow, ConfigSummary } from './ConfigTable';
import keyStyles from './ApiKeysCardEditor.module.scss';
import styles from './VisualConfigEditor.module.scss';

type KeyListProps = {
  count: number;
  pendingCount: number;
  toolbarRef: ReturnType<typeof useApiKeyPage>['top'];
  list: Pick<
    ReturnType<typeof useApiKeyPage>,
    'query' | 'setQuery' | 'showDrafts' | 'filterDrafts' | 'total' | 'page' | 'pages' | 'changePage'
  >;
  disabled?: boolean;
  providerGroupsLoading: boolean;
  updating: boolean;
  loadProviderGroups: () => Promise<void>;
  openAddModal: () => void;
  children: ReactNode;
};

export function ApiKeyList({
  count,
  pendingCount,
  toolbarRef,
  list,
  disabled,
  providerGroupsLoading,
  updating,
  loadProviderGroups,
  openAddModal,
  children,
}: KeyListProps) {
  const { t } = useTranslation();
  return (
    <>
      <div ref={toolbarRef} className={keyStyles.toolbar}>
        {(count > 1 || list.query) && (
          <input
            className="input"
            type="search"
            autoComplete="off"
            value={list.query}
            data-settings-default-focus=""
            aria-label={t('key_workspace.find')}
            placeholder={t('key_workspace.find')}
            onChange={(e) => list.setQuery(e.target.value)}
          />
        )}
        <div className={styles.apiKeyHeaderActions}>
          {pendingCount > 0 && (
            <Button
              variant={list.filterDrafts ? 'primary' : 'secondary'}
              size="sm"
              type="button"
              aria-pressed={list.filterDrafts}
              onClick={list.showDrafts}
            >
              {t('key_workspace.pending', { count: pendingCount })}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadProviderGroups()}
            loading={providerGroupsLoading}
            disabled={disabled || pendingCount > 0 || providerGroupsLoading || updating}
            title={t('config_management.visual.api_keys.provider_refresh')}
          >
            <IconRefreshCw size={14} />
            {t('config_management.visual.api_keys.provider_refresh')}
          </Button>
          <Button size="sm" onClick={openAddModal} disabled={disabled}>
            {t('config_management.visual.api_keys.add')}
          </Button>
        </div>
      </div>

      {list.query && list.total === 0 && (
        <div role="status" className={styles.emptyState}>
          {t('key_workspace.none')}
        </div>
      )}
      {count === 0 ? (
        <div className={styles.emptyState}>{t('config_management.visual.api_keys.empty')}</div>
      ) : (
        <div className={keyStyles.table} hidden={list.total === 0}>
          <ConfigTable
            label={t('config_management.visual.api_keys.label')}
            columns={[
              t('config_management.visual.api_keys.name_key_column'),
              t('config_management.visual.api_keys.provider_column'),
              t('key_workspace.limits'),
              t('config_management.visual.api_keys.last_used'),
              t('config_management.visual.common.actions'),
            ]}
          >
            {children}
          </ConfigTable>
          {list.pages > 1 && (
            <div className={keyStyles.pages}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={list.page === 1}
                onClick={() => list.changePage(list.page - 1)}
              >
                {t('auth_files.pagination_prev')}
              </Button>
              <span role="status">
                {t('key_workspace.page', {
                  current: list.page,
                  total: list.pages,
                  count: list.total,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={list.page >= list.pages}
                onClick={() => list.changePage(list.page + 1)}
              >
                {t('auth_files.pagination_next')}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// The row renders the masked label. The parent binds actions to the original row identity.
type KeyRowProps = {
  t: TFunction;
  disabled?: boolean;
  summary: {
    title: string;
    hidden: boolean;
    reveal?: number;
    pending: boolean;
    maskedKey: string;
    providers?: string;
    lastUsed?: string;
    usageAvailable: boolean;
    limits?: {
      allowedPriorities?: number[];
      excludedPriorities?: number[];
      concurrencyLimit?: number;
      rpmLimit?: number;
      admissionSupported: boolean;
    };
  };
  actions: { copy: () => void; edit: () => void; remove: () => void };
  traffic: ReactNode;
  children: ReactNode;
};

export function ApiKeyRow({ t, disabled, summary, actions, traffic, children }: KeyRowProps) {
  const { title, hidden, reveal, pending, maskedKey, providers, lastUsed, usageAvailable, limits } =
    summary;
  return (
    <ConfigTableRow
      title={title}
      hidden={hidden}
      reveal={reveal}
      labels={[
        t('config_management.visual.api_keys.name_key_column'),
        t('config_management.visual.api_keys.provider_column'),
        t('key_workspace.limits'),
        t('config_management.visual.api_keys.last_used'),
      ]}
      toggleLabel={t('config_management.visual.api_keys.restrictions')}
      cells={[
        <div>
          <div className={keyStyles.name}>
            <strong>{title}</strong>
            <code>{maskedKey}</code>
            {pending && (
              <small className={keyStyles.pending}>
                {t('config_management.status_dirty_short')}
              </small>
            )}
          </div>
          {traffic}
        </div>,
        <span title={providers}>{providers ?? '—'}</span>,
        limits ? (
          <ConfigSummary
            empty={t('config_management.visual.api_keys.provider_unrestricted')}
            entries={[
              [
                t('config_management.visual.api_keys.priority_allowed'),
                limits.allowedPriorities?.join(', '),
              ],
              [
                t('config_management.visual.api_keys.priority_excluded'),
                limits.excludedPriorities?.join(', '),
              ],
              [
                t('traffic.concurrency_limit'),
                limits.admissionSupported && (limits.concurrencyLimit ?? 0) > 0
                  ? String(limits.concurrencyLimit)
                  : undefined,
              ],
              [
                'RPM',
                limits.admissionSupported && (limits.rpmLimit ?? 0) > 0
                  ? String(limits.rpmLimit)
                  : undefined,
              ],
            ]}
          />
        ) : (
          '—'
        ),
        <span title={t('config_management.visual.api_keys.last_used_hint')}>
          {lastUsed ? (
            <time dateTime={lastUsed}>{formatDateTime(lastUsed)}</time>
          ) : (
            t(
              `config_management.visual.api_keys.${usageAvailable ? 'last_used_never' : 'last_used_unavailable'}`
            )
          )}
        </span>,
      ]}
      actions={
        <>
          <Button
            className={keyStyles.iconAction}
            variant="ghost"
            size="sm"
            onClick={actions.copy}
            disabled={disabled}
            title={t('common.copy')}
            aria-label={t('common.copy')}
          >
            <IconCopy size={15} />
          </Button>
          <Button
            className={keyStyles.iconAction}
            variant="ghost"
            size="sm"
            onClick={actions.edit}
            disabled={disabled || pending}
            title={t('config_management.visual.common.edit')}
            aria-label={t('config_management.visual.common.edit')}
          >
            <IconEdit size={15} />
          </Button>
          <Button
            className={`${keyStyles.iconAction} ${styles.destructiveAction}`}
            variant="ghost"
            size="sm"
            onClick={actions.remove}
            disabled={disabled || pending}
            title={t('config_management.visual.common.delete')}
            aria-label={t('config_management.visual.common.delete')}
          >
            <IconTrash2 size={15} />
          </Button>
        </>
      }
    >
      {children}
    </ConfigTableRow>
  );
}

type ApiKeyDialogProps = {
  disabled?: boolean;
  namesSupported: boolean;
  providerGroupsLoading: boolean;
  form: {
    apiKeyInputId: string;
    modalOpen: boolean;
    editing: boolean;
    inputName: string;
    inputValue: string;
    nameError: string;
    formError: string;
    onNameChange: (value: string) => void;
    setInputValue: (value: string) => void;
    closeModal: () => void;
    handleSave: () => void;
    handleGenerate: () => void;
  };
};

export function ApiKeyDialog({
  form,
  disabled,
  namesSupported,
  providerGroupsLoading,
}: ApiKeyDialogProps) {
  const { t } = useTranslation();
  const {
    apiKeyInputId,
    modalOpen,
    editing,
    inputName,
    inputValue,
    nameError,
    formError,
    onNameChange,
    setInputValue,
    closeModal,
    handleSave,
    handleGenerate,
  } = form;
  const apiKeyHintId = `${apiKeyInputId}-hint`;
  const apiKeyErrorId = `${apiKeyInputId}-error`;

  return (
    <Modal
      open={modalOpen}
      onClose={closeModal}
      title={
        editing
          ? t('config_management.visual.api_keys.edit_title')
          : t('config_management.visual.api_keys.add_title')
      }
      footer={
        <>
          <Button variant="secondary" onClick={closeModal} disabled={disabled}>
            {t('config_management.visual.common.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={disabled}>
            {editing
              ? t('config_management.visual.common.update')
              : t('config_management.visual.common.add')}
          </Button>
        </>
      }
    >
      <div className="form-group">
        <label htmlFor={`${apiKeyInputId}-name`}>
          {t('config_management.visual.api_keys.name_label')}
        </label>
        <input
          id={`${apiKeyInputId}-name`}
          className="input"
          value={inputName}
          placeholder={t('config_management.visual.api_keys.name_placeholder')}
          maxLength={API_KEY_NAME_LIMIT * 2}
          disabled={disabled || !namesSupported || providerGroupsLoading}
          onChange={(event) => onNameChange(event.target.value)}
          aria-invalid={Boolean(nameError)}
          aria-describedby={`${apiKeyInputId}-name-hint`}
        />
        <div id={`${apiKeyInputId}-name-hint`} className="hint">
          {t(
            `config_management.visual.api_keys.${namesSupported ? 'name_hint' : 'name_unsupported'}`
          )}
        </div>
        {nameError && (
          <div className="error-box" role="alert">
            {nameError}
          </div>
        )}
      </div>
      <div className="form-group">
        <label htmlFor={apiKeyInputId}>{t('config_management.visual.api_keys.input_label')}</label>
        <div className={styles.apiKeyModalInputRow}>
          <input
            id={apiKeyInputId}
            className="input"
            placeholder={t('config_management.visual.api_keys.input_placeholder')}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            disabled={disabled}
            aria-describedby={formError ? `${apiKeyErrorId} ${apiKeyHintId}` : apiKeyHintId}
            aria-invalid={Boolean(formError)}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleGenerate}
            disabled={disabled}
          >
            {t('config_management.visual.api_keys.generate')}
          </Button>
        </div>
        <div id={apiKeyHintId} className="hint">
          {t('config_management.visual.api_keys.input_hint')}
        </div>
        {formError && (
          <div id={apiKeyErrorId} className="error-box">
            {formError}
          </div>
        )}
      </div>
    </Modal>
  );
}
