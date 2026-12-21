import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { CompatibleModelInputList } from '@/components/config/CompatibleModelInputList';
import type { GeminiFormState } from '@/components/providers';
import { CredentialRequestRetryInput } from '@/components/providers/CredentialRequestRetryInput';
import { CredentialRequestScopedErrorsEditor } from '@/components/providers/RequestScopedErrorsEditor';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { HeaderInputList } from '@/components/ui/HeaderInputList';
import { Input } from '@/components/ui/Input';
import { ModelInputList } from '@/components/ui/ModelInputList';
import { Select } from '@/components/ui/Select';
import { useEditorEscape } from '@/features/providers/useEditorSession';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import type { ModelTestState } from './useProviderConnectivity';
import layoutStyles from '@/styles/views/AiProvidersEditLayout.module.scss';
import styles from '@/styles/views/AiProvidersPage.module.scss';

type ScreenProps = {
  editor: {
    handleBack: () => void;
    handleSave: () => Promise<void>;
    loading: boolean;
    saving: boolean;
  };
  t: TFunction;
  title: string;
  canSave: boolean;
  discoveryOpen?: boolean;
  children: ReactNode;
};

export function ProviderEditScreen({
  editor: { handleBack, handleSave, loading, saving },
  t,
  title,
  canSave,
  discoveryOpen,
  children,
}: ScreenProps) {
  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });
  useEditorEscape(handleBack, saving || discoveryOpen);

  return (
    <SecondaryScreenShell
      ref={swipeRef}
      contentClassName={layoutStyles.content}
      title={title}
      onBack={handleBack}
      backLabel={t('common.back')}
      backAriaLabel={t('common.back')}
      hideTopBarBackButton
      hideTopBarRightAction
      floatingAction={
        <div className={layoutStyles.floatingActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleBack}
            className={layoutStyles.floatingBackButton}
          >
            {t('common.back')}
          </Button>
          <Button
            size="sm"
            onClick={() => void handleSave()}
            loading={saving}
            disabled={!canSave}
            className={layoutStyles.floatingSaveButton}
          >
            {t('common.save')}
          </Button>
        </div>
      }
      isLoading={loading}
      loadingLabel={t('common.loading')}
    >
      <Card>{children}</Card>
    </SecondaryScreenShell>
  );
}

type Fields<Form> = {
  form: Form;
  setForm: Dispatch<SetStateAction<Form>>;
  disabled: boolean;
  t: TFunction;
};

type RequestFields = Pick<
  GeminiFormState,
  'requestRetry' | 'requestScopedErrors' | 'weight' | 'priority' | 'prefix' | 'headers'
>;

export function ProviderRequestFields<Form extends RequestFields>({
  form,
  setForm,
  disabled,
  t,
  children,
  scope,
}: Fields<Form> & { children: ReactNode; scope: 'channel' | 'credential' }) {
  const setPriority = (raw: string) => {
    const parsed = raw.trim() === '' ? undefined : Number(raw);
    const priority = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
    setForm((prev) => ({ ...prev, priority }));
  };

  return (
    <>
      <CredentialRequestRetryInput
        value={form.requestRetry}
        onChange={(requestRetry) => setForm((prev) => ({ ...prev, requestRetry }))}
        disabled={disabled}
      />
      {scope === 'channel' && (
        <div className={styles.sectionHint}>{t('ai_providers.provider_request_retry_scope')}</div>
      )}
      <CredentialRequestScopedErrorsEditor
        value={form.requestScopedErrors}
        onChange={(requestScopedErrors) => setForm((prev) => ({ ...prev, requestScopedErrors }))}
        disabled={disabled}
      />
      {scope === 'credential' && (
        <CredentialWeightInput
          value={form.weight}
          onChange={(weight) => setForm((prev) => ({ ...prev, weight }))}
          disabled={disabled}
        />
      )}
      <Input
        label={t('ai_providers.priority_label')}
        hint={t('ai_providers.priority_hint')}
        type="number"
        step={1}
        value={form.priority ?? ''}
        onChange={(e) => setPriority(e.target.value)}
        disabled={disabled}
      />
      <Input
        label={t('ai_providers.prefix_label')}
        placeholder={t('ai_providers.prefix_placeholder')}
        value={form.prefix ?? ''}
        onChange={(e) => setForm((prev) => ({ ...prev, prefix: e.target.value }))}
        hint={t('ai_providers.prefix_hint')}
        disabled={disabled}
      />
      {children}
      <HeaderInputList
        entries={form.headers}
        onChange={(headers) => setForm((prev) => ({ ...prev, headers }))}
        addLabel={t('common.custom_headers_add')}
        keyPlaceholder={t('common.custom_headers_key_placeholder')}
        valuePlaceholder={t('common.custom_headers_value_placeholder')}
        removeButtonTitle={t('common.delete')}
        removeButtonAriaLabel={t('common.delete')}
        disabled={disabled}
      />
    </>
  );
}

type ModelOptions =
  | { provider: 'gemini' | 'claude' }
  | {
      provider: 'openai';
      editing: boolean;
      tierEditor: ReactNode;
      modelSetting: ComponentProps<typeof ModelInputList>['modelSetting'];
    };

