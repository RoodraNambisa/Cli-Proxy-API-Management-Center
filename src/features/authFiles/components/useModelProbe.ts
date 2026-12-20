import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '@/services/api/client';
import {
  authFilesApi,
  type ModelProbeRequest,
  type ModelProbeResult,
} from '@/services/api/authFiles';
import { normalizeGrokBaseUrl } from '@/utils/grokUpstream';
import { useCodexStateAcquisition } from '../hooks/useCodexStateAcquisition';

type ProbeState = {
  state: 'queued' | 'running' | 'success' | 'failed' | 'cancelled';
  result?: ModelProbeResult;
  error?: string;
};

export type ProbeFeatures = {
  cookieSupported: boolean;
  autoCookieEnabled: boolean;
  guardSupported: boolean;
};

type ProbeOptions = {
  protocol: string;
  prompt: string;
  requestBody: string;
  maxTokens: string;
  reasoningEffort: string;
  stream: boolean;
  stateMode: NonNullable<ModelProbeRequest['codex_state']>['mode'];
  customState: string;
  guardMode: NonNullable<ModelProbeRequest['codex_response_guard']>;
  cookieMode: NonNullable<ModelProbeRequest['codex_cookie']>['mode'];
  upstream: string;
  customURL: string;
};

function initialOptions(provider: string): ProbeOptions {
  return {
    protocol: ['codex', 'xai', 'meta'].includes(provider) ? 'responses' : 'chat',
    prompt: '',
    requestBody: '',
    maxTokens: '',
    reasoningEffort: '',
    stream: false,
    stateMode: 'auto',
    customState: '',
    guardMode: 'off',
    cookieMode: 'configured',
    upstream: 'configured',
    customURL: '',
  };
}

function useProbeRequest(
  fileName: string,
  provider: string,
  options: ProbeOptions,
  { cookieSupported, autoCookieEnabled, guardSupported }: ProbeFeatures
) {
  const {
    protocol,
    prompt,
    requestBody,
    maxTokens,
    reasoningEffort,
    stream,
    stateMode,
    customState,
    guardMode,
    cookieMode,
    upstream,
    customURL,
  } = options;
  const effectiveCookieMode =
    autoCookieEnabled && (cookieMode === 'managed' || cookieMode === 'candidate')
      ? 'configured'
      : cookieMode;
  const normalizedURL = useMemo(() => normalizeGrokBaseUrl(customURL), [customURL]);
  const invalidURL = provider === 'xai' && upstream === 'custom' && !normalizedURL;
  const temporary = useMemo(() => {
    if (!requestBody.trim()) return { body: undefined, invalid: false };
    try {
      const body: unknown = JSON.parse(requestBody);
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        new TextEncoder().encode(requestBody).length > 65536
      )
        return { body: undefined, invalid: true };
      return { body: body as Record<string, unknown>, invalid: false };
    } catch {
      return { body: undefined, invalid: true };
    }
  }, [requestBody]);
  const probeBody = useMemo(() => {
    if (!reasoningEffort) return temporary.body;
    const body = { ...temporary.body };
    if (protocol === 'responses') {
      const reasoning = body.reasoning;
      if (reasoning === undefined) body.reasoning = { effort: reasoningEffort };
      else if (reasoning && typeof reasoning === 'object' && !Array.isArray(reasoning)) {
        body.reasoning = { effort: reasoningEffort, ...reasoning };
      }
    } else if (!Object.prototype.hasOwnProperty.call(body, 'reasoning_effort')) {
      body.reasoning_effort = reasoningEffort;
    }
    return body;
  }, [temporary.body, reasoningEffort, protocol]);
  const outputLimit = maxTokens.trim() ? Number(maxTokens) : undefined;
  const invalidLimit =
    outputLimit !== undefined &&
    (!/^\d+$/.test(maxTokens.trim()) || outputLimit < 1 || outputLimit > 32768);
  const invalidPrompt = useMemo(() => new TextEncoder().encode(prompt).length > 16384, [prompt]);
  const invalidState =
    provider === 'codex' &&
    stateMode === 'custom' &&
    !/^[\x21-\x7e]{1,8192}$/.test(customState.trim());
  const invalidRequest =
    invalidURL ||
    temporary.invalid ||
    invalidLimit ||
    invalidPrompt ||
    invalidState ||
    (effectiveCookieMode !== 'configured' && !cookieSupported);

  const requestFor = (model: string): ModelProbeRequest => ({
    name: fileName,
    model,
    protocol,
    stream,
    ...(prompt.trim() ? { prompt } : {}),
    ...(outputLimit !== undefined ? { max_output_tokens: outputLimit } : {}),
    ...(probeBody ? { request_body: probeBody } : {}),
    ...(provider === 'codex'
      ? {
          ...(cookieSupported ? { codex_cookie: { mode: effectiveCookieMode } } : {}),
          ...(guardSupported ? { codex_response_guard: guardMode } : {}),
          codex_state: {
            mode: stateMode,
            ...(stateMode === 'custom' ? { 'x-codex-turn-state': customState.trim() } : {}),
          },
        }
      : {}),
    ...(provider === 'xai' ? { upstream: upstream === 'custom' ? normalizedURL! : upstream } : {}),
  });

  return {
    requestFor,
    invalidRequest,
    validation: {
      invalidURL,
      invalidPrompt,
      invalidState,
      invalidLimit,
      invalidJSON: temporary.invalid,
    },
    effectiveCookieMode,
  };
}

