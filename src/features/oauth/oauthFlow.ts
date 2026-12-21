import type { TFunction } from 'i18next';
import type { useNotificationStore } from '@/stores/useNotificationStore';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { OAuthProvider } from '@/services/api/oauth';
export type OAuthSession = { connection: ApiClientConnectionSnapshot; signal: AbortSignal };
export type Feedback = {
  t: TFunction;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return typeof error === 'string' ? error : '';
}

export function getErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  return typeof error.status === 'number' ? error.status : undefined;
}

export const CALLBACK_SUPPORTED: OAuthProvider[] = [
  'codex',
  'anthropic',
  'antigravity',
  'devin',
  'google-ultra',
];
export const cancellable = (id: OAuthProvider) =>
  id === 'google-ultra' || id === 'xai' || id === 'copilot' || id === 'devin' || id === 'meta';
export const deviceFlow = (id: OAuthProvider) => id === 'xai' || id === 'copilot' || id === 'meta';
