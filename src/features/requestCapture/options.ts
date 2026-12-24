import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { credentialText, useCredentialNames } from '@/features/credentialNames/names';
import { createBoardApi } from '@/services/api/routing';
import { defaultQuery } from '@/domain/routing/types';
import type { CaptureApi } from './api';
import { validCredential, validKeyRef } from '@/domain/requestCapture/settings';

type Labels = ReadonlyMap<string, string>;

const tail = (id: string) => (id.length > 8 ? '…' + id.slice(-6) : id);

// Add a short ID only when a label is ambiguous. Two IDs may share a tail.
function distinguish(names: Labels) {
  const counts = new Map<string, number>();
  const tails = new Map<string, number>();
  for (const [id, name] of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    tails.set(tail(id), (tails.get(tail(id)) ?? 0) + 1);
  }
  const labels = new Map<string, string>();
  for (const [id, name] of names) {
    const suffix = tail(id);
    const short = tails.get(suffix) === 1 ? suffix : id.slice(0, 4) + suffix;
    labels.set(id, counts.get(name) === 1 ? name : name === suffix ? short : name + ' · ' + short);
  }
  return labels;
}

export function selectedKeyLabels(ids: string[], labels?: Labels) {
  return distinguish(new Map(ids.map((id) => [id, labels?.get(id) || tail(id)])));
}

export function useCredentialLabels(indexes: readonly (string | undefined)[], api: CaptureApi) {
  const ids = useMemo(
    () => [...new Set(indexes.filter((id): id is string => !!id && validCredential(id)))],
    [indexes]
  );
  const names = useCredentialNames(ids, api.connection);
  return useMemo(
    () => distinguish(new Map(ids.map((id) => [id, credentialText(id, names)]))),
    [ids, names]
  );
}

type PreviewOptions = { models: string[]; keys: Labels };

export function useCaptureOptions(api: CaptureApi, active: boolean) {
  const [preview, setPreview] = useState<PreviewOptions>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    return () => {
      request.current?.abort();
      request.current = null;
      setLoading(false);
    };
  }, [active]);
  const load = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    setFailed(false);
    try {
      // Only the routing preview supplies public key metadata. No capture headers.
      const view = await createBoardApi(api.connection).overview(
        defaultQuery,
        new Map(),
        null,
        signal
      );
      if (signal.aborted) return;
      const names = new Map<string, string>();
      for (const { id, name } of view.keys) {
        if (!validKeyRef(id)) continue;
        const label = name?.trim();
        names.set(id, label && !/^[0-9a-f]{32,}$/i.test(label) ? label : tail(id));
      }
      setPreview({ models: view.models, keys: distinguish(names) });
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  };
  const loadSessionKeys = () => {
    if (!preview && !failed && api.settings()?.filters.key_refs.length) void load();
  };
  return { preview, load, loadSessionKeys, loading, failed };
}

export type CaptureOptions = ReturnType<typeof useCaptureOptions>;
