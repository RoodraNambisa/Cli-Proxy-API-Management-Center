import type { ProxyRule, ProxyRuleTarget } from '@/types';

export type ProxyRuleDraft = Omit<ProxyRule, 'targets'> & {
  clientId: string;
  targets: ProxyRuleTarget[];
};

let nextRuleDraftId = 0;
export const createRuleDraftId = (): string => `proxy-rule-${++nextRuleDraftId}`;

export const DIRECT_TARGET_VALUE = 'target:direct';
export const poolTargetValue = (pool: string): string => `target:pool:${pool}`;

export const normalizeRuleTargets = (rule: ProxyRule): ProxyRuleTarget[] => {
  const source =
    Array.isArray(rule.targets) && rule.targets.length > 0
      ? rule.targets
      : rule.pool?.trim()
        ? [{ pool: rule.pool.trim(), priority: 0 }]
        : [];
  return source.map((target) => ({
    ...(target.direct ? { direct: true } : { pool: target.pool?.trim() ?? '' }),
    priority: Number.isSafeInteger(target.priority) ? target.priority : 0,
  }));
};

export const toRuleDraft = (rule: ProxyRule): ProxyRuleDraft => ({
  ...rule,
  clientId: createRuleDraftId(),
  targets: normalizeRuleTargets(rule),
});

export const normalizeRule = (rule: ProxyRuleDraft, schemaVersion: number): ProxyRule => {
  const base = {
    name: rule.name.trim(),
    providers: Array.from(
      new Set((rule.providers ?? []).map((item) => item.trim()).filter(Boolean))
    ),
    priorities: Array.from(new Set(rule.priorities ?? [])).sort((left, right) => right - left),
  };
  if (schemaVersion < 2) {
    return { ...base, pool: rule.targets[0]?.pool?.trim() ?? '' };
  }
  return {
    ...base,
    targets: rule.targets.map((target) => ({
      ...(target.direct ? { direct: true } : { pool: target.pool?.trim() ?? '' }),
      priority: Number.isSafeInteger(target.priority) ? target.priority : 0,
    })),
  };
};

export const ruleTargetsAreValid = (targets: ProxyRuleTarget[]): boolean => {
  const identities = new Set<string>();
  for (const target of targets) {
    const pool = target.pool?.trim() ?? '';
    if ((pool ? 1 : 0) + (target.direct ? 1 : 0) !== 1) return false;
    if (target.priority !== undefined && !Number.isSafeInteger(target.priority)) return false;
    const identity = target.direct ? DIRECT_TARGET_VALUE : `pool:${pool.toLowerCase()}`;
    if (identities.has(identity)) return false;
    identities.add(identity);
  }
  return true;
};
