import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Select } from '@/components/ui/Select';
import {
  IconCode,
  IconDiamond,
  IconEye,
  IconKey,
  IconSatellite,
  IconSearch,
  IconSettings,
  IconShield,
  IconTimer,
  IconTrendingUp,
  type IconProps,
} from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { ConfigFocusContext } from '@/components/config/configFocus';
import { matchConfigSearch, normalizeConfigSearchQuery } from '@/components/config/configSearch';
import {
  CONFIG_PAGE_DEFINITIONS,
  CONFIG_SEARCH_DEFINITIONS,
  DEFAULT_CONFIG_PAGE_ID,
  configPageHasDirtyFields,
  isConfigPageId,
  resolveConfigSection,
  type ConfigPageDefinition,
  type ConfigPageGroupId,
  type ConfigPageId,
} from '@/components/config/configCatalog';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { useSettingsCapabilities } from '@/features/config/useSettingsCapabilities';
import { useSettingsIssues } from '@/features/config/useSettingsIssues';
import { ToggleRow, SectionGrid, SectionStack, PageGroup } from '@/features/config/SettingsLayout';
import {
  type VisualConfigEditorProps,
  type SettingsSectionProps,
} from '@/features/config/settingsTypes';
import { InterfaceSettings } from '@/features/config/sections/InterfaceSettings';
import { ChatAccountSettings } from '@/features/config/sections/ChatAccountSettings';
import { ChatImageSettings } from '@/features/config/sections/ChatImageSettings';
import { ChatCapacitySettings } from '@/features/config/sections/ChatCapacitySettings';
import { GrokSettings } from '@/features/config/sections/GrokSettings';
import { BasicSettings } from '@/features/config/sections/BasicSettings';
import { CredentialAccess } from '@/features/config/sections/CredentialAccess';
import { CatalogSettings } from '@/features/config/sections/CatalogSettings';
import { ExclusionSettings } from '@/features/config/sections/ExclusionSettings';
import { CodexImageToolSettings } from '@/features/config/sections/CodexImageToolSettings';
import { ObservabilitySettings } from '@/features/config/sections/ObservabilitySettings';
import { ProxySettings } from '@/features/config/sections/ProxySettings';
import { RetrySettings } from '@/features/config/sections/RetrySettings';
import { RoutingSettings } from '@/features/config/sections/RoutingSettings';
import { PrioritySettings } from '@/features/config/sections/PrioritySettings';
import { ErrorRuleSettings } from '@/features/config/sections/ErrorRuleSettings';
import { ResponseRewriteSettings } from '@/features/config/sections/ResponseRewriteSettings';
import { AffinitySettings } from '@/features/config/sections/AffinitySettings';
import { CodexRequestSettings } from '@/features/config/sections/CodexRequestSettings';
import { CodexRuntimeSettings } from '@/features/config/sections/CodexRuntimeSettings';
import { CodexLiveSettings } from '@/features/config/sections/CodexLiveSettings';
import { ImageEndpoints } from '@/features/config/sections/ImageEndpoints';
import { CooldownSettings } from '@/features/config/sections/CooldownSettings';
import { MaintenanceSettings } from '@/features/config/sections/MaintenanceSettings';
import { StreamingSettings } from '@/features/config/sections/StreamingSettings';
import { PayloadSettings } from '@/features/config/sections/PayloadSettings';

type VisualPage = ConfigPageDefinition & {
  title: string;
  description: string;
  icon: ComponentType<IconProps>;
  errorCount: number;
  dirty: boolean;
};

const CONFIG_PAGE_ICONS: Record<ConfigPageId, ComponentType<IconProps>> = {
  'global-basics': IconSettings,
  'global-interface': IconEye,
  'global-credentials': IconKey,
  'global-network': IconTrendingUp,
  'global-request': IconTimer,
  'global-observability': IconDiamond,
  'global-streaming': IconSatellite,
  'provider-codex': IconCode,
  'provider-antigravity': IconShield,
  'provider-chatgpt-web': IconCode,
  'provider-grok': IconSatellite,
  'advanced-payload': IconCode,
};

