import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';

it.each(['', 'trusted-proxies: []', 'trusted-proxies: [192.0.2.8]'])(
  'preserves the trusted proxy setting %j when saving other settings',
  (proxies) => {
    const yaml = `port: 8317\n${proxies}\n`;
    const base = readVisualDocument(yaml);
    const next = { ...base, debug: true, network: { ...base.network, body: '4096' } };
    const saved = writeVisualDocument(yaml, next, base, new Set(['debug', 'network']));
    expect(parse(saved)).toStrictEqual({
      ...parse(yaml),
      debug: true,
      'max-request-body-bytes': 4096,
    });
  }
);

it('writes an explicit empty list when the user clears a manual proxy list', () => {
  const yaml = 'trusted-proxies: [192.0.2.8]\n';
  const base = readVisualDocument(yaml);
  const next = { ...base, network: { ...base.network, proxies: '' } };
  const saved = writeVisualDocument(yaml, next, base, new Set(['network']));
  expect(parse(saved)).toStrictEqual({ 'trusted-proxies': [] });
});
