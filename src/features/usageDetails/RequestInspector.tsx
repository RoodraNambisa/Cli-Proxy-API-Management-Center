import { memo, useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { IconChevronDown, IconChevronUp, IconX, IconCheck } from '@/components/ui/icons';
import { formatDurationMs } from '@/utils/usage';
import { isLocalClientIp } from '@/utils/usage/clientIp';
import { useConfigStore } from '@/stores/useConfigStore';
import {
  audioScenarios,
  audioTokenEstimates,
  formatMediaAmount,
  mediaCostLabel,
  mediaDurations,
  mediaKindLabel,
  webRTCFields,
} from '@/utils/usage/media';
import {
  mediaRows,
  formatExecutionValue,
  hasWebSocketEvidence,
  tierFields,
} from '@/utils/usage/execution';
import { formatTps, tpsCalculation } from '@/utils/usage/throughput';
import type { RequestEventRow } from './rows';
import { CopyableValue } from './CopyableValue';
import { Correlation } from './Correlation';
import { AttemptHistory } from './AttemptHistory';
import { columnLabel, transportFields } from './columns';
import {
  formatDateTime,
  formatEffort,
  problem,
  protocolLabel,
  renewalLabel,
  retryCounts,
  shown,
  summary,
  transportLabel,
  completedStatus,
  outcomeTone,
  workMode,
} from './presentation';
import styles from './Inspector.module.scss';

interface Props {
  row: RequestEventRow;
  position: number;
  count: number;
  onClose: () => void;
  onMove: (by: number) => void;
  inline: boolean;
  onSession?: (id: string) => void;
  session?: string;
  onDiagnostics: () => void;
}
const available = (value: ReactNode) =>
  value !== undefined && value !== null && value !== '' && value !== false;
function Pairs({ values }: { values: [string, ReactNode][] }) {
  const visible = values.filter(([, v]) => available(v));
  if (!visible.length) return null;
  return (
    <dl className={styles.pairs}>
      {visible.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function Step({ label, value, sub }: { label: string; value?: string; sub?: string }) {
  return (
    <div className={styles.step}>
      <dt>{label}</dt>
      <dd>
        <b>{value || '—'}</b>
        {sub && <small>{sub}</small>}
      </dd>
    </div>
  );
}

function Reasoning({ row: r }: { row: RequestEventRow }) {
  const { t, i18n } = useTranslation();
  const e = r.evidence,
    x = r.execution;
  const state = r.persistent;
  const evidence = state?.proof;
  const confirmed = evidence === 'confirmed' || evidence === 'turn_start' || evidence === 'renewed';
  const display = summary(r, t);
  const hint =
    e?.effort_source === 'previous_response'
      ? 'continued_hint'
      : e?.outbound_update &&
          e.response_effort &&
          e.response_effort === e.outbound_effort &&
          e.outbound_effort !== e.outbound_update
        ? 'echo_hint'
        : e?.transform === 'compatibility' && e.client_update && !e.outbound_update
          ? 'folded_hint'
          : null;
  const recorded =
    e?.client_effort ||
    e?.client_update ||
    e?.outbound_effort ||
    e?.outbound_update ||
    e?.response_effort ||
    e?.effort_source ||
    state?.client ||
    state?.outbound ||
    state?.responseMode;
  if (!recorded && !x.reasoning_effort && !x.work_mode && !evidence && !r.previousEffort)
    return null;
  const explain = (base?: string, update?: string) => {
    if (!update) return undefined;
    return base
      ? t('detail_desk.update_from_base', { base: formatEffort(base, t) })
      : t('detail_desk.origin_update');
  };
  const level = (value?: string) => formatEffort(value, t);
  const infer = display.title !== '—' ? display.title : undefined;
  const step = (side: 'client' | 'outbound' | 'response', base?: string, update?: string) => {
    const mode = workMode(r, side, t);
    const effort = update || base || (state?.[side] === 'codex' ? 'disabled' : undefined);
    const reply = side === 'response';
    const label = t('detail_desk.' + (reply ? 'reply' : side));
    const sent = side === 'outbound' && r.record.persistent?.sent;
    const extra = [
      mode && effort && effort !== mode && (effort === 'persistent' ? effort : level(effort)),
      explain(base, update),
      reply && !mode && effort && t('detail_desk.base_value'),
    ];
    return (
      <Step
        label={sent ? label + ' · ' + t('detail_desk.proof_sent') : label}
        value={mode || (reply && !effort ? t('detail_desk.not_reported') : level(effort))}
        sub={extra.filter(Boolean).join(' · ')}
      />
    );
  };
  return (
    <section>
      <h4>
        {t('detail_desk.reasoning')}
        {infer && <b>{infer}</b>}
      </h4>
      {recorded && (
        <dl className={styles.steps}>
          {step('client', e?.client_effort, e?.client_update)}
          {step('outbound', e?.outbound_effort, e?.outbound_update)}
          {step('response', e?.response_effort)}
        </dl>
      )}
      <Pairs
        values={[
          [
            t(columnLabel('work_mode')),
            x.work_mode && level(x.work_mode) !== infer && level(x.work_mode),
          ],
          [
            t(columnLabel('reasoning_effort')),
            x.reasoning_effort && level(x.reasoning_effort) !== infer && level(x.reasoning_effort),
          ],
          [t(columnLabel('previous_effort')), r.previousEffort && level(r.previousEffort)],
          [
            t(columnLabel('effort_source')),
            e?.effort_source && t('detail_desk.origin_' + e.effort_source),
          ],
          [t(columnLabel('transform')), e?.transform && t('detail_desk.transform_' + e.transform)],
          [t(columnLabel('persistent_protocol')), protocolLabel(r, t)],
          [
            t(columnLabel('confirmation')),
            evidence && (
              <span className={styles.proof} data-proof={evidence}>
                {confirmed && <IconCheck size={14} />}
                {t('detail_desk.proof_' + evidence)}
              </span>
            ),
          ],
          [
            t(columnLabel('renewal_status')),
            evidence !== 'renewed' && state?.renewal !== 'lost' && renewalLabel(r, t),
          ],
          [
            t(columnLabel('deadline_at')),
            e?.deadline_at ? (
              <time dateTime={new Date(e.deadline_at * 1000).toISOString()}>
                {formatDateTime(e.deadline_at, i18n.language)}
              </time>
            ) : null,
          ],
        ]}
      />
      {!!state?.issues.length && (
        <p className={styles.warning}>
          {state.issues.map((issue) => t('detail_desk.issue_' + issue)).join(' · ')}
        </p>
      )}
      {state?.protocol === 'codex' && (
        <p className={styles.note}>{t('detail_desk.native_work_hint')}</p>
      )}
      {hint && <p className={styles.note}>{t('detail_desk.' + hint)}</p>}
    </section>
  );
}

function MediaBilling({ row }: { row: RequestEventRow }) {
  const { t, i18n } = useTranslation();
  const { media_usage: usage, media_cost: cost } = row.record;
  if (!usage && !cost) return null;
  const number = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 15 });
  const audio = cost?.estimate_method === 'audio_duration';
  return (
    <section>
      <h4>
        {t('usage_stats.media_billing.title')}
        {usage && <b>{mediaKindLabel(usage.kind, t)}</b>}
      </h4>
      <Pairs
        values={[
          [
            t('usage_stats.media_billing.source'),
            usage && t('usage_stats.media_billing.source_' + usage.status),
          ],
          ...webRTCFields.map((field): [string, ReactNode] => {
            const value = usage?.[field];
            const key = 'usage_stats.media_billing.' + field;
            return [
              t(key),
              typeof value === 'number' ? number.format(value) : value && t(key + '_' + value),
            ];
          }),
          ...mediaDurations.map((field): [string, ReactNode] => {
            const value = usage?.[field];
            return [
              t('usage_stats.media_billing.' + field),
              value !== undefined && number.format(value) + ' ' + t('usage_stats.duration_unit_s'),
            ];
          }),
          [
            t('usage_stats.media_billing.input_characters'),
            usage?.input_characters !== undefined && number.format(usage.input_characters),
          ],
          [
            t(
              usage?.kind === 'live' && row.transport !== 'websocket'
                ? 'usage_stats.media_billing.project'
                : 'usage_stats.media_billing.project_key'
            ),
            usage?.project !== undefined && t(usage.project ? 'common.yes' : 'common.no'),
          ],
          [t('usage_stats.media_billing.basis'), cost && mediaCostLabel(cost, t)],
          [
            t(audio ? 'usage_stats.media_billing.audio_amount' : columnLabel('media_cost')),
            formatMediaAmount(cost, i18n.language),
          ],
        ]}
      />
      {audio && (
        <>
          <Pairs
            values={[
              ...audioTokenEstimates.map((field): [string, ReactNode] => [
                t('usage_stats.media_billing.' + field),
                cost[field] === undefined ? '—' : number.format(cost[field]),
              ]),
              ...audioScenarios.map((field): [string, ReactNode] => [
                t('usage_stats.media_billing.' + field),
                formatMediaAmount(cost, i18n.language, field),
              ]),
            ]}
          />
          <p className={styles.note}>{t('usage_stats.media_billing.audio_hint')}</p>
        </>
      )}
      {usage?.status === 'unknown' &&
        !usage.project &&
        (!usage.webrtc_mode || usage.webrtc_gap === 'no_control') &&
        (usage.kind === 'live' || usage.kind === 'realtime') &&
        (row.requestPath.endsWith('/realtime/calls') ||
          (row.requestMethod === 'POST' && /\/(live|realtime)$/.test(row.requestPath))) && (
          <p className={styles.note}>{t('usage_stats.media_billing.live_missing')}</p>
        )}
      {usage?.kind === 'speech' && usage.status === 'estimated' && (
        <p className={styles.note}>{t('usage_stats.media_billing.pcm_estimate')}</p>
      )}
      <p className={styles.note}>{t('usage_stats.media_billing.estimate_hint')}</p>
    </section>
  );
}

const TokenUsage = memo(function TokenUsage({ row: r }: { row: RequestEventRow }) {
  const { t } = useTranslation();
  const values = [
    [t('detail_desk.uncached'), r.inputTokens - r.cachedTokens],
    [t('detail_desk.cached'), r.cachedTokens],
    [t('detail_desk.output'), r.outputTokens],
  ] as const;
  const eligible = r.cachedTokens <= r.inputTokens && r.inputTokens + r.outputTokens > 0;
  const media = mediaRows.filter(([, a, b, c]) => [a, b, c].some((k) => r.media[k] !== undefined));
  if (
    !r.totalTokens &&
    !media.length &&
    !r.inputTokens &&
    !r.outputTokens &&
    !r.cachedTokens &&
    !r.cacheCreationTokens &&
    !r.reasoningTokens
  )
    return null;
  return (
    <section>
      <h4>
        {t('detail_desk.tokens')}
        <b>{r.totalTokens ? shown(r.totalTokens) : null}</b>
      </h4>
      {eligible && (
        <div className={styles.meter} aria-hidden="true">
          {values.map(([label, n], i) => (
            <i key={label} data-part={i} hidden={!n} style={{ flex: n }} />
          ))}
        </div>
      )}
      {eligible && (
        <div className={styles.legend}>
          {values.map(([label, n], i) =>
            n > 0 ? (
              <span key={label}>
                <i data-part={i} />
                {label} {shown(n)}
              </span>
            ) : null
          )}
        </div>
      )}
      <Pairs
        values={[
          [t(columnLabel('input_tokens')), r.inputTokens > 0 && shown(r.inputTokens)],
          [
            t(columnLabel('output_tokens')),
            !eligible && r.outputTokens > 0 && shown(r.outputTokens),
          ],
          [
            t(columnLabel('cached_tokens')),
            !eligible && r.cachedTokens > 0 && shown(r.cachedTokens),
          ],
          [
            r.outputTokens >= r.reasoningTokens
              ? t('throughput.reasoning_subset')
              : t(columnLabel('reasoning_tokens')),
            r.reasoningTokens > 0 && shown(r.reasoningTokens),
          ],
          [
            t(columnLabel('cache_creation_tokens')),
            r.cacheCreationTokens > 0 && shown(r.cacheCreationTokens),
          ],
        ]}
      />
      {!!media.length && (
        <div className={styles.media}>
          <table>
            <caption>{t('usage_stats.modality_tokens')}</caption>
            <thead>
              <tr>
                {['media_type', 'input_tokens', 'cached_tokens', 'output_tokens'].map((key) => (
                  <th scope="col" key={key}>
                    {t('usage_stats.' + key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {media.map(([type, ...keys]) => (
                <tr key={type}>
                  <th scope="row">{t('usage_stats.media_' + type)}</th>
                  {keys.map((key) => (
                    <td key={key}>{r.media[key]?.toLocaleString() ?? '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>{t('usage_stats.modality_hint')}</p>
        </div>
      )}
    </section>
  );
});
function LocalClientIpHint() {
  const { t } = useTranslation();
  const canConfigure = useConfigStore(
    (s) => s.config?.raw?.['network-settings-supported'] === true
  );
  return (
    <p className={styles.note}>
      {t('detail_desk.local_ip_hint')}{' '}
      {canConfigure && (
        <a className={styles.link} href="#/config?section=config-network-settings">
          {t('network_settings.proxies')}
        </a>
      )}
    </p>
  );
}

function Body({ row: r, onSession, session, onDiagnostics }: Props) {
  const { t, i18n } = useTranslation();
  const x = r.execution,
    e = r.evidence,
    d = r.diagnostics;
  const counts = r.attempts?.length ? undefined : retryCounts(r);
  const hasTransportDetails = hasWebSocketEvidence(e);
  const waitingForReplay =
    e?.ws_transfer === 'replay_required' && e.ws_recovery === 'replay_requested';
  const problemText = problem(r, t);
  const canGroup =
    x.session_id &&
    onSession &&
    !/\p{Cc}/u.test(x.session_id) &&
    new TextEncoder().encode(x.session_id).length <= 256;
  return (
    <>
      <section>
        <div className={styles.head}>
          <b>{r.model}</b>
          <span data-tone={outcomeTone(r)}>{completedStatus(r, t)}</span>
        </div>
        {x.response_model && x.response_model !== r.model && (
          <div className={styles.responded}>
            {t('usage_stats.response_model')} {x.response_model}
          </div>
        )}
        <div className={styles.byline}>
          <span>
            {[r.source === '-' ? null : r.source, r.timestampLabel].filter(Boolean).join(' · ')}
          </span>
          {canGroup && (
            <button type="button" onClick={() => onSession?.(session ? '' : x.session_id!)}>
              {t(session ? 'detail_desk.stop_session' : 'detail_desk.show_session')}
            </button>
          )}
        </div>
        {(problemText || d.image_aggregation || r.failed) && (
          <div className={styles.problem} data-incomplete={e?.status === 'incomplete' && !r.failed}>
            <span>{problemText}</span>
            {(d.image_aggregation || r.failed) && (
              <button type="button" onClick={onDiagnostics}>
                {t(
                  d.image_aggregation
                    ? 'usage_stats.image_aggregation.title'
                    : 'usage_stats.error_details.view'
                )}
              </button>
            )}
          </div>
        )}
      </section>
      {hasTransportDetails && (
        <section>
          <h4>{t('detail_desk.group_transport')}</h4>
          <Pairs
            values={transportFields.map((key) => [
              t('detail_desk.' + key),
              // The recovery message already asks for a full resend.
              key === 'ws_transfer' && waitingForReplay ? null : transportLabel(r, key, t),
            ])}
          />
        </section>
      )}
      <AttemptHistory row={r} />
      <Reasoning row={r} />
      {tierFields.some((key) => !!x[key]) && (
        <section>
          <h4>{t('detail_desk.group_tiers')}</h4>
          <Pairs
            values={tierFields.map((key) => [
              t(columnLabel(key)),
              x[key] && formatExecutionValue(key, x[key], t),
            ])}
          />
        </section>
      )}
      <section>
        <h4>
          {t('detail_desk.execution')}
          {!hasTransportDetails && r.transport && (
            <b>{transportLabel(r, 'upstream_transport', t)}</b>
          )}
        </h4>
        <Pairs
          values={[
            [
              t(columnLabel('request_path')),
              [r.requestMethod, r.requestPath].filter(Boolean).join(' '),
            ],
            [
              t('detail_desk.upstream_target'),
              r.record.upstream_target && (
                <CopyableValue
                  name={t('detail_desk.upstream_target')}
                  value={r.record.upstream_target}
                />
              ),
            ],
            [
              t(columnLabel('client_ip')),
              r.record.client_ip && (
                <CopyableValue
                  key={r.record.client_ip}
                  name={t(columnLabel('client_ip'))}
                  value={r.record.client_ip}
                />
              ),
            ],
            [t(columnLabel('auth_index')), r.authIndex !== '-' && r.authIndex],
            [t(columnLabel('status')), e?.status && t('detail_desk.status_' + e.status)],
            [t(columnLabel('status_code')), d.status_code],
            [t('usage_stats.error_details.upstream_status'), d.upstream_status_code],
            [
              t(columnLabel('stream')),
              r.stream === undefined
                ? undefined
                : t(
                    r.stream
                      ? 'usage_stats.response_streaming'
                      : 'usage_stats.response_non_streaming'
                  ),
            ],
            [
              t(columnLabel('generate')),
              r.generate === undefined
                ? undefined
                : t(
                    r.generate
                      ? 'usage_stats.generation_requested'
                      : 'usage_stats.generation_not_requested'
                  ),
            ],
            [t(columnLabel('attempts')), counts?.attempts],
            [t(columnLabel('retries')), counts?.retries],
            [t(columnLabel('credential_switches')), counts?.switches],
            [t(columnLabel('latency')), r.latencyMs !== null && formatDurationMs(r.latencyMs)],
            [
              t(columnLabel('tps')),
              r.record.tps !== undefined && (
                <span
                  title={[
                    tpsCalculation(r.outputTokens, r.latencyMs, i18n.language, r.record.tps),
                    t('throughput.hint'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {formatTps(r.record.tps, i18n.language)} {t('throughput.unit')}
                </span>
              ),
            ],
            [t(columnLabel('ttft_ms')), r.ttftMs !== null && formatDurationMs(r.ttftMs)],
            [
              t(columnLabel('first_packet_ms')),
              r.firstPacketMs !== null && formatDurationMs(r.firstPacketMs),
            ],
          ]}
        />
        {r.record.client_ip && isLocalClientIp(r.record.client_ip) && <LocalClientIpHint />}
      </section>
      <MediaBilling row={r} />
      <TokenUsage row={r} />
      <Correlation row={r} />
    </>
  );
}

export function RequestInspector(props: Props) {
  const { t } = useTranslation();
  const { onClose, onMove, position, count, inline } = props;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = ref.current;
    if (panel?.parentElement) panel.parentElement.scrollTop = 0;
  }, [inline, props.row.id]);
  useEffect(() => {
    const panel = ref.current;
    const key = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      if (ev.target instanceof Element) {
        const target = ev.target;
        const dialog = target.closest('[role="dialog"]');
        if (dialog && !dialog.contains(panel)) return;
        if (
          target.closest(
            'input,textarea,select,[role="listbox"],[role="combobox"],[role="menu"],[contenteditable=true]'
          )
        )
          return;
        if (
          inline &&
          ev.key !== 'Escape' &&
          !panel?.closest('[data-split]')?.contains(target) &&
          target !== document.body
        )
          return;
      }
      if (inline && ev.key === 'Escape') {
        if (document.querySelector('[role="listbox"],[role="menu"],[role="dialog"]')) return;
        ev.preventDefault();
        onClose();
        return;
      }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        onMove(ev.key === 'ArrowDown' ? 1 : -1);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [inline, onClose, onMove, position]);
  const title = t('usage_stats.execution_details');
  const header = (
    <div className={styles.heading}>
      <b>{title}</b>
      <small>
        {position + 1} / {count}
      </small>
      <button
        type="button"
        onClick={() => onMove(-1)}
        aria-label={t('detail_desk.previous_row')}
        disabled={position === 0}
      >
        <IconChevronUp size={16} />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        aria-label={t('detail_desk.next_row')}
        disabled={position === count - 1}
      >
        <IconChevronDown size={16} />
      </button>
      {inline && (
        <button type="button" onClick={onClose} aria-label={t('common.close')}>
          <IconX size={16} />
        </button>
      )}
    </div>
  );
  const body = (
    <div ref={ref} className={styles.body}>
      <Body {...props} />
    </div>
  );
  if (!inline)
    return (
      <Modal open className={styles.drawer} title={header} width={485} onClose={onClose}>
        {body}
      </Modal>
    );
  return (
    <aside className={styles.inline} role="region" aria-label={title}>
      {header}
      <div className={styles.inside}>{body}</div>
    </aside>
  );
}
