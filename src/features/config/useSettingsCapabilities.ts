import { projectMediaSupport } from '@/domain/config/projectMedia';
import { useEffect, useMemo } from 'react';
import { supportsLogManagementV2 } from '@/services/api/configLogging';
import { supportsRequestCapture } from '@/domain/config/requestCapture';
import type { Config } from '@/types';
import { useTierSupport } from '@/hooks/useTierSupport';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { useNetworkSupport, useOpenAIVideoSupport } from '@/features/network/useNetworkSupport';
import { useCodexIdentitySupport } from '@/features/codexIdentity/useCodexIdentitySupport';
import { supportsCredentialUsageCost } from '@/domain/traffic/visibility';
import { useAdmissionOptions } from '@/features/traffic/useTraffic';
import { clientToolSupported } from '@/utils/codexClientTools';
import { supportsUsageMemoryRetention } from '@/domain/config/usageMemory';
import { useConfigStore } from '@/stores/useConfigStore';

// Older servers only expose admission through /admission/options. Keep that
// answer for this config snapshot so the app search and editor agree.
const admissionCache = new WeakMap<Config, boolean>();

export function useSettingsCapabilities() {
  const admission = useAdmissionOptions();
  const config = useConfigStore((s) => s.config);
  useEffect(() => {
    if (config && typeof admission?.admission === 'boolean')
      admissionCache.set(config, admission.admission);
  }, [config, admission?.admission]);
  return useCachedSettingsCapabilities(admission?.admission);
}

// The shell only reads the configuration already fetched during sign-in.
export function useCachedSettingsCapabilities(admission?: boolean) {
  const advertised = useConfigStore(
    (s) =>
      s.config && (admissionCache.get(s.config) ?? s.config.raw?.['admission-supported'] === true)
  );
  const admissionSupported = admission ?? advertised ?? false;

  const steeringSupported = useConfigStore(
    (state) => typeof state.config?.codex?.responseSteering === 'boolean'
  );

  const streamTimeoutSupported = useConfigStore(
    (state) => typeof state.config?.codex?.streamBootstrapTimeout === 'string'
  );

  const networkSupported = useNetworkSupport();

  const videosSupported = useOpenAIVideoSupport();

  const codexIdentitySupported = useCodexIdentitySupport();

  const clientRaw = useConfigStore((state) => state.config?.raw);

  const projectMedia = useMemo(() => projectMediaSupport(clientRaw), [clientRaw]);
  const showReplacements = clientRaw?.['payload-replace-supported'] === true;

  const showToolSearch = clientToolSupported(clientRaw, 'toolSearch');

  const showApplyPatch = clientToolSupported(clientRaw, 'applyPatch');

  const showSessionInstructions = clientToolSupported(clientRaw, 'disableSessionInstructions');

  const showSearchCache = clientToolSupported(clientRaw, 'cacheEnabled');

  const tierSupported = useTierSupport();

  const spilloverSupported = useConfigStore(
    (state) => state.config?.raw?.['session-affinity-capacity-spillover-supported'] === true
  );

  const cooldownSupported = clientRaw?.['cooldown-policy-supported'] === true;
  const rebindSupported = clientRaw?.['session-affinity-rebind-supported'] === true;
  const credentialImagesSupported = useCodexImageSupport();
  return {
    admissionSupported,
    steeringSupported,
    streamTimeoutSupported,
    networkSupported,
    videosSupported,
    codexIdentitySupported,
    showReplacements,
    showToolSearch,
    showApplyPatch,
    showSessionInstructions,
    showSearchCache,
    tierSupported,
    spilloverSupported,
    rebindSupported,
    cooldownSupported,
    projectMedia,
    projectLiveWebsocketSupported: clientRaw?.['project-live-websocket-supported'] === true,
    webRTCModesSupported: clientRaw?.['webrtc-modes-supported'] === true,
    mediaSettingsSupported: clientRaw?.['media-settings-supported'] === true,
    codexApiLiveSessionsSupported: clientRaw?.['codex-api-live-sessions-supported'] === true,
    credentialImagesSupported,
    credentialUsageCostSupported: supportsCredentialUsageCost(clientRaw),
    logManagementV2Supported: supportsLogManagementV2(clientRaw),
    requestCaptureSupported: supportsRequestCapture(clientRaw),
    usageMemoryRetentionSupported: supportsUsageMemoryRetention(clientRaw),
  };
}
