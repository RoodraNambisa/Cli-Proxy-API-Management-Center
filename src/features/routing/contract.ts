import type {
  Comparison,
  Credential,
  CredentialPage,
  PageFilter,
  Preview,
  Query,
  RoutingLayer,
  Strategy,
} from './types';

export class RoutingProtocolError extends Error {}
export class RoutingFilterError extends Error {}

export function strategyValue(value: unknown): Strategy | undefined {
  if (value === undefined || value === null) return 'round-robin';
  if (typeof value !== 'string') return;
  switch (value.trim().toLowerCase()) {
    case '':
    case 'rr':
    case 'roundrobin':
    case 'round-robin':
      return 'round-robin';
    case 'ff':
    case 'fillfirst':
    case 'fill-first':
      return 'fill-first';
    case 'r':
    case 'rand':
    case 'random':
      return 'random';
    case 'wrr':
    case 'weightedroundrobin':
    case 'weighted-round-robin':
      return 'weighted-round-robin';
  }
}

export function fitsQuery(text: string, bytes: number) {
  return !/[\r\n\0]/.test(text) && new TextEncoder().encode(text).byteLength <= bytes;
}

const id = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 256;
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const optionalId = (value?: string) => value === undefined || value === '' || id(value);
const optionalTag = (value?: string) =>
  value === undefined || (typeof value === 'string' && /^"[0-9A-Za-z._:-]+"$/.test(value));
function checkLayer(layer: RoutingLayer) {
  return (
    layer &&
    Number.isSafeInteger(layer.priority) &&
    [
      layer.total,
      layer.available,
      layer.active,
      layer.rpm_60s,
      layer.candidates,
      layer.concurrency_slots,
    ].every(count) &&
    (layer.limit_overrides === undefined ||
      (count(layer.limit_overrides) && layer.limit_overrides <= layer.total)) &&
    layer.available <= layer.total &&
    layer.candidates <= layer.available &&
    layer.queue &&
    typeof layer.queue.enabled === 'boolean' &&
    layer.reasons &&
    typeof layer.reasons === 'object' &&
    !Array.isArray(layer.reasons) &&
    Object.values(layer.reasons).every(count) &&
    typeof layer.strategy === 'string' &&
    (layer.strategy === 'custom' || strategyValue(layer.strategy) === layer.strategy) &&
    (!layer.tier_counts || Object.values(layer.tier_counts).every(count))
  );
}

function validRow(r: Credential, priority: number) {
  return (
    r &&
    r.priority === priority &&
    typeof r.name === 'string' &&
    typeof r.provider === 'string' &&
    (r.kind === 'api' || r.kind === 'file') &&
    typeof r.auth_index === 'string' &&
    optionalId(r.revision) &&
    (!r.revision || id(r.auth_index)) &&
    [r.weight, r.active, r.concurrency_limit, r.request_limit, r.rpm_60s, r.window_used].every(
      count
    ) &&
    typeof r.candidate === 'boolean' &&
    (r.weight_editable === undefined || typeof r.weight_editable === 'boolean') &&
    (r.reason === undefined || typeof r.reason === 'string')
  );
}

export function validatePage(page: CredentialPage | undefined, q: PageFilter) {
  if (
    !page ||
    page.priority !== q.priority ||
    page.page !== q.page ||
    page.page_size !== q.page_size ||
    !count(page.total) ||
    !Array.isArray(page.items) ||
    page.items.length > q.page_size ||
    page.items.length > page.total
  ) {
    throw new RoutingProtocolError();
  }
  const seen = new Map<string, boolean>();
  for (const row of page.items) {
    if (!validRow(row, q.priority)) throw new RoutingProtocolError();
    const previous = seen.get(row.auth_index);
    if (previous !== undefined && (previous || !!row.revision)) throw new RoutingProtocolError();
    seen.set(row.auth_index, !!row.revision);
  }
  return page;
}

export function validatePreview(data: Preview, filter: PageFilter | null) {
  if (
    !data ||
    !Array.isArray(data.priorities) ||
    typeof data.snapshot !== 'string' ||
    !optionalTag(data.config_etag) ||
    typeof data.as_of !== 'string' ||
    !Number.isFinite(Date.parse(data.as_of)) ||
    !Array.isArray(data.providers) ||
    !data.providers.every((p) => typeof p === 'string') ||
    !Array.isArray(data.keys) ||
    !data.keys.every((k) => k && id(k.id) && (!k.name || typeof k.name === 'string')) ||
    !Array.isArray(data.models) ||
    !data.models.every((m) => typeof m === 'string') ||
    ![data.total, data.available, data.candidates].every(count) ||
    !data.priorities.every(checkLayer) ||
    new Set(data.priorities.map((p) => p.priority)).size !== data.priorities.length ||
    (data.first_priority !== null &&
      !data.priorities.some((p) => p.priority === data.first_priority))
  ) {
    throw new RoutingProtocolError();
  }
  if (filter) validatePage(data.page, filter);
  return data;
}

