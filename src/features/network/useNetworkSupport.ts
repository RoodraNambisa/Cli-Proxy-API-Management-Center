import { useConfigStore } from '@/stores/useConfigStore';

export const useNetworkSupport = () =>
  useConfigStore((s) => s.config?.raw?.['network-settings-supported'] === true);
