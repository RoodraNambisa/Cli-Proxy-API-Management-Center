import { managementSessionSignal } from '@/stores/connectionLifecycle';
import { useAuthStore } from '@/stores/useAuthStore';
import { useOperationSlot } from './useOperationSlot';

export function useManagementRequest() {
  return useOperationSlot(useAuthStore(managementSessionSignal));
}
