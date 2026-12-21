import { useContext, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Select } from '@/components/ui/Select';
import {
  IconCode,
  IconDiamond,
  IconEye,
  IconKey,
  IconSatellite,
  IconSettings,
  IconShield,
  IconTimer,
  IconTrendingUp,
  type IconProps,
} from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { ConfigFocusContext } from '@/components/config/configFocus';
import { createPortal } from 'react-dom';
import { SearchHost, queryForSetting } from '@/features/config/searchNavigation';
import { KeyGroupSession } from '@/components/config/KeyGroupSession';
import { SettingsSearch } from '@/features/config/SettingsSearch';
import {
  priorityFieldFromParam,
  priorityFieldSupported,
  prioritySection,
  type JumpTarget,
} from '@/features/config/findSettings';
import {
  CONFIG_PAGE_DEFINITIONS,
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
import { TierSettings } from '@/features/config/sections/TierSettings';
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
export function VisualConfigEditor(props: VisualConfigEditorProps) {
  const {
    pages,
    t,
    activePageId,
    handlePageChange,
    caps,
    values,
    jumpTo,
    focusRequest,
    shell,
    currentLayer,
    activePage,
    sectionProps,
    renderRequestBodyPanels,
    focusTarget,
    renderChatGptWebSentinel,
    credentialsSelected,
    pending,
    chatGptWebConnectionGenerationKey,
    revision,
    visualActive,
    disabled,
    onChange,
  } = useVisualConfigNavigation(props);
  const invalidPage = pages.find((page) => page.errorCount > 0);
  const navigation = { pages, t, activePageId, handlePageChange };
  const lookup = (
    <SettingsSearch pages={pages} capabilities={caps} values={values} onJump={jumpTo} />
  );
  return (
    <ConfigFocusContext.Provider value={focusRequest}>
      <div className={styles.visualEditor}>
        <div className={styles.settingsToolbar} data-embedded={!!shell?.host}>
          {currentLayer && (shell?.host ? createPortal(lookup, shell.host) : lookup)}
          <MobileConfigNavigation {...navigation} />
        </div>
        {invalidPage && (
          <button
            type="button"
            className={styles.validationStatus}
            aria-label={t('config_management.visual.validation.validation_blocked')}
            onClick={() => handlePageChange(invalidPage.id)}
          >
            <span>{t('config_management.visual.validation.validation_blocked')}</span>
            <span>
              {invalidPage.title} · {invalidPage.errorCount}
            </span>
          </button>
        )}
        <div className={styles.workspace}>
          <aside className={styles.sidebar}>
            <ConfigNavigation {...navigation} />
          </aside>
          <div className={styles.settingsContent}>
            {activePage ? (
              <header className={styles.activePageHeader}>
                <h2>{activePage.title}</h2>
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
              {(credentialsSelected || pending > 0) && (
                <div hidden={!credentialsSelected}>
                  <ConfigSection id="config-key-access" title={activePage.title} hideHeading>
                    <SectionStack>
                      <CredentialAccess
                        key={JSON.stringify([chatGptWebConnectionGenerationKey, revision])}
                        {...sectionProps}
                        pendingLimits={pending > 0}
                        active={credentialsSelected && currentLayer && visualActive}
                      />
                    </SectionStack>
                  </ConfigSection>
                </div>
              )}
              <ConfigSection
                id="auth"
                hideHeading
                hidden={!['global-credentials', 'provider-codex'].includes(activePageId)}
                title={activePage.title}
              >
                <SectionStack>
                  {activePageId === 'provider-codex' && <CatalogSettings {...sectionProps} />}
                  {activePageId === 'global-credentials' && <ExclusionSettings {...sectionProps} />}
                  {activePageId === 'provider-codex' && (
                    <CodexImageToolSettings {...sectionProps} />
                  )}
                </SectionStack>
              </ConfigSection>
              {activePageId === 'global-observability' && (
                <ObservabilitySettings
                  {...sectionProps}
                  storageActive={currentLayer && visualActive}
                />
              )}
              <ConfigSection
                id="network"
                hideHeading
                hidden={
                  !['global-network', 'global-request', 'provider-codex'].includes(activePageId)
                }
                title={activePage.title}
              >
                <SectionStack>
                  <PageGroup active={activePageId === 'global-network'}>
                    <ProxySettings {...sectionProps} />
                    <RetrySettings {...sectionProps} />
                    <RoutingSettings {...sectionProps} />
                    <AffinitySettings {...sectionProps} />
                    {caps.tierSupported && <TierSettings {...sectionProps} />}
                    <PrioritySettings {...sectionProps} />
                  </PageGroup>
                  {activePageId === 'global-request' && <ErrorRuleSettings {...sectionProps} />}
                  {activePageId === 'global-request' && (
                    <ResponseRewriteSettings {...sectionProps} />
                  )}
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
          </div>
        </div>
      </div>
    </ConfigFocusContext.Provider>
  );
}

function useVisualConfigNavigation({
  sourceYaml,
  openVisual,
  currentLayer = true,
  visualActive = true,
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
  const shell = useContext(SearchHost);
  const { pending, revision } = useContext(KeyGroupSession);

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
  const credentialsSelected = activePageId === 'global-credentials';
  const focusTarget = resolvedSection?.targetId;
  const requestedPriority = focusTarget === prioritySection ? searchParams.get('priority') : null;
  const selectedPriority =
    requestedPriority !== null &&
    /^-?\d+$/.test(requestedPriority) &&
    Number.isSafeInteger(Number(requestedPriority))
      ? String(Number(requestedPriority))
      : undefined;
  const priorityField = priorityFieldFromParam(searchParams.get('field'));
  const subscription = searchParams.get('subscription');
  const selectedSubscription =
    selectedPriority !== undefined &&
    subscription &&
    /^\d+$/.test(subscription) &&
    Number.isSafeInteger(Number(subscription))
      ? Number(subscription)
      : undefined;
  const priorityFocus =
    selectedPriority === undefined
      ? undefined
      : selectedSubscription === undefined
        ? `rule-${selectedPriority}-${priorityField}`
        : `rule-${selectedPriority}-subscriptions-${selectedSubscription}-${priorityField}`;
  // Retry a deferred deep link only when its own control becomes available.
  const focusAvailable = priorityFocus
    ? priorityFieldSupported(priorityField, caps)
    : !resolvedSection?.capability || caps[resolvedSection.capability];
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
          (page.id === 'global-credentials' && pending > 0) ||
          (page.id === 'global-request' && requestBodyDirty) ||
          (page.id === 'provider-chatgpt-web' && chatGptWebSentinelDirty),
      })),
    [chatGptWebSentinelDirty, dirtyFields, pageErrorCounts, pending, requestBodyDirty, t]
  );

  const activePage = pages.find((page) => page.id === activePageId) ?? pages[0];

  useEffect(() => {
    localStorage.setItem('config-management:visual-page', activePageId);
    if (resolveConfigSection(sectionParam)) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('section', activePageId);
    setSearchParams(nextParams, { replace: true });
  }, [activePageId, focusTarget, searchParams, sectionParam, setSearchParams]);

  useEffect(() => {
    if (!focusTarget || !focusAvailable || !currentLayer || !visualActive) return undefined;
    let highlightedTarget: HTMLElement | undefined;
    let highlightTimer: number | undefined;
    const timer = window.setTimeout(() => {
      // A missing field must never send keystrokes to a different setting.
      const target = document.getElementById(
        priorityFocus ??
          (focusTarget === 'config-service-tier-policy'
            ? 'routing-service-tier-select'
            : focusTarget)
      );
      if (!target) return;
      const focusable = target.matches('input, textarea, select, button, [role="note"]')
        ? target
        : (target.querySelector<HTMLElement>('[data-settings-default-focus]') ??
          target.querySelector<HTMLElement>(
            'input, textarea, select, button:not([aria-haspopup="dialog"]), [tabindex]'
          ) ??
          target.querySelector<HTMLElement>('button'));
      const visibleTarget =
        target.getClientRects().length > 0
          ? target
          : (focusable ?? (target.firstElementChild as HTMLElement | null) ?? target);
      visibleTarget.scrollIntoView({
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
        // Center a field, but keep the title and first row of long sections visible.
        block:
          visibleTarget.getBoundingClientRect().height > window.innerHeight * 0.55
            ? 'start'
            : 'center',
      });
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
  }, [
    activePageId,
    currentLayer,
    visualActive,
    disabled,
    focusTarget,
    focusRequest,
    priorityFocus,
    focusAvailable,
  ]);

  const jumpTo = useCallback(
    (destination: JumpTarget) => {
      if (openVisual && !openVisual()) return;
      const { pageId, targetId } = destination;
      if (targetId) setFocusRequest((request) => request + 1);
      localStorage.setItem('config-management:visual-page', pageId);
      const next = queryForSetting(destination, searchParams);
      setSearchParams(next, { replace: next.toString() === searchParams.toString() });
    },
    [openVisual, searchParams, setSearchParams]
  );

  const handlePageChange = useCallback(
    (pageId: ConfigPageId) => {
      jumpTo({ pageId });
      const shell = document.querySelector<HTMLElement>('.content');
      if (shell?.scrollTop) shell.scrollTop = 0;
      if (window.scrollY) window.scrollTo({ top: 0 });
    },
    [jumpTo]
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
    selectedPriority,
    selectedSubscription,
    priorityFocus,
    jumpTo,
    ...caps,
    ...issues,
  };
  return {
    pages,
    t,
    activePageId,
    handlePageChange,
    caps,
    values,
    jumpTo,
    focusRequest,
    shell,
    currentLayer,
    activePage,
    sectionProps,
    renderRequestBodyPanels,
    focusTarget,
    renderChatGptWebSentinel,
    credentialsSelected,
    pending,
    chatGptWebConnectionGenerationKey,
    revision,
    visualActive,
    disabled,
    onChange,
  };
}

type NavigationProps = Pick<
  ReturnType<typeof useVisualConfigNavigation>,
  'pages' | 't' | 'activePageId' | 'handlePageChange'
>;
function ConfigNavigation({ pages, t, activePageId, handlePageChange }: NavigationProps) {
  return (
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
                    aria-current={activePageId === page.id ? 'page' : undefined}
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
}
function MobileConfigNavigation({ pages, t, activePageId, handlePageChange }: NavigationProps) {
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

  return (
    <div className={styles.mobilePagePicker}>
      <Select
        value={activePageId}
        options={mobilePageOptions}
        ariaLabel={t('config_management.settings_center.nav')}
        onChange={(pageId) => handlePageChange(pageId as ConfigPageId)}
      />
    </div>
  );
}
