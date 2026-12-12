import { useConfigStore } from '@/stores/useConfigStore';
import { tierCapability } from '@/utils/serviceTierPolicy';

export function useTierSupport() {
  return useConfigStore((s) => s.config?.raw?.[tierCapability] === true);
}
