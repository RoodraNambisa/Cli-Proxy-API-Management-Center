import { isAlias, isMap, type Document } from 'yaml';
import { detachErrorRuleAliases, readMergedYamlField } from './requestScopedErrorsYaml';

export const defaultClientTools = {
  disableSessionInstructions: false,
  applyPatch: false,
  toolSearch: false,
  cacheEnabled: false,
  cacheTTL: '24h',
  cacheLimit: '1024',
};
export type CodexClientTools = typeof defaultClientTools;
const fields = {
  disableSessionInstructions: 'disable-session-instructions',
  applyPatch: 'enable-apply-patch',
  toolSearch: 'enable-tool-search',
  cacheEnabled: 'web-search-result-cache.enabled',
  cacheTTL: 'web-search-result-cache.ttl',
  cacheLimit: 'web-search-result-cache.limit',
} as const;
const keys = Object.keys(fields) as (keyof CodexClientTools)[];
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function clientToolSupported(raw: unknown, field: keyof CodexClientTools) {
  let value: unknown = record(record(raw).client).codex;
  for (const part of fields[field].split('.')) value = record(value)[part];
  return typeof value === 'boolean';
}

export function readClientTools(client: unknown): CodexClientTools {
  const data = record(record(client).codex);
  const cache = record(data['web-search-result-cache']);
  const flag = (
    field: 'applyPatch' | 'toolSearch' | 'cacheEnabled' | 'disableSessionInstructions',
    value: unknown
  ) => {
    if (value == null) return false;
    if (typeof value !== 'boolean')
      throw new Error('client.codex.' + fields[field] + ' must be a boolean');
    return value;
  };
  if (cache.ttl != null && typeof cache.ttl !== 'string')
    throw new Error('client.codex.web-search-result-cache.ttl must be a duration');
  if (cache.limit != null && !Number.isInteger(cache.limit))
    throw new Error('client.codex.web-search-result-cache.limit must be an integer');
  return {
    disableSessionInstructions: flag(
      'disableSessionInstructions',
      data[fields.disableSessionInstructions]
    ),
    applyPatch: flag('applyPatch', data[fields.applyPatch]),
    toolSearch: flag('toolSearch', data[fields.toolSearch]),
    cacheEnabled: flag('cacheEnabled', cache.enabled),
    cacheTTL: String(cache.ttl || defaultClientTools.cacheTTL),
    cacheLimit: String(cache.limit || defaultClientTools.cacheLimit),
  };
}

export function validSearchDuration(value: string) {
  const units: Record<string, number> = {
    h: 3600,
    m: 60,
    s: 1,
    ms: 1e-3,
    us: 1e-6,
    µs: 1e-6,
    μs: 1e-6,
    ns: 1e-9,
  };
  const parts = value.trim().matchAll(/(\d+(?:\.\d*)?|\.\d+)(ns|us|µs|μs|ms|s|m|h)/g);
  let seconds = 0,
    length = 0;
  for (const [part, amount, unit] of parts) {
    seconds += Number(amount) * units[unit];
    length += part.length;
  }
  return length === value.trim().length && seconds >= 1e-9 && seconds <= 9223372036.854776;
}

export const validSearchLimit = (value: string) =>
  /^\d+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= 65536;

export const clientToolsEqual = (left: CodexClientTools, right: CodexClientTools) =>
  keys.every((key) => left[key] === right[key]);

export function writeClientTools(
  doc: Document,
  values: CodexClientTools,
  baseline: CodexClientTools
) {
  for (const key of keys) {
    if (values[key] === baseline[key]) continue;
    const path = ['client', 'codex', ...fields[key].split('.')];
    for (let i = 1; i < path.length; i++) {
      const parent = path.slice(0, i);
      const node = doc.getIn(parent, true);
      detachErrorRuleAliases(doc, node);
      if (isAlias(node) || !isMap(node) || node.has('<<')) {
        let inherited = readMergedYamlField(doc, ['client']);
        for (const part of parent.slice(1)) inherited = record(inherited)[part];
        doc.setIn(parent, doc.createNode(record(inherited)));
      }
    }
    detachErrorRuleAliases(doc, doc.getIn(path, true));
    const value = values[key];
    doc.setIn(
      path,
      key === 'cacheLimit' ? Number(value) : typeof value === 'string' ? value.trim() : value
    );
  }
}
