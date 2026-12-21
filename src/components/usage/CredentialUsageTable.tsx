import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronDown, IconChevronUp } from '@/components/ui/icons';
import { AverageTps } from '@/components/usage/AverageTps';
import { usageApi } from '@/services/api/usage';
import type { UsageAuthModelsResponse, UsageAuthSummary, UsageRangeQuery } from '@/types';
import { formatCompactNumber } from '@/utils/usage';
import { useConfigStore } from '@/stores/useConfigStore';
import {
  channelNames,
  credentialIndex,
  credentialName,
  distinctNames,
  readableName,
  unnamedCredential,
} from '@/features/usageDetails/credentialLabels';
import shared from '@/styles/views/UsagePage.module.scss';
import styles from './CredentialUsageTable.module.scss';

function readCount(value: unknown) {
  if (value == null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function count(value: number | undefined) {
  return value == null ? '—' : value < 1000 ? String(value) : formatCompactNumber(value);
}

const names = new Map([
  ['api_key', 'API Key'],
  ['api-key', 'API Key'],
  ['oauth', 'OAuth'],
  ['codex', 'Codex'],
]);

function sourceLabel(row: UsageAuthSummary) {
  const types = [row.provider, row.type, row.account_type ?? row.accountType];
  return [
    ...new Set(
      types
        .map((type) => {
          const name = String(type ?? '').trim();
          return names.get(name.toLowerCase()) ?? readableName(name);
        })
        .filter(Boolean)
    ),
  ].join(' · ');
}

function useMetricsFormat() {
  const { t, i18n } = useTranslation();
  return useMemo(() => {
    const formatter = new Intl.NumberFormat(i18n.language);
    const exact = (n: number | undefined) => (n == null ? undefined : formatter.format(n));
    return {
      exact,
      requests: (n: number | undefined) =>
        n != null && n < 1_000_000 ? formatter.format(n) : count(n),
      input: t('usage_workspace.input'),
      output: t('usage_workspace.output'),
      cached: t('usage_workspace.cached'),
      cache_write: t('usage_workspace.cache_write'),
      reasoning: t('usage_workspace.reasoning'),
      tokens: t('usage_workspace.tokens'),
      success: t('stats.success'),
      failure: t('stats.failure'),
      requests_count: t('usage_stats.requests_count'),
      averageTps: t('throughput.average'),
      success_rate: t('usage_stats.success_rate'),
    };
  }, [t, i18n.language]);
}

type MetricsProps = { row: UsageAuthSummary; format: ReturnType<typeof useMetricsFormat> };

function TokenCounts({ row, format }: MetricsProps) {
  const tokens = row.tokens;
  const reported = readCount(row.total_tokens);
  const nested = readCount(tokens?.total_tokens);
  const total = reported == null ? nested : Math.max(reported, nested ?? 0);
  const cached = readCount(tokens?.cached_tokens);
  const alternate = readCount(tokens?.cache_tokens);
  const parts: [string, number | undefined][] = [
    [format.input, readCount(tokens?.input_tokens)],
    [format.output, readCount(tokens?.output_tokens)],
    [format.cached, cached == null ? alternate : Math.max(cached, alternate ?? 0)],
  ];
  if (readCount(tokens?.cache_creation_tokens))
    parts.push([format.cache_write, tokens?.cache_creation_tokens]);
  if (readCount(tokens?.reasoning_tokens)) parts.push([format.reasoning, tokens?.reasoning_tokens]);
  return (
    <td className={styles.tokens} data-label={format.tokens}>
      <span title={format.exact(total)}>{count(total)}</span>
      {parts.some(([, n]) => n !== undefined && n > 0) && (
        <div className={styles.breakdown}>
          {parts.map(([label, n]) => (
            <span key={label} title={format.exact(n)}>
              {label} {count(n)}
            </span>
          ))}
        </div>
      )}
    </td>
  );
}

function Metrics({ row, format }: MetricsProps) {
  const ok = readCount(row.success_count);
  const failed = readCount(row.failure_count);
  const requests = readCount(row.total_requests);
  const total =
    ok == null && failed == null ? requests : Math.max(requests ?? 0, (ok ?? 0) + (failed ?? 0));
  const rate = total && ok != null ? (ok / total) * 100 : null;
  const rateStyle =
    rate === null
      ? shared.statNeutral
      : rate >= 95
        ? shared.statSuccess
        : rate >= 80
          ? shared.statNeutral
          : shared.statFailure;
  return (
    <>
      <td className={styles.requests} data-label={format.requests_count}>
        <span title={format.exact(total)}>{format.requests(total)}</span>
        {!!total && (ok != null || failed != null) && (
          <div className={styles.breakdown}>
            <span className={shared.statSuccess} title={format.exact(ok)}>
              {format.success} {format.requests(ok)}
            </span>
            <span className={shared.statFailure} title={format.exact(failed)}>
              {format.failure} {format.requests(failed)}
            </span>
          </div>
        )}
      </td>
      <TokenCounts row={row} format={format} />
      <td className={styles.tps} data-label={format.averageTps}>
        <AverageTps performance={row.performance} />
      </td>
      <td className={styles.rate} data-label={format.success_rate}>
        <span className={rateStyle}>{rate === null ? '—' : rate.toFixed(1) + '%'}</span>
      </td>
    </>
  );
}

type ModelResults = { current?: UsageAuthModelsResponse; all?: UsageAuthModelsResponse };
type Cache = WeakMap<UsageAuthSummary, ModelResults>;

function Models({
  record,
  index,
  cache,
  range,
  id,
}: {
  record: UsageAuthSummary;
  index: string;
  cache: Cache;
  range?: UsageRangeQuery;
  id: string;
}) {
  const { t } = useTranslation();
  const format = useMetricsFormat();
  const [scope, setScope] = useState<keyof ModelResults>(range ? 'current' : 'all');
  const [results, setResults] = useState<ModelResults>(() => cache.get(record) ?? {});
  const [error, setError] = useState('');
  const response = results[scope];
  const models = Array.isArray(response?.models) ? response.models : [];
  // A successful response alone doesn't mean the server applied the requested bounds.
  const supportsRange = results.current?.range_supported === true;
  const historyOnly =
    !range || range.from === new Date(0).toISOString() || (results.current && !supportsRange);

  useEffect(() => {
    if (response || error) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const data =
          scope === 'current'
            ? await usageApi.getUsageAuthModels(index, controller.signal, range)
            : await usageApi.getUsageAuthModels(index, controller.signal);
        if (controller.signal.aborted) return;
        const next = { ...results, [scope]: data ?? {} };
        cache.set(record, next);
        setResults(next);
      } catch (e) {
        if (controller.signal.aborted) return;
        const status = (e as { status?: number } | null)?.status;
        setError(
          status === 404
            ? t('usage_stats.credential_not_found')
            : e instanceof Error && e.message
              ? e.message
              : t('usage_stats.loading_error')
        );
      }
    };
    void load();
    return () => controller.abort();
  }, [cache, error, index, range, record, response, results, scope, t]);

  return (
    <>
      <tr className={styles.modelHeading} id={id}>
        <td colSpan={6}>
          <div>
            <strong>
              {t(historyOnly ? 'usage_workspace.auth_models_all' : 'usage_stats.credential_models')}
            </strong>
            {!historyOnly && (
              <div
                className={shared.segment}
                role="group"
                aria-label={t('usage_stats.credential_models')}
              >
                {(['current', 'all'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={scope === value && (value === 'all' || supportsRange)}
                    onClick={() => {
                      if (scope === value) return;
                      setError('');
                      setScope(value);
                    }}
                  >
                    {t(value === 'current' ? 'throughput.current_range' : 'throughput.all_time')}
                  </button>
                ))}
              </div>
            )}
            {response?.truncated && (
              <span title={t('throughput.partial_hint')}>{t('throughput.partial')}</span>
            )}
            {error ? (
              <span role="alert">
                {error}{' '}
                <Button size="sm" variant="ghost" onClick={() => setError('')}>
                  {t('usage_workspace.retry')}
                </Button>
              </span>
            ) : !response ? (
              <span role="status">{t('common.loading')}</span>
            ) : !models.length ? (
              <span>{t('usage_stats.credential_models_empty')}</span>
            ) : null}
          </div>
        </td>
      </tr>
      {models.map((model, i) => {
        const name = String(model.model ?? model.name ?? model.label ?? '—');
        return (
          <tr className={styles.model} key={name + '-' + i}>
            <td className={styles.name}>{name}</td>
            <Metrics row={model} format={format} />
            <td className={styles.action} />
          </tr>
        );
      })}
    </>
  );
}

