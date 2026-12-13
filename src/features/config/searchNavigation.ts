import { createContext } from 'react';
import type { TFunction } from 'i18next';
import { tierPolicies, type TierPolicy } from '@/utils/serviceTierPolicy';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import {
  prioritySection,
  tierSection,
  type JumpTarget,
  type RoutingDraft,
  type SearchPage,
  type SettingsHit,
  type SettingsCapabilities,
} from './findSettings';

export type LookupRoute = { path: string; label: string; aliases?: string[] };
export const SearchHost = createContext<{ host: HTMLElement | null; routes: LookupRoute[] } | null>(
  null
);

export function queryForSetting(dest: JumpTarget, current?: URLSearchParams) {
  const search = new URLSearchParams(current);
  search.set('section', dest.targetId ?? dest.pageId);
  for (const key of ['priority', 'credential', 'field', 'subscription']) search.delete(key);
  if (dest.priority !== undefined) search.set('priority', dest.priority);
  if (dest.subscription !== undefined) search.set('subscription', String(dest.subscription));
  if (dest.field && dest.field !== 'priority') search.set('field', dest.field);
  return search;
}

// Project only the saved priority and tier fields. Do not index credential data.
export function searchRouting(raw: unknown): RoutingDraft {
  const routing = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const policy = (v: unknown) =>
    tierPolicies.includes(v as TierPolicy) ? (v as TierPolicy) : undefined;
  const rules = routing['priority-overrides'];
  return {
    routingServiceTierPolicy: policy(routing['service-tier-policy']) ?? 'inherit',
    routingPriorityOverrides: Array.isArray(rules)
      ? rules.map((rule, index) => ({
          priority: Number.isSafeInteger(rule?.priority) ? String(rule.priority) : '',
          clientId: String(index),
          serviceTierPolicy: policy(rule?.['service-tier-policy']),
        }))
      : [],
  };
}

export function commonSettings(
  pages: SearchPage[],
  caps: SettingsCapabilities,
  t: TFunction
): SettingsHit[] {
  const shortcuts = [
    'config-proxy-url',
    'config-routing-concurrency',
    tierSection,
    prioritySection,
    'config-api-keys',
  ];
  return shortcuts.flatMap((key) => {
    const item = CONFIG_SEARCH_DEFINITIONS.find((d) => d.id === key);
    if (!item || (item.capability && !caps[item.capability])) return [];
    const page = pages.find((p) => p.id === item.pageId);
    if (!page) return [];
    return [
      {
        key,
        pageId: item.pageId,
        targetId: key,
        label: t(item.labelKey),
        path: page.title,
        yamlKey: '',
        rank: 0,
      },
    ];
  });
}
