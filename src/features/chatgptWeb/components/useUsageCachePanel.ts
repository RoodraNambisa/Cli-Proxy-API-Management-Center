import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { chatGptWebApi } from '@/services/api';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { useNotificationStore } from '@/stores';
import type { ChatGptWebUsageConfig, ChatGptWebUsageSnapshot } from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';
import type { ImageUsageProfilesDraft } from './ChatGptWebImageUsageProfiles';
import {
  DEFAULT_DRAFT,
  UNKNOWN_SUPPORT,
  detectSupport,
  readConfig,
  toDraft,
  type UsageDraft,
} from './usageCacheDraft';

const POLL_INTERVAL_MS = 5000;

function useUsageCacheDraft(imageProfiles?: ImageUsageProfilesDraft) {
  const snapshotRef = useRef<ChatGptWebUsageSnapshot | null>(null);
  const draftVersionRef = useRef(0);
  const [snapshot, setSnapshot] = useState<ChatGptWebUsageSnapshot | null>(null);
  const [draft, setDraftState] = useState<UsageDraft>(DEFAULT_DRAFT);

  const [support, setSupport] = useState(UNKNOWN_SUPPORT);
  const [connectionConflict, setConnectionConflict] = useState(false);
  const [serverConfigConflict, setServerConfigConflict] = useState(false);

  const setDraft = useCallback((next: UsageDraft | ((current: UsageDraft) => UsageDraft)) => {
    setDraftState((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      draftVersionRef.current += 1;
      return resolved;
    });
  }, []);

  const parsedDraft = useMemo(() => readConfig(draft, support), [draft, support]);
  const snapshotDirty = snapshot
    ? JSON.stringify(draft) !== JSON.stringify(toDraft(snapshot))
    : false;
  const dirty = connectionConflict || serverConfigConflict || snapshotDirty;

  const changeConnection = useCallback(() => {
    snapshotRef.current = null;
    setSnapshot(null);

    if (!dirty) setDraft(DEFAULT_DRAFT);

    setSupport(UNKNOWN_SUPPORT);
    setConnectionConflict(dirty);
    setServerConfigConflict(false);
  }, [dirty, setDraft]);

  const applySnapshot = useCallback(
    (next: ChatGptWebUsageSnapshot, preserveDraft: boolean) => {
      const previousSnapshot = snapshotRef.current;

      if (
        preserveDraft &&
        previousSnapshot &&
        JSON.stringify(toDraft(previousSnapshot)) !== JSON.stringify(toDraft(next))
      ) {
        setServerConfigConflict(true);
      }
      snapshotRef.current = next;
      setSnapshot(next);

      setSupport(detectSupport(next));
      if (!preserveDraft) {
        setDraft(toDraft(next));
        setServerConfigConflict(false);
      }
    },
    [setDraft]
  );

  const applySavedConfig = useCallback(
    (snapshot: ChatGptWebUsageSnapshot, config: ChatGptWebUsageConfig) => {
      const fallbackSnapshot = {
        ...config,
        'image-output-estimator': snapshot['image-output-estimator'],
        'image-usage': { ...snapshot['image-usage'], ...config['image-usage'] },
        stats: snapshot.stats,
        filesystem: snapshot.filesystem,
      };
      snapshotRef.current = fallbackSnapshot;
      setSnapshot(fallbackSnapshot);
      setDraft(toDraft(fallbackSnapshot));
      setServerConfigConflict(false);
    },
    [setDraft]
  );

  const handleReset = useCallback(() => {
    if (!snapshot) return;
    setDraft(toDraft(snapshot));
    if (imageProfiles && snapshot['image-usage']['estimation-profile'])
      imageProfiles.onChange({
        chatgptWebImageUsageProfile: snapshot['image-usage']['estimation-profile'],
        chatgptWebImageUsageModelProfiles: snapshot['image-usage']['model-profiles'] ?? {},
      });
    setConnectionConflict(false);
    setServerConfigConflict(false);
  }, [imageProfiles, setDraft, snapshot]);

  return {
    snapshot,
    draft,
    setDraft,
    draftVersionRef,
    support,
    parsedDraft,
    connectionConflict,
    serverConfigConflict,
    dirty,
    changeConnection,
    applySnapshot,
    applySavedConfig,
    handleReset,
  };
}

type UsageCachePanelOptions = {
  active: boolean;
  disabled: boolean;
  connectionGenerationKey: string;
  expanded: boolean;
  imageProfiles?: ImageUsageProfilesDraft;
};

