import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CredentialQuotaSource } from '@/features/traffic/types';
import { quotaIdentity, useQuotaStore } from '@/stores/useQuotaStore';
import type { AuthFileItem, CodexQuotaObservation } from '@/types';
import {
  codexObservedQuotaWindows,
  normalizeCodexQuotaObservation,
} from '@/utils/codexQuotaObservation';
import { formatShanghaiDateTime, resolveAuthProvider } from '@/utils/quota';

export interface CredentialQuotaItem {
  id: string;
  label: string;
  value: string;
  remaining?: number;
  title: string;
  stale?: boolean;
}

type Sample = {
  id: string;
  label: string;
  window: string;
  minutes?: number | null;
  amount: number;
  count?: boolean;
  source: string;
  observedAtMs?: number;
  resetAtMs?: number;
  stale?: boolean;
};

function time(value: unknown) {
  if (typeof value !== 'string') return;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function dateLabel(ms?: number) {
  const iso = ms === undefined ? null : new Date(ms).toJSON();
  return iso ? formatShanghaiDateTime(iso) + ' GMT+8' : '';
}

function formatItem(sample: Sample, t: TFunction): CredentialQuotaItem {
  const { id, label, amount, source, stale } = sample;
  const remaining = Number(amount.toFixed(2));
  const observed = dateLabel(sample.observedAtMs);
  const reset = dateLabel(sample.resetAtMs);
  const title = [
    sample.count ? sample.window + ' ' + amount : sample.window,
    observed ? t('codex_quota_observation.observed', { source }) + ' ' + observed : source,
    reset && t('codex_quota_observation.reset') + ' ' + reset,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id,
    label,
    title,
    ...(sample.count ? { value: String(amount) } : { value: remaining + '%', remaining }),
    stale: stale || undefined,
  };
}

function codexWindow(minutes: number | null, index: number, t: TFunction) {
  if (minutes === 300)
    return { id: 'five-hour', label: '5h', window: t('codex_quota.primary_window') };
  if (minutes === 10080)
    return { id: 'weekly', label: '7d', window: t('codex_quota.secondary_window') };
  if (!minutes)
    return {
      id: index === 1 ? 'five-hour' : 'weekly',
      label: '#' + index,
      window: t('codex_quota_observation.window_unknown', { index }),
    };
  const hours = minutes / 60;
  return {
    id: 'minutes-' + minutes,
    label:
      minutes % 1440 === 0
        ? minutes / 1440 + 'd'
        : minutes % 60 === 0
          ? hours + 'h'
          : minutes + 'm',
    window:
      minutes % 60 === 0
        ? t('codex_quota_observation.window_hours', { hours })
        : t('codex_quota_observation.window_quota_minutes', { minutes }),
  };
}

function cachedQuota(
  state: ReturnType<typeof useQuotaStore.getState>,
  provider: string,
  name: string,
  identity: string
) {
  if (state.identities.get(name) !== identity) return;
  switch (provider) {
    case 'codex':
      return state.codexQuota[name];
    case 'claude':
      return state.claudeQuota[name];
    case 'antigravity':
      return state.antigravityQuota[name];
    case 'kimi':
      return state.kimiQuota[name];
    case 'xai':
      return state.xaiQuota[name];
  }
}

function addCachedQuota(
  active: NonNullable<ReturnType<typeof cachedQuota>>,
  provider: string,
  t: TFunction,
  add: (sample: Sample) => void
) {
  const metadata = {
    source: t('auth_files.quota_source_refresh'),
    observedAtMs: active.observedAtMs,
  };
  if ('windows' in active) {
    for (const row of active.windows) {
      if (('inferred' in row && row.inferred) || typeof row.usedPercent !== 'number') continue;
      const short = row.id === 'five-hour';
      if (!short && row.id !== (provider === 'codex' ? 'weekly' : 'seven-day')) continue;
      const minutes = ('windowMinutes' in row && row.windowMinutes) || (short ? 300 : 10080);
      const period =
        provider === 'codex'
          ? codexWindow(minutes, short ? 1 : 2, t)
          : {
              id: row.id,
              label: short ? '5h' : '7d',
              window: t(short ? 'claude_quota.five_hour' : 'claude_quota.seven_day'),
            };
      add({
        ...metadata,
        ...period,
        minutes,
        amount: 100 - row.usedPercent,
        resetAtMs: row.resetAtMs,
      });
    }
  } else if ('groups' in active) {
    for (const group of active.groups) {
      if (group.inferred || !Number.isFinite(group.remainingFraction)) continue;
      add({
        ...metadata,
        id: group.id,
        label: group.label.replace(/ Series$/, ''),
        window: group.label,
        amount: group.remainingFraction * 100,
        resetAtMs: time(group.resetTime),
      });
    }
  } else if ('rows' in active) {
    for (const row of active.rows) {
      if (
        row.inferred ||
        !(row.limit > 0) ||
        !Number.isFinite(row.limit) ||
        !Number.isFinite(row.used) ||
        row.used < 0
      )
        continue;
      const window = row.labelKey ? t(row.labelKey, row.labelParams) : (row.label ?? row.id);
      const label =
        row.labelKey === 'kimi_quota.weekly_limit'
          ? '7d'
          : String(row.labelParams?.duration ?? window);
      add({
        ...metadata,
        id: row.id,
        label,
        window,
        minutes: row.labelKey === 'kimi_quota.weekly_limit' ? 10080 : undefined,
        amount: Math.max(0, 100 * (1 - row.used / row.limit)),
        resetAtMs: row.resetAtMs,
      });
    }
  } else if (active.billing && active.billing.usageSource !== 'compatibility-zero') {
    const billing = active.billing;
    if (billing.usageSource === 'amounts' && !billing.isCreditsConfig && billing.usedCents == null)
      return;
    const used = billing.usagePercent ?? billing.usedPercent;
    const period = billing.periodType;
    const window = t(
      period === 'weekly'
        ? 'xai_quota.weekly_limit'
        : period === 'monthly'
          ? 'xai_quota.monthly_limit'
          : 'xai_quota.included_quota'
    );
    if (typeof used === 'number')
      add({
        ...metadata,
        id: period,
        label: period === 'weekly' ? '7d' : window,
        minutes: period === 'weekly' ? 10080 : undefined,
        window,
        amount: 100 - used,
        resetAtMs: time(billing.periodEnd ?? billing.billingPeriodEnd),
      });
  }
}

// API credentials can report request/token counts without a percentage window.
function addApiCounts(
  snapshot: CodexQuotaObservation,
  t: TFunction,
  add: (sample: Sample) => void
) {
  const observedAtMs = Date.parse(snapshot.observed_at);
  for (const id of ['requests', 'tokens']) {
    const value = snapshot.signals['x-ratelimit-remaining-' + id];
    if (!/^\d+$/.test(value)) continue;
    const duration = snapshot.signals['x-ratelimit-reset-' + id];
    const parts = duration?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/);
    const resetAtMs = parts
      ? observedAtMs +
        Number(parts[1] ?? 0) * 3600000 +
        Number(parts[2] ?? 0) * 60000 +
        Number(parts[3] ?? 0) * 1000 +
        Number(parts[4] ?? 0)
      : undefined;
    add({
      id,
      label: t(
        id === 'requests' ? 'auth_files.usage_stats_requests' : 'auth_files.usage_stats_tokens'
      ),
      window: t('codex_quota_observation.remaining_' + id),
      count: true,
      amount: Number(value),
      source: snapshot.source === 'http' ? 'HTTP' : 'WebSocket',
      observedAtMs,
      resetAtMs,
    });
  }
}

