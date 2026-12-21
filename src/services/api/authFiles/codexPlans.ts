import type {
  CodexPlanTypeRefreshSummary,
  CodexPlanTypeRefreshResult,
  CodexPlanTypeRefreshTask,
  CodexPlanTypeRefreshMode,
} from '@/types/authFile';
import { isRecord, readNumberValue, readStringValue, readBooleanValue } from './parse';
import type {
  RawCodexPlanTypeRefreshSummary,
  RawCodexPlanTypeRefreshResult,
  RawCodexPlanTypeRefreshTask,
  AuthFileEntry,
} from './types';
import { type ApiClientConnectionSnapshot, apiClient } from '../client';
import type { OAuthStartResponse } from '../oauth';
import { codexTarget, validVerificationModel } from '@/domain/credentials/codexRenewal';

const EMPTY_CODEX_PLAN_TYPE_REFRESH_SUMMARY: CodexPlanTypeRefreshSummary = {
  eligible: 0,
  processed: 0,
  updated: 0,
  unchanged: 0,
  skipped: 0,
  failed: 0,
};

const normalizeCodexPlanTypeRefreshSummary = (payload: unknown): CodexPlanTypeRefreshSummary => {
  const source = isRecord(payload) ? (payload as RawCodexPlanTypeRefreshSummary) : {};

  return {
    eligible: readNumberValue(source.eligible) ?? 0,
    processed: readNumberValue(source.processed) ?? 0,
    updated: readNumberValue(source.updated) ?? 0,
    unchanged: readNumberValue(source.unchanged) ?? 0,
    skipped: readNumberValue(source.skipped) ?? 0,
    failed: readNumberValue(source.failed) ?? 0,
  };
};

const normalizeCodexPlanTypeRefreshResult = (
  payload: unknown
): CodexPlanTypeRefreshResult | null => {
  if (!isRecord(payload)) return null;
  const source = payload as RawCodexPlanTypeRefreshResult;
  const name = readStringValue(source.name);
  const status = readStringValue(source.status);
  if (!name || !status) return null;

  const result: CodexPlanTypeRefreshResult = {
    name,
    status,
  };

  const authId = readStringValue(source.auth_id ?? source.authId);
  if (authId) result.authId = authId;
  const planTypeBefore = readStringValue(source.plan_type_before ?? source.planTypeBefore);
  if (planTypeBefore) result.planTypeBefore = planTypeBefore;
  const planTypeAfter = readStringValue(source.plan_type_after ?? source.planTypeAfter);
  if (planTypeAfter) result.planTypeAfter = planTypeAfter;
  const httpStatus = readNumberValue(source.http_status ?? source.httpStatus);
  if (httpStatus !== undefined) result.httpStatus = httpStatus;
  const error = readStringValue(source.error);
  if (error) result.error = error;
  const category = readStringValue(source.error_category ?? source.errorCategory);
  if (category) result.errorCategory = category;

  return result;
};

const normalizeCodexPlanTypeRefreshTask = (payload: unknown): CodexPlanTypeRefreshTask => {
  const source = isRecord(payload) ? (payload as RawCodexPlanTypeRefreshTask) : {};
  const state = readStringValue(source.state) ?? 'idle';
  const paused = readBooleanValue(source.paused) ?? state === 'paused';
  const pauseRequested = readBooleanValue(source.pause_requested ?? source.pauseRequested) ?? false;
  const results = Array.isArray(source.results)
    ? (source.results
        .map((entry) => normalizeCodexPlanTypeRefreshResult(entry))
        .filter(Boolean) as CodexPlanTypeRefreshResult[])
    : [];
  const canRetryFailed =
    readBooleanValue(source.can_retry_failed ?? source.canRetryFailed) ??
    results.some(
      (result) => result.status === 'failed' && result.errorCategory !== 'credential_changed'
    );

  return {
    state,
    taskId: readStringValue(source.task_id ?? source.taskId),
    running: readBooleanValue(source.running) ?? state === 'running',
    paused,
    pauseRequested,
    mode: readStringValue(source.mode),
    canRetryFailed,
    startedAt: readStringValue(source.started_at ?? source.startedAt),
    finishedAt: readStringValue(source.finished_at ?? source.finishedAt),
    currentName: readStringValue(source.current_name ?? source.currentName),
    summary: normalizeCodexPlanTypeRefreshSummary(
      source.summary ?? EMPTY_CODEX_PLAN_TYPE_REFRESH_SUMMARY
    ),
    results,
  };
};

