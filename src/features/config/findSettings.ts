import { isFileModel, projectSettingId } from '@/domain/config/projectMedia';
import { projectMediaFields } from '@/types/projectMedia';
import type { TFunction } from 'i18next';
import {
  CONFIG_SEARCH_DEFINITIONS,
  type ConfigPageDefinition,
  type ConfigPageId,
  type ConfigSearchDefinition,
} from '@/components/config/configCatalog';
import { matchConfigSearch, normalizeConfigSearchQuery } from '@/components/config/configSearch';
import type { VisualConfigValues } from '@/types/visualConfig';
import { tierPolicies } from '@/utils/serviceTierPolicy';
import type { useSettingsCapabilities } from './useSettingsCapabilities';

export type SettingsCapabilities = ReturnType<typeof useSettingsCapabilities>;
export type SearchPage = Pick<ConfigPageDefinition, 'id' | 'group'> & {
  title: string;
  description: string;
};
export const prioritySection = 'config-routing-priority-overrides';
export const tierSection = 'config-service-tier-policy';
const priorityFields = [
  'priority',
  'strategy',
  'max-retry-credentials',
  'tier',
  'spillover',
  'concurrency',
  'limit',
  'window',
  'fill-first-range',
  'fill-first-per-auth-rpm',
  'queue',
  'queue-max-waiting',
  'queue-wait-timeout-seconds',
  'codex',
  'subscriptions',
  'credentials',
  'providers',
  'plan-types',
] as const;
export type PriorityField = (typeof priorityFields)[number];
export function priorityFieldFromParam(value: string | null): PriorityField {
  return priorityFields.find((field) => field === value) ?? 'priority';
}
export type JumpTarget = {
  pageId: ConfigPageId;
  targetId?: string;
  priority?: string;
  field?: PriorityField;
  subscription?: number;
};
export type SettingsHit = JumpTarget & {
  key: string;
  label: string;
  path: string;
  yamlKey: string;
  rank: number;
  context?: string;
};
export type RoutingDraft = {
  routingPriorityOverrides: Pick<
    VisualConfigValues['routingPriorityOverrides'][number],
    'clientId' | 'priority' | 'serviceTierPolicy'
  >[];
  routingServiceTierPolicy: VisualConfigValues['routingServiceTierPolicy'];
};

