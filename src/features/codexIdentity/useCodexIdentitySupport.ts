import { useConfigStore } from '@/stores/useConfigStore';

export function useCodexIdentitySupport() {
  return useConfigStore((s) => s.config?.raw?.['codex-identity-policy-supported'] === true);
}
