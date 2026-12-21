import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { CodexImageGenerationSelect } from '@/components/providers/CodexImageGeneration';
import { modelTierSetting } from '@/components/providers/modelTierSetting';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ModelInputList } from '@/components/ui/ModelInputList';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  CredentialEditorHint,
  CredentialEditorSection,
} from '@/features/credentialEditor/CredentialEditorSection';
import layout from '@/features/credentialEditor/CredentialEditorSection.module.scss';
import { PoolEditor } from '@/features/network/PoolEditor';
import { validPool } from '@/domain/network/settings';
import { CODEX_IMAGE_FIELD } from '@/utils/codexImageGeneration';
import { isValidModelThinking } from '@/utils/modelThinking';
import type { CredentialDetail, ProviderKind } from '@/types/providerCredential';
import type { ChannelCapabilities } from './channelSubmission';
import type { ChannelEditorDraft } from './useChannelEditorDraft';
import type { ChannelOperations } from './useChannelOperations';
import { ProviderCredentialEditorCatalog } from './ProviderCredentialEditorCatalog';
import styles from '@/features/credentialEditor/ProviderCredentialEditor.module.scss';

type Controls = {
  t: TFunction;
  busy: boolean;
};
type ChannelFields = Pick<ChannelEditorDraft, 'values' | 'set' | 'detail'>;
type SwitchTarget = (next?: string) => void;

type BasicProps = Controls & {
  draft: ChannelFields & Pick<ChannelEditorDraft, 'targetId' | 'kind' | 'setKind'>;
  controlsId: string;
  kinds: string[];
  switchTarget: SwitchTarget;
  children: ReactNode;
};

export function ChannelBasicSection({
  draft: { values, set, detail, kind, setKind, targetId },
  controlsId,
  t,
  busy,
  kinds,
  switchTarget,
  children,
}: BasicProps) {
  const inherited = Boolean(detail?.parent);
  return (
    <section className={layout.basic}>
      <div className={layout.heading}>
        <h3>{t('credential_editor.basic')}</h3>
        <ToggleSwitch
          label={t('api_credentials.enabled')}
          checked={!values.disabled}
          onChange={(enabled) => set('disabled', !enabled)}
          disabled={busy}
        />
      </div>
      {detail?.parent && (
        <div className={styles.toolbar}>
          <span>
            {t('api_credentials.parent')}:{' '}
            {String(detail.parent['channel-name'] || detail.parent.name || '')}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => switchTarget(detail.parent_id)}
            disabled={busy}
          >
            {t('api_credentials.edit_parent')}
          </Button>
        </div>
      )}

      <div className={styles.identity}>
        <Input
          label={t(inherited ? 'api_credentials.key_name' : 'api_credentials.channel_name')}
          value={String(values['channel-name'] ?? '')}
          onChange={(e) => set('channel-name', e.target.value)}
          disabled={busy}
        />
        <div className={styles.field}>
          <label htmlFor={controlsId + '-protocol'}>{t('api_credentials.protocol')}</label>
          <Select
            id={controlsId + '-protocol'}
            ariaLabel={t('api_credentials.protocol')}
            value={kind}
            options={kinds.map((value) => ({
              value,
              label: t(`api_credentials.kinds.${value}`),
            }))}
            onChange={(value) => setKind(value as ProviderKind)}
            disabled={Boolean(targetId) || busy}
          />
        </div>
        <Input
          label={t('api_credentials.priority')}
          type="number"
          value={values.priority ?? ''}
          placeholder={
            inherited
              ? t('api_credentials.inherit_priority', {
                  priority: detail?.parent?.priority ?? 0,
                })
              : '0'
          }
          onChange={(e) =>
            set('priority', e.target.value === '' ? (inherited ? null : 0) : Number(e.target.value))
          }
          disabled={busy}
        />
      </div>
      {children}
      <div className={styles.grid}>
        {!detail?.is_parent && (
          <Input
            label="API Key"
            type="password"
            autoComplete="off"
            value={String(values['api-key'] ?? '')}
            placeholder={values.has_api_key ? t('api_credentials.keep_key') : ''}
            onChange={(e) => set('api-key', e.target.value)}
            disabled={busy}
          />
        )}
        {!inherited && (
          <Input
            label="Base URL"
            placeholder={kind === 'meta' ? 'https://api.meta.ai/v1' : undefined}
            value={String(values['base-url'] ?? '')}
            onChange={(e) => set('base-url', e.target.value)}
            disabled={busy}
          />
        )}
      </div>
    </section>
  );
}

