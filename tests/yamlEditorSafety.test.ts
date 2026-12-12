import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';
import type { VisualConfigValues } from '@/types/visualConfig';
import { getNextDirtyFields } from '@/features/config/document/dirty';

const apply = (input: string, edit: (v: VisualConfigValues) => Partial<VisualConfigValues>) => {
  const initial = readVisualDocument(input);
  const patch = edit(initial);
  const next = { ...initial, ...patch };
  return writeVisualDocument(
    input,
    next,
    initial,
    getNextDirtyFields(new Set(), patch, next, initial)
  );
};
test.each(['- item\n', 'false\n', 'text\n', '0\n', 'null\n', '[]'])(
  'rejects non-mapping root %s rather than replacing the configuration',
  (input) => {
    expect(() => readVisualDocument(input)).toThrow();
    const baseline = readVisualDocument('');
    expect(() =>
      writeVisualDocument(input, { ...baseline, debug: true }, baseline, new Set(['debug']))
    ).toThrow();
  }
);
test.each(['# keep\n', '', '---\n'])('accepts empty documents %s', (input) => {
  const saved = apply(input, () => ({ debug: true }));
  expect(parse(saved)).toEqual({ debug: true });
  if (input.startsWith('#')) expect(saved).toContain('# keep');
});

test('keeps aliases independent when changing a scalar or clearing its source', () => {
  const source = `routing:
  service-tier-policy: &tier force-fast
  priority-overrides:
    - { priority: 5, service-tier-policy: *tier } # scope
logs-retention-days: &days 3
usage-statistics-detail-retention-days: *days
`;
  for (const value of ['inherit', 'force-standard'] as const) {
    const result = apply(source, () => ({
      routingServiceTierPolicy: value,
      logsRetentionDays: '8',
    }));
    const next = readVisualDocument(result);
    expect(next.routingServiceTierPolicy).toBe(value);
    expect(next.routingPriorityOverrides[0].serviceTierPolicy).toBe('force-fast');
    expect(next.logsRetentionDays).toBe('8');
    expect(next.usageStatisticsDetailRetentionDays).toBe('3');
    expect(result).toContain('# scope');
  }
});

test('edits aliased settings without dropping siblings or changing their source templates', () => {
  const base = `transport: &s {keepalive-seconds: 5, custom: 9007199254740993}
admin: &m {allow-remote: false, future: 12}
media: &i {codex-model: first, keep: extra}
streaming: *s
remote-management: *m
images: *i
`;
  const output = apply(base, (v) => ({
    streaming: { ...v.streaming, bootstrapRetries: '1' },
    rmAllowRemote: true,
    images: { ...v.images, codexModel: 'next' },
  }));
  const result = parse(output);
  expect(result.streaming).toMatchObject({ 'keepalive-seconds': 5, 'bootstrap-retries': 1 });
  expect(result.transport).not.toHaveProperty('bootstrap-retries');
  expect(result.admin['allow-remote']).toBe(false);
  expect(result['remote-management']).toMatchObject({ 'allow-remote': true, future: 12 });
  expect(result.media['codex-model']).toBe('first');
  expect(result.images).toMatchObject({ 'codex-model': 'next', keep: 'extra' });
  expect(output.match(/9007199254740993/g)).toHaveLength(2);
});
test('clearing the last setting keeps root-level merges from restoring it', () => {
  const input =
    '<<: {routing: {service-tier-policy: force-fast}, debug: true, usage-statistics-enabled: true}\n';
  expect(readVisualDocument(input)).toMatchObject({
    debug: true,
    usageStatisticsEnabled: true,
    routingServiceTierPolicy: 'force-fast',
  });
  const output = apply(input, () => ({
    routingServiceTierPolicy: 'inherit',
    debug: false,
    usageStatisticsEnabled: false,
  }));
  expect(readVisualDocument(output)).toMatchObject({
    debug: false,
    usageStatisticsEnabled: false,
    routingServiceTierPolicy: 'inherit',
  });
});
test('clears a merged override while keeping its unrelated keys', () => {
  const input = `routing:
  priority-overrides:
    - priority: 1
      strategy: fill-first
      codex: {<<: {enforce-software-identity: true, custom: keep}}
`;
  const output = apply(input, (v) => ({
    routingPriorityOverrides: v.routingPriorityOverrides.map((r) => ({ ...r, codex: undefined })),
  }));
  expect(parse(output, { merge: true }).routing['priority-overrides'][0].codex).toEqual({
    custom: 'keep',
  });
});