const CONFIG_PAGE_GROUPS: ConfigPageGroupId[] = ['global', 'providers', 'advanced'];
export function VisualConfigEditor({
  sourceYaml,
  values,
  baselineValues,
  validationErrors,
  codexCustomModelValidationErrors,
  hasPayloadValidationErrors = false,
  disabled = false,
  dirtyFields = [],
  requestBodyDirty = false,
  requestBodyErrorCount = 0,
  chatGptWebSentinelDirty = false,
  chatGptWebSentinelErrorCount = 0,
  chatGptWebConnectionGenerationKey = '',
  renderRequestBodyPanels,
  renderChatGptWebSentinel,
  onChange,
}: VisualConfigEditorProps) {
  const caps = useSettingsCapabilities();
  const {
    steeringSupported,
    streamTimeoutSupported,
    networkSupported,
    videosSupported,
    showReplacements,
    showToolSearch,
    showApplyPatch,
    showSessionInstructions,
    showSearchCache,
    credentialImagesSupported,
  } = caps;
  const issues = useSettingsIssues({
    values,
    baselineValues,
    onChange,
    validationErrors,
    codexCustomModelValidationErrors,
    requestBodyErrorCount,
    chatGptWebSentinelErrorCount,
    hasPayloadValidationErrors,
  });
  const { pageErrorCounts } = issues;

  const { runtime: providerOptions } = useChannelProviders();

  const { t } = useTranslation();

  const navigate = useNavigate();

  const [searchParams, setSearchParams] = useSearchParams();

  const sectionParam = searchParams.get('section');

  const [defaultPage] = useState<ConfigPageId>(() => {
    const persisted = localStorage.getItem('config-management:visual-page');
    return isConfigPageId(persisted) ? persisted : DEFAULT_CONFIG_PAGE_ID;
  });
  const resolvedSection = resolveConfigSection(sectionParam);
  const activePageId = resolvedSection?.pageId ?? defaultPage;
  const focusTarget = resolvedSection?.targetId;
  const [configSearchQuery, setConfigSearchQuery] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);

  const pages = useMemo<VisualPage[]>(
    () =>
      CONFIG_PAGE_DEFINITIONS.map((page) => ({
        ...page,
        title: t(page.titleKey),
        description: t(page.descriptionKey),
        icon: CONFIG_PAGE_ICONS[page.id],
        errorCount: pageErrorCounts[page.id],
        dirty:
          configPageHasDirtyFields(page, dirtyFields) ||
          (page.id === 'global-request' && requestBodyDirty) ||
          (page.id === 'provider-chatgpt-web' && chatGptWebSentinelDirty),
      })),
    [chatGptWebSentinelDirty, dirtyFields, pageErrorCounts, requestBodyDirty, t]
  );

  const activePage = pages.find((page) => page.id === activePageId) ?? pages[0];

  const ActivePageIcon = activePage?.icon;

  const hasValidationIssues = pages.some((page) => page.errorCount > 0);

  useEffect(() => {
    localStorage.setItem('config-management:visual-page', activePageId);
    if (resolveConfigSection(sectionParam)) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('section', activePageId);
    setSearchParams(nextParams, { replace: true });
  }, [activePageId, focusTarget, searchParams, sectionParam, setSearchParams]);

  useEffect(() => {
    if (!focusTarget) return undefined;
    let highlightedTarget: HTMLElement | undefined;
    let highlightTimer: number | undefined;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(focusTarget);
      if (!target) return;
      const focusable = target.matches('input, textarea, select, button')
        ? target
        : target.querySelector<HTMLElement>('input, textarea, select, button, [tabindex]');
      const visibleTarget =
        target.getClientRects().length > 0
          ? target
          : (focusable ?? (target.firstElementChild as HTMLElement | null) ?? target);
      visibleTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      focusable?.focus({ preventScroll: true });
      visibleTarget.classList.add(styles.searchTargetHighlight);
      highlightedTarget = visibleTarget;
      highlightTimer = window.setTimeout(
        () => visibleTarget.classList.remove(styles.searchTargetHighlight),
        1400
      );
    }, 60);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(highlightTimer);
      highlightedTarget?.classList.remove(styles.searchTargetHighlight);
    };
  }, [activePageId, focusTarget, focusRequest]);

  const handlePageChange = useCallback(
    (pageId: ConfigPageId, targetId?: string) => {
      if (targetId) setFocusRequest((request) => request + 1);
      localStorage.setItem('config-management:visual-page', pageId);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('section', targetId ?? pageId);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const previousErrorCountsRef = useRef(pageErrorCounts);

  useEffect(() => {
    const previous = previousErrorCountsRef.current;
    previousErrorCountsRef.current = pageErrorCounts;
    const newlyInvalidPage = pages.find((page) => page.errorCount > (previous[page.id] ?? 0));
    if (newlyInvalidPage && newlyInvalidPage.id !== activePageId) {
      handlePageChange(newlyInvalidPage.id);
    }
  }, [activePageId, handlePageChange, pageErrorCounts, pages]);

  const normalizedConfigSearchQuery = normalizeConfigSearchQuery(configSearchQuery);

  const configSearchResults = useMemo(() => {
    if (!normalizedConfigSearchQuery) return [];
    const pageMap = new Map(pages.map((page) => [page.id, page]));
    return CONFIG_SEARCH_DEFINITIONS.flatMap((item) => {
      if (!credentialImagesSupported && item.id === 'config-codex-credential-images') return [];
      if (!streamTimeoutSupported && item.id === 'config-codex-stream-timeout') return [];
      if (!steeringSupported && item.id === 'config-codex-response-steering') return [];
      if (item.id === 'config-payload-replace' && !showReplacements) return [];
      if (item.id === 'config-codex-tool-search' && !showToolSearch) return [];
      if (item.id === 'config-codex-apply-patch' && !showApplyPatch) return [];
      if (item.id === 'config-codex-session-instructions' && !showSessionInstructions) return [];
      if (item.id === 'config-codex-search-cache' && !showSearchCache) return [];
      if (item.id === 'config-network-settings' && !networkSupported) return [];
      if (item.id === 'config-grok-videos' && !videosSupported) return [];
      const page = pageMap.get(item.pageId);
      if (!page) return [];
      const label = t(item.labelKey);
      const match = matchConfigSearch(item, normalizedConfigSearchQuery, [
        label,
        page.title,
        page.description,
      ]);
      if (!match) return [];
      const targetId = match.rank < 3 ? (item.fieldTargets?.[match.yamlKey] ?? item.id) : item.id;
      return [{ item, page, label, targetId, ...match }];
    })
      .sort((a, b) => a.rank - b.rank || (a.rank === 3 ? b.yamlKey.length - a.yamlKey.length : 0))
      .slice(0, 12);
  }, [
    normalizedConfigSearchQuery,
    pages,
    networkSupported,
    videosSupported,
    steeringSupported,
    streamTimeoutSupported,
    credentialImagesSupported,
    t,
    showReplacements,
    showToolSearch,
    showApplyPatch,
    showSearchCache,
    showSessionInstructions,
  ]);

  const mobilePageOptions = pages.map((page) => {
    const status = [
      page.dirty ? t('config_management.status_dirty_short') : '',
      page.errorCount > 0
        ? `${t('config_management.visual.validation_blocked_short')} (${page.errorCount})`
        : '',
    ].filter(Boolean);
    return {
      value: page.id,
      label: `${t(`config_management.settings_center.groups.${page.group}`)} / ${page.title}${
        status.length > 0 ? ` - ${status.join(', ')}` : ''
      }`,
    };
  });

  const navContent = (
    <nav className={styles.settingsNav} aria-label={t('config_management.settings_center.nav')}>
      {CONFIG_PAGE_GROUPS.map((group) => (
        <div key={group} className={styles.navGroup}>
          <div className={styles.navGroupLabel}>
            {t(`config_management.settings_center.groups.${group}`)}
          </div>
          <div className={styles.navList}>
            {pages
              .filter((page) => page.group === group)
              .map((page) => {
                const Icon = page.icon;
                return (
                  <button
                    key={page.id}
                    type="button"
                    className={`${styles.navButton} ${
                      activePageId === page.id ? styles.navButtonActive : ''
                    }`}
                    onClick={() => handlePageChange(page.id)}
                  >
                    <span className={styles.navIcon}>
                      <Icon size={15} />
                    </span>
                    <span className={styles.navLabel}>{page.title}</span>
                    {page.dirty || page.errorCount > 0 ? (
                      <span className={styles.navMeta}>
                        {page.dirty ? (
                          <span className={styles.navDirty} aria-label="modified" />
                        ) : null}
                        {page.errorCount > 0 ? (
                          <span className={styles.navBadge}>{page.errorCount}</span>
                        ) : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </nav>
  );
  const sectionProps: SettingsSectionProps = {
    sourceYaml,
    values,
    baselineValues,
    validationErrors,
    codexCustomModelValidationErrors,
    disabled,
    dirtyFields,
    chatGptWebConnectionGenerationKey,
    onChange,
    focusTarget,
    activePageId,
    providerOptions,
    navigate,
    focusRequest,
    ...caps,
    ...issues,
  };
  return (
    <ConfigFocusContext.Provider value={focusRequest}>
      <div className={styles.visualEditor}>
        <div className={styles.settingsToolbar}>
          <div className={styles.configSearch}>
            <IconSearch size={16} className={styles.configSearchIcon} />
            <input
              type="search"
              value={configSearchQuery}
              onChange={(event) => setConfigSearchQuery(event.target.value)}
              placeholder={t('config_management.settings_center.search_placeholder')}
              aria-label={t('config_management.settings_center.search_placeholder')}
            />
            {normalizedConfigSearchQuery ? (
              <div className={styles.configSearchResults}>
                {configSearchResults.length > 0 ? (
                  configSearchResults.map(({ item, page, label, targetId, yamlKey }) => (
                    <button
                      key={item.id}
                      type="button"
                      className={styles.configSearchResult}
                      onClick={() => {
                        handlePageChange(item.pageId, targetId);
                        setConfigSearchQuery('');
                      }}
                    >
                      <span className={styles.configSearchResultPath}>
                        {t(`config_management.settings_center.groups.${page?.group}`)} /{' '}
                        {page?.title}
                      </span>
                      <span className={styles.configSearchResultLabel}>{label}</span>
                      <code title={yamlKey}>{yamlKey}</code>
                    </button>
                  ))
                ) : (
                  <div className={styles.configSearchEmpty}>
                    {t('config_management.settings_center.search_empty')}
                  </div>
                )}
              </div>
            ) : null}
          </div>
          {hasValidationIssues ? (
            <span className={styles.validationStatus}>
              {t('config_management.visual.validation.validation_blocked')}
            </span>
          ) : null}
          <div className={styles.mobilePagePicker}>
            <Select
              value={activePageId}
              options={mobilePageOptions}
              ariaLabel={t('config_management.settings_center.nav')}
              onChange={(pageId) => handlePageChange(pageId as ConfigPageId)}
            />
          </div>
        </div>
        <div className={styles.workspace}>
          <aside className={styles.sidebar}>{navContent}</aside>
          <main className={styles.settingsContent}>
            {activePage ? (
              <header className={styles.activePageHeader}>
                <div className={styles.activePageIcon}>
                  {ActivePageIcon ? <ActivePageIcon size={17} /> : null}
                </div>
                <div className={styles.activePageCopy}>
                  <span className={styles.activePageEyebrow}>
                    {t(`config_management.settings_center.groups.${activePage.group}`)}
                  </span>
                  <h2>{activePage.title}</h2>
                  <p>{activePage.description}</p>
                </div>
                <div className={styles.activePageMeta}>
                  {activePage.dirty ? (
                    <span>{t('config_management.status_dirty_short')}</span>
                  ) : null}
                  {activePage.errorCount > 0 ? (
                    <span className={styles.activePageError}>{activePage.errorCount}</span>
                  ) : null}
                </div>
              </header>
            ) : null}
            <div className={styles.sections}>
              {activePageId === 'global-interface' && <InterfaceSettings {...sectionProps} />}
              <div className={styles.requestBodyPanels} hidden={activePageId !== 'global-request'}>
                {renderRequestBodyPanels?.({ focusTarget })}
              </div>
              <section
                id="config-chatgpt-web-auto-relogin"
                className={styles.providerHub}
                hidden={activePageId !== 'provider-chatgpt-web'}
                aria-labelledby="chatgpt-web-provider-hub-title"
              >
                <ChatAccountSettings {...sectionProps} />
                <ChatImageSettings {...sectionProps} />
                <ChatCapacitySettings {...sectionProps} />
              </section>
              <div
                className={styles.providerSidecarPanels}
                hidden={activePageId !== 'provider-chatgpt-web'}
              >
                {renderChatGptWebSentinel?.({
                  active: activePageId === 'provider-chatgpt-web',
                  focusTarget,
                })}
              </div>
              <GrokSettings {...sectionProps} />
              {activePageId === 'global-basics' && <BasicSettings {...sectionProps} />}
              <ConfigSection
                id="auth"
                hideHeading={activePageId === 'provider-codex'}
                hidden={!['global-credentials', 'provider-codex'].includes(activePageId)}
                icon={<IconKey size={16} />}
                title={t(
                  activePageId === 'provider-codex'
                    ? 'config_management.settings_center.subsections.codex_models_tools'
                    : 'config_management.visual.sections.auth.title'
                )}
                description={t(
                  activePageId === 'provider-codex'
                    ? 'config_management.settings_center.subsections.codex_models_tools_desc'
                    : 'config_management.visual.sections.auth.description'
                )}
              >
                <SectionStack>
                  {activePageId === 'global-credentials' && <CredentialAccess {...sectionProps} />}
                  {activePageId === 'provider-codex' && <CatalogSettings {...sectionProps} />}
                  {activePageId === 'global-credentials' && <ExclusionSettings {...sectionProps} />}
                  {activePageId === 'provider-codex' && (
                    <CodexImageToolSettings {...sectionProps} />
                  )}
                </SectionStack>
              </ConfigSection>
              {activePageId === 'global-observability' && (
                <ObservabilitySettings {...sectionProps} />
              )}
              <ConfigSection
                id="network"
                hideHeading={activePageId === 'provider-codex'}
                hidden={
                  !['global-network', 'global-request', 'provider-codex'].includes(activePageId)
                }
                icon={<IconTrendingUp size={16} />}
                title={t(
                  activePageId === 'provider-codex'
                    ? 'config_management.settings_center.subsections.codex_transport'
                    : activePageId === 'global-request'
                      ? 'config_management.settings_center.subsections.request_error_rules'
                      : 'config_management.visual.sections.network.title'
                )}
                description={t(
                  activePageId === 'provider-codex'
                    ? 'config_management.settings_center.subsections.codex_transport_desc'
                    : activePageId === 'global-request'
                      ? 'config_management.settings_center.subsections.request_error_rules_desc'
                      : 'config_management.visual.sections.network.description'
                )}
              >
                <SectionStack>
                  <PageGroup active={activePageId === 'global-network'}>
                    <ProxySettings {...sectionProps} />
                    <RetrySettings {...sectionProps} />
                    <RoutingSettings {...sectionProps} />
                    <PrioritySettings {...sectionProps} />
                  </PageGroup>
                  {activePageId === 'global-request' && <ErrorRuleSettings {...sectionProps} />}
                  {activePageId === 'global-request' && (
                    <ResponseRewriteSettings {...sectionProps} />
                  )}
                  {activePageId === 'global-network' && <AffinitySettings {...sectionProps} />}
                  {activePageId === 'provider-codex' && <CodexRequestSettings {...sectionProps} />}
                  {activePageId === 'provider-codex' && <CodexRuntimeSettings {...sectionProps} />}
                </SectionStack>
              </ConfigSection>
              {activePageId === 'provider-codex' && <CodexLiveSettings {...sectionProps} />}
              {activePageId === 'provider-codex' && <ImageEndpoints {...sectionProps} />}
              <ConfigSection
                id="quota"
                hidden={!['global-request', 'provider-antigravity'].includes(activePageId)}
                icon={<IconTimer size={16} />}
                title={t(
                  activePageId === 'provider-antigravity'
                    ? 'config_management.settings_center.subsections.antigravity_credits'
                    : 'config_management.visual.sections.quota.title'
                )}
                description={t(
                  activePageId === 'provider-antigravity'
                    ? 'config_management.settings_center.subsections.antigravity_credits_desc'
                    : 'config_management.visual.sections.quota.description'
                )}
              >
                <SectionStack>
                  <PageGroup
                    id="config-antigravity-credits"
                    active={activePageId === 'provider-antigravity'}
                  >
                    <SectionGrid>
                      <ToggleRow
                        title={t('config_management.visual.sections.quota.antigravity_credits')}
                        description={t(
                          'config_management.visual.sections.quota.antigravity_credits_desc'
                        )}
                        checked={values.quotaAntigravityCredits}
                        disabled={disabled}
                        onChange={(quotaAntigravityCredits) =>
                          onChange({ quotaAntigravityCredits })
                        }
                      />
                    </SectionGrid>
                  </PageGroup>
                  {activePageId === 'global-request' && <CooldownSettings {...sectionProps} />}
                </SectionStack>
              </ConfigSection>
              {activePageId === 'global-observability' && <MaintenanceSettings {...sectionProps} />}
              {activePageId === 'global-streaming' && <StreamingSettings {...sectionProps} />}
              {activePageId === 'advanced-payload' && <PayloadSettings {...sectionProps} />}
            </div>
          </main>
        </div>
      </div>
    </ConfigFocusContext.Provider>
  );
}