type ModelProps<Form> = Fields<Form> &
  ModelOptions & {
    onDiscover: () => void;
    children?: ReactNode;
  };

export function ProviderModelFields<Form extends Pick<GeminiFormState, 'modelEntries'>>(
  props: ModelProps<Form>
) {
  const { provider, form, setForm, disabled, t, onDiscover, children } = props;
  const title =
    props.provider === 'openai'
      ? t(
          props.editing
            ? 'ai_providers.openai_edit_modal_models_label'
            : 'ai_providers.openai_add_modal_models_label'
        )
      : t(`ai_providers.${provider}_models_label`);
  const addRow = () =>
    setForm((prev) => ({
      ...prev,
      modelEntries: [...prev.modelEntries, { name: '', alias: '' }],
    }));
  const list: ComponentProps<typeof ModelInputList> = {
    entries: form.modelEntries,
    onChange: (modelEntries) => setForm((prev) => ({ ...prev, modelEntries })),
    showDisplayName: true,
    showContextLength: true,
    showThinking: true,
    namePlaceholder: t('common.model_name_placeholder'),
    aliasPlaceholder: t('common.model_alias_placeholder'),
    disabled,
    hideAddButton: true,
    removeButtonTitle: t('common.delete'),
    removeButtonAriaLabel: t('common.delete'),
  };

  return (
    <div className={styles.modelConfigSection}>
      <div className={styles.modelConfigHeader}>
        <label className={styles.modelConfigTitle}>{title}</label>
        <div className={styles.modelConfigToolbar}>
          <Button variant="secondary" size="sm" onClick={addRow} disabled={disabled}>
            {t(`ai_providers.${provider}_models_add_btn`)}
          </Button>
          <Button variant="secondary" size="sm" onClick={onDiscover} disabled={disabled}>
            {t(`ai_providers.${provider}_models_fetch_button`)}
          </Button>
        </div>
      </div>
      <div className={styles.sectionHint}>{t(`ai_providers.${provider}_models_hint`)}</div>
      {props.provider === 'openai' ? (
        <>
          {props.tierEditor}
          <ModelInputList {...list} modelSetting={props.modelSetting} showInputModalities />
        </>
      ) : (
        <CompatibleModelInputList {...list} />
      )}
      {children}
    </div>
  );
}

export function ProviderExcludedModels<Form extends Pick<GeminiFormState, 'excludedText'>>({
  form,
  setForm,
  disabled,
  t,
}: Fields<Form>) {
  return (
    <div className="form-group">
      <label>{t('ai_providers.excluded_models_label')}</label>
      <textarea
        className="input"
        placeholder={t('ai_providers.excluded_models_placeholder')}
        value={form.excludedText}
        onChange={(e) => setForm((prev) => ({ ...prev, excludedText: e.target.value }))}
        rows={4}
        disabled={disabled}
      />
      <div className="hint">{t('ai_providers.excluded_models_hint')}</div>
    </div>
  );
}

type TestProps = {
  provider: 'claude' | 'openai';
  t: TFunction;
  state: ModelTestState;
  options: { value: string; label: string }[];
  disabled: boolean;
  canTest: boolean;
  onTest: () => Promise<void>;
};

export function ProviderModelTest({
  provider,
  t,
  state,
  options,
  disabled,
  canTest,
  onTest,
}: TestProps) {
  const {
    availableModels,
    testModel,
    setTestModel,
    testStatus,
    setTestStatus,
    testMessage,
    setTestMessage,
  } = state;
  const title = t(`ai_providers.${provider}_test_title`);
  const loading = testStatus === 'loading';
  return (
    <>
      <div className={styles.modelTestPanel}>
        <div className={styles.modelTestMeta}>
          <label className={styles.modelTestLabel}>{title}</label>
          <span className={styles.modelTestHint}>{t(`ai_providers.${provider}_test_hint`)}</span>
        </div>
        <div className={styles.modelTestControls}>
          <Select
            value={testModel}
            options={options}
            onChange={(value) => {
              setTestModel(value);
              setTestStatus('idle');
              setTestMessage('');
            }}
            placeholder={
              availableModels.length
                ? t(`ai_providers.${provider}_test_select_placeholder`)
                : t(`ai_providers.${provider}_test_select_empty`)
            }
            className={styles.openaiTestSelect}
            ariaLabel={title}
            disabled={disabled || loading || availableModels.length === 0}
          />
          <Button
            variant={testStatus === 'error' ? 'danger' : 'secondary'}
            size="sm"
            onClick={() => void onTest()}
            loading={loading}
            disabled={disabled || loading || !canTest}
            title={provider === 'openai' ? t('ai_providers.openai_test_all_hint') : undefined}
            className={styles.modelTestAllButton}
          >
            {t(
              provider === 'openai'
                ? 'ai_providers.openai_test_all_action'
                : 'ai_providers.claude_test_action'
            )}
          </Button>
        </div>
      </div>
      {testMessage && (
        <div
          className={`status-badge ${testStatus === 'error' ? 'error' : testStatus === 'success' ? 'success' : 'muted'}`}
        >
          {testMessage}
        </div>
      )}
    </>
  );
}
