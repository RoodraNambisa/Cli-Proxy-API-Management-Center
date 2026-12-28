import { expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { readVisualDocument } from '@/features/config/document/read';
import { writeProviders } from '@/features/config/document/writeProviders';
import type { VisualConfigValues } from '@/types/visualConfig';

function edit(source: string, patch: Partial<VisualConfigValues>) {
  const doc = parseDocument(source, { intAsBigInt: true });
  const baselineValues = readVisualDocument(source);
  const values = { ...baselineValues, ...patch };
  const dirtyFields = getNextDirtyFields(new Set(), patch, values, baselineValues);
  writeProviders({ doc, currentYaml: source, baselineValues, values, dirtyFields });
  return doc.toString();
}

it('leaves provider settings and comments alone on a priority tier edit', () => {
  const source = `proxy-url: "" # keep
request-retry: 0
force-model-prefix: false
xai: { request-defaults: { temperature: 0 } }
codex:
  liveEnabled: true
  allow-client-service-tier: false
  upstream-request-compression: " OFF "
  auto-cookie: true
  future: 9007199254740993
codex-fingerprint: { defaultMode: SESSION, browser-headers: false }
codex-header-defaults: { originator: "" }
routing:
  priority-overrides:
    - priority: 5
      service-tier-policy: force-fast
`;
  const [rule] = readVisualDocument(source).routingPriorityOverrides;
  const output = edit(source, {
    routingPriorityOverrides: [{ ...rule, serviceTierPolicy: 'force-standard' }],
  });
  expect(output).toBe(source);
});

it('writes only the requested scalar and keeps other legacy fields untouched', () => {
  const source = `codex:
  liveEnabled: true # live
  observeQuota: true
  auto-cookie-override: false
  extension: 0
`;
  expect(edit(source, { codexLiveEnabled: false })).toBe(
    source.replace('liveEnabled: true', 'live-enabled: false')
  );
  expect(parse(edit('{}\n', { codexEnforceSoftwareIdentity: false }))).toEqual({
    codex: { 'enforce-software-identity': false },
  });
  expect(
    parse(edit('codex: { streamBootstrapTimeout: 2s }\n', { codexStreamBootstrapTimeout: '' }))
  ).toEqual({});
});

it('edits time context inside an alias without hiding siblings or expanding defaults', () => {
  const source = `clock: &clock { enabled: true, extra: 0 }
base: &base { time-context: *clock, future: keep }
codex: *base
`;
  const { codexTimeContext } = readVisualDocument(source);
  const saved = parse(edit(source, { codexTimeContext: { ...codexTimeContext, enabled: false } }));
  expect(saved.codex).toEqual({ 'time-context': { enabled: false, extra: 0 }, future: 'keep' });
  expect(saved.base['time-context'].enabled).toBe(true);
  expect(saved.clock.enabled).toBe(true);
});

it('preserves catalog extensions and changes only selected Grok and retry fields', () => {
  const source = `models:
  catalog: "" # default
  future: 0
xai:
  request-defaults: { temperature: 0 }
max-retry-credentials: 5
`;
  const { grok } = readVisualDocument(source);
  const saved = edit(source, {
    codexCatalogSource: ' /custom.json ',
    grok: { ...grok, chatMode: 'direct' },
    maxRetryCredentials: '',
    requestRetry: '0',
  });
  expect(saved).toContain('# default');
  expect(parse(saved)).toEqual({
    models: { catalog: '', future: 0, 'codex-catalog': '/custom.json' },
    xai: { 'request-defaults': { temperature: 0 }, 'chat-completions-mode': 'direct' },
    'request-retry': 0,
  });
});

it('keeps fingerprint and header extensions when editing legacy spellings', () => {
  const source = `codexFingerprint: { defaultMode: SESSION, force-http1: true, future: 0 }
codexHeaderDefaults: { userAgent: old, betaFeatures: "", future: false }
`;
  const saved = parse(
    edit(source, { codexHeaderDefaultsUserAgent: '', codexFingerprintDefaultMode: 'full' })
  );
  expect(saved).toEqual({
    'codex-fingerprint': { 'default-mode': 'full', 'force-http1': true, future: 0 },
    'codex-header-defaults': { 'user-agent': '', betaFeatures: '', future: false },
  });
  expect(parse(edit(source, { codexFingerprintJA3: true }))['codex-fingerprint']).toEqual({
    ja3: true,
    defaultMode: 'SESSION',
    'force-http1': false,
    future: 0,
  });
});

it.each([
  ['codexStateOverride', 'state-override'],
  ['codexLiveMediaRelay', 'live-media-relay'],
  ['codexResponseGuard', 'response-guard'],
  ['codexQuotaAutoDisable', 'quota-auto-disable'],
] as const)('does not populate unrelated defaults when enabling %s', (field, key) => {
  const source = `codex:\n  ${key}:\n    enabled: false # keep\n    extension: 0 # unchanged\n`;
  const baseline = readVisualDocument(source);
  const output = edit(source, { [field]: { ...baseline[field], enabled: true } });
  expect(output).toBe(source.replace('enabled: false', 'enabled: true'));
});

it('does not pin a reverted WebRTC strategy while editing relay capacity', () => {
  const source = 'codex: {live-media-relay: {enabled: true, max-sessions: 8}}\n';
  const current = readVisualDocument(source).codexLiveMediaRelay;
  const saved = edit(source, {
    codexLiveMediaRelay: { ...current, mode: 'relay', maxSessions: '16' },
  });
  expect(parse(saved).codex['live-media-relay']).toEqual({ enabled: true, 'max-sessions': 16 });
});

it('keeps other consumers of edited scalar anchors on their original values', () => {
  const source = `request-retry: &retries 2
codex:
  turn-state-policy: &policy passthrough
extension:
  retries: *retries
  policy: *policy
`;
  const output = edit(source, { requestRetry: '', codexTurnStatePolicy: 'guard-cross-account' });
  expect(parse(output)).toEqual({
    codex: { 'turn-state-policy': 'guard-cross-account' },
    extension: { retries: 2, policy: 'passthrough' },
  });
});

it('clears inherited timeouts without reviving a merged value on reload', () => {
  const root = 'base: &base { codex: { stream-bootstrap-timeout: 2s } }\n<<: *base\n';
  const output = edit(root, { codexStreamBootstrapTimeout: '' });
  expect(readVisualDocument(output).codexStreamBootstrapTimeout).toBe('');
  expect(parse(output).base.codex['stream-bootstrap-timeout']).toBe('2s');

  const hidden =
    'base: &base { codex: { live-enabled: true } }\n<<: *base\ncodex: { stream-bootstrap-timeout: 2s }\n';
  const cleared = edit(hidden, { codexStreamBootstrapTimeout: '' });
  expect(readVisualDocument(cleared).codexLiveEnabled).toBe(false);
  expect(parse(cleared).codex).toBeNull();

  const nested =
    'base: &base { ttl-seconds: 3600 }\ncodex:\n  state-override:\n    <<: *base\n    future: 1 # keep\n';
  const next = edit(nested, {
    codexStateOverride: { ...readVisualDocument(nested).codexStateOverride, 'ttl-seconds': '' },
  });
  expect(readVisualDocument(next).codexStateOverride['ttl-seconds']).toBe('');
  expect(next).toContain('future: 1 # keep');
  expect(parse(next).base['ttl-seconds']).toBe(3600);
});
