import type { AuthFileItem, KimiQuotaRow, KimiUsageDetail, KimiQuotaState } from '@/types';
import type { TFunction } from 'i18next';
import { normalizeAuthIndex } from '@/utils/usage';
import {
  requestQuota,
  QUOTA_PROGRESS_HIGH_THRESHOLD,
  QUOTA_PROGRESS_MEDIUM_THRESHOLD,
  type QuotaConfig,
} from './shared';
import {
  KIMI_USAGE_URL,
  KIMI_REQUEST_HEADERS,
  createStatusError,
  parseKimiUsagePayload,
  buildKimiQuotaRows,
  normalizeNumberValue,
  formatKimiResetHint,
  isKimiFile,
  isDisabledAuthFile,
} from '@/utils/quota';
import { getApiCallErrorMessage } from '@/services/api';
import type { QuotaRenderHelpers } from '../renderTypes';
import React from 'react';
import type { ReactNode } from 'react';
import styles from '@/styles/views/QuotaPage.module.scss';

const fetchKimiQuota = async (
  file: AuthFileItem,
  t: TFunction,
  signal?: AbortSignal
): Promise<KimiQuotaRow[]> => {
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) {
    throw new Error(t('kimi_quota.missing_auth_index'));
  }

  const result = await requestQuota(signal, {
    authIndex,
    method: 'GET',
    url: KIMI_USAGE_URL,
    header: { ...KIMI_REQUEST_HEADERS },
  });

  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
  }

  const payload = parseKimiUsagePayload(result.body ?? result.bodyText);
  if (!payload) {
    throw new Error(t('kimi_quota.empty_data'));
  }

  // resetHint is a rounded display string. Keep the original deadline for snapshots.
  const observedAtMs = Date.now();
  return buildKimiQuotaRows(payload).map((row) => {
    const limit = payload.limits?.[Number(row.id.slice('limit-'.length))];
    const detail: KimiUsageDetail | undefined =
      row.id === 'summary' ? payload.usage : (limit?.detail ?? limit);
    const absolute = detail?.reset_at ?? detail?.resetAt ?? detail?.reset_time ?? detail?.resetTime;
    const relative = normalizeNumberValue(detail?.reset_in ?? detail?.resetIn ?? detail?.ttl);
    return {
      ...row,
      inferred:
        normalizeNumberValue(detail?.used) === null &&
        normalizeNumberValue(detail?.remaining) === null,
      resetAtMs: absolute
        ? Date.parse(absolute)
        : relative !== null && relative >= 0
          ? observedAtMs + relative * 1000
          : undefined,
    };
  });
};

const renderKimiItems = (
  quota: KimiQuotaState,
  t: TFunction,
  helpers: QuotaRenderHelpers
): ReactNode => {
  const { styles: styleMap, QuotaProgressBar } = helpers;
  const { createElement: h } = React;
  const rows = quota.rows ?? [];

  if (rows.length === 0) {
    return h('div', { className: styleMap.quotaMessage }, t('kimi_quota.empty_data'));
  }

  return rows.map((row) => {
    const limit = row.limit;
    const used = row.used;
    const remaining =
      limit > 0
        ? Math.max(0, Math.min(100, Math.round(((limit - used) / limit) * 100)))
        : used > 0
          ? 0
          : null;
    const percentLabel = remaining === null ? '--' : `${remaining}%`;
    const rowLabel = row.labelKey
      ? t(row.labelKey, (row.labelParams ?? {}) as Record<string, string | number>)
      : (row.label ?? '');
    const resetLabel = formatKimiResetHint(t, row.resetHint);

    return h(
      'div',
      { key: row.id, className: styleMap.quotaRow },
      h(
        'div',
        { className: styleMap.quotaRowHeader },
        h('span', { className: styleMap.quotaModel }, rowLabel),
        h(
          'div',
          { className: styleMap.quotaMeta },
          h('span', { className: styleMap.quotaPercent }, percentLabel),
          limit > 0 ? h('span', { className: styleMap.quotaAmount }, `${used} / ${limit}`) : null,
          resetLabel ? h('span', { className: styleMap.quotaReset }, resetLabel) : null
        )
      ),
      h(QuotaProgressBar, {
        percent: remaining,
        highThreshold: QUOTA_PROGRESS_HIGH_THRESHOLD,
        mediumThreshold: QUOTA_PROGRESS_MEDIUM_THRESHOLD,
      })
    );
  });
};

export const KIMI_CONFIG: QuotaConfig<KimiQuotaState, KimiQuotaRow[]> = {
  type: 'kimi',
  i18nPrefix: 'kimi_quota',
  cardIdleMessageKey: 'quota_management.card_idle_hint',
  filterFn: (file) => isKimiFile(file) && !isDisabledAuthFile(file),
  fetchQuota: fetchKimiQuota,
  storeSelector: (state) => state.kimiQuota,
  storeSetter: 'setKimiQuota',
  buildLoadingState: () => ({ status: 'loading', rows: [] }),
  buildSuccessState: (rows) => ({ status: 'success', observedAtMs: Date.now(), rows }),
  buildErrorState: (message, status) => ({
    status: 'error',
    rows: [],
    error: message,
    errorStatus: status,
  }),
  cardClassName: styles.kimiCard,
  controlsClassName: styles.kimiControls,
  controlClassName: styles.kimiControl,
  gridClassName: styles.kimiGrid,
  renderQuotaItems: renderKimiItems,
};