type KeyProps = Controls & {
  detail: CredentialDetail;
  child: ChannelEditorDraft['child'];
  switchTarget: SwitchTarget;
  onCreate: () => void;
};
export function ChannelKeysSection({
  t,
  busy,
  detail,
  switchTarget,
  onCreate,
  child: { newKey, newKeyName, setNewKey, setNewKeyName },
}: KeyProps) {
  return (
    <CredentialEditorSection
      title={t('api_credentials.channel_keys')}
      summary={String(detail.keys?.length ?? 0)}
    >
      <div className={styles.toolbar}>
        {detail.keys?.map((key) => (
          <Button
            key={key.id}
            variant="secondary"
            size="sm"
            onClick={() => switchTarget(key.id)}
            disabled={busy}
          >
            {key.name}
          </Button>
        ))}
      </div>
      <div className={styles.grid}>
        <Input
          label={t('api_credentials.key_name')}
          value={newKeyName}
          onChange={(e) => setNewKeyName(e.target.value)}
          disabled={busy}
        />
        <Input
          label="API Key"
          type="password"
          autoComplete="off"
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          disabled={busy}
        />
      </div>
      <Button variant="secondary" disabled={busy || !newKey.trim()} onClick={onCreate}>
        {t('api_credentials.add_key')}
      </Button>
    </CredentialEditorSection>
  );
}

