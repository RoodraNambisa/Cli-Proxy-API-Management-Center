import { useId, useMemo } from 'react';
import { tierModelId, validTierModel } from '@/utils/serviceTierPolicy';

export type TierRows = Map<string, { id: string; index: number }>;

// Aliases of the same upstream model share a policy. Only the first row
// edits it; the exception list links to that row in this editor instance.
export function useTierModelRows(enabled: boolean, models: readonly { name?: unknown }[]) {
  const prefix = useId();
  return useMemo(() => {
    if (!enabled) return undefined;
    const rows: TierRows = new Map();
    models.forEach((model, index) => {
      const name = tierModelId(String(model.name ?? ''));
      if (validTierModel(name) && !rows.has(name))
        rows.set(name, { id: prefix + '-model-tier-' + index, index });
    });
    return rows;
  }, [models, prefix, enabled]);
}
