import { expect, it, vi } from 'vitest';
import { newGuardRule } from '@/utils/codexResponseGuard';
import { readVisualDraft } from './read';

it('keeps nested editable fields independent between documents', () => {
  const left = readVisualDraft('').values;
  const right = readVisualDraft('').values;
  const shared: string[] = [];
  function walk(a: unknown, b: unknown, path: string) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return;
    if (a === b && !Object.isFrozen(a)) shared.push(path);
    for (const [key, value] of Object.entries(a)) {
      walk(value, (b as Record<string, unknown>)[key], path + '.' + key);
    }
  }
  walk(left, right, 'draft');
  expect(shared).toEqual([]);
});

it('assigns independent rule identifiers when randomUUID is unavailable', () => {
  vi.stubGlobal('crypto', {});
  try {
    const first = newGuardRule();
    expect(first.id).toBeTruthy();
    expect(newGuardRule().id).not.toEqual(first.id);
  } finally {
    vi.unstubAllGlobals();
  }
});
