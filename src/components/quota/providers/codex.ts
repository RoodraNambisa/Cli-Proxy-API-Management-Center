import type { CodexQuotaState } from '@/types';
import type { TFunction } from 'i18next';
import type { QuotaRenderHelpers } from '../renderTypes';
import React from 'react';
import type { ReactNode } from 'react';
import {
  normalizePlanType,
  formatShanghaiDateTime,
  isCodexFile,
  isDisabledAuthFile,
} from '@/utils/quota';
import {
  QUOTA_PROGRESS_HIGH_THRESHOLD,
  QUOTA_PROGRESS_MEDIUM_THRESHOLD,
  type QuotaConfig,
} from './shared';
import {
  type CodexQuotaData,
  type CodexResetCreditsData,
  fetchCodexQuota,
  fetchCodexResetCreditsForFile,
  resetCodexQuota,
} from './codexRequests';
import styles from '@/styles/views/QuotaPage.module.scss';

const PREMIUM_CODEX_PLAN_TYPES = new Set(['pro', 'prolite', 'pro-lite', 'pro_lite']);

const renderCodexItems = (
  quota: CodexQuotaState,
  t: TFunction,
  helpers: QuotaRenderHelpers
): ReactNode => {
  const { styles: styleMap, QuotaProgressBar, renderResetCreditAction } = helpers;
  const { createElement: h, Fragment } = React;
  const windows = quota.windows ?? [];
  const planType = quota.planType ?? null;
  const resetCreditsAvailableCount = quota.resetCreditsAvailableCount ?? null;
  const resetCredits = quota.resetCredits ?? [];
  const resetCreditsError = quota.resetCreditsError ?? '';

  const getPlanLabel = (pt?: string | null): string | null => {
    const normalized = normalizePlanType(pt);
    if (!normalized) return null;
    if (normalized === 'pro') return t('codex_quota.plan_pro');
    if (PREMIUM_CODEX_PLAN_TYPES.has(normalized) && normalized !== 'pro') {
      return t('codex_quota.plan_prolite');
    }
    if (normalized === 'plus') return t('codex_quota.plan_plus');
    if (normalized === 'team') return t('codex_quota.plan_team');
    if (normalized === 'free') return t('codex_quota.plan_free');
    return pt || normalized;
  };

  const planLabel = getPlanLabel(planType);
  const isPremiumPlan = PREMIUM_CODEX_PLAN_TYPES.has(normalizePlanType(planType) ?? '');
  const nodes: ReactNode[] = [];

  if (planLabel) {
    const valueClass = isPremiumPlan ? styleMap.premiumPlanValue : styleMap.codexPlanValue;
    nodes.push(
      h(
        'div',
        { key: 'plan', className: styleMap.codexPlan },
        h('span', { className: styleMap.codexPlanLabel }, t('codex_quota.plan_label')),
        h('span', { className: valueClass }, planLabel)
      )
    );
  }

  if (resetCreditsAvailableCount !== null) {
    nodes.push(
      h(
        'div',
        { key: 'reset-credits', className: styleMap.codexPlan },
        h('span', { className: styleMap.codexPlanLabel }, t('codex_quota.reset_credits_label')),
        h(
          'span',
          { className: styleMap.codexPlanValue },
          t('codex_quota.reset_credits_available', { count: resetCreditsAvailableCount })
        )
      )
    );
  }

  if (resetCredits.length > 0) {
    nodes.push(
      h(
        'div',
        { key: 'reset-credit-expiries', className: styleMap.codexResetCredits },
        h(
          'div',
          { className: styleMap.codexResetCreditsTitle },
          t('codex_quota.reset_credits_expiry_label')
        ),
        ...resetCredits.map((credit, index) => {
          const action = credit.id.trim() ? renderResetCreditAction?.(credit) : undefined;
          return h(
            'div',
            {
              key: credit.id || `${credit.expiresAt}-${index}`,
              className: styleMap.codexResetCreditRow,
            },
            h(
              'span',
              { className: styleMap.codexResetCreditLabel },
              t('codex_quota.reset_credit_number', { index: index + 1 })
            ),
            h(
              'div',
              { className: styleMap.codexResetCreditMeta },
              h(
                'span',
                { className: styleMap.codexResetCreditTime },
                formatShanghaiDateTime(credit.expiresAt) || credit.expiresAt
              ),
              action
            )
          );
        })
      )
    );
  } else if (resetCreditsError) {
    nodes.push(
      h(
        'div',
        { key: 'reset-credit-expiry-error', className: styleMap.codexResetCreditsError },
        t('codex_quota.reset_credits_expiry_failed', {
          message: resetCreditsError,
        })
      )
    );
  }

  if (windows.length === 0) {
    nodes.push(
      h('div', { key: 'empty', className: styleMap.quotaMessage }, t('codex_quota.empty_windows'))
    );
    return h(Fragment, null, ...nodes);
  }

  nodes.push(
    ...windows.map((window) => {
      const used = window.usedPercent;
      const clampedUsed = used === null ? null : Math.max(0, Math.min(100, used));
      const remaining = clampedUsed === null ? null : Math.max(0, Math.min(100, 100 - clampedUsed));
      const percentLabel = remaining === null ? '--' : `${Math.round(remaining)}%`;
      const windowLabel = window.labelKey
        ? t(window.labelKey, window.labelParams as Record<string, string | number>)
        : window.label;

      return h(
        'div',
        { key: window.id, className: styleMap.quotaRow },
        h(
          'div',
          { className: styleMap.quotaRowHeader },
          h('span', { className: styleMap.quotaModel }, windowLabel),
          h(
            'div',
            { className: styleMap.quotaMeta },
            h('span', { className: styleMap.quotaPercent }, percentLabel),
            h('span', { className: styleMap.quotaReset }, window.resetLabel)
          )
        ),
        h(QuotaProgressBar, {
          percent: remaining,
          highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
          mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
        })
      );
    })
  );

  return h(Fragment, null, ...nodes);
};

