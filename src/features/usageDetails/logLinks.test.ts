import { expect, test } from 'vitest';
import { prefill } from '@/features/requestCapture/settings';
import { credentialCapturePath, modelCapturePath, requestLogPaths } from './logLinks';

test('round trips exact references through the capture form parser', () => {
  const model = '分组/gpt-v2:fast+1';
  const refs = { authIndex: '00017', model, requestId: 'a0123def' };
  const paths = requestLogPaths({
    request_id: refs.requestId,
    auth_index: refs.authIndex,
    __modelName: model,
  });
  expect(prefill(paths!.capture.split('?')[1])).toEqual(refs);
  expect(paths?.files).toBe('/logs?tab=files&request_id=a0123def');
  expect(prefill(modelCapturePath(model)!.split('?')[1])).toEqual({
    model,
    authIndex: '',
    requestId: '',
  });
});

test('never substitutes another identifier or broadens a rejected filter', () => {
  for (const value of [
    '',
    ' ',
    '-',
    '--------',
    'user@example.invalid',
    'sk-fixture',
    'AIzaFixture',
    'one,two',
    'one&model=two',
    'a'.repeat(257),
    'a'.repeat(64),
    'sha256:' + 'a'.repeat(32),
    'https://user:password',
    '𐐀'.repeat(130),
  ]) {
    expect(
      requestLogPaths({ request_id: value, auth_index: '001', __modelName: 'dev' })
    ).toBeUndefined();
    expect(credentialCapturePath(value)).toBeUndefined();
    expect(modelCapturePath(value)).toBeUndefined();
  }
  expect(credentialCapturePath(null)).toBeUndefined();
  expect(requestLogPaths({ request_id: 'a'.repeat(129), auth_index: '001' })).toBeUndefined();
  expect(credentialCapturePath('codex:apikey:private')).toBeUndefined();
  expect(credentialCapturePath('desk.json')).toBeUndefined();
  expect(modelCapturePath('org/sk-fixture')).toBeUndefined();
  expect(requestLogPaths({ request_id: 'beef1234', auth_index: '-', __modelName: '-' })).toEqual({
    capture: '/logs?tab=capture&request_id=beef1234',
    files: '/logs?tab=files&request_id=beef1234',
  });
});
