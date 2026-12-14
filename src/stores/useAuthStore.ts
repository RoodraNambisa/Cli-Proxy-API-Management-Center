/**
 * 认证状态管理
 * 从原项目 src/modules/login.js 和 src/core/connection.js 迁移
 */

import { useLayoutEffect } from 'react';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { AuthState, LoginCredentials, ConnectionStatus } from '@/types';
import { STORAGE_KEY_AUTH } from '@/utils/constants';
import { obfuscatedStorage } from '@/services/storage/secureStorage';
import { apiClient } from '@/services/api/client';
import { managementRestriction } from '@/services/api/managementAccess';
import {
  instanceMismatchError,
  normalizeServerId,
  staleConnectionError,
} from '@/services/api/serverIdentity';
import { useNotificationStore } from './useNotificationStore';
import { useConfigStore } from './useConfigStore';
import { useUsageStatsStore } from './useUsageStatsStore';
import { useModelsStore } from './useModelsStore';
import {
  detectApiBaseFromLocation,
  detectManagementAccessPathFromLocation,
  parseConnectionTarget,
} from '@/utils/connection';
import { retryStartupLogin } from '@/utils/loginRetry';

interface AuthStoreState extends AuthState {
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  restoreRestriction?: string;
  connectionGeneration: number;
  serverId: string | null;
  serverIdPersistent: boolean | null;
  serverIdMismatch: boolean;

  // 操作
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<boolean>;
  restoreSession: () => Promise<boolean>;
  updateServerVersion: (
    version: string | null,
    buildDate?: string | null,
    commit?: string | null
  ) => void;
  updateConnectionStatus: (status: ConnectionStatus, error?: string | null) => void;
}

let restoreSessionPromise: Promise<boolean> | null = null;
let restoreController: AbortController | null = null;
let loginRevision = 0;
let mismatchNotice: string | undefined;

function cancelRestore() {
  restoreController?.abort();
  restoreController = null;
  restoreSessionPromise = null;
}

function clearConnectionCaches() {
  // Invalidate any in-flight /config as well as cached values. Otherwise a
  // concurrent login could join a request authorized by the previous key.
  useConfigStore.getState().clearCache();
  useUsageStatsStore.getState().clearUsageStats();
  useModelsStore.getState().clearCache();
}

function dismissMismatch() {
  if (mismatchNotice) useNotificationStore.getState().removeNotification(mismatchNotice);
  mismatchNotice = undefined;
}

// Editors can show the warning in the page without covering the sign-out
// button. Keep the global fallback for pages without an inline warning.
let inlineWarnings = 0;

function showMismatchFallback() {
  if (inlineWarnings || mismatchNotice || !useAuthStore.getState().serverIdMismatch) return;
  const message = instanceMismatchError().message;
  useNotificationStore.getState().showNotification(message, 'warning', 0);
  const notices = useNotificationStore.getState().notifications;
  const latest = notices[notices.length - 1];
  if (latest?.message === message) mismatchNotice = latest.id;
}

export function useInlineServerMismatch(active = true) {
  const mismatch = useAuthStore((state) => state.serverIdMismatch);
  useLayoutEffect(() => {
    if (!active) return;
    inlineWarnings++;
    dismissMismatch();
    return () => {
      inlineWarnings--;
      showMismatchFallback();
    };
  }, [active]);
  return mismatch;
}

