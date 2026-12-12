import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useAuthStore, useConfigStore, useModelsStore, useThemeStore } from '@/stores';
import { apiKeysApi } from '@/services/api/apiKeys';
import { classifyModels, type ModelInfo } from '@/utils/models';
import { useSystemSession } from './useSystemSession';
import { errorText } from './format';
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
import styles from '@/pages/SystemPage.module.scss';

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
const normalizeApiKeyList = (input: unknown): string[] => {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const keys: string[] = [];

  input.forEach((item) => {
    const record =
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : null;
    const value =
      typeof item === 'string'
        ? item
        : record
          ? (record['api-key'] ?? record['apiKey'] ?? record.key ?? record.Key)
          : '';
    const trimmed = String(value ?? '').trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    keys.push(trimmed);
  });

  return keys;
};

export function ModelsPanel({ connected }: { connected: boolean }) {
  const { t } = useTranslation();
  const current = useSystemSession();
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const otherLabel = t('system_workspace.other_models');
  const groupedModels = useMemo(() => classifyModels(models, { otherLabel }), [models, otherLabel]);
  const getIconForCategory = (categoryId: string): string | null => {
    const iconEntry = MODEL_CATEGORY_ICONS[categoryId];
    if (!iconEntry) return null;
    if (typeof iconEntry === 'string') return iconEntry;
    return resolvedTheme === 'dark' ? iconEntry.dark : iconEntry.light;
  };
  const load = async (force = false) => {
    const apiBase = useAuthStore.getState().apiBase;
    if (!connected || !apiBase || loading || !current()) return;
    setLoading(true);
    setError('');
    try {
      const configured = normalizeApiKeyList(useConfigStore.getState().config?.apiKeys);
      const keys = configured.length
        ? configured
        : normalizeApiKeyList(await apiKeysApi.list().catch(() => []));
      if (!current()) return;
      const result = await useModelsStore.getState().fetchModels(apiBase, keys[0], force);
      if (current()) setModels(result);
    } catch (err) {
      if (current()) setError(errorText(err, t('system_info.models_error')));
    } finally {
      if (current()) setLoading(false);
    }
  };
  const initialLoad = useEffectEvent(() => void load());
  useEffect(() => {
    if (connected) initialLoad();
  }, [connected]);
  const status = !connected
    ? t('notification.connection_required')
    : loading
      ? t('system_info.models_loading')
      : error
        ? t('system_info.models_error')
        : models.length
          ? t('system_info.models_count', { count: models.length })
          : t('system_info.models_empty');
  return (
    <Card
      collapsible
      defaultOpen={false}
      title={
        <>
          <span>{t('system_info.models_title')}</span>
          <span className={styles.summaryValue} data-alert={Boolean(error)}>
            {status}
          </span>
        </>
      }
      extra={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void load(true)}
          disabled={!connected}
          loading={loading}
        >
          {t('common.refresh')}
        </Button>
      }
    >
      <p className={styles.sectionDescription}>{t('system_info.models_desc')}</p>
      {error && (
        <div role="alert" className="error-box">
          {error}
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
