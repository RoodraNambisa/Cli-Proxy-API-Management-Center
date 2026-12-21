import { assertNotAborted } from '@/services/api/requestSignal';
import type {
  CodexRateLimitResetCredit,
  CodexQuotaWindow,
  AuthFileItem,
  CodexUsagePayload,
  CodexUsageWindow,
  CodexRateLimitInfo,
} from '@/types';
import {
  resolveCodexChatgptAccountId,
  resolveCodexPlanType,
  formatCodexResetLabel,
  normalizeNumberValue,
  normalizeStringValue,
  CODEX_RATE_LIMIT_RESET_CREDITS_URL,
  normalizeCodexResetCreditsPayload,
  CODEX_REQUEST_HEADERS,
  CODEX_USAGE_URL,
  createStatusError,
  parseCodexUsagePayload,
  normalizePlanType,
  CODEX_RATE_LIMIT_RESET_CREDITS_CONSUME_URL,
} from '@/utils/quota';
import { authFilesApi, getApiCallErrorMessage } from '@/services/api';
import type { TFunction } from 'i18next';
import { requestQuota } from './shared';
import { normalizeAuthIndex } from '@/utils/usage';

const CODEX_RESET_CREDITS_REQUEST_TIMEOUT_MS = 8000;

export type CodexResetCreditsData = {
  availableCount: number | null;
  credits: CodexRateLimitResetCredit[];
  error: string;
};

export type CodexQuotaData = {
  observedAtMs?: number;
  planType: string | null;
  windows: CodexQuotaWindow[];
  resetCreditsData?: CodexResetCreditsData;
  refreshError?: string;
};

type CodexAuthFileDetails = {
  accountId: string | null;
  planType: string | null;
};

const resolveCodexAuthFileDetails = async (
  file: AuthFileItem,
  signal?: AbortSignal
): Promise<CodexAuthFileDetails> => {
  assertNotAborted(signal);
  const accountIdFromList = resolveCodexChatgptAccountId(file);
  const planTypeFromList = resolveCodexPlanType(file);
  if (accountIdFromList && planTypeFromList) {
    return { accountId: accountIdFromList, planType: planTypeFromList };
  }

  try {
    const authFileJson = signal
      ? await authFilesApi.downloadJsonObject(file.name, signal)
      : await authFilesApi.downloadJsonObject(file.name);
    const fullFile = { name: file.name, ...authFileJson } as AuthFileItem;
    return {
      accountId: accountIdFromList ?? resolveCodexChatgptAccountId(fullFile),
      planType: planTypeFromList ?? resolveCodexPlanType(fullFile),
    };
  } catch {
    assertNotAborted(signal);
    return { accountId: accountIdFromList, planType: planTypeFromList };
  }
};

