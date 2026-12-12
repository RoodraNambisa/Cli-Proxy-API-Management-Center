import { CredentialCoolingField } from './CredentialCoolingField';
import { useId } from 'react';
import {
  CredentialEditorForm,
  CredentialEditorHint,
  CredentialEditorSection,
} from '@/features/credentialEditor/CredentialEditorSection';
import layout from '@/features/credentialEditor/CredentialEditorSection.module.scss';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import local from './AuthFilesPrefixProxyEditorModal.module.scss';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';
import { useOAuthModelProviders } from '@/hooks/useOAuthModelProviders';
import {
  aliasesInvalid,
  canEditCredentialAliases,
  credentialAliasCapability,
} from '../credentialAliases';
import { CredentialAliasesEditor } from './CredentialAliasesEditor';
import { CodexImageGenerationSelect } from '@/components/providers/CodexImageGeneration';
import { ProxyRegionFields } from '@/features/proxyIp/ProxyRegionFields';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import { readProxyRegion, validProxyRegion } from '@/features/proxyIp/settings';
import { CredentialRegionEditor } from '@/features/proxyIp/CredentialRegionEditor';
import { GrokModelRoutingEditor } from '@/components/config/GrokModelRoutingEditor';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { emptyGrokModelRouting, grokModelRoutingError } from '@/utils/grokModelRouting';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { CredentialRequestScopedErrorsEditor } from '@/components/providers/RequestScopedErrorsEditor';
import { useConfigStore } from '@/stores/useConfigStore';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { GROK_UPSTREAM_MODES, normalizeGrokBaseUrl } from '@/utils/grokUpstream';
import { DEFAULT_CODEX_BASE_URL } from '@/utils/codexUpstream';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type {
  PrefixProxyEditorField,
  PrefixProxyEditorFieldValue,
  PrefixProxyEditorState,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import styles from '@/pages/AuthFilesPage.module.scss';

export type AuthFilesPrefixProxyEditorModalProps = {
  disableControls: boolean;
  editor: PrefixProxyEditorState | null;
  updatedText: string;
  dirty: boolean;
  onClose: () => void;
  onCopyText: (text: string) => void | Promise<void>;
  onSave: () => void;
  onChange: (field: PrefixProxyEditorField, value: PrefixProxyEditorFieldValue) => void;
};

export function AuthFilesPrefixProxyEditorModal(props: AuthFilesPrefixProxyEditorModalProps) {
  const fieldId = useId();
  const aliasesSupported = useConfigStore(
    (state) => state.config?.raw?.[credentialAliasCapability] === true
  );
  const oauth = useOAuthModelProviders(
    aliasesSupported
      ? String(props.editor?.json?.type ?? '')
          .trim()
          .toLowerCase()
      : ''
  );
  const vertexArguments = useConfigStore(
    (s) => s.config?.raw?.['vertex-stream-function-call-arguments-supported'] === true
  );
  const regionSupported = useProxyRegionCapability();
  const { t } = useTranslation();
  const { disableControls, editor, updatedText, dirty, onClose, onCopyText, onSave, onChange } =
    props;
  const formatJsonText = (text: string) => {
    if (!text) return '';
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  };
  const previewText =
    !editor?.json || editor.jsonError || (editor.sourceEdited && !editor.touchedFields?.length)
      ? (editor?.rawText ?? '')
      : formatJsonText(updatedText);
  const invalidBaseUrl = Boolean(
    (editor?.isXaiFile || editor?.isCodexFile) &&
    editor.baseUrlTouched &&
    (normalizeGrokBaseUrl(editor.baseUrl) === null ||
      (editor.isXaiFile && editor.grokUpstream === 'custom' && !editor.baseUrl.trim()))
  );

  const fieldsDisabled = disableControls || !!editor?.saving || !editor?.json;
  const invalidRegion = !validProxyRegion(readProxyRegion(editor?.proxyRegionText ?? '{}'));
  const invalidLogin = Boolean(
    editor?.isChatGptWebFile && editor.loginMethod === 'api798' && !editor.api798Url.trim()
  );
  const invalidRouting =
    invalidBaseUrl ||
    Boolean(
      (editor?.touchedFields?.includes('modelAliases') &&
        aliasesInvalid(editor.modelAliases ?? [])) ||
      (editor?.grokRoutingTouched &&
        editor.grokRouting &&
        grokModelRoutingError(editor.grokRouting))
    );
  const invalidAdvanced =
    invalidRegion ||
    invalidLogin ||
    Boolean(
      editor?.proxyBindingError ||
      editor?.headersError ||
      editor?.requestScopedErrors?.some((rule) => validateRequestScopedErrorRule(rule))
    );
  return (
    <Modal
      className={layout.dialog}
      open={Boolean(editor)}
      onClose={onClose}
      closeDisabled={editor?.saving === true}
      width={720}
      title={
        editor?.fileName
          ? t('auth_files.auth_field_editor_title', { name: editor.fileName })
          : t('auth_files.prefix_proxy_button')
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={editor?.saving === true}>
            {dirty ? t('common.cancel') : t('common.close')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              if (!updatedText) return;
              void onCopyText(updatedText);
            }}
            disabled={editor?.saving === true || !updatedText}
          >
            {t('common.copy')}
          </Button>
          {!editor?.readOnly && (
            <Button
              onClick={onSave}
              loading={editor?.saving === true}
              disabled={
                disableControls ||
                editor?.saving === true ||
                !dirty ||
                !updatedText ||
                !editor?.json ||
                invalidBaseUrl ||
                invalidRegion ||
                Boolean(editor?.jsonError || editor?.proxyBindingError) ||
                Boolean(editor?.headersTouched && editor.headersError) ||
                invalidLogin
              }
            >
              {t('common.save')}
            </Button>
          )}
        </>
      }
    >
      {editor && (
        <CredentialEditorForm key={editor.fileName} error={editor.error}>
          {editor.loading ? (
            <div className={styles.prefixProxyLoading} role="status">
              <LoadingSpinner size={14} />
              <span>{t('auth_files.prefix_proxy_loading')}</span>
            </div>
          ) : (
            <>
              <div className={local.identity}>
                <strong>{t('credential_editor.basic')}</strong>
                <span data-disabled={editor.readOnly || editor.fileDisabled}>
                  {editor.readOnly
                    ? t('credential_editor.read_only')
                    : t(
                        editor.fileDisabled ? 'auth_files.health_status_disabled' : 'common.enabled'
                      )}
                </span>
              </div>
              {!editor.readOnly && (
                <fieldset className={local.fields} disabled={Boolean(editor.jsonError)}>
                  <div className={layout.basic}>
                    <div className={local.grid}>
                      <Input
                        label={t('auth_files.priority_label')}
                        value={editor.priority}
                        placeholder={t('auth_files.priority_placeholder')}
                        disabled={fieldsDisabled}
                        onChange={(e) => onChange('priority', e.target.value)}
                      />

                      <div className={local.weight}>
                        <span>{t('ai_providers.weight_label')}</span>
                        <CredentialWeightInput
                          compact
                          value={editor.weight.trim() === '' ? undefined : Number(editor.weight)}
                          onChange={(weight) =>
                            onChange('weight', weight === undefined ? '' : String(weight))
                          }
                          disabled={fieldsDisabled}
                        />
                      </div>
                    </div>
                    {editor.isCodexFile && editor.tierSupported && (
                      <TierEditor
                        key={editor.fileName}
                        authName={editor.fileName}
                        connection={editor.connection}
                        fields={editor.serviceTiers ?? {}}
                        priority={Number(editor.priority || 0)}
                        disabled={fieldsDisabled}
                        suggestions={editor.modelAliases?.map((m) => m.name)}
                        onChange={(serviceTiers) => onChange('serviceTiers', { serviceTiers })}
                      />
                    )}
                    <Input
                      label={t('auth_files.note_label')}
                      value={editor.note}
                      placeholder={t('auth_files.note_placeholder')}
                      disabled={fieldsDisabled}
                      onChange={(e) => onChange('note', e.target.value)}
                    />

                    <CredentialEditorHint label={t('credential_editor.basic_help')}>
                      <p>{t('auth_files.priority_hint')}</p>
                      <p>{t('ai_providers.weight_hint')}</p>
                      <p>{t('auth_files.note_hint')}</p>
                    </CredentialEditorHint>
                  </div>
                  <CredentialEditorSection
                    title={t('credential_editor.routing')}
                    summary={t('credential_editor.file_routes')}
                    invalid={invalidRouting}
                  >
                    <div className={local.grid}>
                      <Input
                        label={t('auth_files.prefix_label')}
                        value={editor.prefix}
                        disabled={fieldsDisabled}
                        onChange={(e) => onChange('prefix', e.target.value)}
                      />
                      <Input
                        label={t('auth_files.proxy_url_label')}
                        value={editor.proxyUrl}
                        placeholder={t('auth_files.proxy_url_placeholder')}
                        disabled={fieldsDisabled}
                        onChange={(e) => onChange('proxyUrl', e.target.value)}
                      />
                    </div>
                    {editor.isCodexFile && (
                      <Input
                        label={t('codex_upstream.account_label')}
                        hint={t('codex_upstream.account_hint')}
                        value={editor.baseUrl}
                        placeholder={DEFAULT_CODEX_BASE_URL}
                        disabled={fieldsDisabled}
                        error={invalidBaseUrl ? t('codex_upstream.invalid_url') : undefined}
                        onChange={(event) => onChange('baseUrl', event.target.value)}
                      />
                    )}
                    {editor.isXaiFile && (
                      <>
                        <div className="form-group">
                          <label>{t('grok_upstream.account_label')}</label>
                          <Select
                            ariaLabel={t('grok_upstream.account_label')}
                            value={editor.grokUpstream}
                            disabled={fieldsDisabled}
                            onChange={(value) => onChange('grokUpstream', value)}
                            options={['inherit', ...GROK_UPSTREAM_MODES, 'custom'].map((mode) => ({
                              value: mode,
                              label: t(`grok_upstream.modes.${mode}`),
                            }))}
                          />
                          <div className="hint">{t('grok_upstream.account_hint')}</div>
                        </div>
                        {editor.grokUpstream !== 'inherit' && (
                          <Input
                            label={t('grok_upstream.base_url_label')}
                            value={editor.baseUrl}
                            placeholder="https://gateway.example.com/v1"
                            readOnly={editor.grokUpstream !== 'custom'}
                            disabled={fieldsDisabled}
                            error={invalidBaseUrl ? t('grok_upstream.invalid_url') : undefined}
                            onChange={(event) => onChange('baseUrl', event.target.value)}
                          />
                        )}
                      </>
                    )}
                    {editor.isXaiFile && (
                      <SettingsDisclosure
                        id="auth-file-grok-model-routing"
                        title={t('grok_routing.title')}
                        dirty={editor.grokRoutingTouched}
                      >
                        <GrokModelRoutingEditor
                          credential
                          value={editor.grokRouting ?? emptyGrokModelRouting()}
                          disabled={fieldsDisabled}
                          onChange={(value) => onChange('grokRouting', value)}
                        />
                      </SettingsDisclosure>
                    )}
                    {aliasesSupported && canEditCredentialAliases(editor.json, oauth) && (
                      <CredentialAliasesEditor
                        rows={editor.modelAliases ?? []}
                        disabled={fieldsDisabled}
                        onChange={(modelAliases) => onChange('modelAliases', { modelAliases })}
                      />
                    )}
                    <div className="form-group">
                      <label htmlFor={fieldId + '-excluded'}>
                        {t('auth_files.excluded_models_label')}
                      </label>
                      <textarea
                        className="input"
                        id={fieldId + '-excluded'}
                        value={editor.excludedModelsText}
                        placeholder={t('auth_files.excluded_models_placeholder')}
                        rows={4}
                        disabled={fieldsDisabled}
                        onChange={(e) => onChange('excludedModelsText', e.target.value)}
                      />
                      <div className="hint">{t('auth_files.excluded_models_hint')}</div>
                    </div>
                    {editor.isCodexFile && editor.imagePolicySupported && (
                      <CodexImageGenerationSelect
                        value={editor.disableImageGeneration}
                        disabled={fieldsDisabled}
                        onChange={(mode) => onChange('disableImageGeneration', mode ?? 'inherit')}
                      />
                    )}
                  </CredentialEditorSection>
                  <CredentialEditorSection
                    title={t('credential_editor.advanced')}
                    summary={t('credential_editor.file_advanced')}
                    invalid={invalidAdvanced}
                  >
                    {editor.isChatGptWebFile && (
                      <>
                        <div className="form-group">
                          <label htmlFor="chatgpt-web-login-method">
                            {t('auth_files.chatgpt_web_login_method_label')}
                          </label>
                          <select
                            id="chatgpt-web-login-method"
                            className="input"
                            value={editor.loginMethod}
                            disabled={fieldsDisabled}
                            onChange={(event) => onChange('loginMethod', event.target.value)}
                          >
                            <option value="auto">
                              {t('auth_files.chatgpt_web_login_methods.auto')}
                            </option>
                            <option value="passkey">
                              {t('auth_files.chatgpt_web_login_methods.passkey')}
                            </option>
                            <option value="password_totp">
                              {t('auth_files.chatgpt_web_login_methods.password_totp')}
                            </option>
                            <option value="api798">
                              {t('auth_files.chatgpt_web_login_methods.api798')}
                            </option>
                          </select>
                          <div className="hint">
                            {t('auth_files.chatgpt_web_login_method_hint')}
                          </div>
                        </div>
                        <Input
                          label={t('auth_files.chatgpt_web_api798_url_label')}
                          value={editor.api798Url}
                          placeholder={t('auth_files.chatgpt_web_api798_url_placeholder')}
                          hint={t('auth_files.chatgpt_web_api798_url_hint')}
                          error={
                            editor.loginMethod === 'api798' && !editor.api798Url.trim()
                              ? t('auth_files.chatgpt_web_api798_url_required')
                              : undefined
                          }
                          disabled={fieldsDisabled}
                          onChange={(event) => onChange('api798Url', event.target.value)}
                        />
                      </>
                    )}
                    {editor.isCodexFile && (
                      <>
                        <div className="form-group">
                          <label htmlFor={fieldId + '-fingerprint'}>
                            {t('auth_files.codex_fingerprint_mode_label')}
                          </label>
                          <select
                            className="input"
                            id={fieldId + '-fingerprint'}
                            value={editor.codexFingerprintMode}
                            disabled={fieldsDisabled}
                            onChange={(event) =>
                              onChange('codexFingerprintMode', event.target.value)
                            }
                          >
                            <option value="off">
                              {t('auth_files.codex_fingerprint_modes.off')}
                            </option>
                            <option value="device">
                              {t('auth_files.codex_fingerprint_modes.device')}
                            </option>
                            <option value="session">
                              {t('auth_files.codex_fingerprint_modes.session')}
                            </option>
                            <option value="full">
                              {t('auth_files.codex_fingerprint_modes.full')}
                            </option>
                          </select>
                          <div className="hint">
                            {t(
                              `auth_files.codex_fingerprint_mode_hints.${editor.codexFingerprintMode}`
                            )}
                          </div>
                        </div>
                        <div className="form-group">
                          <label>{t('ai_providers.codex_websockets_label')}</label>
                          <ToggleSwitch
                            checked={Boolean(editor.websockets)}
                            disabled={fieldsDisabled}
                            ariaLabel={t('ai_providers.codex_websockets_label')}
                            onChange={(value) => onChange('websockets', value)}
                          />
                          <div className="hint">{t('ai_providers.codex_websockets_hint')}</div>
                        </div>
                      </>
                    )}
                    {editor.isVertexFile && vertexArguments && (
                      <div className="form-group">
                        <ToggleSwitch
                          label={t('vertex_arguments.label')}
                          checked={editor.vertexStreamingArguments === true}
                          disabled={fieldsDisabled}
                          onChange={(value) => onChange('vertexStreamingArguments', value)}
                        />
                        <div className="hint">{t('vertex_arguments.hint')}</div>
                      </div>
                    )}
                    <CredentialCoolingField
                      value={editor.disableCooling}
                      disabled={fieldsDisabled}
                      onChange={(next) => onChange('disableCooling', next)}
                    />
                    <CredentialRequestScopedErrorsEditor
                      value={editor.requestScopedErrors}
                      onChange={(rules) => onChange('requestScopedErrors', rules)}
                      disabled={fieldsDisabled}
                    />
                    <div className="form-group">
                      <label htmlFor={fieldId + '-headers'}>{t('auth_files.headers_label')}</label>
                      <textarea
                        className={`input ${editor.headersError ? styles.prefixProxyTextareaInvalid : ''}`}
                        id={fieldId + '-headers'}
                        value={editor.headersText}
                        placeholder={t('auth_files.headers_placeholder')}
                        rows={4}
                        aria-invalid={Boolean(editor.headersError)}
                        disabled={fieldsDisabled}
                        onChange={(e) => onChange('headersText', e.target.value)}
                      />
                      {editor.headersError && (
                        <div className="error-box" role="alert">
                          {editor.headersError}
                        </div>
                      )}
                      <div className="hint">{t('auth_files.headers_hint')}</div>
                    </div>
                    {(editor.isCodexFile || editor.isChatGptWebFile) && (
                      <CredentialRegionEditor
                        codex={editor.isCodexFile}
                        connection={editor.connection}
                        value={
                          (editor.isCodexFile ? editor.timeContextText : editor.webRegionText) ||
                          '{}'
                        }
                        disabled={fieldsDisabled}
                        onChange={(value) =>
                          onChange(editor.isCodexFile ? 'timeContextText' : 'webRegionText', value)
                        }
                      />
                    )}
                    <div className="form-group">
                      <ProxyRegionFields
                        value={readProxyRegion(editor.proxyRegionText ?? '{}')}
                        onChange={(v) => onChange('proxyRegionText', JSON.stringify(v))}
                        disabled={!regionSupported || fieldsDisabled}
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="auth-file-proxy-binding">
                        {t('auth_files.proxy_binding_label')}
                      </label>
                      <textarea
                        id="auth-file-proxy-binding"
                        className={`${styles.prefixProxyTextarea} ${editor.proxyBindingError ? styles.prefixProxyTextareaInvalid : ''}`}
                        rows={6}
                        value={editor.proxyBindingText ?? ''}
                        disabled={fieldsDisabled}
                        spellCheck={false}
                        autoComplete="off"
                        aria-invalid={Boolean(editor.proxyBindingError)}
                        placeholder={'{"version":1,"node_id":"…","port":1080,"placeholders":[]}'}
                        onChange={(event) => onChange('proxyBindingText', event.target.value)}
                      />
                      {editor.proxyBindingError && (
                        <div className="error-box" role="alert">
                          {editor.proxyBindingError}
                        </div>
                      )}
                      <CredentialEditorHint label={t('credential_editor.binding_help')}>
                        {t('auth_files.proxy_binding_hint')}
                      </CredentialEditorHint>
                    </div>
                  </CredentialEditorSection>
                </fieldset>
              )}
              <CredentialEditorSection
                title={t('credential_editor.source')}
                summary={editor.readOnly ? t('credential_editor.read_only') : 'JSON'}
                invalid={!!editor.jsonError}
              >
                <div className={styles.prefixProxyJsonWrapper}>
                  <label className={styles.prefixProxyLabel} htmlFor={fieldId + '-source'}>
                    {editor.readOnly ? 'JSON' : t('auth_files.prefix_proxy_source_label')}
                  </label>
                  <textarea
                    id={fieldId + '-source'}
                    className={styles.prefixProxyTextarea}
                    rows={10}
                    readOnly={editor.readOnly}
                    disabled={disableControls || editor.saving}
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={Boolean(editor.jsonError)}
                    value={previewText}
                    onChange={(event) => onChange('rawText', event.target.value)}
                  />
                  {editor.jsonError && (
                    <div className="error-box" role="alert">
                      {editor.jsonError}
                    </div>
                  )}

                  {!editor.readOnly && (
                    <span className="hint">{t('credential_editor.source_hint')}</span>
                  )}
                </div>
                <CredentialEditorHint label={t('auth_files.prefix_proxy_info_label')}>
                  <textarea
                    className={styles.prefixProxyTextarea}
                    rows={8}
                    readOnly
                    aria-label={t('auth_files.prefix_proxy_info_label')}
                    value={editor.fileInfoText}
                  />
                </CredentialEditorHint>
              </CredentialEditorSection>
            </>
          )}
        </CredentialEditorForm>
      )}
    </Modal>
  );
}
