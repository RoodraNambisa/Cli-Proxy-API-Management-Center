import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import {
  modelVisibility,
  useAwaitingModels,
  overviewError,
  readModelOverview,
  readOverviewConfig,
  type ModelOverview,
} from '@/features/models/overview';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore, useThemeStore } from '@/stores';
import { classifyModels } from '@/utils/models';
import { useSystemSession } from './useSystemSession';
import iconGemini from '@/assets/icons/gemini.svg';
import iconClaude from '@/assets/icons/claude.svg';
import iconOpenaiLight from '@/assets/icons/openai-light.svg';
import iconOpenaiDark from '@/assets/icons/openai-dark.svg';
import iconQwen from '@/assets/icons/qwen.svg';
import iconKimiLight from '@/assets/icons/kimi-light.svg';
import iconKimiDark from '@/assets/icons/kimi-dark.svg';
import iconGlm from '@/assets/icons/glm.svg';
import iconGrok from '@/assets/icons/grok.svg';
import iconGrokDark from '@/assets/icons/grok-dark.svg';
import iconDeepseek from '@/assets/icons/deepseek.svg';
import iconMinimax from '@/assets/icons/minimax.svg';
import styles from '@/styles/views/SystemPage.module.scss';

const MODEL_CATEGORY_ICONS: Record<string, string | { light: string; dark: string }> = {
  gpt: { light: iconOpenaiLight, dark: iconOpenaiDark },
  claude: iconClaude,
  gemini: iconGemini,
  qwen: iconQwen,
  kimi: { light: iconKimiLight, dark: iconKimiDark },
  glm: iconGlm,
  grok: { light: iconGrok, dark: iconGrokDark },
  deepseek: iconDeepseek,
  minimax: iconMinimax,
};

export function ModelsPanel({
  connected,
  reveal = false,
}: {
  connected: boolean;
  reveal?: boolean;
}) {
  const { t } = useTranslation();
  const current = useSystemSession();
  const managementKey = useAuthStore((s) => s.managementKey);
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  const layer = usePageTransitionLayer();
  const active = layer?.isCurrentLayer ?? true;
  const titleRef = useRef<HTMLSpanElement>(null);
  const locate = reveal && active && !layer?.isAnimating;
  useEffect(() => {
    if (!locate) return;
    const frame = requestAnimationFrame(() => {
      const summary = titleRef.current?.closest('summary');
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView?.({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [locate]);
  const pending = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<ModelOverview | null>();
  const starting = useAwaitingModels();
  const overview = connected && !starting ? snapshot : undefined;
  const models = overview?.models;
  const loading = connected && overview === undefined;
  const error = connected && !loading && !models;
  const visibility = overview?.scope && modelVisibility[overview.scope];
  const otherLabel = t('system_workspace.other_models');
  const groupedModels = useMemo(
    () => classifyModels(models ?? [], { otherLabel }),
    [models, otherLabel]
  );
  const getIconForCategory = (categoryId: string): string | null => {
    const iconEntry = MODEL_CATEGORY_ICONS[categoryId];
    if (!iconEntry) return null;
    if (typeof iconEntry === 'string') return iconEntry;
    return resolvedTheme === 'dark' ? iconEntry.dark : iconEntry.light;
  };
  const load = useCallback(
    async (force = false) => {
      if (starting || !active || !connected || !current() || !useAuthStore.getState().apiBase)
        return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      setSnapshot(undefined);
      const result = await readModelOverview(readOverviewConfig(), force, controller.signal).catch(
        overviewError
      );
      if (!controller.signal.aborted && current()) setSnapshot(result);
    },
    [active, connected, current, starting]
  );
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      pending.current?.abort();
    };
  }, [load, managementKey]);
  const refresh = useCallback(() => load(true), [load]);
  useHeaderRefresh(refresh, active && connected);

  const status = !connected
    ? t('notification.connection_required')
    : loading
      ? t('system_info.models_loading')
      : !models || !visibility
        ? overview?.restriction || t('system_info.models_error')
        : models.length
          ? t('system_info.models_count', { count: models.length })
          : t(visibility.empty);
  return (
    <Card
      collapsible
      key={reveal ? 'directory' : 'overview'}
      defaultOpen={reveal}
      title={
        <>
          <span ref={titleRef}>{t('system_info.models_title')}</span>
          <span className={styles.summaryValue} data-alert={error}>
            {visibility?.label && models?.length !== 0 && `${t(visibility.label)} · `}
            {status}
          </span>
        </>
      }
      extra={
        <Button
          variant="secondary"
          size="sm"
          onClick={refresh}
          disabled={!connected || starting}
          loading={loading}
        >
          {t('common.refresh')}
        </Button>
      }
    >
      {overview && !error && (
        <p className={styles.sectionDescription}>
          {t(
            overview.scope === 'global'
              ? 'console_overview.models_global_desc'
              : 'console_overview.models_legacy_desc'
          )}
        </p>
      )}
      {error && !overview?.restriction && (
        <div role="alert" className="error-box">
          {t('system_info.models_error')}
        </div>
      )}
      {groupedModels.map((group) => {
        const iconSrc = getIconForCategory(group.id);
        return (
          <div className={styles.modelGroup} key={group.id}>
            <div className={styles.groupTitle}>
              {iconSrc && <img src={iconSrc} alt="" className={styles.groupIcon} />}
              <strong>{group.label}</strong> {group.items.length}
            </div>
            <div className={styles.modelTags}>
              {group.items.map((model) => (
                <span
                  className={styles.modelTag}
                  key={model.name + '-' + (model.alias ?? 'default')}
                  title={model.description || ''}
                >
                  <span>{model.name}</span>
                  {model.alias && <span className={styles.modelAlias}>{model.alias}</span>}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </Card>
  );
}