export const CODEX_CONFIG: QuotaConfig<CodexQuotaState, CodexQuotaData, CodexResetCreditsData> = {
  type: 'codex',
  i18nPrefix: 'codex_quota',
  cardIdleMessageKey: 'quota_management.card_idle_hint',
  filterFn: (file) => isCodexFile(file) && !isDisabledAuthFile(file),
  fetchQuota: fetchCodexQuota,
  fetchResetCredits: fetchCodexResetCreditsForFile,
  resetQuota: resetCodexQuota,
  storeSelector: (state) => state.codexQuota,
  storeSetter: 'setCodexQuota',
  buildLoadingState: () => ({ status: 'loading', windows: [] }),
  buildSuccessState: (data, previous) => ({
    status: data.refreshError ? 'error' : 'success',
    error: data.refreshError,
    observedAtMs: data.observedAtMs ?? Date.now(),
    windows: data.windows,
    planType: data.planType,
    resetCreditsAvailableCount:
      data.resetCreditsData === undefined
        ? previous?.resetCreditsAvailableCount
        : (data.resetCreditsData.availableCount ??
          (data.resetCreditsData.credits.length > 0 ? data.resetCreditsData.credits.length : null)),
    resetCredits:
      data.resetCreditsData === undefined ? previous?.resetCredits : data.resetCreditsData.credits,
    resetCreditsError:
      data.resetCreditsData === undefined
        ? previous?.resetCreditsError
        : data.resetCreditsData.error,
  }),
  buildResetCreditsSuccessState: (data, previous) => ({
    status: 'success',
    observedAtMs: previous?.observedAtMs,
    windows: previous?.windows ?? [],
    planType: previous?.planType,
    resetCreditsAvailableCount:
      data.availableCount ?? (data.credits.length > 0 ? data.credits.length : null),
    resetCredits: data.credits,
    resetCreditsError: data.error,
  }),
  getResetCreditsRefreshError: (data) => data.error,
  buildErrorState: (message, status) => ({
    status: 'error',
    windows: [],
    error: message,
    errorStatus: status,
  }),
  cardClassName: styles.codexCard,
  controlsClassName: styles.codexControls,
  controlClassName: styles.codexControl,
  gridClassName: styles.codexGrid,
  renderQuotaItems: renderCodexItems,
};
