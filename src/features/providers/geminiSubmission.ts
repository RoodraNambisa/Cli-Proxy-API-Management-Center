import type { ProviderWrite } from '@/services/api/providerSnapshot';
import { providersApi } from '@/services/api';
import type { GeminiKeyConfig } from '@/types';

export type GeminiProvider = 'gemini' | 'interactions';

export async function persistGeminiSubmission(
  provider: GeminiProvider,
  configs: GeminiKeyConfig[],
  editIndex: number | null,
  payload: GeminiKeyConfig,
  request: ProviderWrite
) {
  const nextList =
    editIndex !== null
      ? configs.map((item, idx) => (idx === editIndex ? payload : item))
      : [...configs, payload];

  if (provider === 'interactions') {
    if (editIndex !== null) await providersApi.updateInteractionsKey(editIndex, payload, request);
    else await providersApi.saveInteractionsKeys(nextList, request);
  } else if (editIndex !== null && configs[editIndex]?.credentialId) {
    await providersApi.updateGeminiKey(editIndex, payload, request);
  } else {
    await providersApi.saveGeminiKeys(nextList, request);
  }
  return nextList;
}
