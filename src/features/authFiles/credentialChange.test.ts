import { expect, it } from 'vitest';
import {
  normalizeAuthFileFieldsBatchResponse,
  normalizeBatchDeleteResponse,
} from '@/services/api/authFiles/batch';
import { credentialChanged } from './credentialChange';

it('preserves a selection conflict on its failed item without relying on a translated message', () => {
  const failed = [
    { name: 'one.json', error: 'example', status: 409, error_category: 'credential_changed' },
    { name: 'two.json', error: 'credential changed', status: 409 },
  ];
  const names = ['one.json', 'two.json', 'ok.json'];
  for (const result of [
    normalizeAuthFileFieldsBatchResponse({ failed }, names),
    normalizeBatchDeleteResponse({ failed, deleted: 1, files: ['ok.json'] }, names, 207),
  ]) {
    expect(result.files).toEqual(['ok.json']);
    expect(result.failed.map(credentialChanged)).toEqual([true, false]);
  }
  expect(credentialChanged({ status: 400, details: failed[0] })).toBe(false);
  expect(credentialChanged({ status: 409, details: failed[0] })).toBe(true);
});