type ProbeProps = Controls & {
  probe: ChannelOperations['probe'];
  models: ChannelEditorDraft['models'];
};
function ChannelModelProbe({
  t,
  busy,
  models,
  probe: { testModel, setTestModel, testResult, test },
}: ProbeProps) {
  return (
    <section className={styles.section}>
      <div className={styles.probe}>
        <Select
          ariaLabel={t('api_credentials.choose_test_model')}
          value={testModel}
          options={[
            { value: '', label: t('api_credentials.choose_test_model') },
            ...models
              .filter((m) => String(m.name ?? '').trim())
              .map((m) => ({
                value: String(m.alias || m.name),
                label: String(m.alias || m.name),
              })),
          ]}
          onChange={setTestModel}
          disabled={busy}
        />
        <Button variant="secondary" onClick={() => void test()} disabled={busy || !testModel}>
          {t('api_credentials.test')}
        </Button>
      </div>
      {testResult && (
        <div className={styles.section} role="status">
          <strong>
            {t(testResult.success ? 'api_credentials.test_passed' : 'api_credentials.test_failed')}{' '}
            · HTTP {testResult.status_code ?? '—'} · {testResult.latency_ms} ms
          </strong>
          <div className={styles.result}>{testResult.response || testResult.error || ''}</div>
          <details>
            <summary>{t('api_credentials.diagnostics')}</summary>
            <pre className={styles.result}>{JSON.stringify(testResult, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  );
}

type RoutingProps = Controls & {
  draft: ChannelFields &
    Pick<
      ChannelEditorDraft,
      | 'targetId'
      | 'models'
      | 'modelEntries'
      | 'missingName'
      | 'modelInherited'
      | 'setScope'
      | 'changeEntries'
    >;
  controlsId: string;
  operations: Pick<ChannelOperations, 'discovery' | 'probe' | 'error'>;
  features: {
    nanoBanana: boolean;
    compactionSupported: boolean;
    capabilities: Pick<ChannelCapabilities, 'workModes'>;
  };
  tiers: Parameters<typeof modelTierSetting>[0];
};

export function ChannelRoutingSection({
  draft: {
    targetId,
    values,
    detail,
    set,
    models,
    modelEntries,
    modelInherited,
    missingName,
    setScope,
    changeEntries,
  },
  operations: {
    discovery: { discover, catalog, chosen, setChosen, applySelection },
    probe,
    error,
  },
  features: {
    nanoBanana,
    compactionSupported,
    capabilities: { workModes },
  },
  controlsId,
  t,
  busy,
  tiers,
}: RoutingProps) {
  const inherited = Boolean(detail?.parent);
  const modelCount = models.filter((model) => String(model.name ?? '').trim()).length;
  const modelScope = modelInherited
    ? t('api_credentials.inherited')
    : values['models-mode'] === 'selected'
      ? t('credential_editor.model_count', { count: modelCount })
      : t('api_credentials.default_models');
  const invalidModels =
    missingName ||
    (workModes &&
      models.some(
        (model) => String(model.name ?? '').trim() && !isValidModelThinking(model.thinking)
      )) ||
    (error === t('api_credentials.models_required') &&
      !modelCount &&
      values['models-mode'] === 'selected');

  return (
    <CredentialEditorSection
      title={t('credential_editor.routing')}
      summary={modelScope}
      defaultOpen={!targetId}
      invalid={invalidModels}
    >
      <div className={styles.grid}>
        <Input
          label={t('api_credentials.proxy')}
          value={String(values['proxy-url'] ?? '')}
          onChange={(e) => set('proxy-url', e.target.value)}
          disabled={busy || detail?.is_parent}
        />
        <Input
          label={t('api_credentials.models_endpoint')}
          value={String(values['models-endpoint'] ?? '')}
          onChange={(e) => set('models-endpoint', e.target.value)}
          disabled={busy}
        />
      </div>
      {!detail?.is_parent && (
        <CredentialEditorHint label={t('credential_editor.proxy_help')}>
          {t('api_credentials.proxy_hint')}
        </CredentialEditorHint>
      )}
      <div className={styles.field}>
        <label htmlFor={controlsId + '-mode'}>{t('api_credentials.model_mode')}</label>
        <Select
          id={controlsId + '-mode'}
          ariaLabel={t('api_credentials.model_mode')}
          value={String(
            values['models-mode'] ??
              (modelInherited ? (detail?.parent?.['models-mode'] ?? 'default') : 'default')
          )}
          options={[
            { value: 'selected', label: t('api_credentials.selected_models') },
            { value: 'default', label: t('api_credentials.default_models') },
          ]}
          onChange={(value) => setScope(value)}
          disabled={busy}
        />
      </div>
      <div className={styles.toolbar}>
        <strong>{t('api_credentials.models')}</strong>
        <Button variant="secondary" size="sm" onClick={() => void discover()} disabled={busy}>
          {t('api_credentials.fetch_models')}
        </Button>
        {inherited && (
          <Button variant="ghost" size="sm" onClick={() => setScope(null)} disabled={busy}>
            {t('api_credentials.inherit_models')}
          </Button>
        )}
        {modelInherited && <span className={styles.hint}>{t('api_credentials.inherited')}</span>}
      </div>

      {catalog.length > 0 && (
        <ProviderCredentialEditorCatalog
          catalog={catalog}
          chosen={chosen}
          disabled={busy}
          onChange={setChosen}
          onApply={applySelection}
        />
      )}
      {nanoBanana && (
        <div className={styles.toolbar}>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || models.some((m) => m.name === 'gemini-nano-banana-3')}
            onClick={() =>
              setScope('selected', [...modelEntries, { name: 'gemini-nano-banana-3', alias: '' }])
            }
          >
            {t('nano_banana.add')}
          </Button>
          <span className={styles.hint}>{t('nano_banana.hint')}</span>
        </div>
      )}
      <ModelInputList
        modelSetting={modelTierSetting(tiers)}
        showThinking={workModes}
        showCompatibility={workModes}
        compactionSupported={compactionSupported}
        showCodexOptions={workModes}
        entries={modelEntries}
        onChange={changeEntries}
        disabled={busy}
        addLabel={t('api_credentials.add_model')}
      />

      {targetId && !detail?.is_parent && (
        <ChannelModelProbe t={t} busy={busy} models={models} probe={probe} />
      )}
    </CredentialEditorSection>
  );
}

type AdvancedProps = Controls & {
  draft: ChannelFields;
  capabilities: Pick<ChannelCapabilities, 'network' | 'vertexArguments' | 'image'>;
};

export function ChannelAdvancedSection({
  t,
  busy,
  draft: { values, set, detail },
  capabilities: { network: networkSupported, vertexArguments, image },
}: AdvancedProps) {
  if (!networkSupported && !vertexArguments && !image) return null;
  const inherited = Boolean(detail?.parent);
  return (
    <CredentialEditorSection
      title={t('credential_editor.advanced')}
      invalid={networkSupported && !validPool(values['connection-pool'])}
    >
      {image && (
        <CodexImageGenerationSelect
          value={values[CODEX_IMAGE_FIELD]}
          onChange={(mode) => set(CODEX_IMAGE_FIELD, mode)}
          disabled={busy}
        />
      )}
      {vertexArguments && (
        <div className={styles.field}>
          <ToggleSwitch
            label={t('vertex_arguments.label')}
            disabled={busy}
            checked={values['stream-function-call-arguments'] === true}
            onChange={(on) => set('stream-function-call-arguments', on)}
          />
          <div className={styles.hint}>{t('vertex_arguments.hint')}</div>
        </div>
      )}
      {networkSupported && (
        <PoolEditor
          value={values['connection-pool']}
          inherited={inherited}
          disabled={busy}
          onChange={(pool) => set('connection-pool', pool)}
        />
      )}
    </CredentialEditorSection>
  );
}
