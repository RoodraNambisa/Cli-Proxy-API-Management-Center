import { managementSessionSignal } from '@/stores/connectionLifecycle';
import { useAuthStore } from '@/stores/useAuthStore';
import { useOperationSlot } from './useOperationSlot';

export function useManagementRequest(resource?: string) {
  return useOperationSlot(useAuthStore(managementSessionSignal), resource);
}
