import { SearchCursor } from '@codemirror/search';
import type { Text } from '@codemirror/state';

export function findYamlMatch(
  doc: Text,
  query: string,
  from: number,
  direction: 'next' | 'prev',
  selected = false
) {
  if (!query) return { current: 0, total: 0 };
  const matches = new SearchCursor(doc, query, 0, doc.length, (s) => s.toLowerCase());
  type Match = { from: number; to: number; current: number };
  let first: Match | undefined;
  let last: Match | undefined;
  let choice: Match | undefined;
  let total = 0;
  // Retain only candidates for the selection and wrap-around.
  while (!matches.nextOverlapping().done) {
    const hit = { ...matches.value, current: ++total };
    first ??= hit;
    last = hit;
    if (direction === 'next') {
      if (hit.from > from || (!selected && hit.from === from)) choice ??= hit;
    } else if (hit.from < from) choice = hit;
  }
  choice ??= direction === 'next' ? first : last;
  return { match: choice, current: choice?.current ?? 0, total };
}
