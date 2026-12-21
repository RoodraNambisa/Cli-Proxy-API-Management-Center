import { useEffect, useMemo, useState } from 'react';
import type { LiveLogQuery } from '@/services/api/liveLogs';
import type { ParsedLogLine } from '@/features/logViewer/runtime/logTypes';
import type { emptyLiveFilters } from '@/features/logViewer/runtime/useLogFilters';

type Fields = typeof emptyLiveFilters;
const levels = new Set(['panic', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']);
const normalizeLevel = (value: string) =>
  value.split(',').map((part) =>
    part
      .trim()
      .toLowerCase()
      .replace(/^warning$/, 'warn')
  );

export function liveFilterErrors(fields: Fields) {
  return {
    level:
      fields.level.trim() && normalizeLevel(fields.level).some((level) => !levels.has(level))
        ? 'console_overview.invalid_level'
        : undefined,
    status:
      fields.status && !/^[1-5]\d{2}$/.test(fields.status)
        ? 'console_overview.invalid_status'
        : undefined,
  };
}

export function useLiveQuery(fields: Fields, search: string, hideManagement: boolean) {
  const draft = useMemo(() => {
    const errors = liveFilterErrors(fields);
    return {
      valid: !errors.level && !errors.status,
      query: {
        level: normalizeLevel(fields.level).join(','),
        provider: fields.provider.trim(),
        requestId: fields.requestId.trim(),
        authIndex: fields.authIndex.trim(),
        stage: fields.stage.trim(),
        code: fields.code.trim(),
        method: fields.method.trim().toUpperCase(),
        path: fields.path.trim(),
        status: fields.status || undefined,
        contains: search.trim(),
        hideManagement,
      } satisfies LiveLogQuery,
    };
  }, [fields, search, hideManagement]);
  const [query, setQuery] = useState(draft.query);
  const cleared = !search.trim() && Object.values(fields).every((value) => !value.trim());
  useEffect(() => {
    if (!draft.valid || draft.query === query) return;
    const timer = window.setTimeout(() => setQuery(draft.query), cleared ? 0 : 250);
    return () => window.clearTimeout(timer);
  }, [draft, query, cleared]);

  return {
    query: cleared ? draft.query : query,
    local: draft.valid ? draft.query : query,
    apply: () => {
      if (draft.valid) setQuery(draft.query);
    },
  };
}

// Paused streams retain parsed events. Match the server's exact fields and path substring.
export function matchesLiveFilters(line: ParsedLogLine, query: LiveLogQuery): boolean {
  if (query.level && (!line.level || !query.level.split(',').includes(line.level))) return false;
  if (query.requestId && line.requestId !== query.requestId) return false;
  if (query.status && Number(query.status) !== line.statusCode) return false;
  if (query.path && !line.path?.includes(query.path)) return false;
  for (const key of ['provider', 'authIndex', 'stage', 'code', 'method'] as const) {
    if (query[key] && line[key]?.toLowerCase() !== query[key].toLowerCase()) return false;
  }
  return true;
}
