import { useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';
import { modelTierSetting } from '@/components/providers/modelTierSetting';
import { buildOpenAIChatCompletionsEndpoint } from '@/components/providers/utils';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useTierSupport } from '@/hooks/useTierSupport';
import { useTierModelRows } from '@/hooks/useTierModelRows';
import { buildHeaderObject, hasHeader } from '@/utils/headers';
import type { TierFields } from '@/utils/serviceTierPolicy';
import type { OpenAIEditOutletContext } from './AiProvidersOpenAIEditLayout';
import { OpenAIKeyEntries } from '@/features/providerEditors/openai/OpenAIKeyEntries';
import {
  ProviderEditScreen,
  ProviderModelFields,
  ProviderModelTest,
  ProviderRequestFields,
} from '@/features/providerEditors/shared/ProviderEditFields';
import {
  checkModelResponse,
  connectivityError,
  useProviderConnectivity,
} from '@/features/providerEditors/shared/useProviderConnectivity';
import styles from './AiProvidersPage.module.scss';

function useOpenAIKeyTests(editor: OpenAIEditOutletContext, t: TFunction) {
  const { form, setTestStatus, setTestMessage, setDraftKeyTestStatus, resetDraftKeyTestStatuses } =
    editor;
  const { options, modelName, report, showNotification } = useProviderConnectivity(editor, {
    count: form.apiKeyEntries.length,
    reset: resetDraftKeyTestStatuses,
  });
  const [isTestingKeys, setIsTestingKeys] = useState(false);

  const tests = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    tests.current = controller;
    return () => controller.abort();
  }, []);

  const getEndpoint = () => {
    const baseUrl = form.baseUrl.trim();
    return baseUrl ? buildOpenAIChatCompletionsEndpoint(baseUrl) : '';
  };

  const runSingleKeyTest = async (keyIndex: number, endpoint: string): Promise<boolean> => {
    const signal = tests.current?.signal;
    if (!signal || signal.aborted) return false;

    if (!endpoint) {
      showNotification(t('notification.openai_test_url_required'), 'error');
      return false;
    }

    const keyEntry = form.apiKeyEntries[keyIndex];
    if (!keyEntry?.apiKey?.trim()) {
      setDraftKeyTestStatus(keyIndex, {
        status: 'error',
        message: t('notification.openai_test_key_required'),
      });
      return false;
    }

    if (!modelName) {
      showNotification(t('notification.openai_test_model_required'), 'error');
      return false;
    }

    const customHeaders = buildHeaderObject(form.headers);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...customHeaders,
    };
    if (!hasHeader(headers, 'authorization')) {
      headers.Authorization = `Bearer ${keyEntry.apiKey.trim()}`;
    }

    // Set loading state for this key
    setDraftKeyTestStatus(keyIndex, { status: 'loading', message: '' });

    try {
      await checkModelResponse(
        {
          method: 'POST',
          url: endpoint,
          header: Object.keys(headers).length ? headers : undefined,
          data: JSON.stringify({
            model: modelName,
            messages: [{ role: 'user', content: 'Hi' }],
            stream: false,
            max_tokens: 5,
          }),
        },
        signal
      );
      if (signal.aborted) return false;
      setDraftKeyTestStatus(keyIndex, { status: 'success', message: '' });
      return true;
    } catch (err) {
      if (signal.aborted) return false;
      setDraftKeyTestStatus(keyIndex, {
        status: 'error',
        message: connectivityError(err, 'openai', t),
      });
      return false;
    }
  };

  const testSingleKey = async (keyIndex: number) => {
    if (isTestingKeys) return false;
    setIsTestingKeys(true);
    try {
      return await runSingleKeyTest(keyIndex, getEndpoint());
    } finally {
      setIsTestingKeys(false);
    }
  };

  const testAllKeys = async () => {
    if (isTestingKeys) return;
    const endpoint = getEndpoint();
    if (!endpoint) return report(t('notification.openai_test_url_required'), 'error');
    if (!modelName) return report(t('notification.openai_test_model_required'), 'error');

    const validKeyIndexes = form.apiKeyEntries
      .map((entry, index) => (entry.apiKey?.trim() ? index : -1))
      .filter((index) => index >= 0);

    if (!validKeyIndexes.length) return report(t('notification.openai_test_key_required'), 'error');
    setIsTestingKeys(true);
    setTestStatus('loading');
    setTestMessage(t('ai_providers.openai_test_running'));
    resetDraftKeyTestStatuses(form.apiKeyEntries.length);
    try {
      const results = await Promise.all(
        validKeyIndexes.map((index) => runSingleKeyTest(index, endpoint))
      );
      if (tests.current?.signal.aborted) return;
      const success = results.filter(Boolean).length;
      const failed = results.length - success;
      if (!failed) report(t('ai_providers.openai_test_all_success', { count: success }), 'success');
      else if (!success)
        report(t('ai_providers.openai_test_all_failed', { count: failed }), 'error');
      else report(t('ai_providers.openai_test_all_partial', { success, failed }), 'warning');
    } finally {
      setIsTestingKeys(false);
    }
  };
  return { options, isTestingKeys, testSingleKey, testAllKeys, showNotification };
}

export function AiProvidersOpenAIEditPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const editor = useOutletContext<OpenAIEditOutletContext>();
  const {
    standaloneId,
    connection,
    loadFailure,
    retryLoad,
    saveError,
    hasIndexParam,
    invalidIndexParam,
    invalidIndex,
    disableControls,
    loading,
    saving,
    form,
    setForm,
  } = editor;
  const { options, isTestingKeys, testSingleKey, testAllKeys, showNotification } =
    useOpenAIKeyTests(editor, t);
  const disabled = disableControls || saving || isTestingKeys;
  const canSave = !disabled && !loading && !invalidIndexParam && !invalidIndex;
  const hasConfiguredModels = options.length > 0;
  const hasTestableKeys = form.apiKeyEntries.some((entry) => entry.apiKey?.trim());
  const fields = { form, setForm, t, disabled };

  const title = hasIndexParam
    ? t('ai_providers.openai_edit_modal_title')
    : t('ai_providers.openai_add_modal_title');
  const openOpenaiModelDiscovery = () => {
    const baseUrl = form.baseUrl.trim();
    if (!baseUrl) {
      showNotification(t('ai_providers.openai_models_fetch_invalid_url'), 'error');
      return;
    }
    navigate('models', { state: location.state });
  };

  const tierSupported = useTierSupport();
  const rows = useTierModelRows(tierSupported, form.modelEntries);
  const tiers = {
    rows,
    fields: form.serviceTiers ?? {},
    priority: form.priority,
    disabled: saving || disableControls,
    onChange: (serviceTiers: TierFields) => setForm((prev) => ({ ...prev, serviceTiers })),
  };

  return (
    <ProviderEditScreen editor={editor} title={title} t={t} canSave={canSave}>
      {saveError && (
        <div role="alert" className="error-box">
          {saveError}
        </div>
      )}
      {invalidIndexParam || invalidIndex ? (
        <div role="alert" className="error-box">
          {t(loadFailure || 'common.invalid_provider_index')}
          {loadFailure && (
            <Button variant="secondary" size="sm" onClick={retryLoad}>
              {t('provider_draft.retry')}
            </Button>
          )}
        </div>
      ) : (
        <div className={styles.openaiEditForm}>
          <Input
            label={t('ai_providers.openai_add_modal_name_label')}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            disabled={disabled}
          />

          <ProviderRequestFields {...fields} scope="channel">
            <Input
              label={t('ai_providers.openai_add_modal_url_label')}
              value={form.baseUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              disabled={disabled}
            />
          </ProviderRequestFields>
          <ProviderModelFields
            {...fields}
            provider="openai"
            editing={hasIndexParam}
            onDiscover={openOpenaiModelDiscovery}
            modelSetting={modelTierSetting(tiers)}
            tierEditor={
              tierSupported && (
                <TierEditor
                  {...tiers}
                  authName={standaloneId}
                  configId={standaloneId}
                  connection={connection}
                  suggestions={form.modelEntries.map((m) => m.name)}
                />
              )
            }
          >
            <ProviderModelTest
              t={t}
              state={editor}
              provider="openai"
              disabled={disabled}
              options={options}
              canTest={hasConfiguredModels && hasTestableKeys}
              onTest={testAllKeys}
            />
          </ProviderModelFields>
          <OpenAIKeyEntries
            t={t}
            editor={editor}
            tierSupported={tierSupported}
            isTestingKeys={isTestingKeys}
            hasConfiguredModels={hasConfiguredModels}
            testSingleKey={testSingleKey}
          />
        </div>
      )}
    </ProviderEditScreen>
  );
}
