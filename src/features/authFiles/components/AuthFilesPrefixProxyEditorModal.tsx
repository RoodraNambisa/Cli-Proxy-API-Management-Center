import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Modal } from '@/components/ui/Modal';
import {
  CredentialEditorForm,
  CredentialEditorHint,
  CredentialEditorSection,
} from '@/features/credentialEditor/CredentialEditorSection';
import layout from '@/features/credentialEditor/CredentialEditorSection.module.scss';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import { readProxyRegion, validProxyRegion } from '@/domain/proxy/settings';
import { useOAuthModelProviders } from '@/hooks/useOAuthModelProviders';
import styles from '@/styles/views/AuthFilesPage.module.scss';
import { useConfigStore } from '@/stores/useConfigStore';
import { grokModelRoutingError } from '@/utils/grokModelRouting';
import { normalizeGrokBaseUrl } from '@/utils/grokUpstream';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import {
  aliasesInvalid,
  canEditCredentialAliases,
  credentialAliasCapability,
} from '@/domain/credentials/aliases';
import type {
  PrefixProxyEditorField,
  PrefixProxyEditorFieldValue,
  PrefixProxyEditorState,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import {
  AuthFileBasicFields,
  AuthFileRoutingFields,
  AuthFileAdvancedFields,
} from './AuthFileEditorFields';
import local from './AuthFilesPrefixProxyEditorModal.module.scss';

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

function useEditorFeatures(editor: PrefixProxyEditorState | null) {
  const aliasesSupported = useConfigStore(
    (state) => state.config?.raw?.[credentialAliasCapability] === true
  );
  const oauth = useOAuthModelProviders(
    aliasesSupported
      ? String(editor?.json?.type ?? '')
          .trim()
          .toLowerCase()
      : ''
  );
  const vertexArguments = useConfigStore(
    (s) => s.config?.raw?.['vertex-stream-function-call-arguments-supported'] === true
  );
  const regionSupported = useProxyRegionCapability();

  const editableAliases = aliasesSupported && canEditCredentialAliases(editor?.json ?? null, oauth);
  return { editableAliases, vertexArguments, regionSupported };
}

function editorValidation(editor: PrefixProxyEditorState | null) {
  const invalidBaseUrl = Boolean(
    (editor?.isXaiFile || editor?.isCodexFile) &&
    editor.baseUrlTouched &&
    (normalizeGrokBaseUrl(editor.baseUrl) === null ||
      (editor.isXaiFile && editor.grokUpstream === 'custom' && !editor.baseUrl.trim()))
  );

  const region = readProxyRegion(editor?.proxyRegionText ?? '{}');
  const invalidRegion = !validProxyRegion(region);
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

  // An untouched legacy header can flag the section without blocking unrelated patches.
  const blocksSave =
    invalidBaseUrl ||
    invalidRegion ||
    invalidLogin ||
    Boolean(
      editor?.jsonError ||
      editor?.proxyBindingError ||
      (editor?.headersTouched && editor.headersError)
    );
  return { invalidBaseUrl, invalidRouting, invalidAdvanced, region, blocksSave };
}

const formatJsonText = (text: string) => {
  if (!text) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

type SourceProps = Pick<
  AuthFilesPrefixProxyEditorModalProps,
  'disableControls' | 'updatedText' | 'onChange'
> & {
  editor: PrefixProxyEditorState;
  fieldId: string;
};

function EditorSource({ editor, fieldId, disableControls, updatedText, onChange }: SourceProps) {
  const { t } = useTranslation();
  const raw =
    !editor.json || editor.jsonError || (editor.sourceEdited && !editor.touchedFields?.length);
  const previewText = useMemo(
    () => (raw ? editor.rawText : formatJsonText(updatedText)),
    [raw, editor.rawText, updatedText]
  );
  return (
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

        {!editor.readOnly && <span className="hint">{t('credential_editor.source_hint')}</span>}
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
  );
}

export function AuthFilesPrefixProxyEditorModal(props: AuthFilesPrefixProxyEditorModalProps) {
  const fieldId = useId();
  const { t } = useTranslation();
  const { disableControls, editor, updatedText, dirty, onClose, onCopyText, onSave, onChange } =
    props;

  const { editableAliases, vertexArguments, regionSupported } = useEditorFeatures(editor);
  const validation = useMemo(() => editorValidation(editor), [editor]);
  const fieldsDisabled = disableControls || !!editor?.saving || !editor?.json;
  const saveDisabled = fieldsDisabled || !dirty || !updatedText || validation.blocksSave;
  const fields = editor && { t, editor, onChange, fieldsDisabled };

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
            <Button onClick={onSave} loading={editor?.saving === true} disabled={saveDisabled}>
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
              {fields && !editor.readOnly && (
                <fieldset className={local.fields} disabled={Boolean(editor.jsonError)}>
                  <AuthFileBasicFields {...fields} />
                  <AuthFileRoutingFields
                    {...fields}
                    fieldId={fieldId}
                    invalidRouting={validation.invalidRouting}
                    invalidBaseUrl={validation.invalidBaseUrl}
                    editableAliases={editableAliases}
                  />
                  <AuthFileAdvancedFields
                    {...fields}
                    fieldId={fieldId}
                    vertexArguments={vertexArguments}
                    invalidAdvanced={validation.invalidAdvanced}
                    regionSupported={regionSupported}
                    region={validation.region}
                  />
                </fieldset>
              )}

              <EditorSource
                editor={editor}
                fieldId={fieldId}
                disableControls={disableControls}
                updatedText={updatedText}
                onChange={onChange}
              />
            </>
          )}
        </CredentialEditorForm>
      )}
    </Modal>
  );
}