export function useCredentialQuota(
  file: AuthFileItem,
  asOf: number,
  source: CredentialQuotaSource = file
): readonly CredentialQuotaItem[] {
  const { t } = useTranslation();
  const provider = file.config_ref?.kind ?? resolveAuthProvider(file);
  const identity = useMemo(() => quotaIdentity(file), [file]);
  const cache = useQuotaStore((state) => cachedQuota(state, provider, file.name, identity));
  const raw =
    provider === 'codex' && source.quota_observation_enabled !== false
      ? source.quota_observation
      : undefined;
  const passive = useMemo(() => {
    const observation = normalizeCodexQuotaObservation(raw);
    if (observation) return { observation, windows: codexObservedQuotaWindows(observation) };
  }, [raw]);

  return useMemo(() => {
    if (!Number.isFinite(asOf) || asOf <= 0) return [];
    const active = cache?.status === 'success' ? cache : undefined;
    // A new response advances the freshness check even when it only updated a
    // different pool. Compare each balance using its own observation time.
    const snapshotMs = Math.max(
      asOf,
      active?.observedAtMs ?? 0,
      time(passive?.observation.observed_at) ?? 0
    );
    const samples = new Map<string, Sample>();
    const add = (sample: Sample) => {
      const { amount, observedAtMs = 0, resetAtMs, minutes } = sample;
      if (
        !Number.isFinite(amount) ||
        amount < 0 ||
        (sample.count ? !Number.isSafeInteger(amount) : amount > 100)
      )
        return;
      // Bound freshness by the window length when the source omits its reset.
      const expires = Number.isFinite(resetAtMs)
        ? resetAtMs
        : minutes && observedAtMs
          ? observedAtMs + minutes * 60000
          : undefined;
      const stale = Boolean(
        sample.stale || (expires !== undefined && expires <= Math.max(snapshotMs, observedAtMs))
      );
      const prev = samples.get(sample.id);
      if (prev) {
        if (stale && !prev.stale) return;
        if (stale === prev.stale && observedAtMs < (prev.observedAtMs ?? 0)) return;
      }
      samples.set(sample.id, { ...sample, stale });
    };

    if (passive) {
      for (const row of passive.windows) {
        if (row.poolId !== 'codex' || row.group === 'code-review' || row.usedPercent === null)
          continue;
        add({
          ...codexWindow(row.minutes, row.kind === 'primary' ? 1 : 2, t),
          minutes: row.minutes,
          amount: 100 - row.usedPercent,
          source: row.source === 'websocket' ? 'WebSocket' : 'HTTP',
          observedAtMs: time(row.observedAt),
          resetAtMs: time(row.resetAt),
        });
      }
    }
    if (active) addCachedQuota(active, provider, t, add);
    if (
      !samples.size &&
      passive &&
      (file.entry_kind === 'api' || file.config_ref || file.account_type === 'api_key')
    ) {
      addApiCounts(passive.observation, t, add);
    }

    if (provider === 'chatgpt-web' && file.image_quota_remaining != null) {
      add({
        id: 'images',
        label: t('auth_files.model_capability_image'),
        window: t('auth_files.chatgpt_web_image_quota_remaining'),
        source: 'ChatGPT Web',
        count: true,
        amount: file.image_quota_remaining,
        observedAtMs: time(file.quota_updated_at),
        resetAtMs: time(file.image_quota_reset_at),
        stale: file.quota_stale,
      });
    }
    if (provider === 'devin' && file.quota_signals) {
      for (const id of ['daily', 'weekly']) {
        const rawPercent = file.quota_signals[id + '_quota_remaining_percent'];
        if (typeof rawPercent !== 'string' || !/^\d{1,3}%$/.test(rawPercent)) continue;
        add({
          id,
          label: id === 'daily' ? '1d' : '7d',
          minutes: id === 'daily' ? 1440 : 10080,
          window: t('auth_files.devin_' + id + '_remaining', { value: rawPercent }),
          amount: Number(rawPercent.slice(0, -1)),
          source: 'Devin',
          observedAtMs: time(file.quota_updated_at ?? file.last_refresh_at ?? file.last_refresh),
          resetAtMs: time(file.quota_signals[id + '_quota_reset_at']),
        });
      }
    }
    const rows = [...samples.values()];
    if (provider === 'codex')
      rows.sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
    return rows.slice(0, 2).map((sample) => formatItem(sample, t));
  }, [asOf, cache, file, passive, provider, t]);
}
