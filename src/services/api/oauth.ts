/**
 * OAuth and device-code login API.
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';

import { usesBrowserCallback, type OAuthProvider } from '@/types/oauth';

export type { OAuthProvider };

export interface OAuthStartResponse {
  status?: 'ok';
  url: string;
  state?: string;
  flow?: 'device' | string;
  user_code?: string;
  expires_in?: number;
}

export interface OAuthCallbackResponse {
  status: 'ok';
}

export interface OAuthCancelResponse {
  status: 'ok';
  cancelled: boolean;
}

export interface OAuthLoginProxy {
  proxy_url: string;
  save_proxy: boolean;
}

export const oauthApi = {
  saveGoogleUltra: (
    settings: {
      'client-id': string;
      'client-secret'?: string;
      'client-version': string;
    },
    target: { connection: ApiClientConnectionSnapshot; signal: AbortSignal; etag?: string }
  ) =>
    apiClient.patchAtConnection(target.connection, '/google-ultra', settings, {
      signal: target.signal,
      headers: target.etag ? { 'If-Match': target.etag } : undefined,
    }),
  startAuth: async (
    provider: OAuthProvider,
    flow?: 'device' | 'pkce',
    proxy?: OAuthLoginProxy,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ) => {
    const params: Record<string, string | boolean> = {};
    if (provider === 'xai' && flow) params.flow = flow;
    if (usesBrowserCallback(provider)) {
      params.is_webui = true;
    }
    if (proxy?.proxy_url.trim()) {
      const caps = await apiClient.getAtConnection<Record<string, unknown>>(connection, '/config');
      if (caps['oauth-login-proxy-supported'] !== true) throw new Error('login proxy unsupported');
      return apiClient.postAtConnection<OAuthStartResponse>(
        connection,
        `/${provider}-auth-url`,
        { proxy_url: proxy.proxy_url.trim(), save_proxy: proxy.save_proxy },
        { params }
      );
    }
    return apiClient.getAtConnection<OAuthStartResponse>(connection, `/${provider}-auth-url`, {
      params: Object.keys(params).length ? params : undefined,
    });
  },

  getAuthStatus: (
    state: string,
    connection = apiClient.captureConnection(),
    signal?: AbortSignal,
    requireKnown = false
  ) =>
    apiClient.getAtConnection<{ status: 'ok' | 'wait' | 'error'; code?: string; error?: string }>(
      connection,
      `/get-auth-status`,
      {
        params: requireKnown ? { state, require_known: true } : { state },
        signal,
      }
    ),

  cancelAuth: (state: string, connection = apiClient.captureConnection()) =>
    apiClient.deleteAtConnection<OAuthCancelResponse>(connection, '/oauth-session', {
      params: { state },
    }),

  submitCallback: (
    provider: OAuthProvider,
    redirectUrl: string,
    connection = apiClient.captureConnection()
  ) => {
    return apiClient.postAtConnection<OAuthCallbackResponse>(connection, '/oauth-callback', {
      provider,
      redirect_url: redirectUrl,
    });
  },
};
