import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';
import type { VisualConfigValues } from '@/types/visualConfig';

const update = (
  yaml: string,
  patch: (initial: VisualConfigValues) => Partial<VisualConfigValues>
) => {
  const before = readVisualDocument(yaml);
  const changed = patch(before);
  return writeVisualDocument(
    yaml,
    { ...before, ...changed },
    before,
    new Set(Object.keys(changed))
  );
};

test('only the selected priority changes, retaining annotated nested settings and comments', () => {
  const yaml = `# Server
remote-management:
  disable-auto-update-panel: true
  diagnostics:
    detail-level: safe
routing:
  # explicit priorities
  priority-overrides:
    - priority: 5
      service-tier-policy: force-fast # urgent
      strategy: rr
      queue:
        enabled: false # queue off
        custom: 9007199254740993
      per-auth-concurrency: 0
      subscription-overrides:
        - providers: [ codex ] # scope
          plan-types: [ ChatGPTProPlan ]
          per-auth-request-limit: 2
    - priority: 3
      service-tier-policy: force-standard
      future-option: 'keep'
  fill-first-range: 1
`;
  const saved = update(yaml, (v) => ({
    routingPriorityOverrides: v.routingPriorityOverrides.map((r) =>
      r.priority === '5' ? { ...r, serviceTierPolicy: 'force-standard' } : r
    ),
  }));
  expect(saved).toBe(yaml.replace('force-fast', 'force-standard'));
});

test('does not materialize unrelated fields for admission, visibility and tier edits', () => {
  const a = update('', (v) => ({ routingAdmission: { ...v.routingAdmission!, concurrency: 4 } }));
  expect(parse(a)).toEqual({ routing: { 'per-auth-concurrency': 4 } });
  const b = update(a, (v) => ({
    routingAdmission: { ...v.routingAdmission!, maxQueuedRequests: 700 },
  }));
  expect(parse(b)).toEqual({
    routing: { 'per-auth-concurrency': 4 },
    admission: { 'max-queued-requests': 700 },
  });
  const c = update(b, (v) => ({
    routingAdmission: {
      ...v.routingAdmission!,
      queue: { ...v.routingAdmission!.queue, enabled: true },
    },
    trafficVisibility: { ...v.trafficVisibility!, apiKeyTraffic: false },
    routingServiceTierPolicy: 'force-standard',
  }));
  expect(parse(c)).toEqual({
    routing: {
      'per-auth-concurrency': 4,
      queue: { enabled: true },
      'service-tier-policy': 'force-standard',
    },
    admission: { 'max-queued-requests': 700 },
    'management-ui': { 'api-key-traffic': false },
  });
  const d = update(c, () => ({ routingServiceTierPolicy: 'inherit' }));
  expect(parse(d).routing).toEqual({ 'per-auth-concurrency': 4, queue: { enabled: true } });
});

test('preserves source templates when changing only a merged override', () => {
  const yaml = `template: &base
  strategy: random
  service-tier-policy: force-fast
  future-config: 0
routing:
  <<: *base
  per-auth-request-limit: 18
`;
  const output = update(yaml, () => ({ routingServiceTierPolicy: 'inherit' }));
  expect(parse(output, { merge: true })).toEqual({
    template: { strategy: 'random', 'service-tier-policy': 'force-fast', 'future-config': 0 },
    routing: { strategy: 'random', 'future-config': 0, 'per-auth-request-limit': 18 },
  });
});

test('updates nested queue while preserving exact unknown integer and optional fields', () => {
  const yaml = `routing:
  priority-overrides:
    - priority: -5
      queue:
        enabled: true
        custom: 9007199254740993 # future
`;
  const output = update(yaml, (v) => ({
    routingPriorityOverrides: v.routingPriorityOverrides.map((r) => ({
      ...r,
      queue: { ...r.queue!, 'max-waiting': 5 },
    })),
  }));
  expect(output).toContain('9007199254740993 # future');
  expect(parse(output).routing['priority-overrides'][0].queue).toMatchObject({
    enabled: true,
    'max-waiting': 5,
  });
  expect(output).not.toContain('wait-timeout-seconds');
});

