import { ProviderSubmission } from '@/features/providerCredentials/submission';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import type { ListFamily } from './providerSources';
import { useAuthStore } from '@/stores/useAuthStore';

type EditorLocation = { fromAiProviders?: boolean; credentialId?: string };

const connectionKey = (state: ReturnType<typeof useAuthStore.getState>) =>
  state.connectionGeneration || state.apiBase || state.managementAccessPath
    ? JSON.stringify([
        state.connectionGeneration,
        state.apiBase,
        state.managementAccessPath,
        state.connectionStatus,
      ])
    : '';

export function useEditorRoute(kind: ListFamily) {
  const { index: raw } = useParams<{ index?: string }>();
  const { state } = useLocation() as { state: EditorLocation | null };
  const scope = useAuthStore(connectionKey);
  const index =
    raw !== undefined && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
      ? Number(raw)
      : null;
  // IDs are opaque, including leading and trailing spaces.
  const credentialId =
    index !== null && typeof state?.credentialId === 'string' && state.credentialId
      ? state.credentialId
      : undefined;
  const address = raw === undefined ? 'new' : index === null ? 'invalid' : String(index);
  const key =
    scope || credentialId
      ? JSON.stringify([scope, kind, address, credentialId])
      : kind + ':' + address;
  return useMemo(
    () => ({ key, scope, index, credentialId, invalid: raw !== undefined && index === null }),
    [key, scope, index, credentialId, raw]
  );
}

export type EditorRoute = ReturnType<typeof useEditorRoute>;

export function useEditorSession(scope: string) {
  const session = useMemo(
    () => ({
      connection: apiClient.captureConnection(),
      submission: new ProviderSubmission(),
      scope,
    }),
    [scope]
  );
  const { connection, submission } = session;
  const lifetime = useRef<AbortController | null>(null);
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      lifetime.current = null;
    };
  }, [scope, active]);

  const begin = useCallback((): EditorRequest | undefined => {
    const signal = lifetime.current?.signal;
    if (!signal || !active) return;
    const current = () => !signal.aborted && connectionKey(useAuthStore.getState()) === scope;
    if (current()) return { signal, connection, current, submission };
  }, [active, connection, scope, submission]);
  return { active, begin, connection };
}

export type EditorRequest = {
  submission: ProviderSubmission;
  connection: ApiClientConnectionSnapshot;
  signal: AbortSignal;
  current: () => boolean;
};

export const targetChanged = (route: EditorRoute, state: unknown) =>
  (state as EditorLocation | null)?.credentialId !== route.credentialId;

export function useEditorEscape(onBack: () => void, disabled = false) {
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useEffect(() => {
    if (!active || disabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat)
        return;
      if (document.querySelector('[role="dialog"]')) return;
      onBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, disabled, onBack]);
}