const buildCodexQuotaWindows = (
  payload: CodexUsagePayload,
  t: TFunction,
  observedAtMs: number
): CodexQuotaWindow[] => {
  const FIVE_HOUR_SECONDS = 18000;
  const WEEK_SECONDS = 604800;
  const WINDOW_META = {
    codeFiveHour: { id: 'five-hour', labelKey: 'codex_quota.primary_window' },
    codeWeekly: { id: 'weekly', labelKey: 'codex_quota.secondary_window' },
    codeReviewFiveHour: {
      id: 'code-review-five-hour',
      labelKey: 'codex_quota.code_review_primary_window',
    },
    codeReviewWeekly: {
      id: 'code-review-weekly',
      labelKey: 'codex_quota.code_review_secondary_window',
    },
  } as const;

  const rateLimit = payload.rate_limit ?? payload.rateLimit ?? undefined;
  const codeReviewLimit =
    payload.code_review_rate_limit ?? payload.codeReviewRateLimit ?? undefined;
  const additionalRateLimits = payload.additional_rate_limits ?? payload.additionalRateLimits ?? [];
  const windows: CodexQuotaWindow[] = [];

  const addWindow = (
    id: string,
    label: string,
    labelKey: string | undefined,
    labelParams: Record<string, string | number> | undefined,
    window?: CodexUsageWindow | null,
    limitReached?: boolean,
    allowed?: boolean
  ) => {
    if (!window) return;
    const resetLabel = formatCodexResetLabel(window);
    const absolute = normalizeNumberValue(window.reset_at ?? window.resetAt);
    const relative = normalizeNumberValue(window.reset_after_seconds ?? window.resetAfterSeconds);
    const seconds = getWindowSeconds(window);
    const resetAtMs =
      absolute !== null && absolute > 0
        ? absolute * 1000
        : relative !== null && relative >= 0
          ? observedAtMs + relative * 1000
          : undefined;
    const usedPercentRaw = normalizeNumberValue(window.used_percent ?? window.usedPercent);
    const isLimitReached = Boolean(limitReached) || allowed === false;
    const usedPercent = usedPercentRaw ?? (isLimitReached && resetLabel !== '-' ? 100 : null);
    windows.push({
      id,
      label,
      labelKey,
      labelParams,
      resetAtMs,
      windowMinutes: seconds !== null && seconds > 0 ? seconds / 60 : undefined,
      inferred:
        usedPercentRaw === null ||
        (usedPercentRaw === 0 && seconds === 0 && relative === 0 && !absolute),
      usedPercent,
      resetLabel,
    });
  };

  const getWindowSeconds = (window?: CodexUsageWindow | null): number | null => {
    if (!window) return null;
    return normalizeNumberValue(window.limit_window_seconds ?? window.limitWindowSeconds);
  };

  const rawLimitReached = rateLimit?.limit_reached ?? rateLimit?.limitReached;
  const rawAllowed = rateLimit?.allowed;

  const pickClassifiedWindows = (
    limitInfo?: CodexRateLimitInfo | null,
    options?: { allowOrderFallback?: boolean }
  ): { fiveHourWindow: CodexUsageWindow | null; weeklyWindow: CodexUsageWindow | null } => {
    const allowOrderFallback = options?.allowOrderFallback ?? true;
    const primaryWindow = limitInfo?.primary_window ?? limitInfo?.primaryWindow ?? null;
    const secondaryWindow = limitInfo?.secondary_window ?? limitInfo?.secondaryWindow ?? null;
    const rawWindows = [primaryWindow, secondaryWindow];

    let fiveHourWindow: CodexUsageWindow | null = null;
    let weeklyWindow: CodexUsageWindow | null = null;

    for (const window of rawWindows) {
      if (!window) continue;
      const seconds = getWindowSeconds(window);
      if (seconds === FIVE_HOUR_SECONDS && !fiveHourWindow) {
        fiveHourWindow = window;
      } else if (seconds === WEEK_SECONDS && !weeklyWindow) {
        weeklyWindow = window;
      }
    }

    // For legacy payloads without window duration, fallback to primary/secondary ordering.
    if (allowOrderFallback) {
      if (!fiveHourWindow) {
        fiveHourWindow = primaryWindow && primaryWindow !== weeklyWindow ? primaryWindow : null;
      }
      if (!weeklyWindow) {
        weeklyWindow =
          secondaryWindow && secondaryWindow !== fiveHourWindow ? secondaryWindow : null;
      }
    }

    return { fiveHourWindow, weeklyWindow };
  };

  const rateWindows = pickClassifiedWindows(rateLimit);
  addWindow(
    WINDOW_META.codeFiveHour.id,
    t(WINDOW_META.codeFiveHour.labelKey),
    WINDOW_META.codeFiveHour.labelKey,
    undefined,
    rateWindows.fiveHourWindow,
    rawLimitReached,
    rawAllowed
  );
  addWindow(
    WINDOW_META.codeWeekly.id,
    t(WINDOW_META.codeWeekly.labelKey),
    WINDOW_META.codeWeekly.labelKey,
    undefined,
    rateWindows.weeklyWindow,
    rawLimitReached,
    rawAllowed
  );

  const codeReviewWindows = pickClassifiedWindows(codeReviewLimit);
  const codeReviewLimitReached = codeReviewLimit?.limit_reached ?? codeReviewLimit?.limitReached;
  const codeReviewAllowed = codeReviewLimit?.allowed;
  addWindow(
    WINDOW_META.codeReviewFiveHour.id,
    t(WINDOW_META.codeReviewFiveHour.labelKey),
    WINDOW_META.codeReviewFiveHour.labelKey,
    undefined,
    codeReviewWindows.fiveHourWindow,
    codeReviewLimitReached,
    codeReviewAllowed
  );
  addWindow(
    WINDOW_META.codeReviewWeekly.id,
    t(WINDOW_META.codeReviewWeekly.labelKey),
    WINDOW_META.codeReviewWeekly.labelKey,
    undefined,
    codeReviewWindows.weeklyWindow,
    codeReviewLimitReached,
    codeReviewAllowed
  );

  const normalizeWindowId = (raw: string) =>
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  if (Array.isArray(additionalRateLimits)) {
    additionalRateLimits.forEach((limitItem, index) => {
      const rateInfo = limitItem?.rate_limit ?? limitItem?.rateLimit ?? null;
      if (!rateInfo) return;

      const limitName =
        normalizeStringValue(limitItem?.limit_name ?? limitItem?.limitName) ??
        normalizeStringValue(limitItem?.metered_feature ?? limitItem?.meteredFeature) ??
        `additional-${index + 1}`;

      const idPrefix = normalizeWindowId(limitName) || `additional-${index + 1}`;
      const additionalPrimaryWindow = rateInfo.primary_window ?? rateInfo.primaryWindow ?? null;
      const additionalSecondaryWindow =
        rateInfo.secondary_window ?? rateInfo.secondaryWindow ?? null;
      const additionalLimitReached = rateInfo.limit_reached ?? rateInfo.limitReached;
      const additionalAllowed = rateInfo.allowed;

      addWindow(
        `${idPrefix}-five-hour-${index}`,
        t('codex_quota.additional_primary_window', { name: limitName }),
        'codex_quota.additional_primary_window',
        { name: limitName },
        additionalPrimaryWindow,
        additionalLimitReached,
        additionalAllowed
      );
      addWindow(
        `${idPrefix}-weekly-${index}`,
        t('codex_quota.additional_secondary_window', { name: limitName }),
        'codex_quota.additional_secondary_window',
        { name: limitName },
        additionalSecondaryWindow,
        additionalLimitReached,
        additionalAllowed
      );
    });
  }

  return windows;
};

