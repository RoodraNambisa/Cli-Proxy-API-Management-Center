import { useConfigStore } from '@/stores/useConfigStore';
import { hasCodexImageCapability } from '@/utils/codexImageGeneration';

export function useCodexImageSupport() {
  return useConfigStore((state) => hasCodexImageCapability(state.config?.raw));
}
