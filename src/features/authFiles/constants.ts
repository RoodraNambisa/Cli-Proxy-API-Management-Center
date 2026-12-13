import iconCopilot from '@/assets/icons/copilot.svg';
import iconDevin from '@/assets/icons/devin.svg';
import iconMeta from '@/assets/icons/meta.svg';
import type { TFunction } from 'i18next';
import iconAntigravity from '@/assets/icons/antigravity.svg';
import iconClaude from '@/assets/icons/claude.svg';
import iconCodex from '@/assets/icons/codex.svg';
import iconGemini from '@/assets/icons/gemini.svg';
import iconGrok from '@/assets/icons/grok.svg';
import iconGrokDark from '@/assets/icons/grok-dark.svg';
import iconKimiDark from '@/assets/icons/kimi-dark.svg';
import iconKimiLight from '@/assets/icons/kimi-light.svg';
import iconVertex from '@/assets/icons/vertex.svg';
import iconOpenaiLight from '@/assets/icons/openai-light.svg';
import iconOpenaiDark from '@/assets/icons/openai-dark.svg';
import type { AuthFileItem, AuthFileModelItem, CodexFingerprintMode } from '@/types';
import { parseTimestamp } from '@/utils/timestamp';
import {
  normalizeAuthIndex,
  normalizeUsageSourceId,
  type KeyStatBucket,
  type KeyStats,
} from '@/utils/usage';

export type ThemeColors = { bg: string; text: string; border?: string };
export type TypeColorSet = { light: ThemeColors; dark?: ThemeColors };
export type ResolvedTheme = 'light' | 'dark';
export type { AuthFileModelItem } from '@/types';
export type AuthFileIconAsset = string | { light: string; dark: string };

export type QuotaProviderType = 'antigravity' | 'claude' | 'codex' | 'kimi' | 'xai';

export const QUOTA_PROVIDER_TYPES = new Set<QuotaProviderType>([
  'antigravity',
  'claude',
  'codex',
  'kimi',
  'xai',
]);

export const MIN_CARD_PAGE_SIZE = 3;
export const MAX_CARD_PAGE_SIZE = 100;
export const AUTH_FILE_REFRESH_WARNING_MS = 24 * 60 * 60 * 1000;

export const INTEGER_STRING_PATTERN = /^[+-]?\d+$/;
export const TRUTHY_TEXT_VALUES = new Set(['true', '1', 'yes', 'y', 'on']);
export const FALSY_TEXT_VALUES = new Set(['false', '0', 'no', 'n', 'off']);

// 标签类型颜色配置 — 基于各提供商 Logo 品牌色调配，确保彼此不重复
export const TYPE_COLORS: Record<string, TypeColorSet> = {
  copilot: {
    light: { bg: '#efedff', text: '#443785' },
    dark: { bg: '#3d365e', text: '#d5cbff' },
  },
  devin: {
    light: { bg: '#e2f7fd', text: '#075674' },
    dark: { bg: '#103e50', text: '#97e2fb' },
  },
  meta: {
    light: { bg: '#e3eeff', text: '#1659aa' },
    dark: { bg: '#163a68', text: '#a3cbff' },
  },
  // Kimi logo: 亮蓝 #027AFF（K字 + 蓝色圆点）
  kimi: {
    light: { bg: '#dce8ff', text: '#0560cf' },
    dark: { bg: '#003880', text: '#70b5ff' },
  },
  // Gemini logo: 多色蓝 #3186FF（偏柔和的蓝）
  gemini: {
    light: { bg: '#e3f2fd', text: '#1565c0' },
    dark: { bg: '#0d47a1', text: '#64b5f6' },
  },
  // Gemini-CLI: 同 Gemini 图标，用更深的海军蓝区分
  'gemini-cli': {
    light: { bg: '#e0e8ff', text: '#1e4fa3' },
    dark: { bg: '#1c3f73', text: '#a8c7ff' },
  },
  // AI Studio: 使用 Gemini 图标，中性灰标签
  aistudio: {
    light: { bg: '#f0f2f5', text: '#2f343c' },
    dark: { bg: '#373c42', text: '#cfd3db' },
  },
  // Claude logo: 陶土橙 #D97757
  claude: {
    light: { bg: '#fbece4', text: '#c05621' },
    dark: { bg: '#5e2c14', text: '#e8a882' },
  },
  // Codex logo: 靛蓝渐变 #B1A7FF → #3941FF
  codex: {
    light: { bg: '#eae7ff', text: '#3538d4' },
    dark: { bg: '#262395', text: '#b5b0ff' },
  },
  // Antigravity logo: 多色（主色 #3789F9 蓝 + #53A89A 青绿），用青色区分
  antigravity: {
    light: { bg: '#e0f7fa', text: '#006064' },
    dark: { bg: '#004d40', text: '#80deea' },
  },
  xai: {
    light: { bg: '#f3f4f6', text: '#111827', border: '1px solid #d1d5db' },
    dark: { bg: '#111827', text: '#f9fafb', border: '1px solid #374151' },
  },
  'chatgpt-web': {
    light: { bg: '#e7f5ef', text: '#176b4d', border: '1px solid #b9dfcf' },
    dark: { bg: '#143d30', text: '#9dd8c1', border: '1px solid #2c6954' },
  },
  // Vertex logo: Google 蓝 #4285F4
  vertex: {
    light: { bg: '#e4edfd', text: '#2b5fbc' },
    dark: { bg: '#1a3d80', text: '#89b3f7' },
  },
  empty: {
    light: { bg: '#f5f5f5', text: '#616161' },
    dark: { bg: '#424242', text: '#bdbdbd' },
  },
  unknown: {
    light: { bg: '#f0f0f0', text: '#666666', border: '1px dashed #999999' },
    dark: { bg: '#3a3a3a', text: '#aaaaaa', border: '1px dashed #666666' },
  },
};