test('preserves the original document byte for byte on a clean form', () => {
  const source = 'routing: {strategy: rr} # shorthand\n';
  expect(update(source, () => ({}))).toBe(source);
});

test('a legacy edit preserves all hidden overrides and merges the latest extensions in place', () => {
  const base = `routing:
  per-auth-concurrency: 0
  priority-overrides:
    - priority: 4
      strategy: random
      fill-first-range: 0 # normalized at runtime only
      fill-first-per-auth-rpm: 0
      session-affinity-capacity-spillover: false
      per-auth-concurrency: 0
      queue: { enabled: false, max-waiting: 0, future: false }
      max-retry-credentials: 8
      extension: 9007199254740993
      subscription-overrides:
        - plan-types: [ plus ]
          per-auth-concurrency: 0
          future: false
    - priority: -1
      per-auth-request-limit: 7
`;
  const before = readVisualDocument(base);
  const latest = base.replace('future: false }', 'future: false, detail: extra }');
  const [first, second] = before.routingPriorityOverrides;
  for (const retry of ['0', '']) {
    const next = writeVisualDocument(
      latest,
      { ...before, routingPriorityOverrides: [{ ...first, maxRetryCredentials: retry }, second] },
      before,
      new Set(['routingPriorityOverrides'])
    );
    expect(next).toBe(
      retry
        ? latest.replace('credentials: 8', 'credentials: 0')
        : latest.replace('      max-retry-credentials: 8\n', '')
    );
  }
  const other = update(base, ({ routingPriorityOverrides: [a, b] }) => ({
    routingPriorityOverrides: [a, { ...b, perAuthRequestLimit: '0' }],
  }));
  expect(other).toBe(base.replace('limit: 7', 'limit: 0'));
});

test.each(['fill-first-range: 0', 'fill-first-per-auth-rpm: -3'])(
  'preserves inactive %s while editing a nested rule',
  (setting) => {
    const source = `routing:
  priority-overrides:
    - priority: 0
      ${setting}
      subscription-overrides:
        - providers: [ codex ]
          per-auth-request-limit: 5
          detail: untouched
`;
    const saved = update(source, ({ routingPriorityOverrides }) => ({
      routingPriorityOverrides: routingPriorityOverrides.map((rule) => ({
        ...rule,
        subscriptionOverrides: rule.subscriptionOverrides.map((sub) => ({
          ...sub,
          perAuthRequestLimit: '0',
        })),
      })),
    }));
    expect(saved).toBe(source.replace('limit: 5', 'limit: 0'));
  }
);

test.each(['', '  session-affinity: false\n', '  session-affinity: true\n'])(
  'uses both affinity keys and writes the legacy key only on explicit deactivation (%j)',
  (modern) => {
    const source = `routing:
${modern}  claude-code-session-affinity: true # old switch
  session-affinity-failover: true
  session-affinity-rebind-on: quota
`;
    expect(readVisualDocument(source).routingSessionAffinity).toBe(true);
    expect(update(source, () => ({ routingStrategy: 'random' }))).toContain(
      'claude-code-session-affinity: true # old switch'
    );
    const saved = update(source, () => ({ routingSessionAffinity: false }));
    expect(parse(saved).routing).toEqual({
      'session-affinity': false,
      'claude-code-session-affinity': false,
      'session-affinity-failover': true,
      'session-affinity-rebind-on': 'quota',
    });
    expect(readVisualDocument(saved).routingSessionAffinity).toBe(false);
  }
);

test('disabling affinity does not create a legacy flag or mutate shared defaults', () => {
  const disable = () => ({ routingSessionAffinity: false });
  const modern = update('routing: {session-affinity: true}\n', disable);
  expect(parse(modern).routing).toEqual({ 'session-affinity': false });
  const merged = update(
    'policy: &base {claude-code-session-affinity: true}\nrouting: {<<: *base}\n',
    disable
  );
  expect(parse(merged, { merge: true })).toEqual({
    policy: { 'claude-code-session-affinity': true },
    routing: { 'claude-code-session-affinity': false, 'session-affinity': false },
  });
});
