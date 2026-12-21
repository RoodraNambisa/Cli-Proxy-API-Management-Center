import { isMap, type Document } from 'yaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';

export const networkLimits = {
  responseMin: 1048576,
  requestMin: 2147483647,
  handshake: 3600,
  shutdown: 3600,
  body: Number.MAX_SAFE_INTEGER,
};
export type NetworkNumber = keyof typeof networkLimits;
export type NetworkSettings = Record<NetworkNumber, string> & {
  compression: boolean;
  sockets: 'legacy' | 'enabled' | 'disabled';
  proxies: string;
};
export const defaultNetwork: NetworkSettings = {
  compression: false,
  responseMin: '1024',
  requestMin: '1024',
  sockets: 'legacy',
  handshake: '0',
  shutdown: '0',
  body: '0',
  proxies: '',
};

export function readNetwork(
  doc: Document,
  root: Record<string, unknown>,
  codex?: Record<string, unknown>
): NetworkSettings {
  const response = readMergedYamlField(doc, ['response-compression']) as
    | Record<string, unknown>
    | undefined;
  const ws = codex?.['websocket-compression'];
  const trusted = root['trusted-proxies'];
  return {
    compression: response?.enabled === true,
    responseMin: String(response?.['min-bytes'] ?? 1024),
    requestMin: String(codex?.['upstream-request-compression-min-bytes'] ?? 1024),
    sockets: ws === true ? 'enabled' : ws === false ? 'disabled' : 'legacy',
    handshake: String(root['tls-handshake-timeout-seconds'] ?? 0),
    shutdown: String(root['shutdown-timeout'] ?? 0),
    body: String(root['max-request-body-bytes'] ?? 0),
    proxies: Array.isArray(trusted) ? trusted.join(', ') : '',
  };
}

const peerList = (text: string) =>
  text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
function validPeer(peer: string) {
  const [ip, bits, ...extra] = peer.split('/');
  const v6 = ip.includes(':');
  if (
    extra.length ||
    (bits !== undefined && (!/^\d+$/.test(bits) || Number(bits) > (v6 ? 128 : 32)))
  )
    return false;
  if (!v6)
    return (
      ip.split('.').length === 4 &&
      ip.split('.').every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) < 256)
    );
  if (!/^[0-9a-f:.]+$/i.test(ip)) return false;
  try {
    new URL('http://[' + ip + ']/');
    return true;
  } catch {
    return false;
  }
}

export function networkErrors(value: NetworkSettings) {
  const errors = new Set<keyof NetworkSettings>();
  for (const field of Object.keys(networkLimits) as NetworkNumber[]) {
    if (!/^\d+$/.test(value[field]) || Number(value[field]) > networkLimits[field])
      errors.add(field);
  }
  if (!peerList(value.proxies).every(validPeer)) errors.add('proxies');
  return errors;
}

export function writeNetwork(doc: Document, value: NetworkSettings, base: NetworkSettings) {
  const prepared = new Set<string>();
  function put(field: keyof NetworkSettings, path: string[], next: unknown = Number(value[field])) {
    if (value[field] === base[field]) return;
    if (path.length > 1 && !prepared.has(path[0])) {
      const parent = doc.getIn([path[0]], true);
      detachErrorRuleAliases(doc, parent);
      if (!isMap(parent) || parent.has('<<')) {
        doc.setIn([path[0]], doc.createNode(readMergedYamlField(doc, [path[0]]) ?? {}));
      }
      prepared.add(path[0]);
    }
    if (next === null) doc.deleteIn(path);
    else doc.setIn(path, next);
  }
  put('compression', ['response-compression', 'enabled'], value.compression);
  put('responseMin', ['response-compression', 'min-bytes']);
  put('requestMin', ['codex', 'upstream-request-compression-min-bytes']);
  put(
    'sockets',
    ['codex', 'websocket-compression'],
    value.sockets === 'legacy' ? null : value.sockets === 'enabled'
  );
  put('body', ['max-request-body-bytes']);
  put('shutdown', ['shutdown-timeout']);
  put('handshake', ['tls-handshake-timeout-seconds']);
  put('proxies', ['trusted-proxies'], peerList(value.proxies));
}

export type PoolSettings = {
  enabled?: boolean;
  'idle-conn-timeout'?: string;
  'max-idle-conns-per-host'?: number;
};
export function validPool(pool?: PoolSettings | null) {
  if (!pool || pool.enabled === false) return true;
  const count = pool['max-idle-conns-per-host'] ?? 2;
  const duration = pool['idle-conn-timeout'] ?? '300s';
  if (!Number.isInteger(count) || count < 0 || count > 100) return false;
  const nanos = durationNanos(duration);
  return nanos !== null && nanos <= 3600n * 1_000_000_000n;
}

// Preserve Go's nanosecond bounds even for values above Number.MAX_SAFE_INTEGER.
function durationNanos(duration: string): bigint | null {
  if (duration === '0') return 0n;
  if (!duration || duration.length > 128) return null;
  const unit = {
    h: 3600_000_000_000n,
    m: 60_000_000_000n,
    s: 1_000_000_000n,
    ms: 1_000_000n,
    us: 1000n,
    µs: 1000n,
    μs: 1000n,
    ns: 1n,
  };
  const token = /(\d+(?:\.\d*)?|\.\d+)(ms|us|µs|μs|ns|h|m|s)/y;
  let total = 0n;
  while (token.lastIndex < duration.length) {
    const match = token.exec(duration);
    if (!match) return null;
    const [whole, fraction = ''] = match[1].split('.');
    const scale = unit[match[2] as keyof typeof unit];
    total += (BigInt(whole + fraction) * scale) / 10n ** BigInt(fraction.length);
    if (total >= 2n ** 63n) return null;
  }
  return total;
}

export function validVideoBindingTTL(duration: string) {
  const nanos = durationNanos(duration.trim());
  return nanos !== null && nanos > 0n;
}