export const AUTH_FILE_ICONS: Record<string, AuthFileIconAsset> = {
  copilot: iconCopilot,
  devin: iconDevin,
  meta: iconMeta,
  antigravity: iconAntigravity,
  'google-ultra': iconGemini,
  aistudio: iconGemini,
  claude: iconClaude,
  codex: iconCodex,
  gemini: iconGemini,
  'gemini-cli': iconGemini,
  xai: { light: iconGrok, dark: iconGrokDark },
  'chatgpt-web': { light: iconOpenaiLight, dark: iconOpenaiDark },
  kimi: { light: iconKimiLight, dark: iconKimiDark },
  vertex: iconVertex,
};

export const clampCardPageSize = (value: number) =>
  Math.min(MAX_CARD_PAGE_SIZE, Math.max(MIN_CARD_PAGE_SIZE, Math.round(value)));

export const resolveQuotaErrorMessage = (
  t: TFunction,
  status: number | undefined,
  fallback: string
): string => {
  if (status === 404) return t('common.quota_update_required');
  if (status === 403) return t('common.quota_check_credential');
  return fallback;
};

export const normalizeProviderKey = (value: string) => {
  const key = value.trim().toLowerCase().replace(/_/g, '-');
  return key === 'x-ai' || key === 'grok' ? 'xai' : key;
};

export const getAuthFileStatusMessage = (file: AuthFileItem): string => {
  const raw = file['status_message'] ?? file.statusMessage;
  if (typeof raw === 'string') return raw.trim();
  if (raw == null) return '';
  return String(raw).trim();
};

// A normal management action is recorded as a status message, not an error.
export const getCredentialStatusNote = (file: AuthFileItem) => {
  const message = getAuthFileStatusMessage(file);
  return file.disabled && message.toLowerCase() === 'disabled via management api' ? '' : message;
};

export const hasAuthFileStatusMessage = (file: AuthFileItem): boolean =>
  getAuthFileStatusMessage(file).length > 0;

export const getTypeLabel = (t: TFunction, type: string): string => {
  const key = `auth_files.filter_${type}`;
  const translated = t(key);
  if (translated !== key) return translated;
  return type.charAt(0).toUpperCase() + type.slice(1);
};

export const getTypeColor = (type: string, resolvedTheme: ResolvedTheme): ThemeColors => {
  const set = TYPE_COLORS[type] || TYPE_COLORS.unknown;
  return resolvedTheme === 'dark' && set.dark ? set.dark : set.light;
};

export const getAuthFileIcon = (type: string, resolvedTheme: ResolvedTheme): string | null => {
  const iconEntry = AUTH_FILE_ICONS[normalizeProviderKey(type)];
  if (!iconEntry) return null;
  return typeof iconEntry === 'string'
    ? iconEntry
    : resolvedTheme === 'dark'
      ? iconEntry.dark
      : iconEntry.light;
};

