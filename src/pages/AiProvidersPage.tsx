import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClaudeSection,
  CodexSection,
  GeminiSection,
  OpenAISection,
  VertexSection,
  ProviderNav,
  useProviderStats,
} from '@/components/providers';
import {
  withDisableAllModelsRule,
  withoutDisableAllModelsRule,
} from '@/components/providers/utils';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useConfigFieldFocus } from '@/hooks/useConfigFieldFocus';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore, useThemeStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { providerCredentialsApi } from '@/features/providerCredentials/api';
import { indexUsageDetailsByAuthIndex, indexUsageDetailsBySource } from '@/utils/usageIndex';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProviderToolbar } from '@/features/providers/ProviderToolbar';
import {
  families,
  initialFilters,
  isOpenAI,
  providerModels,
  visibleIndices,
  type Provider,
  type NativeFamily,
  type Family,
  type Filters,
  type ProviderGroups,
} from '@/features/providers/workspace';
import { IconExternalLink } from '@/components/ui/icons';
import styles from './AiProvidersPage.module.scss';

const sessionKey = (state: ReturnType<typeof useAuthStore.getState>) =>
  JSON.stringify([
    state.apiBase,
    state.managementAccessPath,
    state.connectionGeneration,
    state.connectionStatus,
  ]);

const sources = {
  gemini: {
    field: 'geminiApiKeys',
    section: 'gemini-api-key',
    read: 'getGeminiKeys',
    save: 'saveGeminiKeys',
    remove: 'deleteGeminiKey',
    deleted: 'gemini_key_deleted',
  },
  interactions: {
    field: 'interactionsApiKeys',
    section: 'interactions-api-key',
    read: 'getInteractionsKeys',
    save: 'saveInteractionsKeys',
    remove: 'deleteInteractionsKey',
    deleted: 'interactions_key_deleted',
  },
  codex: {
    field: 'codexApiKeys',
    section: 'codex-api-key',
    read: 'getCodexConfigs',
    save: 'saveCodexConfigs',
    remove: 'deleteCodexConfig',
    deleted: 'codex_config_deleted',
  },
  claude: {
    field: 'claudeApiKeys',
    section: 'claude-api-key',
    read: 'getClaudeConfigs',
    save: 'saveClaudeConfigs',
    remove: 'deleteClaudeConfig',
    deleted: 'claude_config_deleted',
  },
  vertex: {
    field: 'vertexApiKeys',
    section: 'vertex-api-key',
    read: 'getVertexConfigs',
    save: 'saveVertexConfigs',
    remove: 'deleteVertexConfig',
    deleted: 'vertex_config_deleted',
  },
  openai: {
    field: 'openaiCompatibility',
    section: 'openai-compatibility',
    read: 'getOpenAIProviders',
    deleted: 'openai_provider_deleted',
  },
} as const;

const currentList = (family: Family): Provider[] =>
  useConfigStore.getState().config?.[sources[family].field] ?? [];

const publish = (family: Family, list: Provider[]) => {
  // updateConfigValue also invalidates the section and the full config cache.
  useConfigStore.getState().updateConfigValue(sources[family].section, list);
};

function legacyMatch(target: Provider, other: Provider) {
  if (isOpenAI(target)) return isOpenAI(other) && target.name === other.name;
  return (
    !isOpenAI(other) &&
    target.apiKey.trim() === other.apiKey.trim() &&
    (target.baseUrl ?? '').trim() === (other.baseUrl ?? '').trim()
  );
}

const getErrorMessage = (err: unknown) =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : '';

export function AiProvidersPage() {
  const identity = useAuthStore(sessionKey);
  return <ProviderWorkspace key={identity} identity={identity} />;
}

