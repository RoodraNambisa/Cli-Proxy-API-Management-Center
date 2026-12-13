import type {
  Credential,
  CredentialPage,
  PageFilter,
  Preview,
  RoutingLayer,
  Strategy,
} from './types';

export class RoutingProtocolError extends Error {}
export class RoutingFilterError extends Error {}

export function strategyValue(value: unknown): Strategy | undefined {
  if (value === undefined) return 'round-robin';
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
const optionalTag = (value?: string) => value === undefined || /^"[0-9A-Za-z._:-]+"$/.test(value);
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