const fetchCodexResetCredits = async (
  authIndex: string,
  requestHeader: Record<string, string>,
  t: TFunction,
  signal?: AbortSignal
): Promise<CodexResetCreditsData> => {
  try {
    const result = await requestQuota(
      signal,
      {
        authIndex,
        method: 'GET',
        url: CODEX_RATE_LIMIT_RESET_CREDITS_URL,
        header: {
          ...requestHeader,
          Accept: 'application/json',
          'OpenAI-Beta': 'codex-1',
          Originator: 'Codex Desktop',
        },
      },
      { timeout: CODEX_RESET_CREDITS_REQUEST_TIMEOUT_MS }
    );

    if (result.statusCode < 200 || result.statusCode >= 300) {
      return {
        availableCount: null,
        credits: [],
        error: getApiCallErrorMessage(result),
      };
    }

    const summary = normalizeCodexResetCreditsPayload(result.body ?? result.bodyText);
    if (summary.invalidPayload) {
      return {
        availableCount: null,
        credits: [],
        error: t('codex_quota.reset_credits_invalid_payload'),
      };
    }

    return {
      availableCount: summary.availableCount,
      credits: summary.credits,
      error: '',
    };
  } catch (err: unknown) {
    assertNotAborted(signal);
    return {
      availableCount: null,
      credits: [],
      error: err instanceof Error ? err.message : t('common.unknown_error'),
    };
  }
};

export const fetchCodexResetCreditsForFile = async (
  file: AuthFileItem,
  t: TFunction,
  signal?: AbortSignal,
  details?: CodexAuthFileDetails
): Promise<CodexResetCreditsData> => {
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) {
    throw new Error(t('codex_quota.missing_auth_index'));
  }

  const accountId =
    details?.accountId ??
    resolveCodexChatgptAccountId(file) ??
    (await resolveCodexAuthFileDetails(file, signal)).accountId;
  if (!accountId) {
    throw new Error(t('codex_quota.missing_account_id'));
  }

  return fetchCodexResetCredits(
    authIndex,
    {
      ...CODEX_REQUEST_HEADERS,
      'Chatgpt-Account-Id': accountId,
    },
    t,
    signal
  );
};