export function useUsageCachePanel({
  active,
  disabled,
  connectionGenerationKey,
  expanded,
  imageProfiles,
}: UsageCachePanelOptions) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const requestSequenceRef = useRef(0);
  const connectionGenerationKeyRef = useRef(connectionGenerationKey);
  const snapshotGenerationKeyRef = useRef<string | null>(null);
  if (connectionGenerationKeyRef.current !== connectionGenerationKey) {
    connectionGenerationKeyRef.current = connectionGenerationKey;
    requestSequenceRef.current += 1;
  }
  const previousConnectionGenerationKeyRef = useRef(connectionGenerationKey);
  const hasLoadedRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const {
    snapshot,
    draft,
    setDraft,
    draftVersionRef,
    support,
    parsedDraft,
    connectionConflict,
    serverConfigConflict,
    dirty,
    changeConnection,
    applySnapshot,
    applySavedConfig,
    handleReset,
  } = useUsageCacheDraft(imageProfiles);

  const loadSnapshot = useCallback(
    async (options: { notify?: boolean; preserveDraft?: boolean; background?: boolean } = {}) => {
      const requestSequence = ++requestSequenceRef.current;
      const requestGenerationKey = connectionGenerationKeyRef.current;
      const draftVersion = draftVersionRef.current;

      const isCurrent = () =>
        requestSequence === requestSequenceRef.current &&
        requestGenerationKey === connectionGenerationKeyRef.current;
      if (!options.background) setLoading(true);
      try {
        const next = await chatGptWebApi.getUsageCache();

        if (!isCurrent()) return null;
        const preserveDraft = options.preserveDraft || draftVersion !== draftVersionRef.current;

        applySnapshot(next, preserveDraft);
        snapshotGenerationKeyRef.current = requestGenerationKey;

        setLoadError('');
        return next;
      } catch (error) {
        if (!isCurrent()) return null;
        const message = getChatGptWebErrorMessage(error, t);
        setLoadError(message);
        if (options.notify !== false) {
          showNotification(`${t('chatgpt_web.usage_cache.load_failed')}: ${message}`, 'error');
        }
        return null;
      } finally {
        if (isCurrent() && !options.background) setLoading(false);
      }
    },

    [applySnapshot, draftVersionRef, showNotification, t]
  );

  useEffect(() => {
    if (previousConnectionGenerationKeyRef.current !== connectionGenerationKey) {
      previousConnectionGenerationKeyRef.current = connectionGenerationKey;
      hasLoadedRef.current = false;

      changeConnection();
      snapshotGenerationKeyRef.current = null;

      setLoading(false);
      setLoadError('');
    }
    if (disabled || !active || hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    void loadSnapshot({ preserveDraft: dirty });
  }, [active, connectionGenerationKey, dirty, disabled, loadSnapshot, changeConnection]);

  useEffect(() => {
    if (disabled || !active || !expanded || !hasLoadedRef.current) return;
    const timer = window.setInterval(() => {
      void loadSnapshot({ notify: false, preserveDraft: dirty, background: true });
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [active, connectionGenerationKey, dirty, disabled, expanded, loadSnapshot]);

  useEffect(
    () => () => {
      requestSequenceRef.current += 1;
    },
    []
  );

  const reload = useCallback(async () => {
    if (disabled || (!active && !hasLoadedRef.current)) return;
    hasLoadedRef.current = true;
    await loadSnapshot({ notify: false, preserveDraft: dirty });
  }, [active, dirty, disabled, loadSnapshot]);

  const handleSave = useCallback(
    async (...version: [ConfigWriteVersion?]): Promise<boolean> => {
      if (!dirty) return true;
      if (
        connectionConflict ||
        serverConfigConflict ||
        snapshotGenerationKeyRef.current !== connectionGenerationKeyRef.current ||
        !snapshot ||
        !parsedDraft.config ||
        saving
      )
        return false;
      const saveGenerationKey = connectionGenerationKeyRef.current;
      setSaving(true);
      try {
        await chatGptWebApi.patchUsageCache(parsedDraft.config, ...version);
        if (saveGenerationKey !== connectionGenerationKeyRef.current) return false;
        const refreshed = await loadSnapshot({ notify: false });
        if (saveGenerationKey !== connectionGenerationKeyRef.current) return false;
        if (!refreshed) {
          applySavedConfig(snapshot, parsedDraft.config);
          showNotification(t('chatgpt_web.usage_cache.saved_refresh_failed'), 'warning');
        }
        return true;
      } catch (error) {
        showNotification(
          `${t('chatgpt_web.usage_cache.save_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
          'error'
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [
      connectionConflict,
      dirty,
      loadSnapshot,
      parsedDraft.config,
      saving,
      serverConfigConflict,
      applySavedConfig,
      showNotification,
      snapshot,
      t,
    ]
  );

  const errorCount =
    (parsedDraft.errorKey ? 1 : 0) +
    (loadError ? 1 : 0) +
    (connectionConflict ? 1 : 0) +
    (serverConfigConflict ? 1 : 0);

  return {
    snapshot,
    draft,
    setDraft,
    support,
    loading,
    saving,
    loadError,
    errorKey: parsedDraft.errorKey,
    errorCount,
    dirty,
    connectionConflict,
    serverConfigConflict,
    currentSnapshot: snapshotGenerationKeyRef.current === connectionGenerationKey ? snapshot : null,
    valid: parsedDraft.config !== null && !connectionConflict && !serverConfigConflict,
    reload,
    save: handleSave,
    reset: handleReset,
    refresh: () => void loadSnapshot({ preserveDraft: dirty }),
  };
}