export const parsePriorityValue = (value: unknown): number | undefined => {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : undefined;
  }

  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || !INTEGER_STRING_PATTERN.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
};

export const normalizeExcludedModels = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const normalized: string[] = [];
  value.forEach((entry) => {
    const model = String(entry ?? '')
      .trim()
      .toLowerCase();
    if (!model || seen.has(model)) return;
    seen.add(model);
    normalized.push(model);
  });

  return normalized.sort((a, b) => a.localeCompare(b));
};

export const parseExcludedModelsText = (value: string): string[] =>
  normalizeExcludedModels(value.split(/[\n,]+/));

export const parseDisableCoolingValue = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  if (typeof value !== 'string') return undefined;

  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (TRUTHY_TEXT_VALUES.has(normalized)) return true;
  if (FALSY_TEXT_VALUES.has(normalized)) return false;
  return undefined;
};

export const readCodexAuthFileWebsockets = (value: Record<string, unknown>): boolean =>
  parseDisableCoolingValue(value.websockets) ?? false;

export type CodexAuthModeSummary = {
  mode: 'oauth' | 'agentIdentity';
  label: string;
  canConvertToAgentIdentity: boolean;
  canConvertToOauth: boolean;
};

export const CODEX_FINGERPRINT_MODES: readonly CodexFingerprintMode[] = [
  'off',
  'device',
  'session',
  'full',
];

export const normalizeCodexFingerprintMode = (value: unknown): CodexFingerprintMode => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  return CODEX_FINGERPRINT_MODES.includes(normalized as CodexFingerprintMode)
    ? (normalized as CodexFingerprintMode)
    : 'device';
};