export const fetchCodexQuota = async (
  file: AuthFileItem,
  t: TFunction,
  signal?: AbortSignal,
  details?: CodexAuthFileDetails
): Promise<CodexQuotaData> => {
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) {
    throw new Error(t('codex_quota.missing_auth_index'));
  }

  const { accountId, planType: planTypeFromFile } =
    details ?? (await resolveCodexAuthFileDetails(file, signal));
  if (!accountId) {
    throw new Error(t('codex_quota.missing_account_id'));
  }

  const requestHeader: Record<string, string> = {
    ...CODEX_REQUEST_HEADERS,
    'Chatgpt-Account-Id': accountId,
  };

  const result = await requestQuota(signal, {
    authIndex,
    method: 'GET',
    url: CODEX_USAGE_URL,
    header: requestHeader,
  });

  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
  }

  const payload = parseCodexUsagePayload(result.body ?? result.bodyText);
  if (!payload) {
    throw new Error(t('codex_quota.empty_windows'));
  }

  const planTypeFromUsage = normalizePlanType(payload.plan_type ?? payload.planType);
  // A page refresh may wait for slower siblings before publishing this response.
  const observedAtMs = Date.now();
  const windows = buildCodexQuotaWindows(payload, t, observedAtMs);
  return {
    observedAtMs,
    planType: planTypeFromUsage ?? planTypeFromFile,
    windows,
  };
};

const createCodexRedeemRequestId = (): string => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    const segment = char === 'x' ? value : (value & 0x3) | 0x8;
    return segment.toString(16);
  });
};

const consumeCodexRateLimitResetCredit = async (
  file: AuthFileItem,
  t: TFunction,
  creditId: string,
  signal?: AbortSignal
): Promise<CodexAuthFileDetails> => {
  const normalizedCreditId = creditId.trim();
  if (!normalizedCreditId) {
    throw new Error(t('codex_quota.missing_reset_credit_id'));
  }

  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) {
    throw new Error(t('codex_quota.missing_auth_index'));
  }

  const details = await resolveCodexAuthFileDetails(file, signal);
  const { accountId } = details;
  if (!accountId) {
    throw new Error(t('codex_quota.missing_account_id'));
  }

  const result = await requestQuota(signal, {
    authIndex,
    method: 'POST',
    url: CODEX_RATE_LIMIT_RESET_CREDITS_CONSUME_URL,
    header: {
      ...CODEX_REQUEST_HEADERS,
      'Chatgpt-Account-Id': accountId,
    },
    data: JSON.stringify({
      credit_id: normalizedCreditId,
      redeem_request_id: createCodexRedeemRequestId(),
    }),
  });

  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
  }
  return details;
};

export const resetCodexQuota = async (
  file: AuthFileItem,
  t: TFunction,
  creditId: string,
  signal?: AbortSignal
): Promise<CodexQuotaData> => {
  const details = await consumeCodexRateLimitResetCredit(file, t, creditId, signal);
  // Consumption has succeeded. Failed reads must not suggest retrying the POST.
  const [quota, credits] = await Promise.allSettled([
    fetchCodexQuota(file, t, signal, details),
    fetchCodexResetCreditsForFile(file, t, signal, details),
  ]);
  assertNotAborted(signal);
  const message = (reason: unknown) =>
    reason instanceof Error && reason.message ? reason.message : t('common.unknown_error');
  const resetCreditsData =
    credits.status === 'fulfilled'
      ? credits.value
      : { availableCount: null, credits: [], error: message(credits.reason) };
  if (quota.status === 'rejected') {
    return {
      windows: [],
      planType: details.planType,
      resetCreditsData,
      refreshError: message(quota.reason),
    };
  }
  return { ...quota.value, resetCreditsData };
};