export function CredentialUsageTable({
  rows,
  loading,
  range,
}: {
  rows: UsageAuthSummary[];
  loading: boolean;
  range?: UsageRangeQuery;
}) {
  const { t } = useTranslation();
  const format = useMetricsFormat();
  const id = useId();
  const config = useConfigStore((state) => state.config);
  const channels = useMemo(() => channelNames(config ?? {}), [config]);
  const labels = useMemo(() => {
    const names = new Map<string, string>();
    rows.forEach((row, i) => {
      const index = credentialIndex(row.auth_index ?? row.authIndex);
      const name =
        (index && channels.get(index)) ||
        credentialName(row) ||
        unnamedCredential(index, t('usage_stats.credential_name'));
      names.set(index ?? '#' + i, name);
    });
    return distinctNames(names);
  }, [channels, rows, t]);
  // Scope both caches to the parent bounds, even when it reuses the same record.
  const { from, to } = range ?? {};
  const details = useMemo(
    () => ({
      key: JSON.stringify([from, to]),
      range: from || to ? { from, to } : undefined,
      cache: new WeakMap<UsageAuthSummary, ModelResults>(),
    }),
    [from, to]
  );
  const [expanded, setExpanded] = useState<UsageAuthSummary | null>(null);
  return (
    <div
      className={styles.scroll}
      role="region"
      tabIndex={0}
      aria-label={t('usage_stats.credential_stats')}
    >
      <table className={styles.usage}>
        <thead>
          <tr>
            <th scope="col">{t('usage_stats.credential_name')}</th>
            <th scope="col">{t('usage_stats.requests_count')}</th>
            <th scope="col">{t('usage_workspace.tokens')}</th>
            <th scope="col" title={t('throughput.hint')}>
              {format.averageTps}
            </th>
            <th scope="col">{t('usage_stats.success_rate')}</th>
            <th scope="col">{t('usage_stats.credential_models')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const index = credentialIndex(row.auth_index ?? row.authIndex);
            const name = labels.get(index ?? '#' + i);
            const source = sourceLabel(row);
            const open = expanded === row;
            const action = t(
              open ? 'usage_stats.credential_models_hide' : 'usage_stats.credential_models_show'
            );
            return (
              <Fragment key={index ?? row.id ?? i}>
                <tr className={styles.credential} data-expanded={open}>
                  <td className={styles.name}>
                    <strong title={index ?? undefined}>{name}</strong>
                    {source && <span>{source}</span>}
                    {row.truncated && (
                      <span title={t('throughput.partial_hint')}>{t('throughput.partial')}</span>
                    )}
                    {row.stale && (
                      <span className={styles.stale}>{t('usage_stats.credential_stale')}</span>
                    )}
                  </td>
                  <Metrics row={row} format={format} />
                  <td className={styles.action}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title={name}
                      aria-expanded={open}
                      aria-controls={open ? id : undefined}
                      disabled={!index || loading}
                      onClick={() => setExpanded(open ? null : row)}
                    >
                      {action}
                      {open ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
                    </Button>
                  </td>
                </tr>
                {open && index && (
                  <Models
                    key={details.key}
                    record={row}
                    index={index}
                    cache={details.cache}
                    range={details.range}
                    id={id}
                  />
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