export const resolveCodexAuthModeSummary = (file: AuthFileItem): CodexAuthModeSummary | null => {
  if (
    normalizeProviderKey(String(file.provider ?? file.type ?? '')) !== 'codex' ||
    isRuntimeOnlyAuthFile(file)
  ) {
    return null;
  }

  const authKind = String(file.auth_kind ?? file.authKind ?? '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (file.config_ref || file.entry_kind === "api") return null;
  const rawMode = String(file.authMode ?? file.auth_mode ?? '')
    .trim()
    .toLowerCase();
  const hasModeSummary = Boolean(
    rawMode ||
    file.authModeLabel ||
    file.auth_mode_label ||
    typeof file.canConvertToAgentIdentity === 'boolean' ||
    typeof file.can_convert_to_agent_identity === 'boolean' ||
    typeof file.canConvertToOauth === 'boolean' ||
    typeof file.can_convert_to_oauth === 'boolean'
  );

  if (!hasModeSummary && (authKind === 'apikey' || authKind === 'api_key')) {
    return null;
  }

  const mode = rawMode === 'agentidentity' ? 'agentIdentity' : 'oauth';
  const configuredLabel = String(file.authModeLabel ?? file.auth_mode_label ?? '').trim();
  return {
    mode,
    label: configuredLabel || (mode === 'agentIdentity' ? 'Agent Identity' : 'OAuth'),
    canConvertToAgentIdentity:
      parseDisableCoolingValue(
        file.canConvertToAgentIdentity ?? file.can_convert_to_agent_identity
      ) ?? false,
    canConvertToOauth:
      parseDisableCoolingValue(file.canConvertToOauth ?? file.can_convert_to_oauth) ?? false,
  };
};

export const resolveCodexFingerprintMode = (file: AuthFileItem): CodexFingerprintMode | null => {
  if (!resolveCodexAuthModeSummary(file)) return null;
  return normalizeCodexFingerprintMode(file.codexFingerprintMode ?? file.codex_fingerprint_mode);
};

export const applyCodexAuthFileWebsockets = (
  value: Record<string, unknown>,
  websockets: boolean
): Record<string, unknown> => {
  const next = { ...value };
  delete next.websocket;
  next.websockets = websockets;
  return next;
};

export const isXaiProvider = (value: string): boolean => normalizeProviderKey(value) === 'xai';

export const readXaiAuthFileUsingApi = (value: Record<string, unknown>): boolean => {
  const explicit = parseDisableCoolingValue(value.using_api ?? value.usingApi);
  if (explicit !== undefined) return explicit;
  const authKind = String(value.auth_kind ?? value.authKind ?? '')
    .trim()
    .toLowerCase();
  return authKind !== 'oauth';
};

export const readXaiAuthFileWebsockets = (value: Record<string, unknown>): boolean =>
  parseDisableCoolingValue(value.websockets) ?? false;

export type AuthFileModelCapability = 'text' | 'image' | 'video';

export const getAuthFileModelCapability = (
  model: AuthFileModelItem,
  provider: string
): AuthFileModelCapability | null => {
  if (!isXaiProvider(provider)) return null;
  const modelType = String(model.type ?? '')
    .trim()
    .toLowerCase();
  const modelId = model.id.trim().toLowerCase();
  if (modelType.includes('video') || modelId.includes('video')) return 'video';
  if (modelType.includes('image') || modelId.includes('image')) return 'image';
  return 'text';
};

export function isRuntimeOnlyAuthFile(file: AuthFileItem): boolean {
  const raw = file['runtime_only'] ?? file.runtimeOnly;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') return raw.trim().toLowerCase() === 'true';
  return false;
}

export function isChatGptWebAccountInfoRefreshable(file: AuthFileItem): boolean {
  if (
    normalizeProviderKey(String(file.provider || file.type || '')) !== 'chatgpt-web' ||
    isRuntimeOnlyAuthFile(file) ||
    file.disabled === true
  ) {
    return false;
  }
  if (file.account_info_manual_recheckable === true) {
    return true;
  }
  if (typeof file.account_info_refreshable === 'boolean') {
    return file.account_info_refreshable;
  }
  const lifecycleState = String(file.lifecycle_state ?? '')
    .trim()
    .toLowerCase();
  return lifecycleState === '' || lifecycleState === 'active';
}

export function resolveAuthFileStats(file: AuthFileItem, stats: KeyStats): KeyStatBucket {
  const defaultStats: KeyStatBucket = { success: 0, failure: 0 };
  const rawFileName = file?.name || '';

  // 兼容 auth_index 和 authIndex 两种字段名（API 返回的是 auth_index）
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndexKey = normalizeAuthIndex(rawAuthIndex);

  // 尝试根据 authIndex 匹配
  if (authIndexKey && stats.byAuthIndex?.[authIndexKey]) {
    return stats.byAuthIndex[authIndexKey];
  }

  // 尝试根据 source (文件名) 匹配
  const fileNameId = rawFileName ? normalizeUsageSourceId(rawFileName) : '';
  if (fileNameId && stats.bySource?.[fileNameId]) {
    const fromName = stats.bySource[fileNameId];
    if (fromName.success > 0 || fromName.failure > 0) {
      return fromName;
    }
  }

  // 尝试去掉扩展名后匹配
  if (rawFileName) {
    const nameWithoutExt = rawFileName.replace(/\.[^/.]+$/, '');
    if (nameWithoutExt && nameWithoutExt !== rawFileName) {
      const nameWithoutExtId = normalizeUsageSourceId(nameWithoutExt);
      const fromNameWithoutExt = nameWithoutExtId ? stats.bySource?.[nameWithoutExtId] : undefined;
      if (
        fromNameWithoutExt &&
        (fromNameWithoutExt.success > 0 || fromNameWithoutExt.failure > 0)
      ) {
        return fromNameWithoutExt;
      }
    }
  }

  return defaultStats;
}

export const formatModified = (item: AuthFileItem): string => {
  const raw = item['modtime'] ?? item.modified;
  if (!raw) return '-';
  const asNumber = Number(raw);
  const date =
    Number.isFinite(asNumber) && !Number.isNaN(asNumber)
      ? new Date(asNumber < 1e12 ? asNumber * 1000 : asNumber)
      : (parseTimestamp(raw) ?? new Date(String(raw)));
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
};

// 检查模型是否被 OAuth 排除
export const isModelExcluded = (
  modelId: string,
  providerType: string,
  excluded: Record<string, string[]>
): boolean => {
  const providerKey = normalizeProviderKey(providerType);
  const excludedModels = excluded[providerKey] || excluded[providerType] || [];
  return excludedModels.some((pattern) => {
    if (pattern.includes('*')) {
      // 支持通配符匹配：先转义正则特殊字符，再将 * 视为通配符
      const regexSafePattern = pattern
        .split('*')
        .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
      const regex = new RegExp(`^${regexSafePattern}$`, 'i');
      return regex.test(modelId);
    }
    return pattern.toLowerCase() === modelId.toLowerCase();
  });
};