function ProviderWorkspace({ identity }: { identity: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const section = searchParams.get('section');
  const codexSection =
    searchParams.get('provider') === 'codex' &&
    (section === 'models' || section === 'alpha-search' || section === 'image-generation')
      ? section
      : undefined;
  const codexEditSearch = codexSection ? `?section=${codexSection}` : '';
  const pageRef = useRef<HTMLDivElement>(null);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);

  const config = useConfigStore((state) => state.config);
  const [connection] = useState(() => apiClient.captureConnection());
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSwitching, setSwitching] = useState(false);
  const [toggle, setToggle] = useState<{
    family: NativeFamily;
    source: ProviderGroups[NativeFamily];
    updated: ProviderGroups[NativeFamily];
  } | null>(null);
  const [staleLists, setStaleLists] = useState<ReadonlySet<Family>>(() => new Set());
  const lifetime = useRef<AbortController | null>(null);
  const pending = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const refreshQueued = useRef(false);

  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const enabled = connectionStatus === 'connected' && isCurrentLayer;
  const disableControls = !enabled;
  const current = useCallback(
    (signal: AbortSignal) =>
      !signal.aborted &&
      lifetime.current?.signal === signal &&
      sessionKey(useAuthStore.getState()) === identity,
    [identity]
  );

  useLayoutEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      lifetime.current = null;
      pending.current?.abort();
      pending.current = null;
      writing.current = false;
      refreshQueued.current = false;
    };
  }, [enabled]);

  // Do not display the previous session's cache while the new lists are loading.
  const groups = useMemo<ProviderGroups>(() => {
    const data = loaded ? config : null;
    const lists: ProviderGroups = {
      gemini: data?.geminiApiKeys ?? [],
      interactions: data?.interactionsApiKeys ?? [],
      codex: data?.codexApiKeys ?? [],
      claude: data?.claudeApiKeys ?? [],
      vertex: data?.vertexApiKeys ?? [],
      openai: data?.openaiCompatibility ?? [],
    };
    // Optimistic state belongs to this view. A failed or canceled write never rolls back the store.
    if (toggle && lists[toggle.family] === toggle.source) lists[toggle.family] = toggle.updated;
    return lists;
  }, [config, loaded, toggle]);
  useConfigFieldFocus(
    pageRef,
    codexSection ? 'provider-codex' : undefined,
    !loading && isCurrentLayer
  );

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

  const loadConfigs = useCallback(async () => {
    const session = lifetime.current?.signal;
    if (!session || !current(session)) return;
    if (writing.current) {
      refreshQueued.current = true;
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const valid = () => current(session) && pending.current === controller && !signal.aborted;
    setLoading(true);
    setSwitching(false);
    setToggle(null);
    setError('');
    try {
      // Join a layout refresh without starting a page-owned request in the global store.
      const store = useConfigStore.getState();
      const [lists, shared] = await Promise.all([
        Promise.allSettled(
          families.map((id) => providersApi[sources[id].read](signal, connection))
        ),
        store.loading ? store.fetchConfig(undefined, true).catch(() => null) : null,
      ]);
      if (!valid()) return;
      // Only a scoped /config read can supply missing groups. An in-flight layout
      // request may have started before this connection was established.
      let fallback;
      if (lists.some((result) => result.status === 'rejected')) {
        const raw = await apiClient.getAtConnection(connection, '/config', { signal });
        if (!valid()) return;
        fallback = normalizeConfigResponse(raw);
      }
      for (const [index, result] of lists.entries()) {
        if (!valid()) return;
        const id = families[index];
        const field = sources[id].field;
        const latest = useConfigStore.getState().config?.[field];
        // Another editor or refresh may have published a newer list while this read was pending.
        if (latest !== store.config?.[field] && (!shared || latest !== shared[field])) continue;
        publish(id, result.status === 'fulfilled' ? result.value : (fallback?.[field] ?? []));
      }
      if (valid()) {
        setStaleLists(new Set());
        setLoaded(true);
      }
    } catch (err) {
      if (valid()) setError(getErrorMessage(err) || t('notification.refresh_failed'));
    } finally {
      if (valid()) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, [connection, current, t]);

  const initialize = useEffectEvent(() => void loadConfigs());
  useEffect(() => {
    if (enabled) initialize();
  }, [enabled]);

  useEffect(() => {
    if (enabled) void loadKeyStats().catch(() => {});
  }, [enabled, loadKeyStats]);

  useHeaderRefresh(async () => {
    await Promise.all([loadConfigs(), refreshKeyStats()]);
  }, enabled);

  const openEditor = (path: string, credentialId?: string) => {
    const signal = lifetime.current?.signal;
    if (!signal || !current(signal)) return;
    navigate(path, { state: { fromAiProviders: true, ...(credentialId ? { credentialId } : {}) } });
  };

  const changed = () => showNotification(t('provider_workspace.changed'), 'warning');
  const failure = (err: unknown, key: string) => {
    const status = (err as { status?: number } | null)?.status;
    if (status === 409 || status === 404) return changed();
    showNotification([t(key), getErrorMessage(err)].filter(Boolean).join(' · '), 'error');
  };

  const beginWrite = (signal: AbortSignal) => {
    if (!current(signal) || pending.current || writing.current) return false;
    writing.current = true;
    setSwitching(true);
    return true;
  };
  const endWrite = (signal: AbortSignal) => {
    if (!current(signal)) return;
    writing.current = false;
    setSwitching(false);
    if (refreshQueued.current) {
      refreshQueued.current = false;
      void loadConfigs();
    }
  };

  const confirmDelete = async (family: Family, index: number) => {
    const signal = lifetime.current?.signal;
    const entry = groups[family][index];
    if (!signal || !current(signal) || writing.current || pending.current || !entry) return;
    const id = entry.credentialId?.trim();
    let revision = entry.revision?.trim();
    const findTarget = (list: Provider[]) => {
      if (!id) return list.find((row) => row === entry);
      const matches = list.filter((row) => row.credentialId === id);
      const target = matches[0];
      if (matches.length !== 1) return;
      if (target.revision?.trim()) return target.revision.trim() === revision ? target : undefined;
      return target === entry ? target : undefined;
    };
    if (!findTarget(currentList(family))) return changed();
    if (id && !revision) {
      if (!beginWrite(signal)) return;
      try {
        // Resolve a missing version before opening the prompt. Never attach a newer
        // revision to a confirmation that was already shown.
        const detail = await providerCredentialsApi.get(id, connection, signal);
        if (!current(signal)) return;
        if (
          detail.id !== id ||
          detail.kind !== family ||
          detail.parent_id ||
          !detail.revision?.trim()
        )
          return changed();
        revision = detail.revision;
      } catch (err) {
        if (current(signal)) failure(err, 'notification.refresh_failed');
        return;
      } finally {
        endWrite(signal);
      }
    }
    if (!current(signal) || pending.current || !findTarget(currentList(family))) return;
    let confirmed = false;
    showConfirmation({
      title: t(`ai_providers.${family}_delete_title`),
      message: t(`ai_providers.${family}_delete_confirm`),
      variant: 'danger',
      confirmText: t('common.confirm'),
      onConfirm: async () => {
        if (confirmed || !current(signal)) return;
        confirmed = true;
        if (!beginWrite(signal)) return changed();
        try {
          const before = currentList(family);
          if (!findTarget(before)) return changed();
          if (id && revision) {
            await providerCredentialsApi.remove({ id, revision }, connection, signal);
          } else {
            // Legacy key/base URL deletion removes every match, even across prefixes.
            if (before.filter((row) => legacyMatch(entry, row)).length !== 1) {
              showNotification(t('provider_workspace.ambiguous_delete'), 'warning');
              return;
            }
            const request = { connection, signal };
            if (isOpenAI(entry)) {
              await providersApi.deleteOpenAIProvider(entry.name, request);
            } else {
              if (family === 'openai') return changed();
              await providersApi[sources[family].remove](entry.apiKey, entry.baseUrl, request);
            }
          }
          if (!current(signal)) return;
          const latest = currentList(family);
          const target = findTarget(latest);
          if (!target) return changed();
          publish(
            family,
            latest.filter((row) => row !== target)
          );
          showNotification(t('notification.' + sources[family].deleted), 'success');
        } catch (err) {
          if (current(signal)) failure(err, 'notification.delete_failed');
        } finally {
          endWrite(signal);
        }
      },
    });
  };

  const setConfigEnabled = async (family: NativeFamily, index: number, value: boolean) => {
    const signal = lifetime.current?.signal;
    const source = groups[family];
    const entry = source[index];
    if (!signal || !entry || !beginWrite(signal)) return;
    const api = sources[family];
    const excludedModels = value
      ? withoutDisableAllModelsRule(entry.excludedModels)
      : withDisableAllModelsRule(entry.excludedModels);
    const next = {
      ...entry,
      disabled: entry.credentialId ? !value : entry.disabled,
      excludedModels,
    };
    const updated = source.map((row, i) => (i === index ? next : row));
    try {
      if (currentList(family) !== source) return changed();
      setToggle({ family, source, updated });
      if (entry.credentialId && entry.revision) {
        await providerCredentialsApi.save(
          { id: entry.credentialId, kind: family, revision: entry.revision, values: {} },
          { disabled: !value, 'excluded-models': excludedModels },
          connection,
          signal
        );
        if (!current(signal)) return;
        // A successful patch invalidates the displayed revision.
        const fresh = await providersApi[api.read](signal, connection).catch(() => null);
        if (!current(signal)) return;
        if (currentList(family) !== source) return changed();
        if (!fresh) {
          // The write succeeded. Do not reuse the previous revision or repeat the mutation.
          publish(
            family,
            updated.map((row) => (row === next ? { ...row, revision: undefined } : row))
          );
          setStaleLists((previous) => new Set(previous).add(family));
          showNotification(t('provider_workspace.updated_refresh_failed'), 'warning');
          return;
        }
        publish(family, fresh);
      } else {
        await providersApi[api.save](updated, { connection, signal });
        if (!current(signal)) return;
        if (currentList(family) !== source) return changed();
        publish(family, updated);
      }
      showNotification(
        t(value ? 'notification.config_enabled' : 'notification.config_disabled'),
        'success'
      );
    } catch (err) {
      if (current(signal)) failure(err, 'notification.update_failed');
    } finally {
      if (current(signal)) setToggle(null);
      endWrite(signal);
    }
  };

  const requestedFamily = families.find((id) => searchParams.get('provider') === id) ?? 'all';
  const location = useLocation();
  const [view, setView] = useState<{ key: string; family: Family | 'all'; filters: Filters }>();
  const family = view?.key === location.key ? view.family : requestedFamily;
  const filters = view?.key === location.key ? view.filters : initialFilters;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const modelNames = useMemo(() => {
    const names = new Set<string>();
    for (const id of families) {
      for (const item of groups[id]) {
        for (const model of providerModels(item)) {
          if (model.name) names.add(model.name);
          if (model.alias) names.add(model.alias);
        }
      }
    }
    return [...names].sort();
  }, [groups]);

  const applied = useMemo(() => {
    const models = new Set(modelNames.filter((name) => filters.models.has(name)));
    return { ...filters, models };
  }, [filters, modelNames]);
  const filtered = Boolean(
    applied.search.trim() || applied.models.size || applied.status !== 'all'
  );
  const order = useMemo(
    () => [...families].sort((a, b) => Number(!groups[a].length) - Number(!groups[b].length)),
    [groups]
  );
  const results = useMemo(
    () =>
      order.map((id) => ({
        id,
        indices: visibleIndices(
          groups[id],
          id + ' ' + t(`ai_providers.${id}_title`),
          applied,
          keyStats
        ),
      })),
    [order, groups, applied, keyStats, t]
  );
  const counts = { all: 0, gemini: 0, interactions: 0, codex: 0, claude: 0, vertex: 0, openai: 0 };
  for (const result of results) {
    counts[result.id] = result.indices.length;
    counts.all += result.indices.length;
  }
  const sections = results.filter(
    ({ id, indices }) => (family === 'all' || id === family) && (!filtered || indices.length)
  );

  // The transition layer clips sticky descendants. Keep one toolbar mounted so focus
  // and open controls survive scrolling. Only the family strip is pinned on mobile.
  useEffect(() => {
    const anchor = toolbarRef.current;
    const scroller = anchor?.closest('.content');
    if (!isCurrentLayer || !anchor || !scroller) return;
    const header = document.querySelector('.main-header');
    const align = () => {
      const offset = Math.max(
        0,
        (header?.getBoundingClientRect().bottom ?? 0) - anchor.getBoundingClientRect().top
      );
      anchor.style.setProperty('--filter-offset', offset + 'px');
    };
    align();
    scroller.addEventListener('scroll', align, { passive: true });
    window.addEventListener('scroll', align, { passive: true });
    window.addEventListener('resize', align);
    return () => {
      scroller.removeEventListener('scroll', align);
      window.removeEventListener('scroll', align);
      window.removeEventListener('resize', align);
      anchor.style.removeProperty('--filter-offset');
    };
  }, [isCurrentLayer]);

  const resetScroll = () => {
    const anchor = toolbarRef.current;
    const offset = Number.parseFloat(anchor?.style.getPropertyValue('--filter-offset') || '0');
    if (!anchor || !offset) return;
    if (window.innerWidth <= 768) {
      window.scrollTo({ top: Math.max(0, window.scrollY - offset) });
    } else {
      const scroller = anchor.closest('.content');
      if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollTop - offset);
    }
  };
  const updateFilters = (patch: Partial<Filters>) => {
    resetScroll();
    setView({ key: location.key, family, filters: { ...applied, ...patch } });
  };

  const renderSection = (id: Family, indices: number[]) => {
    const editSearch = id === 'codex' ? codexEditSearch : '';
    const props = {
      filters: applied,
      indices,
      keyStats,
      usageDetailsBySource,
      usageDetailsByAuthIndex,
      loading,
      disableControls: disableControls || staleLists.has(id),
      isSwitching,
      compactEmpty: family === 'all',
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
            disabled={disableControls}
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
            disabled={disableControls}
          >
            Grok <IconExternalLink size={14} />
          </Button>
        </div>
      </div>
      <div ref={toolbarRef}>
        <div className={styles.toolbar}>
          <ProviderNav
            active={family}
            counts={counts}
            order={order}
            onChange={(id) => {
              resetScroll();
              setView({ key: location.key, family: id, filters: applied });
            }}
          />
          <ProviderToolbar filters={applied} onChange={updateFilters} modelNames={modelNames} />
          <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
            {t('provider_workspace.results', { count: counts[family] })}
          </div>
        </div>
      </div>
      <div className={styles.content}>
        {(error || staleLists.size > 0) && (
          <div role="alert" className="error-box">
            {error || t('provider_workspace.updated_refresh_failed')}
          </div>
        )}
        {loading && family === 'all' && !counts.all && !filtered && (
          <div className="hint">{t('common.loading')}</div>
        )}
        {sections.length === 0 &&
          (loading ? (
            <div className="hint">{t('common.loading')}</div>
          ) : (
            <EmptyState
              title={t('ai_providers.openai_filtered_empty_title')}
              action={
                <Button variant="secondary" size="sm" onClick={() => updateFilters(initialFilters)}>
                  {t('provider_workspace.clear_filters')}
                </Button>
              }
            />
          ))}
        {sections.map(({ id, indices }) => (
          <section id={`provider-${id}`} key={id} aria-label={t(`ai_providers.${id}_title`)}>
            {renderSection(id, indices)}
          </section>
        ))}
      </div>
    </div>
  );
}
