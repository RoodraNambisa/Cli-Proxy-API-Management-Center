import type { TFunction } from 'i18next';
import { readableName, shortCredentialId } from '@/features/authFiles/components/credentialLabels';
import { queryForSetting } from '@/features/config/searchNavigation';
import { prioritySection, tierSection } from '@/features/config/findSettings';
import type { Credential, RoutingLayer, Preview, Source, Strategy } from './types';

export function policyPath(priority?: number, field?: 'tier' | 'priority') {
  const targetId = field === 'tier' && priority === undefined ? tierSection : prioritySection;
  return (
    '/config?' +
    queryForSetting({ pageId: 'global-network', targetId, priority: priority?.toString(), field })
  );
}
export function credentialTitle(row: Credential) {
  return (
    readableName(row.name, row.auth_index) || row.provider || shortCredentialId(row.auth_index)
  );
}

export function credentialSuffix(row: Credential, expanded?: ReadonlyMap<string, string>) {
  if (row.kind !== 'api' && readableName(row.name, row.auth_index)) return '';
  return expanded?.get(row.auth_index) || row.auth_index.slice(-8);
}

export function credentialName(row: Credential, expanded?: ReadonlyMap<string, string>) {
  const suffix = credentialSuffix(row, expanded);
  const title = credentialTitle(row);
  return suffix ? title + ' · ' + suffix : title;
}

export function clientName(key: Preview['keys'][number], index: number) {
  return (readableName(key.name, key.id) || 'Key ' + (index + 1)) + ' · ' + key.id.slice(0, 8);
}

export function routeHold(view: Preview) {
  if (view.key_block) return 'key_hold';
  if (view.binding_state === 'strict_blocked') return 'strict_hold';
}

export function previewNotice(t: TFunction, view: Preview) {
  const code =
    view.key_block || view.binding_state || (view.websocket_preferred ? 'prefer_ws' : undefined);
  return code
    ? t('route_board.notice.' + code) +
        (view.key_block && view.key_queue ? ' ' + t('route_board.key_wait') : '')
    : '';
}

export function strategyName(t: TFunction, value: Strategy) {
  return t('route_board.strategy.' + value);
}

export function layerState(view: Preview, layer: RoutingLayer) {
  if (!layer.total) return 'empty';
  if (layer.available === 0) {
    const reasons = Object.keys(layer.reasons);
    return reasons.length === 1 ? 'reason.' + reasons[0] : 'unavailable';
  }
  if (view.key_block) return 'key_hold';
  if (view.binding_state === 'strict_blocked') return 'strict_hold';
  if (view.first_priority === layer.priority) {
    if (view.binding_state === 'bound') return 'bound';
    if (view.binding_state === 'wait_then_spillover') return 'possible';
    if (view.binding_state === 'spillover') return 'borrow';
    if (view.websocket_preferred) return 'ws_first';
    return 'first';
  }
  return 'backup';
}

export function tierText(t: TFunction, tier?: string, source?: Source, clientTier = false) {
  if (source === 'pool')
    return { value: t('route_board.by_pool'), source: t('route_board.upstream') };
  if (!source) return { value: '—', source: '' };
  if (!tier || tier === 'inherit' || source === 'payload') {
    return {
      value: t('route_board.request_rules'),
      source: t(clientTier ? 'route_board.client_payload' : 'route_board.payload'),
    };
  }
  return { value: t('tier_policy.' + tier), source: t('tier_policy.source_' + source) };
}
export function effectiveTiers(t: TFunction, layer: RoutingLayer, clientTier: boolean) {
  if (layer.tier_applicable === 0 && layer.total > 0) return { value: '—', source: '', names: [] };
  const values = Object.entries(layer.tier_counts ?? {}).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  );
  const names = values.map(
    ([k, n]) =>
      (k === 'payload'
        ? t('route_board.request_rules')
        : k === 'pool'
          ? t('route_board.by_pool')
          : t('tier_policy.' + k)) +
      ' × ' +
      n
  );
  const chosen = values[0]?.[0];
  const label = chosen && chosen !== 'payload' ? chosen : layer.service_tier;
  let policy = tierText(t, label, layer.tier_source, clientTier);
  if (chosen && chosen !== 'payload' && chosen !== layer.service_tier)
    policy = tierText(t, chosen, 'credential', clientTier);
  if (values.length > 1)
    policy = {
      value: t('route_board.mixed', { count: values.length }),
      source: layer.tier_exceptions
        ? t('route_board.exceptions', { count: layer.tier_exceptions })
        : '',
    };
  else if (chosen === 'pool') policy = tierText(t, undefined, 'pool');
  else if (chosen === 'payload') policy = tierText(t, undefined, 'payload', clientTier);
  else if (layer.tier_exceptions)
    policy.source = t('route_board.exceptions', { count: layer.tier_exceptions });
  else if (layer.tier_source === 'priority') policy.source = t('route_board.level_policy');
  else if (layer.tier_source === 'global') policy.source = t('route_board.from_global');
  return { ...policy, names };
}
let cachedRelative: Intl.RelativeTimeFormat | undefined;
let cachedLanguage: string | undefined;
export function relativeTime(t: TFunction, millis?: number, now = Date.now()) {
  if (!millis || millis <= now) return '';
  const seconds = Math.ceil((millis - now) / 1000);
  const [amount, unit] =
    seconds < 60
      ? ([seconds, 'second'] as const)
      : seconds < 3600
        ? ([Math.ceil(seconds / 60), 'minute'] as const)
        : ([Math.ceil(seconds / 3600), 'hour'] as const);
  const language = t('route_board.language');
  if (!cachedRelative || cachedLanguage !== language) {
    cachedRelative = new Intl.RelativeTimeFormat(language, { style: 'short' });
    cachedLanguage = language;
  }
  return cachedRelative.format(amount, unit);
}
export function rowState(t: TFunction, row: Credential, view: Preview) {
  if (row.reason) {
    const reason = t('route_board.reason.' + row.reason);
    return row.exclusion_rule ? reason + ' #' + row.exclusion_rule : reason;
  }
  if (row.candidate)
    return t(row.auth_index === view.bound_index ? 'route_board.bound' : 'route_board.candidate');
  return t('route_board.available');
}
