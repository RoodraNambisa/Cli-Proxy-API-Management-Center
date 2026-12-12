import { expect, it } from 'vitest';
import { buildAuthFileFieldsPatch } from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
it('clears a Vertex service account flag without affecting unrelated credentials', () => {
  const a = { stream_function_call_arguments: true };
  const b = { stream_function_call_arguments: false };
  expect(buildAuthFileFieldsPatch(a, b, false, false, false, true)).toEqual(b);
  expect(buildAuthFileFieldsPatch(a, b, false, false, false, false)).toEqual({});
});
