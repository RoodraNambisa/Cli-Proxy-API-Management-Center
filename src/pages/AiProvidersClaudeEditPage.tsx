import { useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { buildClaudeMessagesEndpoint, parseTextList } from '@/components/providers/utils';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { buildHeaderObject, hasHeader } from '@/utils/headers';
import type { ClaudeEditOutletContext } from '@/features/providers/drafts/editorContext';
import {
  ProviderEditScreen,
  ProviderExcludedModels,
  ProviderModelFields,
  ProviderModelTest,
  ProviderRequestFields,
} from '@/features/providerEditors/shared/ProviderEditFields';
import {
  checkModelResponse,
  connectivityError,
  useProviderConnectivity,
} from '@/features/providerEditors/shared/useProviderConnectivity';
import styles from '@/styles/views/AiProvidersPage.module.scss';

const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';

const resolveBearerTokenFromAuthorization = (headers: Record<string, string>): string => {
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'authorization');
  if (!entry) return '';
  const value = String(entry[1] ?? '').trim();
  if (!value) return '';
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
};

function useClaudeConnectivity(editor: ClaudeEditOutletContext, t: TFunction) {
  const { form, setTestStatus, setTestMessage } = editor;
  const { modelName, options, report, getTestSignal } = useProviderConnectivity(editor);
  const [isTesting, setIsTesting] = useState(false);
  const run = async () => {
    const signal = getTestSignal();
    if (isTesting || !signal || signal.aborted) return;
    if (!modelName) return report(t('ai_providers.claude_test_model_required'), 'error');

    const customHeaders = buildHeaderObject(form.headers);
    const apiKey = form.apiKey.trim();
    const hasApiKeyHeader = hasHeader(customHeaders, 'x-api-key');
    const apiKeyFromAuthorization = resolveBearerTokenFromAuthorization(customHeaders);
    const resolvedApiKey = apiKey || apiKeyFromAuthorization;

    if (!resolvedApiKey && !hasApiKeyHeader)
      return report(t('ai_providers.claude_test_key_required'), 'error');
    const endpoint = buildClaudeMessagesEndpoint(form.baseUrl ?? '');
    if (!endpoint) return report(t('ai_providers.claude_test_endpoint_invalid'), 'error');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...customHeaders,
    };

    if (!hasHeader(headers, 'anthropic-version')) {
      headers['anthropic-version'] = DEFAULT_ANTHROPIC_VERSION;
    }
    if (!Object.prototype.hasOwnProperty.call(headers, 'Anthropic-Version')) {
      headers['Anthropic-Version'] = headers['anthropic-version'] ?? DEFAULT_ANTHROPIC_VERSION;
    }

    if (!hasApiKeyHeader && resolvedApiKey) {
      headers['x-api-key'] = resolvedApiKey;
    }
    if (!Object.prototype.hasOwnProperty.call(headers, 'X-Api-Key') && resolvedApiKey) {
      headers['X-Api-Key'] = resolvedApiKey;
    }

    setIsTesting(true);
    setTestStatus('loading');
    setTestMessage(t('ai_providers.claude_test_running'));

    try {
      await checkModelResponse(
        {
          method: 'POST',
          url: endpoint,
          header: headers,
          data: JSON.stringify({
            model: modelName,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Hi' }],
          }),
        },
        signal
      );
      if (signal.aborted) return;
      report(t('ai_providers.claude_test_success'), 'success');
    } catch (err) {
      if (signal.aborted) return;
      report(connectivityError(err, 'claude', t), 'error');
    } finally {
      setIsTesting(false);
    }
  };
  return { run, isTesting, options };
}

function useClaudeCloak({ form, setForm }: Pick<ClaudeEditOutletContext, 'form' | 'setForm'>) {
  // The fields can temporarily unmount while the editor reloads.
  const lastCloakConfigRef = useRef<typeof form.cloak>(null);
  useEffect(() => {
    if (!form.cloak) return;
    lastCloakConfigRef.current = form.cloak;
  }, [form.cloak]);
  const toggle = (enabled: boolean) => {
    if (!enabled && form.cloak) lastCloakConfigRef.current = form.cloak;
    const previous = lastCloakConfigRef.current;
    setForm((prev) => {
      if (!enabled) return { ...prev, cloak: undefined };
      const restored = prev.cloak ?? previous ?? {};
      return {
        ...prev,
        cloak: {
          mode: String(restored.mode ?? 'auto').trim() || 'auto',
          strictMode: restored.strictMode ?? false,
          sensitiveWords: restored.sensitiveWords ?? [],
        },
      };
    });
  };
  const update = (patch: NonNullable<typeof form.cloak>) => {
    setForm((prev) => ({ ...prev, cloak: { ...prev.cloak, ...patch } }));
  };

  return { cloak: form.cloak, toggle, update };
}

type CloakProps = {
  settings: ReturnType<typeof useClaudeCloak>;
  t: TFunction;
  disabled: boolean;
};

