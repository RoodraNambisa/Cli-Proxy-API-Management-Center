import type { TFunction } from 'i18next';
import type { useNotificationStore } from '@/stores/useNotificationStore';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { OAuthProvider } from '@/services/api/oauth';
export type OAuthSession = {
  connection: ApiClientConnectionSnapshot;
  signal: AbortSignal;
  requireKnown?: boolean;
};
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

export interface ProviderState {
  loginProxy?: string;
  saveProxy?: boolean;
  proxied?: boolean;
  url?: string;
  state?: string;
  status?: 'idle' | 'waiting' | 'success' | 'error' | 'unknown';
  error?: string;
  polling?: boolean;
  callbackUrl?: string;
  callbackSubmitting?: boolean;
  callbackStatus?: 'success' | 'error';
  callbackError?: string;
  flow?: string;
  userCode?: string;
  remainingSeconds?: number;
  cancelling?: boolean;
}

export interface VertexImportResult {
  projectId?: string;
  email?: string;
  location?: string;
  authFile?: string;
}

export interface VertexImportFields {
  fileName: string;
  location: string;
  loading: boolean;
  error?: string;
  result?: VertexImportResult;
}

// The existing device-code pages also open the verification URL automatically.
export const deviceFlow = (id: OAuthProvider) => id === 'xai' || id === 'copilot' || id === 'meta';