type PlanCommand = { signal?: AbortSignal; taskId?: string };

function planCommand({ signal, taskId }: PlanCommand) {
  return taskId ? { signal, params: { task_id: taskId } } : { signal };
}

// A busy task comes with a current snapshot. A rejected credential
// selection carries a problem instead and must not be treated as idle.
type PlanActionReply = CodexPlanTypeRefreshTask & { actionConflict?: true };

function planActionReply(response: { status: number; data: unknown }): PlanActionReply {
  const { status, data } = response;
  if (status !== 409) return normalizeCodexPlanTypeRefreshTask(data);
  if (!isRecord(data) || !readStringValue(data.state)) {
    throw Object.assign(new Error('Codex plan refresh conflict'), { status, details: data });
  }
  return { ...normalizeCodexPlanTypeRefreshTask(data), actionConflict: true };
}

export const codexRenewal = {
  async reauthorizeCodex(
    file: AuthFileEntry,
    options: { verify?: boolean; verifyModel?: string } = {},
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<OAuthStartResponse> {
    const target = codexTarget(file);
    if (!target) throw new TypeError('Invalid Codex OAuth target');
    const verify = options.verify === true && !file.disabled;
    const model = verify ? (options.verifyModel ?? '') : '';
    if (!validVerificationModel(model)) throw new TypeError('Invalid verification model');
    return apiClient.postAtConnection<OAuthStartResponse>(
      connection,
      '/auth-files/codex/reauthorize',
      { ...target, verify, ...(model.trim() ? { verify_model: model.trim() } : {}) },
      { params: { is_webui: true } }
    );
  },

  getCodexPlanTypeRefreshStatus: async (signal?: AbortSignal): Promise<CodexPlanTypeRefreshTask> =>
    normalizeCodexPlanTypeRefreshTask(
      await apiClient.get<RawCodexPlanTypeRefreshTask>('/auth-files/codex/plan-type-refresh', {
        signal,
      })
    ),

  startCodexPlanTypeRefresh: async (
    mode: CodexPlanTypeRefreshMode = 'all',
    command: PlanCommand = {}
  ): Promise<PlanActionReply> => {
    const response = await apiClient.requestRaw({
      url: '/auth-files/codex/plan-type-refresh',
      ...planCommand(command),
      method: 'POST',
      data: mode === 'all' ? undefined : { mode },
      validateStatus: (status) => status === 200 || status === 202 || status === 409,
    });

    return planActionReply(response);
  },

  controlCodexPlanTypeRefresh: async (
    action: 'pause' | 'resume',
    command: PlanCommand = {}
  ): Promise<PlanActionReply> => {
    const response = await apiClient.requestRaw({
      url: '/auth-files/codex/plan-type-refresh',
      ...planCommand(command),
      method: 'PATCH',
      data: { action },
      validateStatus: (status) => status === 200 || status === 202 || status === 409,
    });

    return planActionReply(response);
  },

  clearCodexPlanTypeRefreshStatus: async (command: PlanCommand = {}): Promise<PlanActionReply> => {
    const response = await apiClient.requestRaw({
      url: '/auth-files/codex/plan-type-refresh',
      ...planCommand(command),
      method: 'DELETE',
      validateStatus: (status) => status === 200 || status === 409,
    });

    return planActionReply(response);
  },
};
