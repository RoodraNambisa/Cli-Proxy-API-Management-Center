import { UnconfirmedProviderWrite } from '@/features/providerCredentials/submission';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { ProviderKeyConfig } from '@/types';
import { saveLegacyDraft } from './legacyWrite';
import { persistGeminiSubmission } from '@/features/providers/geminiSubmission';
import { nativeKeyChanges } from './editorChanges';
import {
  DraftConflict,
  isDraftConflict,
  readDraft,
  saveManagedDraft,
  type DraftSource,
} from './editorDraft';
import { sources } from './providerSources';
import { useEditorSession, type EditorRoute, type EditorRequest } from './useEditorSession';

type Kind = 'claude' | 'vertex' | 'gemini' | 'interactions';
type Source = DraftSource<ProviderKeyConfig>;

async function saveKey(
  kind: Kind,
  source: Source,
  index: number | null,
  payload: ProviderKeyConfig,
  request: EditorRequest
) {
  if (!request.current() || useAuthStore.getState().connectionStatus !== 'connected') return;
  if (source.managed) {
    await saveManagedDraft(
      kind,
      source.original,
      nativeKeyChanges(source.original, payload),
      request
    );
    return;
  }
  const settings = sources[kind];
  if (source.original?.credentialId) {
    // A versioned PATCH on older servers does not require replacing sibling rows.
    if (
      index === null ||
      !source.original.revision ||
      payload.credentialId !== source.original.credentialId ||
      payload.revision !== source.original.revision
    )
      throw new DraftConflict();
    await request.submission.send(async () => {
      if (kind === 'claude') await providersApi.updateClaudeConfig(index, payload, request);
      else if (kind === 'vertex') await providersApi.updateVertexConfig(index, payload, request);
      else await persistGeminiSubmission(kind, source.list, index, payload, request);
    });
    if (request.current()) useConfigStore.getState().clearCache(settings.section);
    return;
  }
  await saveLegacyDraft(kind, source, index, payload, request);
}

// Mount this hook inside a route-keyed editor. The Claude model picker shares the original
// source via its draft store, so navigation cannot substitute a newer revision mid-edit.
export function useKeyEditor(kind: Kind, route: EditorRoute, shared?: Source) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const { begin, active } = useEditorSession(route.scope);
  const [loaded, setLoaded] = useState<Source>();
  const source = shared ?? loaded;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const failedLoad = useEffectEvent((err: unknown) => {
    const message = t(
      isDraftConflict(err) ? 'provider_draft.conflict' : 'provider_draft.load_failed'
    );
    setError(message);
    showNotification(message, 'error');
  });
  useEffect(() => {
    if (!active || !connected || source || route.invalid) return;
    const request = begin();
    if (!request) return;
    let cancelled = false;
    void readDraft<ProviderKeyConfig>(kind, route, request).then(
      (next) => {
        if (cancelled || !request.current()) return;
        setError('');
        setLoaded(next);
      },
      (err) => {
        if (!cancelled && request.current()) failedLoad(err);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [active, begin, connected, kind, route, source]);
  const save = useCallback(
    async (payload: ProviderKeyConfig) => {
      if (!source || pending.current || !connected) return false;
      const request = begin();
      if (!request) return false;
      pending.current = true;
      setSaving(true);
      setError('');
      try {
        await saveKey(kind, source, route.index, payload, request);
        return request.current();
      } catch (err) {
        if (request.current()) {
          const message =
            err instanceof UnconfirmedProviderWrite
              ? t('provider_draft.uncertain')
              : isDraftConflict(err)
                ? t('provider_draft.conflict')
                : (err instanceof Error && err.message) || t('notification.update_failed');
          setError(message);
          showNotification(message, 'error');
        }
        return false;
      } finally {
        pending.current = false;
        setSaving(false);
      }
    },
    [begin, connected, kind, route.index, showNotification, source, t]
  );
  return {
    source,
    initialData: source?.original,
    loading: !route.invalid && !source && !error,
    disableControls: !active || !source || !connected,
    invalidIndex: !source && !!error,
    error,
    save,
    saving,
  };
}
