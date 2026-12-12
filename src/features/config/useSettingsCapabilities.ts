import { useTierSupport } from '@/hooks/useTierSupport';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { useNetworkSupport, useOpenAIVideoSupport } from '@/features/network/useNetworkSupport';
import { useCodexIdentitySupport } from '@/features/codexIdentity/useCodexIdentitySupport';
import { useAdmissionOptions } from '@/features/traffic/useTraffic';
import { clientToolSupported } from '@/utils/codexClientTools';
import { useConfigStore } from '@/stores/useConfigStore';

export function useSettingsCapabilities() {
  const admissionOptions = useAdmissionOptions();

  const admissionSupported = admissionOptions?.admission === true;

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

  const showReplacements = clientRaw?.['payload-replace-supported'] === true;

  const showToolSearch = clientToolSupported(clientRaw, 'toolSearch');

  const showApplyPatch = clientToolSupported(clientRaw, 'applyPatch');

  const showSessionInstructions = clientToolSupported(clientRaw, 'disableSessionInstructions');

  const showSearchCache = clientToolSupported(clientRaw, 'cacheEnabled');

  const tierSupported = useTierSupport();

  const spilloverSupported = useConfigStore(
    (state) => state.config?.raw?.['session-affinity-capacity-spillover-supported'] === true
  );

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
    credentialImagesSupported,
  };
}
