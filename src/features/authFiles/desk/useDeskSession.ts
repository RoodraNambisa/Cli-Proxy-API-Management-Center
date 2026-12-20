import type { TFunction } from 'i18next';
import type { NotificationType } from '@/types';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import {
  readCredentialUsageCost,
  supportsCredentialUsageCost,
} from '@/features/traffic/visibility';
import { useAuthStore, useFrontendFeatureStore } from '@/stores';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';

export type DeskFeedback = {
  t: TFunction;
  showNotification: (message: string, type: NotificationType) => void;
};

export function useDeskSession() {
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  // A build header may appear late or change without retiring an OAuth state.
  const connectionGenerationKey = useAuthStore((state) =>
    JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0])
  );
  const layer = usePageTransitionLayer();
  const isCurrentLayer = layer ? layer.status === 'current' : true;
  const serverIdMismatch = useInlineServerMismatch(isCurrentLayer);
  return {
    connectionGenerationKey,
    isCurrentLayer,
    serverIdMismatch,
    disableControls: connectionStatus !== 'connected' || serverIdMismatch,
  };
}

export type DeskSession = ReturnType<typeof useDeskSession>;

export function useDeskCapabilities() {
  const identityConversion = useFrontendFeatureStore(
    (state) => state.visibility.codexAgentIdentityConversion
  );
  const raw = useConfigStore((state) => state.config?.raw);
  return {
    identityConversion,
    apiCredentials: raw?.['api-credential-management-supported'] === true,
    fillOrder: raw?.['fill-order-supported'] === true,
    workModes: raw?.['codex-work-modes-supported'] === true,
    sessionBindings: raw?.['session-affinity-rebind-supported'] === true,
    recovery: raw?.['credential-recovery-supported'] === true,
    showCost: supportsCredentialUsageCost(raw) && readCredentialUsageCost(raw?.['management-ui']),
  };
}
