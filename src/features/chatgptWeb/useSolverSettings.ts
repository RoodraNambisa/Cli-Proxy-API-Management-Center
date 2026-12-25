import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chatGptWebApi } from '@/services/api';
import { isConfigConflict } from '@/services/api/configVersion';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { validSentinelAccessPath } from './sentinelRemote';
import { readCompatibilityDraft, toCompatibilityDraft } from './sentinelCompatibility';
import type { SentinelSolverConfig, SentinelSolverSnapshot } from '@/types/sentinelCompute';

export const numericFields = [
  ['go-workers', 0, 0, 4096],
  ['queue-size', 64, 0, 65536],
  ['max-sessions', 128, 1, 65536],
  ['memory-budget-mib', 512, 256, 1048576],
  ['sdk-workers', 0, 0, 4096],
  ['sdk-queue-size', 32, 0, 1024],
  ['sdk-cache-versions', 3, 1, 5],
  ['session-idle-seconds', 120, 60, 3600],
  ['drain-timeout-seconds', 120, 1, 3600],
] as const;
const normalize = (config: SentinelSolverConfig): SentinelSolverConfig => ({
  ...Object.fromEntries(numericFields.map(([key, fallback]) => [key, config[key] ?? fallback])),
  ...config,
  'access-path': config['access-path'] || '/v1/sentinel',
  'api-keys': config['api-keys'] ?? [],
});

type Action =
  | { kind: 'load' | 'status' }
  | { kind: 'save'; etag?: string; config: SentinelSolverConfig; baseline: string };

export function useSolverSettings() {
  const requests = useManagementRequest();
  const activeEdit = useRef<typeof requests | null>(null);
  const initialized = useRef(false);
  const [etag, setTag] = useState<string>();
  const versioned = useRef(false);
  const [saveBlock, setSaveBlock] = useState<
    '' | 'config_management.version_conflict' | 'config_management.panel_saved_refresh_failed'
  >('');
  useLayoutEffect(
    () => () => {
      if (activeEdit.current === requests) activeEdit.current = null;
    },
    [requests]
  );
  const [status, setStatus] = useState<SentinelSolverSnapshot['status']>();
  const [draft, setDraft] = useState<SentinelSolverConfig | null>(null);
  const [saved, setSaved] = useState('');
  const [rules, setRules] = useState(toCompatibilityDraft());
  const [pending, setPending] = useState<typeof requests>();
  const busy = pending === requests;
  const [message, setMessage] = useState('');

  const dirty = draft !== null && saved !== JSON.stringify({ config: draft, rules });
  const validRules = readCompatibilityDraft(rules);
  const valid =
    draft &&
    validRules &&
    numericFields.every(
      ([key, , min, max]) =>
        Number.isSafeInteger(draft[key]) && draft[key]! >= min && draft[key]! <= max
    ) &&
    (!draft.enabled ||
      (draft['api-keys']?.length && draft['api-keys'].every((key) => key.trim()))) &&
    validSentinelAccessPath(draft['access-path'] ?? '');
  const canSave = !busy && dirty && !!valid && !saveBlock;
  const update = (patch: Partial<SentinelSolverConfig>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  // A status update must not supersede an initial read or a save. A confirmed
  // write and the subsequent refresh have separate failure semantics.
  const perform = useCallback(
    async (action: Action) => {
      if (activeEdit.current === requests) return;
      const operation = requests.begin(action.kind === 'status' ? 'exclusive' : 'replace');
      if (!operation) return;
      const reset = action.kind !== 'status' || !initialized.current;
      if (reset) {
        activeEdit.current = requests;
        setPending(requests);
      }
      let accepted = false;
      try {
        if (action.kind === 'save') {
          const written = await chatGptWebApi.patchSentinelSolver(
            action.config,
            action.etag,
            operation.signal
          );
          if (!operation.current()) return;
          accepted = true;
          versioned.current ||= !!written;
          setTag(written);
          setSaveBlock(
            versioned.current && !written ? 'config_management.panel_saved_refresh_failed' : ''
          );
          setSaved(action.baseline);
          setMessage('sentinel_compute.saved');
        }
        const next = await chatGptWebApi.getSentinelSolver(operation.signal);
        if (!operation.current()) return;
        setStatus(next.status);
        if (!reset) return;
        // A status-only read cannot clear a conflict. Once this login has
        // received a version, never replace the draft with an untagged read.
        if (versioned.current && !next.etag) {
          if (accepted) setSaveBlock('config_management.panel_saved_refresh_failed');
          else setMessage('sentinel_compute.load_failed');
          return;
        }
        versioned.current ||= !!next.etag;
        const normalized = normalize(next.config);
        const compatibility = toCompatibilityDraft(next.config['go-vm-compatibility']);
        setTag(next.etag);
        setSaveBlock('');
        setDraft(normalized);
        setRules(compatibility);
        initialized.current = true;
        setSaved(JSON.stringify({ config: normalized, rules: compatibility }));
        if (!accepted) setMessage('');
      } catch (error) {
        if (!operation.current()) return;
        if (action.kind === 'save' && !accepted && isConfigConflict(error)) {
          setSaveBlock('config_management.version_conflict');
          return;
        }
        if (action.kind !== 'save') setMessage('sentinel_compute.load_failed');
        else
          setMessage(
            accepted ? 'sentinel_compute.saved_refresh_failed' : 'sentinel_compute.save_failed'
          );
      } finally {
        if (operation.finish() && reset) {
          activeEdit.current = null;
          setPending(undefined);
        }
      }
    },
    [requests]
  );
  const refresh = useCallback(() => perform({ kind: 'status' }), [perform]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useHeaderRefresh(refresh, !busy);
  const save = () => {
    if (!draft || !canSave || !validRules) return;
    return perform({
      kind: 'save',
      etag,
      config: { ...draft, 'go-vm-compatibility': validRules },
      baseline: JSON.stringify({ config: draft, rules }),
    });
  };
  return {
    draft,
    rules,
    setRules,
    busy,
    valid,
    canSave,
    update,
    status,
    message: saveBlock || message,
    blocked: !!saveBlock,
    refresh,
    save,
    reload: () => perform({ kind: 'load' }),
  };
}