const compact = (text: string) => text.toLowerCase().replace(/[\s_]+/g, '');
const limits = /并发|併發|並發|並行|concurren|одновременн|параллельн/;
const queue = /排队|排隊|队列|佇列|queue|очередь/;
const rpm = /^rpm$|限速|請求上限|请求上限|请求限额|每分钟|rate limit/;
const priorityPattern =
  /^(?:优先级|優先級|優先順序|priority|приоритет)\s*[#:=：]?\s*(-?\d+)(?:\s+(.+))?$/i;
function fieldOf(query: string): PriorityField {
  const key = query.slice(query.lastIndexOf('.') + 1);
  if (key === 'max-waiting' || key === 'wait-timeout-seconds') return `queue-${key}`;
  if (key === 'per-auth-request-window-minutes') return 'window';
  if (key === 'session-affinity-capacity-spillover' || /spillover|临时借|暫時借/.test(query))
    return 'spillover';
  if (key === 'subscription-overrides' || /套餐|方案限制|plan limits|тариф/.test(query))
    return 'subscriptions';
  if (/每轮凭证|每輪憑證|credentials per round|лимит за раунд/.test(query))
    return 'max-retry-credentials';
  const field = priorityFields.find((field) => field === key);
  if (field) return field;
  if (query.includes('tier') || query.includes('fast') || /档位|檔位|урове(нь|н)|уровн/.test(query))
    return 'tier';
  if (limits.test(query)) return 'concurrency';
  if (queue.test(query)) return 'queue';
  if (rpm.test(query) || query.includes('request-limit')) return 'limit';
  return 'priority';
}

export function priorityFieldSupported(field: PriorityField, caps: SettingsCapabilities) {
  if (field === 'spillover') return caps.spilloverSupported;
  if (field === 'tier') return caps.tierSupported;
  if (field === 'codex') return caps.codexIdentitySupported;
  if (field === 'concurrency' || field.startsWith('queue')) return caps.admissionSupported;
  return true;
}

function addMediaTerms(
  item: ConfigSearchDefinition,
  terms: string[],
  caps: SettingsCapabilities,
  t: TFunction
) {
  const project = item.id === 'config-live-sessions';
  if (project && caps.projectMedia) {
    terms.push(...caps.projectMedia.live);
    if (caps.projectMedia.attach) terms.push('sideband', '/v1/live/sessions/{session_id}/attach');
  }
  if (item.id.startsWith('config-project-')) {
    const key = projectMediaFields.find(([, key]) => projectSettingId(key) === item.id)?.[1];
    if (key && !caps.projectMedia?.supported.has(key)) return false;
    if (key === 'realtime' || key === 'audio') {
      for (const m of caps.projectMedia.models) {
        if (key === 'audio' ? isFileModel(m) : m.realtime) terms.push(m.id);
      }
    }
  }
  let apiChannels: string | undefined;
  if (project && caps.codexApiLiveSessionsSupported) {
    apiChannels = t('config_management.visual.sections.codex_live.sessions_api_channels');
    terms.push(
      'Codex API 渠道',
      'Codex API Live',
      'Codex API Key Live',
      'Codex API WebRTC',
      'codex-api-key live'
    );
  }
  if (project && caps.projectLiveWebsocketSupported) {
    apiChannels = t('config_management.visual.sections.codex_live.sessions_ws_channels');
    terms.push('GET /v1/live/sessions', 'Live WebSocket', 'GPT-Live WebSocket', 'session.start');
    if (caps.codexApiLiveSessionsSupported) terms.push('Codex API Live WebSocket');
  }
  if (apiChannels) terms.push(apiChannels);
  return apiChannels;
}

export function settingsSearch(
  raw: string,
  pages: SearchPage[],
  caps: SettingsCapabilities,
  draft: RoutingDraft,
  t: TFunction,
  realtimeModels: readonly { id: string }[] = []
): SettingsHit[] {
  const query = normalizeConfigSearchQuery(raw);
  if (!query) return [];
  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const hits: SettingsHit[] = [];
  const token = compact(query);
  const rules = draft.routingPriorityOverrides;
  const priority = priorityPattern.exec(query);
  const priorityField = priority ? fieldOf(priority[2] ?? '') : 'tier';
  if (priority && !priorityFieldSupported(priorityField, caps)) return [];
  const index = /^(?:routing\.)?priority-overrides\[(\d+)\]\./i.exec(raw.trim())?.[1];
  const isTierTerm =
    /^(?:fast|standard|强制fast|强制标准(?:模式)?|默认fast|服务档位|速度档位|服務檔位|servicetier|档位|檔位|tier|ultrafast|flex)$/.test(
      token
    );
  const policyNames = new Map(tierPolicies.slice(1).map((v) => [v, t('tier_policy.' + v)]));
  const matchingPolicy = Array.from(policyNames.entries()).filter(
    ([value, name]) => compact(name).includes(token) || value.includes(query)
  );
  const exactPolicy = matchingPolicy.find(
    ([value, name]) => compact(name) === token || value === query
  )?.[0];
  const labelOf = (item: ConfigSearchDefinition) => t(item.labelKey);
  const network = pageMap.get('global-network');

  for (const definition of CONFIG_SEARCH_DEFINITIONS) {
    const item =
      definition.id === 'config-codex-live' && realtimeModels.length
        ? {
            ...definition,
            aliasPrefixes: undefined,
            aliases: [
              ...(definition.aliases ?? []),
              t('config_management.visual.sections.codex_live.models_title'),
              ...realtimeModels.map(({ id }) => id),
            ],
          }
        : definition;
    const page = pageMap.get(item.pageId);
    if (!page || (item.capability && !caps[item.capability])) continue;
    if (
      isTierTerm &&
      ![tierSection, 'config-codex-service-tier', 'config-codex-service-tier-rules'].includes(
        item.id
      )
    )
      continue;
    let label = labelOf(item);
    const terms = [label, page.title, page.description];
    const apiChannels = addMediaTerms(item, terms, caps, t);
    if (apiChannels === false) continue;
    if (item.id === 'config-live-sessions' && caps.projectMedia?.live.length) {
      label = t('config_management.visual.sections.project_media.live');
      terms.push(label);
    }
    let match = matchConfigSearch(item, query, terms);
    if (item.id === tierSection && (matchingPolicy.length || isTierTerm))
      match ??= { yamlKey: item.yamlKeys[0], rank: 4 };
    if (item.id === 'config-codex-service-tier-rules' && isTierTerm)
      match ??= { yamlKey: item.yamlKeys[0], rank: 4 };
    if (caps.admissionSupported) {
      const limit = admissionLimitMatch(item.id, query, t);
      if (limit) {
        label = limit.label;
        match = limit.match;
      }
    }
    if (!match) continue;
    if (item.id === prioritySection) {
      const field = fieldOf(match.rank < 3 ? match.yamlKey : query);
      if (!priorityFieldSupported(field, caps)) continue;
    }
    if (
      item.id === 'config-api-keys' &&
      !caps.admissionSupported &&
      /\.(?:concurrency-limit|rpm-limit|queue)(?:\.|$)/.test(match.yamlKey)
    )
      continue;
    const rank = rankSetting(match.rank, item, label, query, token, isTierTerm);
    const targetId = match.rank < 3 ? (item.fieldTargets?.[match.yamlKey] ?? item.id) : item.id;
    const result: SettingsHit = {
      key: item.id,
      pageId: item.pageId,
      targetId,
      label,
      rank,
      yamlKey: match.yamlKey,
      path: page.title,
    };
    if (apiChannels) result.context = apiChannels;
    if (item.id === tierSection)
      result.context =
        policyNames.get(draft.routingServiceTierPolicy) ?? t('tier_policy.inherit_legacy');
    const exactRule =
      item.id === prioritySection && match.rank < 2 && match.yamlKey.includes('[].');
    if (exactRule && (index !== undefined || rules.length === 1)) {
      const p = rules[Number(index ?? 0)]?.priority;
      if (p?.trim()) {
        result.priority = p;
        result.field = fieldOf(match.yamlKey);
        if (match.yamlKey.includes('.subscription-overrides')) {
          const child = /subscription-overrides\[(\d+)\]/i.exec(raw)?.[1];
          if (child !== undefined && Number.isSafeInteger(Number(child))) {
            result.subscription = Number(child);
            if (result.field === 'subscriptions') result.field = 'providers';
          } else {
            result.field = 'subscriptions';
          }
        }
        result.context = t('settings_hub.priority', { value: p });
      }
    }
    hits.push(result);
  }
  if (network && (priority || (caps.tierSupported && matchingPolicy.length && token.length >= 3))) {
    let found = false;
    for (const rule of rules) {
      if (!/^-?\d+$/.test(rule.priority.trim())) continue;
      const policy = rule.serviceTierPolicy;
      if (
        priority
          ? Number(rule.priority) !== Number(priority[1])
          : !matchingPolicy.some(([v]) => v === policy)
      )
        continue;
      found = true;
      hits.push({
        key: 'rule-' + rule.clientId,
        pageId: network.id,
        targetId: prioritySection,
        priority: rule.priority,
        field: priorityField,
        path: t('config_management.visual.sections.network.priority_overrides'),
        label: t('settings_hub.priority', { value: rule.priority }),
        rank: priority
          ? 0
          : exactPolicy === policy && draft.routingServiceTierPolicy !== policy
            ? 0.2
            : 1,
        yamlKey: 'routing.priority-overrides',
        context: caps.tierSupported && policy ? policyNames.get(policy) : undefined,
      });
      if (hits.length >= 32) break;
    }
    if (priority && !found && Number.isSafeInteger(Number(priority[1]))) {
      const value = String(Number(priority[1]));
      hits.push({
        key: 'priority-new',
        pageId: network.id,
        targetId: prioritySection,
        priority: value,
        field: priorityField,
        path: t('config_management.visual.sections.network.priority_overrides'),
        label: t('settings_hub.priority', { value }),
        rank: 0,
        yamlKey: 'routing.priority-overrides',
        context: t('settings_hub.no_rule'),
      });
    }
  }
  return hits
    .sort((a, b) => a.rank - b.rank || (a.rank === 3 ? b.yamlKey.length - a.yamlKey.length : 0))
    .slice(0, 12);
}

function admissionLimitMatch(id: string, query: string, t: TFunction) {
  if (id !== 'config-api-keys' && id !== prioritySection) return;
  if (query.includes('.') || !(limits.test(query) || rpm.test(query) || queue.test(query))) return;
  if (id === 'config-api-keys') {
    return {
      label: t('settings_hub.key_limits'),
      match: {
        yamlKey: limits.test(query)
          ? 'api-key-groups[].concurrency-limit'
          : queue.test(query)
            ? 'api-key-groups[].queue'
            : 'api-key-groups[].rpm-limit',
        rank: 4,
      },
    };
  }
  if (id === prioritySection) {
    return {
      label: t('settings_hub.priority_limits'),
      match: {
        yamlKey:
          'routing.priority-overrides[].' +
          (limits.test(query)
            ? 'per-auth-concurrency'
            : queue.test(query)
              ? 'queue'
              : 'per-auth-request-limit'),
        rank: 4,
      },
    };
  }
}

function rankSetting(
  rank: number,
  item: ConfigSearchDefinition,
  label: string,
  query: string,
  token: string,
  isTierTerm: boolean
) {
  if (rank >= 4) {
    if (item.id === tierSection && isTierTerm) rank = 0.4;
    else if (item.id === 'config-routing-concurrency' && limits.test(query)) rank = 0.5;
    else if (item.id === 'config-routing-queue' && queue.test(query)) rank = 0.5;
    else if (item.id === 'config-routing-per-auth-request-limit' && rpm.test(query)) rank = 0.5;
    else if (
      item.id === prioritySection &&
      ['优先级', '優先順序', 'priority', 'приоритет'].includes(query)
    )
      rank = 0.5;
    else if (compact(label) === token || item.aliases?.some((alias) => compact(alias) === token))
      rank = 3.1;
    else if (!compact(label).includes(token)) rank = 5;
  }
  return rank;
}