function useProbeQueue(
  requestFor: (model: string) => ModelProbeRequest,
  invalidRequest: boolean,
  acquiring: boolean
) {
  const [running, setRunning] = useState(false);
  const busy = running || acquiring;
  const [results, setResults] = useState<Record<string, ProbeState>>({});
  const [detailModel, setDetailModel] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useLayoutEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    []
  );

  const cancel = () => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    setResults((current) =>
      Object.fromEntries(
        Object.entries(current).map(([model, value]) => [
          model,
          value.state === 'running' || value.state === 'queued' ? { state: 'cancelled' } : value,
        ])
      )
    );
  };

  const resetResults = () => {
    setResults({});
    setDetailModel(null);
  };
  const run = async (targets: string[]) => {
    if (controller.current || busy || !targets.length || invalidRequest) return;
    const abort = new AbortController();
    controller.current = abort;
    const isCurrent = () => controller.current === abort && !abort.signal.aborted;
    const connection = apiClient.captureConnection();
    setRunning(true);
    setDetailModel(null);
    setResults((current) => ({
      ...current,
      ...Object.fromEntries(targets.map((model) => [model, { state: 'queued' as const }])),
    }));
    try {
      for (const model of targets) {
        if (!isCurrent()) break;
        setResults((current) => ({ ...current, [model]: { state: 'running' } }));
        try {
          const result = await authFilesApi.probeModel(requestFor(model), connection, abort.signal);
          if (!isCurrent()) break;
          setResults((current) => ({
            ...current,
            [model]: { state: result.success ? 'success' : 'failed', result },
          }));
        } catch (error) {
          if (!isCurrent()) break;
          setResults((current) => ({
            ...current,
            [model]: {
              state: 'failed',
              error: error instanceof Error ? error.message : String(error),
            },
          }));
        }
      }
    } finally {
      if (isCurrent()) {
        controller.current = null;
        setRunning(false);
      }
    }
  };

  return { busy, running, results, run, cancel, resetResults, detailModel, setDetailModel };
}

export function useModelProbe(fileName: string, provider: string, features: ProbeFeatures) {
  const [options, setOptions] = useState(() => initialOptions(provider));
  const { requestFor, invalidRequest, validation, effectiveCookieMode } = useProbeRequest(
    fileName,
    provider,
    options,
    features
  );
  const stateAcquisition = useCodexStateAcquisition(fileName);
  const cookieAcquisition = useCodexStateAcquisition(fileName, 'cookie-only');
  const acquiring = Boolean(stateAcquisition.pending || cookieAcquisition.pending);
  const { busy, running, results, run, cancel, resetResults, detailModel, setDetailModel } =
    useProbeQueue(requestFor, invalidRequest, acquiring);
  const change = (patch: Partial<ProbeOptions>) => {
    setOptions((current) => ({ ...current, ...patch }));
    // Guard mode applies to the next probe and keeps the previous diagnostic visible.
    if (patch.guardMode === undefined) resetResults();
  };
  const canAcquireCookie =
    provider === 'codex' && features.cookieSupported && !features.autoCookieEnabled;
  const acquireState = async (model: string, strategy: 'state' | 'cookie-only' = 'state') => {
    if (busy) return;
    setDetailModel(null);
    const cookie = strategy === 'cookie-only';
    if (cookie && !canAcquireCookie) return;
    if (await (cookie ? cookieAcquisition : stateAcquisition).acquire(model)) {
      change({
        stateMode: cookie ? 'none' : 'acquired',
        cookieMode: cookie ? 'candidate' : 'configured',
      });
    }
  };
  const stopAcquisition = () => {
    stateAcquisition.stop();
    cookieAcquisition.stop();
  };

  return {
    form: { provider, options, features, busy, change, validation, effectiveCookieMode },
    tests: { busy, invalidRequest, running, results, run, cancel },
    details: { detailModel, setDetailModel },
    acquisition: {
      stateAcquisition,
      cookieAcquisition,
      canAcquireCookie,
      acquireState,
      stopAcquisition,
    },
  };
}

export type ModelProbe = ReturnType<typeof useModelProbe>;
