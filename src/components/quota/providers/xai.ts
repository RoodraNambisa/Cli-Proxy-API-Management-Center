import { assertNotAborted } from '@/services/api/requestSignal';
import type { AuthFileItem, XaiBillingSummary, XaiQuotaState } from '@/types';
import {
  normalizeStringValue,
  XAI_REQUEST_HEADERS,
  createStatusError,
  parseXaiBillingPayload,
  buildXaiBillingSummary,
  XAI_BILLING_WEEKLY_URL,
  XAI_SETTINGS_URL,
  mergeXaiBillingSummaries,
  XAI_BILLING_MONTHLY_URL,
  formatQuotaResetTime,
  isXaiFile,
  isDisabledAuthFile,
} from '@/utils/quota';
import { authFilesApi, getApiCallErrorMessage } from '@/services/api';
import {
  requestQuota,
  QUOTA_PROGRESS_HIGH_THRESHOLD,
  QUOTA_PROGRESS_MEDIUM_THRESHOLD,
  type QuotaConfig,
} from './shared';
import type { TFunction } from 'i18next';
import { normalizeAuthIndex } from '@/utils/usage';
import type { QuotaRenderHelpers } from '../renderTypes';
import React from 'react';
import type { ReactNode } from 'react';
import styles from '@/styles/views/QuotaPage.module.scss';

const toXaiRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const resolveXaiUserId = (file: AuthFileItem): string | null => {
  const metadata = toXaiRecord(file.metadata);
  const attributes = toXaiRecord(file.attributes);
  const oauth = toXaiRecord(file.oauth ?? metadata?.oauth ?? attributes?.oauth);
  const user = toXaiRecord(file.user ?? metadata?.user ?? attributes?.user);
  const candidates = [
    file.sub,
    file.subject,
    file.user_id,
    file.userId,
    metadata?.sub,
    metadata?.subject,
    metadata?.user_id,
    metadata?.userId,
    attributes?.sub,
    attributes?.subject,
    attributes?.user_id,
    attributes?.userId,
    oauth?.sub,
    oauth?.subject,
    user?.sub,
    user?.id,
  ];

  for (const candidate of candidates) {
    const userId = normalizeStringValue(candidate);
    if (userId) return userId;
  }
  return null;
};

const resolveXaiQuotaFile = async (
  file: AuthFileItem,
  signal?: AbortSignal
): Promise<AuthFileItem> => {
  assertNotAborted(signal);
  if (resolveXaiUserId(file)) return file;
  try {
    const authFileJson = signal
      ? await authFilesApi.downloadJsonObject(file.name, signal)
      : await authFilesApi.downloadJsonObject(file.name);
    return { ...file, ...authFileJson, name: file.name } as AuthFileItem;
  } catch {
    assertNotAborted(signal);
    return file;
  }
};

const buildXaiRequestHeaders = (file: AuthFileItem): Record<string, string> => {
  const headers: Record<string, string> = { ...XAI_REQUEST_HEADERS };
  const userId = resolveXaiUserId(file);
  if (userId) {
    headers['x-userid'] = userId;
  }
  return headers;
};

const requestXaiBilling = async (
  authIndex: string,
  url: string,
  header: Record<string, string>,
  signal?: AbortSignal
): Promise<XaiBillingSummary | null> => {
  const result = await requestQuota(signal, {
    authIndex,
    provider_headers: true,
    method: 'GET',
    url,
    header,
  });
  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
  }
  const payload = parseXaiBillingPayload(result.body ?? result.bodyText);
  const summary = buildXaiBillingSummary(payload?.config);
  if (!summary) return null;
  const enabled = payload?.onDemandEnabled ?? payload?.on_demand_enabled;
  return {
    ...summary,
    subscriptionTier: normalizeStringValue(payload?.subscriptionTier ?? payload?.subscription_tier),
    onDemandEnabled: typeof enabled === 'boolean' ? enabled : null,
  };
};

