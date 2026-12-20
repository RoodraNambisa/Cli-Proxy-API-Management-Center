import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';
import type { ChatGptWebAccountInfoSnapshot } from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';
import {
  clearChatGptWebAccountInfoUnsupported,
  isChatGptWebAccountInfoUnsupported,
  markChatGptWebAccountInfoUnsupported,
} from '../accountInfoCapability';

import type { AccountInfoConnection } from './useAccountInfoConnection';

export function useAccountInfoMessages() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [liveMessage, announce] = useState('');
  return { t, showNotification, showConfirmation, liveMessage, announce };
}

export type AccountInfoMessages = ReturnType<typeof useAccountInfoMessages>;

export const getErrorStatus = (error: unknown): number | undefined => {
  if (error === null || typeof error !== 'object') return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
};

export function useSnapshotStatus(
  { generation, readConnection }: AccountInfoConnection,
  readSnapshot: () => ChatGptWebAccountInfoSnapshot | null,
  {
    t,
    announce,
    showNotification,
  }: Pick<AccountInfoMessages, 't' | 'announce' | 'showNotification'>
) {
  const initiallyUnsupported = isChatGptWebAccountInfoUnsupported(generation.key);
  const unsupportedRef = useRef(initiallyUnsupported);
  const [unsupported, setUnsupported] = useState(initiallyUnsupported);
  const [loadError, setLoadError] = useState('');

  const synchronizeUnsupported = useCallback((next: boolean) => {
    unsupportedRef.current = next;
    setUnsupported(next);
  }, []);

  const setUnsupportedState = useCallback(
    (next: boolean) => {
      const { key } = readConnection().generation;
      if (next) markChatGptWebAccountInfoUnsupported(key);
      else clearChatGptWebAccountInfoUnsupported(key);
      synchronizeUnsupported(next);
    },
    [readConnection, synchronizeUnsupported]
  );

  const canLoad = useCallback(
    (key: string, retryUnsupported?: boolean) => {
      if (retryUnsupported) {
        clearChatGptWebAccountInfoUnsupported(key);
        if (unsupportedRef.current) setUnsupportedState(false);
        return true;
      }
      const cachedUnsupported = isChatGptWebAccountInfoUnsupported(key);
      if (cachedUnsupported && !unsupportedRef.current) setUnsupportedState(true);
      return !unsupportedRef.current && !cachedUnsupported;
    },
    [setUnsupportedState]
  );

  const resetStatus = useCallback(
    (key: string) => {
      setLoadError('');
      setUnsupportedState(isChatGptWebAccountInfoUnsupported(key));
    },
    [setUnsupportedState]
  );

  const loaded = useCallback(
    (background: boolean) => {
      setLoadError('');
      setUnsupportedState(false);
      if (!background) announce(t('chatgpt_web.account_info.loaded'));
    },
    [announce, setUnsupportedState, t]
  );

  const loadFailed = useCallback(
    (error: unknown, notify: boolean) => {
      if (getErrorStatus(error) === 404) {
        setUnsupportedState(true);
        setLoadError('');
        announce(
          [
            t('chatgpt_web.account_info.unsupported'),
            readSnapshot() ? t('chatgpt_web.account_info.unsupported_stale') : '',
          ]
            .filter(Boolean)
            .join(' ')
        );
        return;
      }
      const message = getChatGptWebErrorMessage(error, t);
      const failure = `${t('chatgpt_web.account_info.load_failed')}: ${message}`;
      setLoadError(message);
      announce(
        [failure, readSnapshot() ? t('chatgpt_web.account_info.stale') : '']
          .filter(Boolean)
          .join(' ')
      );
      if (notify) showNotification(failure, 'error');
    },
    [announce, readSnapshot, setUnsupportedState, showNotification, t]
  );

  const refreshFailed = useCallback(
    (error: unknown) => {
      setLoadError(getChatGptWebErrorMessage(error, t));
      if (getErrorStatus(error) === 404) setUnsupportedState(true);
      const message = t('chatgpt_web.account_info.saved_refresh_failed');
      announce([message, t('chatgpt_web.account_info.stale')].join(' '));
      showNotification(message, 'warning');
    },
    [announce, setUnsupportedState, showNotification, t]
  );

  return {
    unsupported,
    loadError,
    canLoad,
    resetStatus,
    synchronizeUnsupported,
    loaded,
    loadFailed,
    refreshFailed,
  };
}
