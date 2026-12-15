import type { UsageBilling, UsageBillingOverrides, UsageBillingSwitches } from '@/types/usage';

export const billingFields = ['long-context', 'accelerated'] as const;
export type BillingField = keyof UsageBillingSwitches;
export type OverrideScope = 'priorities' | 'credentials';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function normalizeBilling(value: unknown): UsageBilling | null {
  if (
    !isObject(value) ||
    typeof value['long-context'] !== 'boolean' ||
    typeof value.accelerated !== 'boolean'
  ) return null;
  const billing: UsageBilling = {
    'long-context': value['long-context'],
    accelerated: value.accelerated,
  };
  for (const scope of ['priorities', 'credentials'] as const) {
    const entries = value[scope];
    if (entries === undefined) continue;
    if (!isObject(entries)) return null;
    const overrides: UsageBillingOverrides = Object.create(null);
    for (const [key, raw] of Object.entries(entries)) {
      if (!key.trim() || !isObject(raw)) return null;
      const rule: Partial<UsageBillingSwitches> = {};
      for (const field of billingFields) {
        const setting = raw[field];
        if (setting === undefined) continue;
        if (typeof setting !== 'boolean') return null;
        rule[field] = setting;
      }
      if (Object.keys(rule).length) overrides[key] = rule;
    }
    if (Object.keys(overrides).length) billing[scope] = overrides;
  }
  return billing;
}

// Empty rows let the user pick an override. They are not saved and must
// not make the form dirty, even if added in a different order.
export function sameBilling(a: UsageBilling, b: UsageBilling): boolean {
  if (billingFields.some((field) => a[field] !== b[field])) return false;
  for (const scope of ['priorities', 'credentials'] as const) {
    const left = a[scope];
    const right = b[scope];
    if (left === right) continue;
    const ids = new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
    for (const id of ids) {
      if (billingFields.some((field) => left?.[id]?.[field] !== right?.[id]?.[field])) return false;
    }
  }
  return true;
}

/** Resolve each switch independently against the credential's current priority. */
export function billingSetting(
  billing: UsageBilling,
  field: BillingField,
  priority?: number,
  authIndex?: string | null
) {
  const credential = authIndex ? billing.credentials?.[authIndex]?.[field] : undefined;
  if (credential !== undefined) return { enabled: credential, source: 'credential' } as const;
  const group = priority === undefined ? undefined : billing.priorities?.[priority]?.[field];
  if (group !== undefined) return { enabled: group, source: 'priority' } as const;
  return { enabled: billing[field], source: 'global' } as const;
}
