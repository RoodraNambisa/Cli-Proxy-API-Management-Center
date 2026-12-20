import type { ProviderKeyConfig, UsageAuthSummary } from '@/types';
import type { ProviderManagement } from '@/types/provider';
import type { SourceInfoMap, SourceInfoMapInput } from '@/utils/sourceResolver';
import { buildCandidateUsageSourceIds, normalizeAuthIndex } from '@/utils/usage';

const secret =
  /(?:^|\W)(?:[srp]k[-_]|AIza|hf_|gh[pousr]_|eyJ[^.\s]*\.|bearer[\s._-]|(?:api[-_]?key|token|authorization)\s*[:=])|:\/\//i;
const technical =
  /^(?:[kmt]:|sha\d+:|api-(?:credential|channel):|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$)|(?:^|:)[\da-f]{12,}(?:\.json)?$|(?:^|[-_:])api[-_]?key(?:$|[-_:])/i;
// Caller labels can also appear in older summary and retry metadata.
const callerMask = /(?:^| · )••••/;

// Usage metadata may include a generated runtime ID in both name and label.
export function readableName(value: unknown, index?: string | null) {
  if (typeof value !== 'string' || value.length > 256) return '';
  const trimmed = value.trim();
  const text = /\.json$/i.test(trimmed) ? trimmed.split(/[\\/]/).pop()! : trimmed;
  if (!text || text === '-' || text === index || secret.test(text) || technical.test(text)) return '';
  if (callerMask.test(text) || /^[\w+=-]{32,}$/.test(text) || /\p{Cc}/u.test(text)) return '';
  return text;
}

export function credentialName(auth: UsageAuthSummary) {
  const index = normalizeAuthIndex(auth.auth_index ?? auth.authIndex);
  const apiKey = /^api[-_]?key$/i.test(String(auth.account_type ?? auth.accountType ?? '').trim());
  const label = readableName(auth.label, index);
  const isGeneric = [auth.provider, auth.type, 'oauth'].some(
    (type) => typeof type === 'string' && type.toLowerCase() === label.toLowerCase()
  );
  const keyAccount = apiKey && typeof auth.account === 'string' ? auth.account.trim() : '';
  const name = readableName(auth.name, index);
  return (
    readableName(auth.channel_name ?? auth.channelName, index) ||
    (!isGeneric && label !== keyAccount && label) ||
    readableName(auth.email, index) ||
    (!apiKey && readableName(auth.account, index)) ||
    (name !== keyAccount && name) ||
    (typeof auth.id === 'string' && auth.id.endsWith('.json') && readableName(auth.id, index)) ||
    ''
  );
}

export function matchesCredential(auth: UsageAuthSummary, search: string) {
  return [
    auth.auth_index ?? auth.authIndex,
    auth.id,
    auth.name,
    auth.label,
    auth.email,
    auth.account,
    auth.channel_name ?? auth.channelName,
    auth.provider,
    auth.type,
    auth.account_type ?? auth.accountType,
  ].some((value) => {
    const text = String(value ?? '');
    return !callerMask.test(text) && text.toLowerCase().includes(search);
  });
}

export function credentialIndex(value: unknown) {
  const id = normalizeAuthIndex(value);
  return id && id !== '-' && !secret.test(id) && !callerMask.test(id) ? id : null;
}

export function unnamedCredential(id: string | null, fallback: string) {
  if (!id) return fallback;
  if (id.length <= 8) return readableName(id) || fallback;
  return fallback + ' · …' + id.slice(-4);
}

// Keys stay exact. Add a short qualifier only to ambiguous names, including
// collisions where two different credentials happen to end in the same digits.
export function distinctNames(names: Map<string, string>) {
  const counts = new Map<string, number>();
  const tails = new Map<string, number>();
  names.forEach((name, id) => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    const key = name + '\0' + id.slice(-4);
    tails.set(key, (tails.get(key) ?? 0) + 1);
  });
  const result = new Map<string, string>();
  const used = new Set<string>();
  // A stable order also resolves the rare case where both ends coincide.
  for (const id of [...names.keys()].sort()) {
    const name = names.get(id)!;
    const tail = id.slice(-4);
    const collision = (tails.get(name + '\0' + tail) ?? 0) > 1;
    const prefix = collision && id.length > 8 ? id.slice(0, 4) : '';
    const suffix = id.length > 4 ? prefix + '…' + tail : id;
    let base = name;
    if ((counts.get(name) ?? 0) > 1) {
      const ending = ' · …' + tail;
      const title = name.endsWith(ending) ? name.slice(0, -ending.length) : name;
      base = title + ' · ' + suffix;
    }
    let label = base;
    for (let n = 2; used.has(label); n++) label = base + ' #' + n;
    used.add(label);
    result.set(id, label);
  }
  return new Map(Array.from(names.keys(), (id) => [id, result.get(id)!]));
}

// Augment only the usage page's local source map. The shared resolver still
// owns prefix matching, masked-source matching and ambiguous provider IDs.
export function channelNames(
  config: SourceInfoMapInput & { xaiApiKeys?: ProviderKeyConfig[] },
  sources?: SourceInfoMap
) {
  const names = new Map<string, string>();
  const sourceNames = new Map<string, string>();
  const add = (map: Map<string, string>, key: string, name: string) => {
    map.set(key, map.has(key) && map.get(key) !== name ? '' : name);
  };
  const register = (
    item: ProviderManagement & { authIndex?: string; apiKey?: string; prefix?: string },
    parent = ''
  ) => {
    const index = credentialIndex(item.authIndex ?? item.management?.['credential-index']);
    const name = readableName(item.channelName ?? item.management?.['channel-name'], index) || parent;
    if (!name) return;
    if (index) add(names, index, name);
    if (sources) {
      for (const id of buildCandidateUsageSourceIds(item)) add(sourceNames, id, name);
    }
  };
  for (const group of [
    config.geminiApiKeys,
    config.interactionsApiKeys,
    config.claudeApiKeys,
    config.codexApiKeys,
    config.vertexApiKeys,
    config.xaiApiKeys,
  ]) {
    group?.forEach((item) => register(item));
  }
  config.openaiCompatibility?.forEach((provider) => {
    const parent = readableName(provider.channelName ?? provider.management?.['channel-name']);
    register(provider, parent);
    provider.apiKeyEntries?.forEach((entry) => register(entry, parent));
  });
  if (sources) {
    sourceNames.forEach((name, id) => {
      const entry = sources.bySource.get(id);
      if (name && entry) sources.bySource.set(id, { ...entry, displayName: name });
    });
  }
  return names;
}

export function sourceText(source: string, sources: SourceInfoMap) {
  // A short configured key may have been classified as plain text.
  if (!source.startsWith('t:') || sources.bySource.has(source)) return '';
  const text = readableName(source.slice(2));
  return /[\\/=?&]|\*\*|…/.test(text) ? '' : text;
}