async function connect(
  credentials: LoginCredentials,
  expectedServerId: string | null
): Promise<void> {
  const revision = ++loginRevision;
  const prior = useAuthStore.getState();
  const currentAccessPath = Object.prototype.hasOwnProperty.call(
    credentials,
    'managementAccessPath'
  )
    ? (credentials.managementAccessPath ?? '')
    : prior.managementAccessPath || detectManagementAccessPathFromLocation();
  const { apiBase, managementAccessPath } = parseConnectionTarget(
    credentials.apiBase,
    currentAccessPath
  );
  const managementKey = credentials.managementKey.trim();
  const rememberPassword = credentials.rememberPassword ?? prior.rememberPassword;
  apiClient.setConfig({ apiBase, managementAccessPath, managementKey }, { expectedServerId });
  const generation = apiClient.captureConnection().generation;
  const current = () =>
    revision === loginRevision && generation === apiClient.captureConnection().generation;
  dismissMismatch();
  clearConnectionCaches();
  useAuthStore.setState({
    connectionStatus: 'connecting',
    restoreRestriction: undefined,
    connectionError: null,
    serverVersion: null,
    serverCommit: null,
    serverBuildDate: null,
    serverIdPersistent: null,
  });
  try {
    await useConfigStore.getState().fetchConfig(undefined, true);
    if (!current()) throw staleConnectionError();
    const identity = apiClient.serverIdentity();
    // A compatibility read nested inside fetchConfig may have caught a
    // mismatch. It must still prevent this login from committing.
    if (identity.mismatch) throw instanceMismatchError();
    useAuthStore.setState((state) => ({
      isAuthenticated: true,
      apiBase,
      managementAccessPath,
      managementKey,
      rememberPassword,
      connectionStatus: 'connected',
      connectionError: null,
      connectionGeneration: state.connectionGeneration + 1,
      serverId: identity.serverId,
      serverIdPersistent: identity.persistent,
      serverIdMismatch: false,
    }));
    if (rememberPassword) localStorage.setItem('isLoggedIn', 'true');
    else localStorage.removeItem('isLoggedIn');
  } catch (error) {
    if (current()) {
      const mismatch = apiClient.serverIdentity().mismatch;
      if (!mismatch) apiClient.disconnect();
      useAuthStore.setState({
        isAuthenticated: false,
        connectionStatus: 'error',
        connectionError: error instanceof Error ? error.message : 'Connection failed',
      });
    }
    throw error;
  }
}