function checkSummary(view: Preview): asserts view is Preview & { config_etag: string } {
  if (
    view.page !== undefined ||
    !view.config_etag ||
    !/^\d{4}-\d\d-\d\dT/.test(view.as_of) ||
    typeof view.model !== 'string' ||
    (view.strategy !== 'custom' && strategyValue(view.strategy) !== view.strategy) ||
    ![
      view.affinity,
      view.strict,
      view.across_priorities,
      view.client_tier,
      view.websocket_preferred,
    ].every((flag) => typeof flag === 'boolean') ||
    !optionalId(view.bound_index) ||
    (view.key_queue !== undefined && typeof view.key_queue !== 'boolean') ||
    (view.key_block !== undefined &&
      (!view.key || !['key_rpm', 'key_concurrency', 'key_queue'].includes(view.key_block))) ||
    (view.binding_state !== undefined &&
      ![
        'bound',
        'strict_blocked',
        'spillover',
        'wait_then_spillover',
        'fill_rpm',
        'higher_priority',
        'failover',
      ].includes(view.binding_state)) ||
    (view.key !== undefined &&
      (!view.key ||
        ![
          view.key.active,
          view.key.queued,
          view.key.concurrency_limit,
          view.key.rpm_limit,
          view.key.window_used,
        ].every(count)))
  )
    throw new RoutingProtocolError();

  let total = 0,
    available = 0,
    candidates = 0;
  for (const layer of view.priorities) {
    if (
      !['global', 'priority'].includes(layer.strategy_source) ||
      typeof layer.service_tier !== 'string' ||
      typeof layer.tier_source !== 'string' ||
      typeof layer.override !== 'boolean' ||
      typeof layer.spillover !== 'boolean' ||
      ![
        layer.concurrency_limit,
        layer.request_limit,
        layer.window_minutes,
        layer.sessions,
        layer.unlimited_concurrency,
        layer.requests_remaining,
        layer.unlimited_requests,
        layer.queued,
        layer.queue['max-waiting'],
        layer.queue['wait-timeout-seconds'],
      ].every(count) ||
      !Number.isSafeInteger(layer.max_retry_credentials) ||
      (layer.candidates > 0 && view.first_priority !== layer.priority)
    )
      throw new RoutingProtocolError();
    total += layer.total;
    available += layer.available;
    candidates += layer.candidates;
  }
  if (
    total !== view.total ||
    available !== view.available ||
    candidates !== view.candidates ||
    (view.first_priority === null) !== (candidates === 0) ||
    ((view.key_block || view.binding_state === 'strict_blocked') && candidates > 0)
  )
    throw new RoutingProtocolError();
}

// Only the result of a single compare request is a valid pair. A configuration
// revision alone says nothing about live capacity or a binding's availability.
export function validateComparison(data: Preview & { before?: Preview }, query: Query): Comparison {
  const after = validatePreview(data, null);
  if (!data.before) throw new RoutingProtocolError();
  const before = validatePreview(data.before, null);
  checkSummary(before);
  checkSummary(after);
  if (
    before.snapshot !== '' ||
    before.keys.length ||
    before.providers.length ||
    before.models.length ||
    before.as_of !== after.as_of ||
    before.config_etag !== after.config_etag ||
    before.model !== after.model ||
    before.strategy !== after.strategy ||
    before.affinity !== after.affinity ||
    before.strict !== after.strict ||
    before.across_priorities !== after.across_priorities ||
    before.client_tier !== after.client_tier ||
    before.bound_index !== after.bound_index ||
    before.key_block !== after.key_block ||
    before.key_queue !== after.key_queue ||
    !!before.key !== !!after.key ||
    (after.key?.id !== undefined && after.key.id !== query.key_id) ||
    (after.key?.as_of !== undefined && after.key.as_of !== after.as_of) ||
    (!query.key_id && (after.key || after.key_queue)) ||
    (query.key_id && !after.keys.some((key) => key.id === query.key_id)) ||
    !!query.binding !== !!after.bound_index ||
    (before.key &&
      after.key &&
      (Object.keys(before.key).length !== Object.keys(after.key).length ||
        Object.entries(before.key).some(
          ([key, value]) => after.key?.[key as keyof typeof after.key] !== value
        )))
  )
    throw new RoutingProtocolError();
  return { before, after };
}