const fetchXaiQuota = async (
  file: AuthFileItem,
  t: TFunction,
  signal?: AbortSignal
): Promise<XaiBillingSummary> => {
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) {
    throw new Error(t('xai_quota.missing_auth_index'));
  }

  const resolvedFile = await resolveXaiQuotaFile(file, signal);
  const requestHeader = buildXaiRequestHeaders(resolvedFile);
  const [creditsResult, settingsResult] = await Promise.allSettled([
    requestXaiBilling(authIndex, XAI_BILLING_WEEKLY_URL, requestHeader, signal),
    requestQuota(signal, {
      authIndex,
      provider_headers: true,
      method: 'GET',
      url: XAI_SETTINGS_URL,
      header: requestHeader,
    }),
  ]);
  assertNotAborted(signal);
  let summary = creditsResult.status === 'fulfilled' ? creditsResult.value : null;
  if (!summary) {
    try {
      summary = mergeXaiBillingSummaries(
        summary,
        await requestXaiBilling(authIndex, XAI_BILLING_MONTHLY_URL, requestHeader, signal)
      );
    } catch (error) {
      throw creditsResult.status === 'rejected' ? creditsResult.reason : error;
    }
  }
  if (!summary) throw new Error(t('xai_quota.empty_data'));
  const settingsResponse = settingsResult.status === 'fulfilled' ? settingsResult.value : null;
  const settings =
    settingsResponse && settingsResponse.statusCode >= 200 && settingsResponse.statusCode < 300
      ? toXaiRecord(parseXaiBillingPayload(settingsResponse.body ?? settingsResponse.bodyText))
      : null;
  const enabled =
    summary.onDemandEnabled ?? settings?.on_demand_enabled ?? settings?.onDemandEnabled;
  return {
    ...summary,
    subscriptionTier:
      summary.subscriptionTier ??
      normalizeStringValue(
        settings?.subscription_tier_display ?? settings?.subscriptionTierDisplay
      ) ??
      normalizeStringValue(settings?.subscription_tier ?? settings?.subscriptionTier),
    onDemandEnabled: typeof enabled === 'boolean' ? enabled : null,
  };
};

const formatUsdFromCents = (cents: number | null): string => {
  if (cents === null) return '--';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
};

const formatXaiRemainingAmount = (billing: XaiBillingSummary): string => {
  const remainingCents =
    billing.monthlyLimitCents !== null && billing.includedUsedCents !== null
      ? Math.max(0, billing.monthlyLimitCents - billing.includedUsedCents)
      : null;
  const remaining = formatUsdFromCents(remainingCents);
  const limit = formatUsdFromCents(billing.monthlyLimitCents);
  return billing.monthlyLimitCents === null ? remaining : `${remaining} / ${limit}`;
};

const formatXaiOnDemandAmount = (billing: XaiBillingSummary): string => {
  const remainingCents =
    billing.onDemandCapCents !== null && billing.onDemandUsedCents !== null
      ? Math.max(0, billing.onDemandCapCents - billing.onDemandUsedCents)
      : null;
  const remaining = formatUsdFromCents(remainingCents);
  const cap = formatUsdFromCents(billing.onDemandCapCents);
  return billing.onDemandCapCents === null ? remaining : `${remaining} / ${cap}`;
};

const formatXaiPercent = (value: number | null): string =>
  value === null ? '--' : `${Math.round(value)}%`;

const XAI_SUPERGROK_LIMIT_CENTS = 15_000;

const XAI_SUPERGROK_HEAVY_LIMIT_CENTS = 150_000;

const resolveXaiPlan = (
  monthlyLimitCents: number | null
): { labelKey: string; premium: boolean } | null => {
  if (monthlyLimitCents === XAI_SUPERGROK_LIMIT_CENTS) {
    return { labelKey: 'plan_supergrok', premium: false };
  }
  if (monthlyLimitCents === XAI_SUPERGROK_HEAVY_LIMIT_CENTS) {
    return { labelKey: 'plan_supergrok_heavy', premium: true };
  }
  return null;
};

