import { ProviderSubmission } from './submission';
import { useLayoutEffect, useRef, useState, useMemo } from 'react';
import type { TFunction } from 'i18next';
import type { ModelEntry } from '@/components/ui/modelInputListUtils';
import { authFilesApi, type ModelProbeResult } from '@/services/api/authFiles';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { ModelInfo } from '@/utils/models';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { channelError, channelPatch, type ChannelCapabilities } from './channelSubmission';
import type { ChannelEditorDraft } from './useChannelEditorDraft';

function useChannelCommand(t: TFunction) {
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => () => controller.current?.abort(), []);

  const execute = async (operation: (signal: AbortSignal) => Promise<void>) => {
    // The ref also covers a second click before React commits the disabled state.
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError('');
    try {
      await operation(abort.signal);
    } catch (err) {
      if (!abort.signal.aborted) setError(channelError(err, t));
    } finally {
      controller.current = null;
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  return { busy, error, execute, setError };
}

// A single upstream name can have multiple aliases with different settings.
// Retain their original order and row identities, including undiscovered rows.
export function applyCatalog(
  entries: ModelEntry[],
  catalog: ModelInfo[],
  chosen: ReadonlySet<string>
) {
  const discovered = new Set(catalog.map((item) => item.name));
  const next = entries.filter((model) => {
    const name = model.name.trim();
    return !discovered.has(name) || chosen.has(name);
  });
  const existing = new Set(next.map((model) => model.name.trim()));
  for (const name of discovered) {
    if (chosen.has(name) && !existing.has(name)) next.push({ name, alias: '' });
  }
  return next;
}

type Actions = {
  connection: ApiClientConnectionSnapshot;
  capabilities: ChannelCapabilities;
  onSaved: () => void;
  onClose: () => void;
  t: TFunction;
};

type OperationDraft = Pick<
  ChannelEditorDraft,
  | 'targetId'
  | 'detail'
  | 'kind'
  | 'values'
  | 'models'
  | 'modelEntries'
  | 'setScope'
  | 'missingName'
  | 'child'
  | 'loadTarget'
>;

export function useChannelOperations(
  {
    targetId,
    detail,
    kind,
    values,
    models,
    modelEntries,
    setScope,
    missingName,
    child,
    loadTarget,
  }: OperationDraft,
  { connection, capabilities, onSaved, onClose, t }: Actions
) {
  const { busy, error, setError, execute } = useChannelCommand(t);
  const { submission } = useMemo(
    () => ({ id: targetId, submission: new ProviderSubmission() }),
    [targetId]
  );
  const discoveryCache = useRef<{ signature: string; at: number; models: ModelInfo[] } | undefined>(
    undefined
  );
  const [catalog, setCatalog] = useState<ModelInfo[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [testModel, setTestModel] = useState('');
  const [testResult, setTestResult] = useState<ModelProbeResult>();

  const changeTarget = (next: string) => {
    if (next === targetId) return;
    setTestModel('');
    setTestResult(undefined);
    setError('');
    setCatalog([]);
    setChosen(new Set());
    loadTarget(next);
  };

  const save = () =>
    execute(async (signal) => {
      const patch = channelPatch(values, capabilities, missingName, t);
      await submission.send(() =>
        detail
          ? providerCredentialsApi.save(detail, patch, connection, signal)
          : providerCredentialsApi.create(kind, patch, connection, signal)
      );
      if (!signal.aborted) {
        onSaved();
        onClose();
      }
    });

  const addKey = () =>
    void execute(async (signal) => {
      if (!detail?.is_parent) return;
      const result = await submission.send(() =>
        providerCredentialsApi.create(
          'openai',
          { 'api-key': child.newKey.trim(), 'channel-name': child.newKeyName.trim() },
          connection,
          signal,
          detail
        )
      );
      if (!signal.aborted) {
        changeTarget(result.id);
        onSaved();
      }
    });

  const discover = () =>
    execute(async (signal) => {
      const signature = JSON.stringify([
        targetId,
        detail?.revision,
        kind,
        values.priority,
        ...['api-key', 'base-url', 'proxy-url', 'models-endpoint', 'headers'].map(
          (key) => values[key]
        ),
      ]);
      const cached = discoveryCache.current;
      const found =
        cached?.signature === signature && Date.now() - cached.at < 60_000
          ? cached.models
          : await providerCredentialsApi.discover(targetId, { kind, values }, connection, signal);
      if (!signal.aborted) {
        discoveryCache.current = { signature, at: Date.now(), models: found };
        setCatalog(found);
        setChosen(new Set(models.map((m) => String(m.name ?? '').trim())));
      }
    });

  const applySelection = () => setScope('selected', applyCatalog(modelEntries, catalog, chosen));
  const test = () =>
    execute(async (signal) => {
      if (!targetId || !testModel) return;
      const protocol = kind === 'codex' || kind === 'meta' ? 'responses' : 'chat';
      const result = await authFilesApi.probeModel(
        { name: targetId, model: testModel, protocol, stream: true, prompt: 'Reply OK.' },
        connection,
        signal
      );
      if (!signal.aborted) setTestResult(result);
    });

  return {
    busy,
    error,
    changeTarget,
    save,
    addKey,
    discovery: { discover, catalog, chosen, setChosen, applySelection },
    probe: { testModel, setTestModel, testResult, test },
  };
}

export type ChannelOperations = ReturnType<typeof useChannelOperations>;
