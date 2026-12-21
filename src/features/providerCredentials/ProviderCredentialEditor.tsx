import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { CredentialEditorForm } from '@/features/credentialEditor/CredentialEditorSection';
import layout from '@/features/credentialEditor/CredentialEditorSection.module.scss';
import { useNetworkSupport } from '@/features/network/useNetworkSupport';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { useTierModelRows } from '@/hooks/useTierModelRows';
import { useTierSupport } from '@/hooks/useTierSupport';
import { apiClient } from '@/services/api/client';
import { useConfigStore } from '@/stores/useConfigStore';
import { readTierFields, type TierFields } from '@/utils/serviceTierPolicy';
import type { CredentialDetail, ProviderKind } from '@/types/providerCredential';
import {
  ChannelAdvancedSection,
  ChannelBasicSection,
  ChannelKeysSection,
  ChannelRoutingSection,
} from './ChannelEditorSections';
import type { ChannelCapabilities } from './channelSubmission';
import {
  useChannelEditorDraft,
  useChannelDraftGuard,
  type ChannelEditorDraft,
} from './useChannelEditorDraft';
import { useChannelOperations } from './useChannelOperations';

const baseKinds: ProviderKind[] = [
  'codex',
  'claude',
  'gemini',
  'interactions',
  'xai',
  'vertex',
  'openai',
];

function useChannelEditorFeatures(
  kind: ProviderKind,
  detail: CredentialDetail | undefined,
  workModesSupported: boolean
) {
  const vertex = useConfigStore(
    (s) => s.config?.raw?.['vertex-stream-function-call-arguments-supported'] === true
  );
  const nanoBanana = useConfigStore(
    (s) => s.config?.raw?.['gemini-nano-banana-3-supported'] === true
  );
  const compactionSupported = useConfigStore(
    (state) => state.config?.raw?.['codex-compat-compaction-supported'] === true
  );
  const network = useNetworkSupport();
  const { enabled } = useChannelProviders();
  const kinds = enabled.some((channel) => channel.value === 'meta')
    ? [...baseKinds, 'meta']
    : baseKinds;
  const imageSupported =
    useCodexImageSupport() || detail?.capabilities?.disable_image_generation === true;
  const tierSupported = useTierSupport() || detail?.capabilities?.service_tier_policy === true;

  // Gate both presentation and serialization with the same effective capabilities.
  const capabilities: ChannelCapabilities = {
    tiers: tierSupported && (kind === 'codex' || kind === 'openai'),
    network,
    vertexArguments: vertex && kind === 'vertex',
    image: imageSupported && kind === 'codex',
    workModes: workModesSupported && kind === 'codex',
  };
  return {
    kinds,
    capabilities,
    compactionSupported,
    nanoBanana: nanoBanana && (kind === 'gemini' || kind === 'vertex'),
  };
}

function useChannelTiers(
  {
    modelEntries,
    values,
    detail,
    setValues,
  }: Pick<ChannelEditorDraft, 'modelEntries' | 'values' | 'detail' | 'setValues'>,
  enabled: boolean,
  busy: boolean
) {
  const rows = useTierModelRows(enabled, modelEntries);
  if (!enabled) return;
  return {
    rows,
    fields: readTierFields(values),
    parent: detail?.parent,
    disabled: busy,
    priority: values.priority ?? detail?.parent?.priority,
    onChange: (fields: TierFields) => setValues((prev) => ({ ...prev, ...fields })),
  };
}

type EditorProps = {
  id?: string;
  workModesSupported?: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function ProviderCredentialEditor(props: EditorProps) {
  return <ChannelEditor key={props.id} {...props} />;
}

function ChannelEditor({ id, workModesSupported = false, onClose, onSaved }: EditorProps) {
  const { t } = useTranslation();
  const controlsId = useId();

  const connection = useMemo(() => apiClient.captureConnection(), []);
  const draft = useChannelEditorDraft(id, connection);
  const { targetId, detail, kind, models, loading, loadFailed } = draft;
  const features = useChannelEditorFeatures(kind, detail, workModesSupported);
  const { capabilities, kinds } = features;
  const operations = useChannelOperations(draft, { connection, capabilities, onSaved, onClose, t });
  const { busy, changeTarget, save, addKey } = operations;
  const error = draft.loadError || operations.error;
  const tiers = useChannelTiers(draft, capabilities.tiers, busy);
  const { confirming, guard, requestClose, beforeClose } = useChannelDraftGuard(
    draft,
    busy,
    onClose,
    t
  );
  const switchTarget = (next?: string) => {
    if (next && next !== targetId) guard('switch', () => changeTarget(next));
  };

  return (
    <Modal
      className={layout.dialog}
      open
      title={t(targetId ? 'api_credentials.edit' : 'api_credentials.add')}
      onBeforeClose={beforeClose}
      onClose={onClose}
      width={900}
      closeDisabled={busy || confirming}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => guard('save', () => void save())}
            disabled={loading || busy || loadFailed}
            loading={busy}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      {loading ? (
        <p role="status" className={layout.basic}>
          {t('common.loading')}
        </p>
      ) : (
        <CredentialEditorForm key={targetId} error={error}>
          {!loadFailed && (
            <>
              <ChannelBasicSection
                t={t}
                busy={busy}
                draft={draft}
                controlsId={controlsId}
                kinds={kinds}
                switchTarget={switchTarget}
              >
                {tiers && (
                  <TierEditor
                    key={targetId ?? kind}
                    authName={detail?.is_parent ? undefined : targetId}
                    configId={detail?.is_parent ? undefined : targetId}
                    connection={connection}
                    {...tiers}
                    suggestions={[
                      ...models.map((m) => String(m.name ?? '')),
                      ...operations.discovery.catalog.map((m) => m.name),
                    ]}
                  />
                )}
              </ChannelBasicSection>
              {detail?.is_parent && (
                <ChannelKeysSection
                  t={t}
                  busy={busy}
                  detail={detail}
                  child={draft.child}
                  switchTarget={switchTarget}
                  onCreate={() => guard('create', addKey)}
                />
              )}
              <ChannelRoutingSection
                t={t}
                busy={busy}
                controlsId={controlsId}
                draft={draft}
                features={features}
                operations={operations}
                tiers={tiers}
              />
              <ChannelAdvancedSection t={t} busy={busy} draft={draft} capabilities={capabilities} />
            </>
          )}
        </CredentialEditorForm>
      )}
    </Modal>
  );
}
