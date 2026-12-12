import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useThemeStore } from '@/stores';
import type { Family } from '@/features/providers/workspace';
import iconGemini from '@/assets/icons/gemini.svg';
import iconOpenaiLight from '@/assets/icons/openai-light.svg';
import iconOpenaiDark from '@/assets/icons/openai-dark.svg';
import iconCodex from '@/assets/icons/codex.svg';
import iconClaude from '@/assets/icons/claude.svg';
import iconVertex from '@/assets/icons/vertex.svg';
import styles from './ProviderNav.module.scss';

export type ProviderId = Family | 'all';
const labels = {
  gemini: 'Gemini',
  interactions: 'Interactions',
  codex: 'Codex',
  claude: 'Claude',
  vertex: 'Vertex',
  openai: 'OpenAI',
};

interface ProviderNavProps {
  active: ProviderId;
  counts: Record<ProviderId, number>;
  order: Family[];
  onChange: (id: ProviderId) => void;
}

export function ProviderNav({ active, counts, order, onChange }: ProviderNavProps) {
  const { t } = useTranslation();
  const theme = useThemeStore((state) => state.resolvedTheme);
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = nav.current;
    const selected = list?.querySelector('button[aria-pressed=true]');
    if (!list || !selected || list.scrollWidth <= list.clientWidth) return;
    const bounds = list.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.left < bounds.left) list.scrollLeft += item.left - bounds.left;
    if (item.right > bounds.right) list.scrollLeft += item.right - bounds.right;
  }, [active, order]);

  const icons = {
    gemini: iconGemini,
    interactions: iconGemini,
    codex: iconCodex,
    claude: iconClaude,
    vertex: iconVertex,
    openai: theme === 'dark' ? iconOpenaiDark : iconOpenaiLight,
  };
  return (
    <div ref={nav} role="group" aria-label={t('ai_providers.title')} className={styles.navList}>
      {(['all', ...order] as const).map((id) => (
        <button
          key={id}
          type="button"
          className={styles.navItem}
          aria-pressed={active === id}
          onClick={() => onChange(id)}
        >
          {id !== 'all' && <img src={icons[id]} alt="" width="16" height="16" />}
          {id === 'all' ? t('provider_workspace.all') : labels[id]}{' '}
          <span className={styles.count}>{counts[id]}</span>
        </button>
      ))}
    </div>
  );
}
