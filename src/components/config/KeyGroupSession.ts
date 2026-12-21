import { createContext } from 'react';
import { apiKeysApi, type createGroupUpdates } from '@/services/api/apiKeys';

// These failures have already been handled by the parent (one sticky
// conflict notice, or a connection change). Child rows skip a second alert.
export class KeyUpdateInterrupted extends Error {}

export const KeyGroupSession = createContext<{
  pending: number;
  setPending?: (count: number) => void;
  revision: number;
  conflict?: boolean;
  updates: ReturnType<typeof createGroupUpdates>;
}>({ pending: 0, revision: 0, updates: apiKeysApi });
