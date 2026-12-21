import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { CompatibleModelInputList } from '@/components/config/CompatibleModelInputList';
import type { ProviderFormState } from '@/components/providers';
import { CodexImageGenerationSelect } from '@/components/providers/CodexImageGeneration';
import { CredentialRequestRetryInput } from '@/components/providers/CredentialRequestRetryInput';
import { CredentialRequestScopedErrorsEditor } from '@/components/providers/RequestScopedErrorsEditor';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { modelTierSetting } from '@/components/providers/modelTierSetting';
import { Button } from '@/components/ui/Button';
import { HeaderInputList } from '@/components/ui/HeaderInputList';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { ProxyRegionFields } from '@/features/proxyIp/ProxyRegionFields';
import type { CodexEditorProvider } from './codexEditForm';
import styles from '@/styles/views/AiProvidersPage.module.scss';

type Fields = {
  form: ProviderFormState;
  setForm: Dispatch<SetStateAction<ProviderFormState>>;
  provider: CodexEditorProvider;
  disabled: boolean;
  t: TFunction;
};

export function CodexBasicFields({ form, setForm, provider, disabled, t }: Fields) {
  return (
    <>
      <Input
        label={t(`ai_providers.${provider}_add_modal_key_label`)}
        value={form.apiKey}
        onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
        disabled={disabled}
      />
      <CredentialRequestRetryInput
        value={form.requestRetry}
        onChange={(requestRetry) => setForm((prev) => ({ ...prev, requestRetry }))}
        disabled={disabled}
      />
      <CredentialRequestScopedErrorsEditor
        value={form.requestScopedErrors}
        onChange={(requestScopedErrors) => setForm((prev) => ({ ...prev, requestScopedErrors }))}
        disabled={disabled}
      />
      <CredentialWeightInput
        value={form.weight}
        onChange={(weight) => setForm((prev) => ({ ...prev, weight }))}
        disabled={disabled}
      />
      <Input
        label={t('ai_providers.priority_label')}
        hint={t('ai_providers.priority_hint')}
        type="number"
        step={1}
        value={form.priority ?? ''}
        onChange={(e) => {
          const raw = e.target.value;
          const parsed = raw.trim() === '' ? undefined : Number(raw);
          setForm((prev) => ({
            ...prev,
            priority: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
          }));
        }}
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
      <Input
        label={t(`ai_providers.${provider}_add_modal_url_label`)}
        value={form.baseUrl ?? ''}
        onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
        disabled={disabled}
      />
      <div className="form-group">
        <label>{t(`ai_providers.${provider}_websockets_label`)}</label>
        <ToggleSwitch
          checked={Boolean(form.websockets)}
          onChange={(value) => setForm((prev) => ({ ...prev, websockets: value }))}
          disabled={disabled}
          ariaLabel={t(`ai_providers.${provider}_websockets_label`)}
        />
        <div className="hint">{t(`ai_providers.${provider}_websockets_hint`)}</div>
      </div>
      {provider === 'codex' && (
        <div id="codex-alpha-search" className="form-group">
          <label>{t(`ai_providers.${provider}_alpha_search_label`)}</label>
          <ToggleSwitch
            checked={Boolean(form.alphaSearch)}
            onChange={(value) => setForm((prev) => ({ ...prev, alphaSearch: value }))}
            disabled={disabled}
            ariaLabel={t(`ai_providers.${provider}_alpha_search_label`)}
          />
          <div className="hint">{t(`ai_providers.${provider}_alpha_search_hint`)}</div>
        </div>
      )}
    </>
  );
}

type RoutingProps = Fields & { imageSupported: boolean; regionSupported: boolean };

export function CodexRoutingFields({
  form,
  setForm,
  provider,
  disabled,
  t,
  imageSupported,
  regionSupported,
}: RoutingProps) {
  return (
    <>
      {provider === 'codex' && imageSupported && (
        <CodexImageGenerationSelect
          id="codex-image-generation"
          value={form.disableImageGeneration}
          onChange={(mode) => setForm((prev) => ({ ...prev, disableImageGeneration: mode }))}
          disabled={disabled}
        />
      )}
      <Input
        label={t(`ai_providers.${provider}_add_modal_proxy_label`)}
        value={form.proxyUrl ?? ''}
        onChange={(e) => setForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
        disabled={disabled}
      />
      {provider === 'codex' && (
        <div className="form-group">
          <ProxyRegionFields
            value={form.proxyRegion}
            onChange={(proxyRegion) => setForm((prev) => ({ ...prev, proxyRegion }))}
            disabled={!regionSupported || disabled}
          />
        </div>
      )}
      <HeaderInputList
        entries={form.headers}
        onChange={(entries) => setForm((prev) => ({ ...prev, headers: entries }))}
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

type ModelProps = Fields & {
  tiers: Parameters<typeof modelTierSetting>[0];
  workModesSupported: boolean;
  onDiscover: () => void;
  canDiscover: boolean;
};

export function CodexModelFields({
  form,
  setForm,
  provider,
  disabled,
  t,
  tiers,
  workModesSupported,
  onDiscover,
  canDiscover,
}: ModelProps) {
  return (
    <>
      <div id="codex-models" className={styles.modelConfigSection}>
        <div className={styles.modelConfigHeader}>
          <label className={styles.modelConfigTitle}>
            {t(`ai_providers.${provider}_models_label`)}
          </label>
          <div className={styles.modelConfigToolbar}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  modelEntries: [...prev.modelEntries, { name: '', alias: '' }],
                }))
              }
              disabled={disabled}
            >
              {t(`ai_providers.${provider}_models_add_btn`)}
            </Button>
            <Button variant="secondary" size="sm" onClick={onDiscover} disabled={!canDiscover}>
              {t(`ai_providers.${provider}_models_fetch_button`)}
            </Button>
          </div>
        </div>
        <div className={styles.sectionHint}>{t(`ai_providers.${provider}_models_hint`)}</div>

        <CompatibleModelInputList
          modelSetting={modelTierSetting(tiers)}
          showDisplayName
          showContextLength
          showThinking
          showCodexOptions={provider === 'codex' && workModesSupported}
          entries={form.modelEntries}
          onChange={(entries) => setForm((prev) => ({ ...prev, modelEntries: entries }))}
          namePlaceholder={t('common.model_name_placeholder')}
          aliasPlaceholder={t('common.model_alias_placeholder')}
          disabled={disabled}
          hideAddButton
          removeButtonTitle={t('common.delete')}
          removeButtonAriaLabel={t('common.delete')}
        />
      </div>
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
    </>
  );
}
