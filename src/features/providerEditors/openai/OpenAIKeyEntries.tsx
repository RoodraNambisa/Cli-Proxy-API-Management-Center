import { useMemo } from 'react';
import type { TFunction } from 'i18next';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';
import { buildApiKeyEntry } from '@/components/providers/utils';
import { Button } from '@/components/ui/Button';
import type { KeyTestStatus } from '@/features/providers/drafts/useOpenAIEditDraftStore';
import type { ApiKeyEntry } from '@/types';
import type { OpenAIEditOutletContext } from '@/features/providers/drafts/editorContext';
import styles from '@/styles/views/AiProvidersPage.module.scss';
import layoutStyles from '@/styles/views/AiProvidersEditLayout.module.scss';

function StatusLoadingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className={styles.statusIconSpin}>
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M8 1A7 7 0 0 1 8 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StatusSuccessIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="8" fill="var(--success-color, #22c55e)" />
      <path
        d="M4.5 8L7 10.5L11.5 6"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StatusErrorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="8" fill="var(--danger-color, #c65746)" />
      <path
        d="M5 5L11 11M11 5L5 11"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StatusIdleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="7" stroke="var(--text-tertiary, #9ca3af)" strokeWidth="2" />
    </svg>
  );
}

function StatusIcon({ status }: { status: KeyTestStatus['status'] }) {
  switch (status) {
    case 'loading':
      return <StatusLoadingIcon />;
    case 'success':
      return <StatusSuccessIcon />;
    case 'error':
      return <StatusErrorIcon />;
    default:
      return <StatusIdleIcon />;
  }
}

type KeyEditor = Pick<
  OpenAIEditOutletContext,
  | 'form'
  | 'setForm'
  | 'keyTestStatuses'
  | 'setDraftKeyTestStatus'
  | 'resetDraftKeyTestStatuses'
  | 'setTestStatus'
  | 'setTestMessage'
  | 'standaloneId'
  | 'connection'
  | 'saving'
  | 'disableControls'
>;

type Props = {
  t: TFunction;
  editor: KeyEditor;
  tierSupported: boolean;
  isTestingKeys: boolean;
  hasConfiguredModels: boolean;
  testSingleKey: (index: number) => Promise<boolean>;
};

function keyEdits({
  form: { apiKeyEntries: list },
  setForm,
  setDraftKeyTestStatus,
  resetDraftKeyTestStatuses,
  setTestStatus,
  setTestMessage,
}: KeyEditor) {
  const updateEntries = (apiKeyEntries: ApiKeyEntry[], index?: number) => {
    setForm((prev) => ({ ...prev, apiKeyEntries }));
    if (index === undefined) resetDraftKeyTestStatuses(apiKeyEntries.length);
    else setDraftKeyTestStatus(index, { status: 'idle', message: '' });
    setTestStatus('idle');
    setTestMessage('');
  };
  const updateEntry = <Field extends 'apiKey' | 'weight' | 'proxyUrl' | 'serviceTiers'>(
    idx: number,
    field: Field,
    value: ApiKeyEntry[Field]
  ) =>
    updateEntries(
      list.map((entry, i) => (i === idx ? { ...entry, [field]: value } : entry)),
      idx
    );

  return {
    updateEntry,
    addEntry: () => updateEntries([...list, buildApiKeyEntry()]),
    removeEntry: (idx: number) => updateEntries(list.filter((_, i) => i !== idx)),
  };
}

