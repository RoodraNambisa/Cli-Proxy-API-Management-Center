import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  ClaudeSection,
  CodexSection,
  GeminiSection,
  OpenAISection,
  VertexSection,
  ProviderNav,
  useProviderStats,
} from '@/components/providers';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconExternalLink } from '@/components/ui/icons';
import { ProviderToolbar } from '@/features/providers/ProviderToolbar';
import { providerSessionKey, useProviderLists } from '@/features/providers/useProviderLists';
import { useProviderView, useToolbarPosition } from '@/features/providers/useProviderView';
import { initialFilters, type Family } from '@/features/providers/workspace';
import { useConfigFieldFocus } from '@/hooks/useConfigFieldFocus';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore, useThemeStore } from '@/stores';
import { indexUsageDetailsByAuthIndex, indexUsageDetailsBySource } from '@/utils/usageIndex';
import styles from './AiProvidersPage.module.scss';

function useWorkspaceStats(enabled: boolean, loadConfigs: () => Promise<void>) {
  const { keyStats, usageDetails, loadKeyStats, refreshKeyStats } = useProviderStats({
    enabled,
  });
  const usageDetailsBySource = useMemo(
    () => indexUsageDetailsBySource(usageDetails),
    [usageDetails]
  );
  const usageDetailsByAuthIndex = useMemo(
    () => indexUsageDetailsByAuthIndex(usageDetails),
    [usageDetails]
  );

  useEffect(() => {
    if (enabled) void loadKeyStats().catch(() => {});
  }, [enabled, loadKeyStats]);

  useHeaderRefresh(async () => {
    await Promise.all([loadConfigs(), refreshKeyStats()]);
  }, enabled);

  return { keyStats, usageDetailsBySource, usageDetailsByAuthIndex };
}

export function AiProvidersPage() {
  const identity = useAuthStore(providerSessionKey);
  return <ProviderWorkspace key={identity} identity={identity} />;
}

function ProviderWorkspace({ identity }: { identity: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pageRef = useRef<HTMLDivElement>(null);
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const enabled = connectionStatus === 'connected' && isCurrentLayer;
  const {
    groups,
    loading,
    error,
    staleLists,
    isSwitching,
    activeSignal,
    refresh,
    confirmDelete,
    setConfigEnabled,
  } = useProviderLists(identity, enabled, t);
  const { keyStats, usageDetailsBySource, usageDetailsByAuthIndex } = useWorkspaceStats(
    enabled,
    refresh
  );
  const { toolbarRef, resetScroll } = useToolbarPosition(isCurrentLayer);
  const view = useProviderView(groups, keyStats, resetScroll, t);
  const { codexSection } = view;
  const codexEditSearch = codexSection ? `?section=${codexSection}` : '';
  useConfigFieldFocus(
    pageRef,
    codexSection ? 'provider-codex' : undefined,
    !loading && isCurrentLayer
  );

  const openEditor = (path: string, credentialId?: string) => {
    if (!activeSignal()) return;
    navigate(path, { state: { fromAiProviders: true, ...(credentialId ? { credentialId } : {}) } });
  };

  const renderSection = (id: Family, indices: number[]) => {
    const editSearch = id === 'codex' ? codexEditSearch : '';
    const props = {
      filters: view.filters,
      indices,
      keyStats,
      usageDetailsBySource,
      usageDetailsByAuthIndex,
      loading,
      disableControls: !enabled || staleLists.has(id),
      isSwitching,
      compactEmpty: view.family === 'all',
      onAdd: () => openEditor(`/ai-providers/${id}/new${editSearch}`),
      onDelete: (index: number) => void confirmDelete(id, index),
      onEdit: (index: number) =>
        openEditor(
          `/ai-providers/${id}/${index}${editSearch}`,
          id === 'codex' || id === 'openai' ? groups[id][index]?.credentialId : undefined
        ),
    };
    if (id === 'openai') {
      return <OpenAISection {...props} configs={groups.openai} resolvedTheme={resolvedTheme} />;
    }
    const onToggle = (index: number, enabled: boolean) => void setConfigEnabled(id, index, enabled);
    switch (id) {
      case 'gemini':
        return <GeminiSection {...props} configs={groups.gemini} onToggle={onToggle} />;
      case 'interactions':
        return (
          <GeminiSection
            {...props}
            kind="interactions"
            configs={groups.interactions}
            onToggle={onToggle}
          />
        );
      case 'codex':
        return (
          <>
            {codexSection && (
              <p className={styles.sectionHint}>
                {t('ai_providers.codex_choose_credential', {
                  setting: t(
                    codexSection === 'models'
                      ? 'ai_providers.codex_models_label'
                      : codexSection === 'image-generation'
                        ? 'codex_image_policy.label'
                        : 'ai_providers.codex_alpha_search_label'
                  ),
                })}
              </p>
            )}
            <CodexSection {...props} configs={groups.codex} onToggle={onToggle} />
          </>
        );
      case 'claude':
        return <ClaudeSection {...props} configs={groups.claude} onToggle={onToggle} />;
      case 'vertex':
        return <VertexSection {...props} configs={groups.vertex} onToggle={onToggle} />;
    }
  };

  return (
    <div ref={pageRef} className={styles.container}>
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{t('ai_providers.title')}</h1>
        <div className={styles.shortcuts}>
          <Button
            id="provider-chatgpt-web"
            variant="ghost"
            size="sm"
            title={t('chatgpt_web.provider_entry_title')}
            aria-label={t('chatgpt_web.provider_entry_action')}
            onClick={() => openEditor('/ai-providers/chatgpt-web')}
            disabled={!enabled}
          >
            ChatGPT Web <IconExternalLink size={14} />
          </Button>
          <Button
            id="provider-xai"
            variant="ghost"
            size="sm"
            title={t('ai_providers.xai_title')}
            aria-label={t('ai_providers.xai_manage')}
            onClick={() => openEditor('/ai-providers/xai')}
            disabled={!enabled}
          >
            Grok <IconExternalLink size={14} />
          </Button>
        </div>
      </div>
      <div ref={toolbarRef}>
        <div className={styles.toolbar}>
          <ProviderNav
            active={view.family}
            counts={view.counts}
            order={view.order}
            onChange={view.selectFamily}
          />
          <ProviderToolbar
            filters={view.filters}
            onChange={view.updateFilters}
            modelNames={view.modelNames}
          />
          <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
            {t('provider_workspace.results', { count: view.counts[view.family] })}
          </div>
        </div>
      </div>
      <div className={styles.content}>
        {(error || staleLists.size > 0) && (
          <div role="alert" className="error-box">
            {error || t('provider_workspace.updated_refresh_failed')}
          </div>
        )}
        {loading && view.family === 'all' && !view.counts.all && !view.filtered && (
          <div className="hint">{t('common.loading')}</div>
        )}
        {view.sections.length === 0 &&
          (loading ? (
            <div className="hint">{t('common.loading')}</div>
          ) : (
            <EmptyState
              title={t('ai_providers.openai_filtered_empty_title')}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => view.updateFilters(initialFilters)}
                >
                  {t('provider_workspace.clear_filters')}
                </Button>
              }
            />
          ))}
        {view.sections.map(({ id, indices }) => (
          <section id={`provider-${id}`} key={id} aria-label={t(`ai_providers.${id}_title`)}>
            {renderSection(id, indices)}
          </section>
        ))}
      </div>
    </div>
  );
}