function ClaudeCloakFields({ settings: { cloak, toggle, update }, t, disabled }: CloakProps) {
  const cloakModeOptions = useMemo(
    () => [
      { value: 'auto', label: t('ai_providers.claude_cloak_mode_auto') },
      { value: 'always', label: t('ai_providers.claude_cloak_mode_always') },
      { value: 'never', label: t('ai_providers.claude_cloak_mode_never') },
    ],
    [t]
  );

  const resolvedCloakMode = useMemo(() => {
    const mode = (cloak?.mode ?? '').trim().toLowerCase();
    if (!mode) return 'auto';
    if (mode === 'provider') return 'auto';
    if (mode === 'auto' || mode === 'always' || mode === 'never') return mode;
    return 'auto';
  }, [cloak?.mode]);

  return (
    <div className={styles.modelConfigSection}>
      <div className={styles.modelConfigHeader}>
        <label className={styles.modelConfigTitle}>{t('ai_providers.claude_cloak_title')}</label>
        <div className={styles.modelConfigToolbar}>
          <ToggleSwitch
            checked={Boolean(cloak)}
            onChange={toggle}
            disabled={disabled}
            ariaLabel={t('ai_providers.claude_cloak_toggle_aria')}
            label={t('ai_providers.claude_cloak_toggle_label')}
          />
        </div>
      </div>
      <div className={styles.sectionHint}>{t('ai_providers.claude_cloak_hint')}</div>

      {cloak ? (
        <>
          <div className="form-group">
            <label>{t('ai_providers.claude_cloak_mode_label')}</label>
            <Select
              value={resolvedCloakMode}
              options={cloakModeOptions}
              onChange={(mode) => update({ mode })}
              ariaLabel={t('ai_providers.claude_cloak_mode_label')}
              disabled={disabled}
            />
            <div className="hint">{t('ai_providers.claude_cloak_mode_hint')}</div>
          </div>

          <div className="form-group">
            <label>{t('ai_providers.claude_cloak_strict_label')}</label>
            <ToggleSwitch
              checked={Boolean(cloak.strictMode)}
              onChange={(strictMode) => update({ strictMode })}
              disabled={disabled}
              ariaLabel={t('ai_providers.claude_cloak_strict_label')}
            />
            <div className="hint">{t('ai_providers.claude_cloak_strict_hint')}</div>
          </div>

          <div className="form-group">
            <label>{t('ai_providers.claude_cloak_sensitive_words_label')}</label>
            <textarea
              className="input"
              placeholder={t('ai_providers.claude_cloak_sensitive_words_placeholder')}
              value={(cloak.sensitiveWords ?? []).join('\n')}
              onChange={(e) => {
                const nextWords = parseTextList(e.target.value);
                update({ sensitiveWords: nextWords.length ? nextWords : undefined });
              }}
              rows={3}
              disabled={disabled}
            />
            <div className="hint">{t('ai_providers.claude_cloak_sensitive_words_hint')}</div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function AiProvidersClaudeEditPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useLocation();
  const editor = useOutletContext<ClaudeEditOutletContext>();
  const {
    form,
    setForm,
    disableControls,
    saving,
    loading,
    invalidIndex,
    invalidIndexParam,
    hasIndexParam,
  } = editor;
  const { isTesting, options, run } = useClaudeConnectivity(editor, t);
  const cloak = useClaudeCloak(editor);
  const disabled = saving || disableControls || isTesting;
  const canSave = !disabled && !loading && !invalidIndexParam && !invalidIndex;
  const fields = { form, setForm, t, disabled };

  const title = hasIndexParam
    ? t('ai_providers.claude_edit_modal_title')
    : t('ai_providers.claude_add_modal_title');

  return (
    <ProviderEditScreen editor={editor} title={title} t={t} canSave={canSave}>
      {invalidIndexParam || invalidIndex ? (
        <div className={styles.sectionHint}>{t('common.invalid_provider_index')}</div>
      ) : (
        <div className={styles.openaiEditForm}>
          <Input
            label={t('ai_providers.claude_add_modal_key_label')}
            value={form.apiKey}
            onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
            disabled={disabled}
          />

          <ProviderRequestFields {...fields} scope="credential">
            <Input
              label={t('ai_providers.claude_add_modal_url_label')}
              value={form.baseUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              disabled={disabled}
            />
            <Input
              label={t('ai_providers.claude_add_modal_proxy_label')}
              value={form.proxyUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
              disabled={disabled}
            />
          </ProviderRequestFields>
          <ProviderModelFields
            {...fields}
            provider="claude"
            onDiscover={() => navigate('models', { state })}
          >
            <ProviderModelTest
              t={t}
              state={editor}
              provider="claude"
              disabled={disabled}
              options={options}
              canTest={editor.availableModels.length > 0}
              onTest={run}
            />
          </ProviderModelFields>
          <ProviderExcludedModels {...fields} />
          <ClaudeCloakFields settings={cloak} t={t} disabled={disabled} />
        </div>
      )}
    </ProviderEditScreen>
  );
}
