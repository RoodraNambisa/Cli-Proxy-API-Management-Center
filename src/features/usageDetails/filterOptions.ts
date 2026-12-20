import type { UsageAuthSummary } from '@/types';
import type { CredentialInfo } from '@/types/sourceInfo';
import type { SourceInfoMap } from '@/utils/sourceResolver';
import { normalizeUsageSourceId } from '@/utils/usage';
import {
  credentialIndex,
  credentialName,
  distinctNames,
  matchesCredential,
  readableName,
  sourceText,
  unnamedCredential,
} from './credentialLabels';
import { ALL_FILTER } from './requestDetailsQuery';
import type { RequestEventRow } from './rows';
import type { Choice } from './useDetailFilters';

type SourceIds = { bySource: ReadonlyMap<string, string>; last: number };

// Keep tokens for sources still in the page, either facet response, or the selection.
// Only the counter survives a replacement, so a stale cursor cannot target a new source.
export function indexSources(sources: ReadonlySet<string>, previous?: SourceIds): SourceIds {
  if (previous?.bySource.size === sources.size) {
    let unchanged = true;
    for (const raw of sources) {
      if (!previous.bySource.has(raw)) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return previous;
  }
  let last = previous?.last ?? 0;
  const bySource = new Map<string, string>();
  for (const raw of sources) {
    bySource.set(raw, previous?.bySource.get(raw) ?? '#' + ++last);
  }
  return { bySource, last };
}

type SourceOptions = {
  sources: ReadonlySet<string>;
  ids: ReadonlyMap<string, string>;
  rows: readonly Pick<RequestEventRow, 'sourceFilterValue' | 'source' | 'authIndex'>[];
  sourceInfoMap?: SourceInfoMap;
  selected?: Choice & { raw: string };
  search: string;
  all: string;
  fallback: string;
};

export function buildSourceOptions({
  sources,
  ids,
  rows,
  sourceInfoMap,
  selected,
  search,
  all,
  fallback,
}: SourceOptions) {
  const term = search.trim().toLowerCase();
  const labels = new Map<string, string | null>();
  const matchingRows = new Set<string>();
  for (const row of rows) {
    const raw = row.sourceFilterValue;
    if (!raw) continue;
    const previous = labels.get(raw);
    labels.set(raw, previous === undefined || previous === row.source ? row.source : null);
    if (term && row.authIndex.toLowerCase().includes(term)) matchingRows.add(raw);
  }

  const sourceValues = new Map<string, string>();
  const names = new Map<string, string>();
  for (const raw of sources) {
    if (!raw || !sourceInfoMap) continue;
    const key = normalizeUsageSourceId(raw);
    const text = sourceText(key, sourceInfoMap);
    const label =
      labels.get(raw) ||
      readableName(sourceInfoMap.bySource.get(key)?.displayName) ||
      (selected?.raw === raw && selected.label) ||
      text ||
      fallback;
    if (
      term &&
      !matchingRows.has(raw) &&
      ![label, key, text].some((value) => value.toLowerCase().includes(term))
    )
      continue;
    const id = ids.get(raw)!;
    sourceValues.set(id, raw);
    names.set(id, label);
  }
  const sourceOptions = [
    { value: ALL_FILTER, label: all },
    ...Array.from(distinctNames(names), ([value, label]) => ({ value, label })),
  ];
  // The trigger keeps the selected identity even when a query hides its option.
  const sourceFilter = selected ? (ids.get(selected.raw) ?? ALL_FILTER) : ALL_FILTER;
  return { sourceOptions, sourceValues, sourceFilter };
}

type CredentialOptions = {
  rows: readonly Pick<RequestEventRow, 'source' | 'sourceType' | 'authIndex' | 'sourceMasked'>[];
  authFileMap: ReadonlyMap<string, CredentialInfo>;
  channels?: ReadonlyMap<string, string>;
  summaries: readonly UsageAuthSummary[];
  remote: readonly UsageAuthSummary[];
  remoteFiltered?: boolean;
  selected?: Choice;
  search: string;
  all: string;
  fallback: string;
};

export function buildCredentialOptions({
  rows,
  authFileMap,
  channels,
  summaries,
  remote,
  remoteFiltered = false,
  selected,
  search,
  all,
  fallback,
}: CredentialOptions) {
  const term = search.trim().toLowerCase();
  const names = new Map<string, string>();
  const matching = new Set<string>();
  for (const group of [summaries, remote]) {
    // A parent channel or management ID can match without appearing in the child summary.
    const serverMatch = group === remote && remoteFiltered;
    for (const auth of group) {
      const id = credentialIndex(auth.auth_index ?? auth.authIndex);
      if (!id) continue;
      const name = channels?.get(id) || credentialName(auth) || authFileMap.get(id)?.name;
      if (name || !names.has(id)) names.set(id, name || '');
      if (term && (serverMatch || matchesCredential(auth, term))) matching.add(id);
    }
  }
  for (const row of rows) {
    const id = credentialIndex(row.authIndex);
    if (!id) continue;
    const name = names.get(id) || authFileMap.get(id)?.name;
    if (row.sourceMasked) {
      // Preserve the index without displacing a real name from another row.
      names.set(id, name || '');
      continue;
    }
    const hasAccount = row.source.includes('@') || /\.json$/i.test(row.source);
    const useSource = !!row.sourceType || hasAccount || id.length > 8;
    names.set(id, name || (useSource ? row.source : unnamedCredential(id, fallback)));
    if (term && row.source.toLowerCase().includes(term)) matching.add(id);
  }
  if (term) {
    channels?.forEach((name, id) => {
      if (name && (name.toLowerCase().includes(term) || id.toLowerCase().includes(term))) {
        names.set(id, name);
      }
    });
  }
  if (selected && !names.get(selected.value)) names.set(selected.value, selected.label);
  names.forEach((name, id) => {
    if (!name) names.set(id, unnamedCredential(id, fallback));
  });
  const options = [{ value: ALL_FILTER, label: all }];
  for (const [value, label] of distinctNames(names)) {
    if (
      !term ||
      matching.has(value) ||
      value.toLowerCase().includes(term) ||
      label.toLowerCase().includes(term)
    ) {
      options.push({ value, label });
    }
  }
  return options;
}
