export const tierCapability = 'service-tier-policy-supported';
export const tierPolicies = [
  'inherit',
  'allow-client',
  'force-standard',
  'force-fast',
  'default-fast',
] as const;
export type TierPolicy = (typeof tierPolicies)[number];
export type TierFields = {
  'service-tier-policy'?: TierPolicy | null;
  'service-tier-models'?: Record<string, TierPolicy> | null;
};
// Parent policies and model exceptions are unordered. A reset leaves nulls
// in the editor for PATCH, but compares like the original inherited settings.
export function tierDraftKey(fields?: TierFields) {
  const policy = fields?.['service-tier-policy'];
  const overrides = Object.entries(fields?.['service-tier-models'] ?? {})
    .filter(([, value]) => value !== 'inherit')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({
    ...(policy && policy !== 'inherit' && { 'service-tier-policy': policy }),
    ...(overrides.length > 0 && { 'service-tier-models': Object.fromEntries(overrides) }),
  });
}

export function readTierPolicy(v: unknown): TierPolicy | undefined {
  if (v == null || v === '' || v === 'inherit') return undefined;
  if (!tierPolicies.includes(v as TierPolicy)) throw new Error('Invalid service-tier-policy');
  return v as TierPolicy;
}
export function readTierFields(value?: Record<string, unknown> | null): TierFields {
  const policy = readTierPolicy(value?.['service-tier-policy']);
  const models = value?.['service-tier-models'];
  return {
    ...(policy ? { 'service-tier-policy': policy } : {}),
    ...(models && typeof models === 'object'
      ? { 'service-tier-models': models as Record<string, TierPolicy> }
      : {}),
  };
}
// Match the executor: resolve the final reasoning suffix before policy lookup.
export function tierModelId(value: string) {
  const model = value.trim(),
    open = model.lastIndexOf('(');
  return open >= 0 && model.endsWith(')') ? model.slice(0, open) : model;
}
export function validTierModel(model: string) {
  return (
    !!model &&
    !model.includes('\0') &&
    !/[\s?*[\]\\]/.test(model) &&
    new TextEncoder().encode(model).length <= 256
  );
}
export function setModelTier(fields: TierFields, model: string, tier: TierPolicy): TierFields {
  const models = { ...fields['service-tier-models'], [model]: tier };
  if (tier === 'inherit') delete models[model];
  return { ...fields, 'service-tier-models': Object.keys(models).length ? models : null };
}
export function hasTierSettings(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  const v = obj as Record<string, unknown>;
  if ('service-tier-policy' in v || 'service-tier-models' in v) return true;
  return ['priority-overrides', 'api-key-entries'].some(
    (k) => Array.isArray(v[k]) && v[k].some(hasTierSettings)
  );
}
type Layer = {
  priority?: number;
  'service-tier-policy'?: TierPolicy;
  'priority-overrides'?: Layer[];
};
export function inheritedTier(
  routing: Layer | undefined,
  priority: number,
  own?: TierFields,
  parent?: TierFields,
  model?: string
) {
  const priorityPolicy = routing?.['priority-overrides']?.find(
    (rule) => rule.priority === priority
  );
  const levels = [
    [model && own?.['service-tier-policy'], 'credential'],
    [model && parent?.['service-tier-models']?.[model], 'channel-model'],
    [parent?.['service-tier-policy'], 'channel'],
    [priorityPolicy?.['service-tier-policy'], 'priority'],
    [routing?.['service-tier-policy'], 'global'],
  ] as const;
  for (const [value, source] of levels)
    if (value && value !== 'inherit' && tierPolicies.includes(value)) return { value, source };
}
