import { Text } from '@codemirror/state';
import { expect, test } from 'vitest';
import { findYamlMatch } from '@/features/config/sourceSearch';
test('finds the first and adjacent matches at the caret and wraps in either direction', () => {
  const doc = Text.of(['keyKey', 'key']);
  expect(findYamlMatch(doc, 'Key', 0, 'next')).toMatchObject({
    current: 1,
    total: 3,
    match: { from: 0, to: 3 },
  });
  expect(findYamlMatch(doc, 'Key', 0, 'next', true)).toMatchObject({
    current: 2,
    total: 3,
    match: { from: 3 },
  });
  expect(findYamlMatch(doc, 'Key', 3, 'next')).toMatchObject({ current: 2, total: 3 });
  expect(findYamlMatch(doc, 'Key', 7, 'next', true)).toMatchObject({ current: 1, total: 3 });
  expect(findYamlMatch(doc, 'Key', 0, 'prev')).toMatchObject({
    current: 3,
    total: 3,
    match: { from: 7 },
  });
});
test('handles literal brackets, overlapping matches and Unicode positions', () => {
  const doc = Text.of(['İ key[0] 键', 'aaaa']);
  expect(findYamlMatch(doc, 'key[0]', 0, 'next')).toMatchObject({
    match: { from: 2, to: 8 },
    total: 1,
  });
  expect(findYamlMatch(doc, 'aa', 0, 'next')).toMatchObject({ total: 3 });
  expect(findYamlMatch(doc, '', 0, 'prev')).toEqual({ current: 0, total: 0 });
  expect(findYamlMatch(doc, 'missing', 0, 'next').total).toBe(0);
});
