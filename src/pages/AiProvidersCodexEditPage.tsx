import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import {
  useEditorEscape,
  useEditorRoute,
  useEditorSession,
  type EditorRoute,
} from '@/features/providers/useEditorSession';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { useConfigFieldFocus } from '@/hooks/useConfigFieldFocus';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import { useTierModelRows } from '@/hooks/useTierModelRows';
import { useTierSupport } from '@/hooks/useTierSupport';
import { useAuthStore, useConfigStore } from '@/stores';
import type { TierFields } from '@/utils/serviceTierPolicy';
import {
  CodexBasicFields,
  CodexModelFields,
  CodexRoutingFields,
} from '@/features/providerEditors/codex/CodexEditFields';
import { ModelDiscoveryDialog } from '@/features/providers/ModelDiscoveryFields';
import type { CodexEditorProvider } from '@/features/providerEditors/codex/codexEditForm';
import { useCodexEditDraft } from '@/features/providerEditors/codex/useCodexEditDraft';
import { useCodexModelDiscovery } from '@/features/providerEditors/codex/useCodexModelDiscovery';
import layoutStyles from '@/styles/views/AiProvidersEditLayout.module.scss';

type LocationState = { fromAiProviders?: boolean } | null;

export function AiProvidersCodexEditPage({
  provider = 'codex',
}: { provider?: 'codex' | 'xai' } = {}) {
  const route = useEditorRoute(provider);
  return <CodexEditor key={route.key} route={route} provider={provider} />;
}

function CodexEditor({ route, provider }: { route: EditorRoute; provider: CodexEditorProvider }) {
  const session = useEditorSession(route.scope);
  const regionSupported = useProxyRegionCapability();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const disableControls = connectionStatus !== 'connected';

  const workModesSupported = useConfigStore(
    (state) => state.config?.raw?.['codex-work-modes-supported'] === true
  );
  const tierSupported = useTierSupport();
  const imageSupported = useCodexImageSupport();
  const { index: editIndex, invalid: invalidIndexParam } = route;
  const title =
    editIndex !== null
      ? t(`ai_providers.${provider}_edit_modal_title`)
      : t(`ai_providers.${provider}_add_modal_title`);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAiProviders) {
      navigate(-1);
      return;
    }
    navigate(provider === 'xai' ? '/ai-providers/xai' : '/ai-providers', { replace: true });
  }, [location.state, navigate, provider]);

  const draft = useCodexEditDraft({
    provider,
    route,
    session,
    features: { tierSupported, imageSupported },
    disableControls,
    handleBack,
    t,
  });
  const { form, setForm, loading, saving, canSave, handleSave, error, loadFailure } = draft;
  const invalidIndex = Boolean(loadFailure);
  const discovery = useCodexModelDiscovery(
    form,
    !disableControls && !loading && !invalidIndex && !invalidIndexParam
  );
  const disabled = disableControls || saving;
  const fields = { form, setForm, disabled, provider, t };

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });
  const focusSection = new URLSearchParams(location.search).get('section');
  useConfigFieldFocus(
    swipeRef,
    focusSection === 'models'
      ? 'codex-models'
      : focusSection === 'alpha-search'
        ? 'codex-alpha-search'
        : focusSection === 'image-generation'
          ? 'codex-image-generation'
          : undefined,
    !loading && !invalidIndexParam && !invalidIndex
  );

  useEditorEscape(handleBack, discovery.open || saving);
  const rows = useTierModelRows(provider === 'codex' && tierSupported, form.modelEntries);
  const tiers =
    provider === 'codex' && tierSupported
      ? {
          rows,
          fields: form.serviceTiers ?? {},
          priority: form.priority,
          disabled,
          onChange: (serviceTiers: TierFields) => setForm((prev) => ({ ...prev, serviceTiers })),
        }
      : undefined;

  const canDiscover =
    !disabled && !loading && !invalidIndexParam && !invalidIndex && !!form.baseUrl?.trim();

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
            onClick={handleSave}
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
      <Card>
        {error && (
          <div role="alert" className="error-box">
            {error}
          </div>
        )}
        {invalidIndexParam || invalidIndex ? (
          <div role="alert" className="error-box">
            {t(
              invalidIndexParam
                ? 'common.invalid_provider_index'
                : loadFailure || 'provider_draft.load_failed'
            )}
            {!invalidIndexParam && (
              <Button size="sm" variant="secondary" onClick={draft.retry}>
                {t('provider_draft.retry')}
              </Button>
            )}
          </div>
        ) : (
          <>
            <CodexBasicFields {...fields} />
            {tiers && (
              <TierEditor
                {...tiers}
                connection={session.connection}
                authName={draft.credentialId}
                configId={draft.credentialId}
                suggestions={[
                  ...form.modelEntries.map((m) => m.name),
                  ...discovery.models.map((m) => m.name),
                ]}
              />
            )}

            <CodexRoutingFields
              {...fields}
              imageSupported={imageSupported}
              regionSupported={regionSupported}
            />
            <CodexModelFields
              {...fields}
              tiers={tiers}
              workModesSupported={workModesSupported}
              onDiscover={discovery.show}
              canDiscover={canDiscover}
            />
            <ModelDiscoveryDialog
              open={discovery.open}
              onClose={discovery.close}
              t={t}
              provider={provider}
              disabled={disabled}
              discovery={discovery}
              onApply={draft.addDiscoveredModels}
            />
          </>
        )}
      </Card>
    </SecondaryScreenShell>
  );
}