const renderXaiItems = (
  quota: XaiQuotaState,
  t: TFunction,
  helpers: QuotaRenderHelpers
): ReactNode => {
  const { styles: styleMap, QuotaProgressBar } = helpers;
  const { createElement: h, Fragment } = React;
  const billing = quota.billing;
  if (!billing) {
    return h('div', { className: styleMap.quotaMessage }, t('xai_quota.empty_data'));
  }

  const clampedUsed =
    billing.usedPercent === null ? null : Math.max(0, Math.min(100, billing.usedPercent));
  const remaining = clampedUsed === null ? null : 100 - clampedUsed;
  const onDemandCap = billing.onDemandCapCents;
  const clampedOnDemandUsed =
    billing.onDemandUsedPercent === null
      ? null
      : Math.max(0, Math.min(100, billing.onDemandUsedPercent));
  const onDemandRemaining = clampedOnDemandUsed === null ? null : 100 - clampedOnDemandUsed;
  const plan = resolveXaiPlan(billing.monthlyLimitCents);
  const periodUsed =
    billing.isCreditsConfig && billing.usagePercent !== null
      ? Math.max(0, Math.min(100, billing.usagePercent))
      : null;
  const periodRemaining = periodUsed === null ? null : 100 - periodUsed;
  const periodResetLabel = formatQuotaResetTime(billing.periodEnd);
  const monthlyResetLabel = formatQuotaResetTime(billing.billingPeriodEnd);
  const hasPeriodData = Boolean(billing.isCreditsConfig);
  const periodLabel = t(
    `xai_quota.${billing.periodType === 'weekly' ? 'weekly_limit' : billing.periodType === 'monthly' ? 'monthly_limit' : 'included_quota'}`
  );
  const hasMonthlyData =
    !billing.isCreditsConfig && billing.monthlyLimitCents !== null && billing.monthlyLimitCents > 0;

  return h(
    Fragment,
    null,
    billing.subscriptionTier || plan
      ? h(
          'div',
          { key: 'plan', className: styleMap.codexPlan },
          h('span', { className: styleMap.codexPlanLabel }, t('xai_quota.plan_label')),
          h(
            'span',
            {
              className:
                billing.subscriptionTier?.toLowerCase().includes('heavy') || plan?.premium
                  ? styleMap.premiumPlanValue
                  : styleMap.codexPlanValue,
            },
            billing.subscriptionTier ?? t(`xai_quota.${plan?.labelKey}`)
          )
        )
      : null,
    hasPeriodData
      ? h(
          'div',
          { key: 'weekly-limit', className: styleMap.quotaRow },
          h(
            'div',
            { className: styleMap.quotaRowHeader },
            h(
              'span',
              { className: styleMap.quotaModel },
              billing.isUnifiedBillingUser
                ? t('xai_quota.unified_period', { period: periodLabel })
                : periodLabel
            ),
            h(
              'div',
              { className: styleMap.quotaMeta },
              h(
                'span',
                { className: styleMap.quotaPercent },
                periodUsed === null
                  ? t('xai_quota.usage_not_reported')
                  : t('xai_quota.used_percent', { percent: formatXaiPercent(periodUsed) })
              ),
              periodResetLabel !== '-'
                ? h(
                    'span',
                    { className: styleMap.quotaReset },
                    t('xai_quota.reset_at', { time: periodResetLabel })
                  )
                : null
            )
          ),
          h(QuotaProgressBar, {
            percent: periodRemaining,
            highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
            mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
          })
        )
      : null,
    billing.productUsage.length > 0 || billing.usageSource
      ? h(
          'details',
          { key: 'product-details', className: styleMap.quotaRow },
          h('summary', null, t('xai_quota.product_details')),
          billing.usageSource
            ? h(
                'p',
                { className: styleMap.quotaMessage },
                t(`xai_quota.usage_sources.${billing.usageSource}`)
              )
            : null,
          h('p', { className: styleMap.quotaMessage }, t('xai_quota.product_details_hint')),
          ...billing.productUsage.map((item) => {
            const used =
              item.usagePercent === null ? null : Math.max(0, Math.min(100, item.usagePercent));
            const remainingPercent = used === null ? null : 100 - used;
            return h(
              'div',
              { key: `product-${item.product}`, className: styleMap.quotaRow },
              h(
                'div',
                { className: styleMap.quotaRowHeader },
                h(
                  'span',
                  { className: styleMap.quotaModel },
                  t('xai_quota.product_usage', { product: item.product })
                ),
                h(
                  'div',
                  { className: styleMap.quotaMeta },
                  h(
                    'span',
                    { className: styleMap.quotaPercent },
                    t('xai_quota.used_percent', { percent: formatXaiPercent(used) })
                  )
                )
              ),
              h(QuotaProgressBar, {
                percent: remainingPercent,
                highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
                mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
              })
            );
          })
        )
      : null,
    onDemandCap !== null && onDemandCap > 0 && billing.onDemandEnabled !== false
      ? h(
          'div',
          { key: 'pay-as-you-go', className: styleMap.quotaRow },
          h(
            'div',
            { className: styleMap.quotaRowHeader },
            h('span', { className: styleMap.quotaModel }, t('xai_quota.pay_as_you_go_label')),
            h(
              'div',
              { className: styleMap.quotaMeta },
              h('span', { className: styleMap.quotaPercent }, formatXaiPercent(onDemandRemaining)),
              h('span', { className: styleMap.quotaAmount }, formatXaiOnDemandAmount(billing))
            )
          ),
          h(QuotaProgressBar, {
            percent: onDemandRemaining,
            highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
            mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
          })
        )
      : h(
          'div',
          { key: 'pay-as-you-go', className: styleMap.codexPlan },
          h('span', { className: styleMap.codexPlanLabel }, t('xai_quota.pay_as_you_go_label')),
          h(
            'span',
            { className: styleMap.codexPlanValue },
            t(
              `xai_quota.${billing.onDemandEnabled === false || onDemandCap === 0 ? 'pay_as_you_go_disabled' : billing.onDemandEnabled === true ? 'pay_as_you_go_enabled' : 'not_reported'}`
            )
          )
        ),
    billing.prepaidBalanceCents != null
      ? h(
          'div',
          { key: 'prepaid-balance', className: styleMap.codexPlan },
          h('span', { className: styleMap.codexPlanLabel }, t('xai_quota.prepaid_balance')),
          h(
            'span',
            { className: styleMap.codexPlanValue },
            formatUsdFromCents(Math.abs(billing.prepaidBalanceCents))
          )
        )
      : null,
    hasMonthlyData
      ? h(
          'div',
          { key: 'monthly-credits', className: styleMap.quotaRow },
          h(
            'div',
            { className: styleMap.quotaRowHeader },
            h('span', { className: styleMap.quotaModel }, t('xai_quota.monthly_credits')),
            h(
              'div',
              { className: styleMap.quotaMeta },
              h('span', { className: styleMap.quotaPercent }, formatXaiPercent(remaining)),
              h('span', { className: styleMap.quotaAmount }, formatXaiRemainingAmount(billing)),
              monthlyResetLabel !== '-'
                ? h('span', { className: styleMap.quotaReset }, monthlyResetLabel)
                : null
            )
          ),
          h(QuotaProgressBar, {
            percent: remaining,
            highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
            mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
          })
        )
      : !hasPeriodData
        ? h(
            'div',
            { key: 'legacy-unavailable', className: styleMap.quotaMessage },
            t('xai_quota.legacy_quota_unavailable')
          )
        : null
  );
};

export const XAI_CONFIG: QuotaConfig<XaiQuotaState, XaiBillingSummary> = {
  type: 'xai',
  i18nPrefix: 'xai_quota',
  cardIdleMessageKey: 'quota_management.card_idle_hint',
  filterFn: (file) => isXaiFile(file) && !isDisabledAuthFile(file),
  fetchQuota: fetchXaiQuota,
  storeSelector: (state) => state.xaiQuota,
  storeSetter: 'setXaiQuota',
  buildLoadingState: () => ({ status: 'loading', billing: null }),
  buildSuccessState: (billing) => ({ status: 'success', observedAtMs: Date.now(), billing }),
  buildErrorState: (message, status) => ({
    status: 'error',
    billing: null,
    error: message,
    errorStatus: status,
  }),
  cardClassName: styles.xaiCard,
  controlsClassName: styles.xaiControls,
  controlClassName: styles.xaiControl,
  gridClassName: styles.xaiGrid,
  renderQuotaItems: renderXaiItems,
};