export const useAuthStore = create<AuthStoreState>()(
  persist(
    (set, get) => ({
      // 初始状态
      isAuthenticated: false,
      apiBase: '',
      managementAccessPath: '',
      managementKey: '',
      rememberPassword: false,
      serverVersion: null,
      serverCommit: null,
      serverBuildDate: null,
      connectionStatus: 'disconnected',
      connectionError: null,
      connectionGeneration: 0,
      serverId: null,
      serverIdPersistent: null,
      serverIdMismatch: false,

      // 恢复会话并自动登录
      restoreSession: () => {
        if (get().serverIdMismatch) return Promise.resolve(false);
        if (get().isAuthenticated) return Promise.resolve(true);
        if (restoreSessionPromise) return restoreSessionPromise;

        const controller = new AbortController();
        restoreController = controller;
        restoreSessionPromise = (async () => {
          obfuscatedStorage.migratePlaintextKeys([
            'apiBase',
            'apiUrl',
            'managementAccessPath',
            'managementKey',
          ]);

          const wasLoggedIn = localStorage.getItem('isLoggedIn') === 'true';
          const legacyBase =
            obfuscatedStorage.getItem<string>('apiBase') ||
            obfuscatedStorage.getItem<string>('apiUrl', { encrypt: true });
          const legacyAccessPath = obfuscatedStorage.getItem<string>('managementAccessPath');
          const legacyKey = obfuscatedStorage.getItem<string>('managementKey');

          const { apiBase, managementAccessPath, managementKey, rememberPassword, serverId } =
            get();
          const resolvedTarget = parseConnectionTarget(
            apiBase || legacyBase || detectApiBaseFromLocation(),
            apiBase
              ? managementAccessPath
              : legacyAccessPath || detectManagementAccessPathFromLocation()
          );
          const legacyTarget =
            legacyBase && parseConnectionTarget(legacyBase, legacyAccessPath || '');
          const sameTarget =
            legacyTarget &&
            legacyTarget.apiBase === resolvedTarget.apiBase &&
            legacyTarget.managementAccessPath === resolvedTarget.managementAccessPath;
          // Never fill a missing half of a persisted credential pair with
          // the detected location or a different storage generation.
          const resolvedKey =
            (apiBase && managementKey) ||
            (legacyBase && (!apiBase || sameTarget) && legacyKey) ||
            '';
          const resolvedRememberPassword = rememberPassword || Boolean(resolvedKey);

          set({
            apiBase: resolvedTarget.apiBase,
            managementAccessPath: resolvedTarget.managementAccessPath,
            managementKey: resolvedKey,
            rememberPassword: resolvedRememberPassword,
          });
          if (wasLoggedIn && resolvedTarget.apiBase && resolvedKey) {
            try {
              await retryStartupLogin(
                () =>
                  connect(
                    {
                      ...resolvedTarget,
                      managementKey: resolvedKey,
                      rememberPassword: resolvedRememberPassword,
                    },
                    managementKey && apiBase ? normalizeServerId(serverId) : null
                  ),
                { signal: controller.signal }
              );
              return !controller.signal.aborted;
            } catch (error) {
              const restriction = managementRestriction(error);
              if (restriction && !controller.signal.aborted) set({ restoreRestriction: restriction });
              return false;
            }
          }

          return false;
        })();

        return restoreSessionPromise;
      },

      // Only an explicit sign-in can accept a new instance at the same address.
      login: (credentials) => {
        cancelRestore();
        return connect(credentials, null);
      },

      logout: () => {
        ++loginRevision;
        cancelRestore();
        dismissMismatch();
        apiClient.disconnect();
        obfuscatedStorage.removeItem('managementKey');
        clearConnectionCaches();
        set((state) => ({
          isAuthenticated: false,
          apiBase: '',
          managementAccessPath: '',
          managementKey: '',
          rememberPassword: false,
          serverVersion: null,
          serverCommit: null,
          serverBuildDate: null,
          serverId: null,
          serverIdPersistent: null,
          serverIdMismatch: false,
          connectionStatus: 'disconnected',
          connectionError: null,
          restoreRestriction: undefined,
          connectionGeneration: state.connectionGeneration + 1,
        }));
        localStorage.removeItem('isLoggedIn');
      },

      checkAuth: async () => {
        const {
          managementKey,
          apiBase,
          managementAccessPath,
          serverId,
          serverIdMismatch,
          connectionStatus,
        } = get();
        if (!managementKey || !apiBase || serverIdMismatch || connectionStatus === 'connecting')
          return false;
        if (get().isAuthenticated) {
          try {
            await apiClient.get('/config');
            return true;
          } catch {
            return false;
          }
        }
        cancelRestore();
        try {
          await connect(
            { apiBase, managementAccessPath, managementKey },
            normalizeServerId(serverId)
          );
          return true;
        } catch {
          return false;
        }
      },

      // 更新服务器版本
      updateServerVersion: (version, buildDate, commit) => {
        const state = get();
        if (
          state.serverVersion === (version || null) &&
          state.serverCommit === (commit || null) &&
          state.serverBuildDate === (buildDate || null)
        )
          return;
        set({
          serverVersion: version || null,
          serverCommit: commit || null,
          serverBuildDate: buildDate || null,
        });
      },

      // 更新连接状态
      updateConnectionStatus: (status, error = null) => {
        set({
          connectionStatus: status,
          connectionError: error,
        });
      },
    }),
    {
      name: STORAGE_KEY_AUTH,
      storage: createJSONStorage(() => ({
        getItem: (name) => {
          const data = obfuscatedStorage.getItem<AuthStoreState>(name);
          return data ? JSON.stringify(data) : null;
        },
        setItem: (name, value) => {
          obfuscatedStorage.setItem(name, JSON.parse(value));
        },
        removeItem: (name) => {
          obfuscatedStorage.removeItem(name);
        },
      })),
      partialize: (state) => ({
        apiBase: state.apiBase,
        managementAccessPath: state.managementAccessPath,
        ...(state.rememberPassword
          ? {
              managementKey: state.managementKey,
              serverId: state.serverId,
              serverIdMismatch: state.serverIdMismatch,
            }
          : {}),
        rememberPassword: state.rememberPassword,
        serverVersion: state.serverVersion,
        serverCommit: state.serverCommit,
        serverBuildDate: state.serverBuildDate,
      }),
    }
  )
);

// 监听全局未授权事件
if (typeof window !== 'undefined') {
  window.addEventListener('server-identity-update', () => {
    const state = useAuthStore.getState();
    if (!state.isAuthenticated || state.connectionStatus !== 'connected') return;
    const { serverId, persistent } = apiClient.serverIdentity();
    useAuthStore.setState({ serverId, serverIdPersistent: persistent });
  });

  window.addEventListener('server-identity-mismatch', () => {
    // Changing the route, connection generation or connectivity status would
    // remount editors. Keep the original session visible and freeze transport.
    cancelRestore();
    const message = instanceMismatchError().message;
    useAuthStore.setState({ serverIdMismatch: true, connectionError: message });
    localStorage.removeItem('isLoggedIn');
    showMismatchFallback();
  });

  window.addEventListener('unauthorized', () => {
    useAuthStore.getState().logout();
  });

  window.addEventListener('server-version-update', ((e: CustomEvent) => {
    const detail = e.detail || {};
    useAuthStore
      .getState()
      .updateServerVersion(detail.version || null, detail.buildDate || null, detail.commit || null);
  }) as EventListener);
}
