import iconCopilot from '@/assets/icons/copilot.svg';
import iconDevin from '@/assets/icons/devin.svg';
import iconMeta from '@/assets/icons/meta.svg';
import iconGemini from '@/assets/icons/gemini.svg';
import iconCodex from '@/assets/icons/codex.svg';
import iconClaude from '@/assets/icons/claude.svg';
import iconAntigravity from '@/assets/icons/antigravity.svg';
import iconKimiLight from '@/assets/icons/kimi-light.svg';
import iconKimiDark from '@/assets/icons/kimi-dark.svg';
import iconGrok from '@/assets/icons/grok.svg';
import iconGrokDark from '@/assets/icons/grok-dark.svg';

import type { OAuthProvider } from '@/services/api/oauth';

export const PROVIDERS: {
  id: OAuthProvider;
  titleKey: string;
  hintKey: string;
  urlLabelKey: string;
  icon: string | { light: string; dark: string };
}[] = [
  {
    id: 'codex',
    titleKey: 'auth_login.codex_oauth_title',
    hintKey: 'auth_login.codex_oauth_hint',
    urlLabelKey: 'auth_login.codex_oauth_url_label',
    icon: iconCodex,
  },
  {
    id: 'anthropic',
    titleKey: 'auth_login.anthropic_oauth_title',
    hintKey: 'auth_login.anthropic_oauth_hint',
    urlLabelKey: 'auth_login.anthropic_oauth_url_label',
    icon: iconClaude,
  },
  {
    id: 'google-ultra',
    titleKey: 'auth_login.google_ultra_oauth_title',
    hintKey: 'auth_login.google_ultra_oauth_hint',
    urlLabelKey: 'auth_login.google_ultra_oauth_url_label',
    icon: iconGemini,
  },
  {
    id: 'antigravity',
    titleKey: 'auth_login.antigravity_oauth_title',
    hintKey: 'auth_login.antigravity_oauth_hint',
    urlLabelKey: 'auth_login.antigravity_oauth_url_label',
    icon: iconAntigravity,
  },
  {
    id: 'kimi',
    titleKey: 'auth_login.kimi_oauth_title',
    hintKey: 'auth_login.kimi_oauth_hint',
    urlLabelKey: 'auth_login.kimi_oauth_url_label',
    icon: { light: iconKimiLight, dark: iconKimiDark },
  },
  {
    id: 'xai',
    titleKey: 'auth_login.xai_oauth_title',
    hintKey: 'auth_login.xai_oauth_hint',
    urlLabelKey: 'auth_login.xai_oauth_url_label',
    icon: { light: iconGrok, dark: iconGrokDark },
  },
  {
    id: 'copilot',
    titleKey: 'auth_login.copilot_oauth_title',
    hintKey: 'auth_login.copilot_oauth_hint',
    urlLabelKey: 'auth_login.copilot_oauth_url_label',
    icon: iconCopilot,
  },
  {
    id: 'devin',
    titleKey: 'auth_login.devin_oauth_title',
    hintKey: 'auth_login.devin_oauth_hint',
    urlLabelKey: 'auth_login.devin_oauth_url_label',
    icon: iconDevin,
  },
  {
    id: 'meta',
    titleKey: 'auth_login.meta_oauth_title',
    hintKey: 'auth_login.meta_oauth_hint',
    urlLabelKey: 'auth_login.meta_oauth_url_label',
    icon: iconMeta,
  },
];

export type ProviderLabel = (typeof PROVIDERS)[number];

const getProviderI18nPrefix = (provider: OAuthProvider) => provider.replace('-', '_');
export const getAuthKey = (provider: OAuthProvider, suffix: string) =>
  `auth_login.${getProviderI18nPrefix(provider)}_${suffix}`;

export const getIcon = (
  icon: string | { light: string; dark: string },
  theme: 'light' | 'dark'
) => {
  return typeof icon === 'string' ? icon : icon[theme];
};

export const formatCountdown = (seconds: number): string => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remaining = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
};