function renderKeyRow(
  entry: ApiKeyEntry,
  index: number,
  { t, editor, hasConfiguredModels, tierSupported, isTestingKeys, testSingleKey }: Props,
  { updateEntry, removeEntry }: ReturnType<typeof keyEdits>,
  suggestions: string[]
) {
  const { keyTestStatuses, standaloneId, connection, form, saving, disableControls } = editor;
  const disabled = saving || disableControls || isTestingKeys;

  const keyStatus = keyTestStatuses[index]?.status ?? 'idle';
  const canTestKey = Boolean(entry.apiKey?.trim()) && hasConfiguredModels;

  return (
    <div
      key={entry.credentialId ?? index}
      className={`${styles.keyTableRow} ${layoutStyles.keyRow}`}
    >
      {/* 序号 */}
      <div className={styles.keyTableColIndex}>{index + 1}</div>

      {/* 状态指示灯 */}
      <div className={styles.keyTableColStatus} title={keyTestStatuses[index]?.message || ''}>
        <StatusIcon status={keyStatus} />
      </div>

      {/* Key 输入框 */}
      <div className={`${styles.keyTableColKey} ${layoutStyles.keyField}`}>
        <span className={layoutStyles.keyLabel} aria-hidden="true">
          {t('common.api_key')}
        </span>
        <input
          type="text"
          aria-label={`${t('common.api_key')} ${index + 1}`}
          value={entry.apiKey}
          onChange={(e) => updateEntry(index, 'apiKey', e.target.value)}
          disabled={disabled}
          className={`input ${styles.keyTableInput}`}
          placeholder={t('ai_providers.openai_key_placeholder')}
        />
      </div>

      <div className={`${styles.keyTableColWeight} ${layoutStyles.keyField}`}>
        <span className={layoutStyles.keyLabel} aria-hidden="true">
          {t('ai_providers.weight_label')}
        </span>
        <CredentialWeightInput
          compact
          ariaLabel={`${t('ai_providers.weight_label')} ${index + 1}`}
          value={entry.weight}
          onChange={(weight) => updateEntry(index, 'weight', weight)}
          disabled={disabled}
        />
      </div>

      {/* Proxy 输入框 */}
      <div className={`${styles.keyTableColProxy} ${layoutStyles.keyField}`}>
        <span className={layoutStyles.keyLabel} aria-hidden="true">
          {t('common.proxy_url')}
        </span>
        <input
          type="text"
          aria-label={`${t('common.proxy_url')} ${index + 1}`}
          value={entry.proxyUrl ?? ''}
          onChange={(e) => updateEntry(index, 'proxyUrl', e.target.value)}
          disabled={disabled}
          className={`input ${styles.keyTableInput}`}
          placeholder={t('ai_providers.openai_proxy_placeholder')}
        />
      </div>

      {/* 操作按钮 */}
      <div className={`${styles.keyTableColAction} ${layoutStyles.keyActions}`}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void testSingleKey(index)}
          disabled={disabled || !canTestKey}
          loading={keyStatus === 'loading'}
        >
          {t('ai_providers.openai_test_single_action')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => removeEntry(index)}
          disabled={disabled || (form.apiKeyEntries.length <= 1 && !standaloneId)}
        >
          {t('common.delete')}
        </Button>
      </div>
      {tierSupported && (
        <details className={styles.keyTiers}>
          <summary>
            {t('tier_policy.title')} · {entry.channelName || `Key ${index + 1}`}
            {entry.serviceTiers?.['service-tier-policy'] &&
              ' · ' + t('tier_policy.' + entry.serviceTiers['service-tier-policy'])}
          </summary>
          <TierEditor
            authName={entry.credentialId}
            configId={entry.credentialId}
            connection={connection}
            fields={entry.serviceTiers ?? {}}
            parent={form.serviceTiers ?? {}}
            priority={Number(entry.management?.priority ?? form.priority ?? 0)}
            disabled={saving || disableControls}
            suggestions={suggestions}
            onChange={(v) => updateEntry(index, 'serviceTiers', v)}
          />
        </details>
      )}
    </div>
  );
}

export function OpenAIKeyEntries(props: Props) {
  const { t, editor, tierSupported, isTestingKeys } = props;
  const { form, saving, disableControls } = editor;
  const list = form.apiKeyEntries;
  const actions = keyEdits(editor);
  const suggestions = useMemo(
    () => (tierSupported ? form.modelEntries.map((m) => m.name) : []),
    [tierSupported, form.modelEntries]
  );
  return (
    <div className={styles.keyEntriesSection}>
      <div className={styles.keyEntriesHeader}>
        <label className={styles.keyEntriesTitle}>
          {t('ai_providers.openai_add_modal_keys_label')}
        </label>
        <span className={styles.keyEntriesHint}>{t('ai_providers.openai_keys_hint')}</span>
      </div>
      <div className={styles.keyEntriesList}>
        <div className={styles.keyEntriesToolbar}>
          <span className={styles.keyEntriesCount}>
            {t('ai_providers.openai_keys_count')}: {list.length}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={actions.addEntry}
            disabled={saving || disableControls || isTestingKeys}
            className={styles.addKeyButton}
          >
            {t('ai_providers.openai_keys_add_btn')}
          </Button>
        </div>
        {list.length > 0 && (
          <div className={styles.sectionHint}>{t('ai_providers.weight_hint')}</div>
        )}
        {list.length > 0 && (
          <div className={`${styles.keyTableShell} ${layoutStyles.keyTable}`}>
            {/* 表头 */}
            <div className={`${styles.keyTableHeader} ${layoutStyles.keyHeader}`}>
              <div className={styles.keyTableColIndex}>#</div>
              <div className={styles.keyTableColStatus}>{t('common.status')}</div>
              <div className={styles.keyTableColKey}>{t('common.api_key')}</div>
              <div className={styles.keyTableColWeight}>{t('ai_providers.weight_label')}</div>
              <div className={styles.keyTableColProxy}>{t('common.proxy_url')}</div>
              <div className={styles.keyTableColAction}>{t('common.action')}</div>
            </div>

            {list.map((entry, index) => renderKeyRow(entry, index, props, actions, suggestions))}
          </div>
        )}
      </div>
    </div>
  );
}
