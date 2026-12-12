import { useMemo } from 'react';
import { useConfigStore } from '@/stores/useConfigStore';
import { useChannelProviders } from './useChannelProviders';

const googleUltra = { value: 'google-ultra', label: 'Google AI Ultra', oauthModelConfig: true };

export function useOAuthModelProviders(credentialProvider?: string) {
  const { oauth } = useChannelProviders(credentialProvider);
  // Ultra supports model configuration before login. Use the server feature
  // flag independently of login readiness and model catalog availability.
  const ultraSupported = useConfigStore(
    (state) => state.config?.raw?.['google-ultra-supported'] === true
  );
  return useMemo(() => (ultraSupported ? [...oauth, googleUltra] : oauth), [oauth, ultraSupported]);
}
