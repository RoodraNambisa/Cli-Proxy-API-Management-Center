import { useConfigStore } from '@/stores/useConfigStore';

export const useNetworkSupport = () =>
  useConfigStore((s) => s.config?.raw?.['network-settings-supported'] === true);

export const useOpenAIVideoSupport = () =>
  useConfigStore((s) => s.config?.raw?.['openai-videos-supported'] === true);
