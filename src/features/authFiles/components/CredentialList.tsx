import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronRight, IconEdit, IconKey, IconX } from '@/components/ui/icons';
import type { AuthFileItem } from '@/types';
import type { CredentialQuotaSource, TrafficSnapshot } from '@/features/traffic/types';
import type { ResolvedTheme } from '../constants';
import { describeCredentials } from '../credentialPresentation';
import { credentialHints, credentialLabel, readableName } from './credentialLabels';
import type { CodexRenewalActions } from './CodexRenewal';
import renewalStyles from './CodexRenewal.module.scss';
import styles from '@/pages/AuthFilesPage.module.scss';
import summaryStyles from './CredentialSummary.module.scss';
import { CredentialUsageCost } from './CredentialUsageCost';
import { CredentialQuota } from './CredentialQuota';
import { CredentialSummaryCard } from './CredentialSummaryCard';
import type { CredentialView } from '../uiState';
import type { AuthFileUsageSummary } from '../hooks/useAuthFilesUsageSummary';

type Props = {
  view: CredentialView;
  summaries: ReadonlyMap<string, AuthFileUsageSummary>;
  showCost: boolean;
  onReorder?: (file: AuthFileItem) => void;
  getStatusAction: (
    file: AuthFileItem
  ) => { disabled: boolean; pending: boolean; setEnabled: (value: boolean) => void } | undefined;
  files: AuthFileItem[];
  selectable: AuthFileItem[];
  selected: Set<string>;
  theme: ResolvedTheme;
  asOf: number;
  traffic: {
    visible: boolean;
    stale: boolean;
    unsupported: boolean;
    items: Record<string, TrafficSnapshot>;
    quotas?: ReadonlyMap<string, CredentialQuotaSource>;
  };
  onToggle: (name: string) => void;
  onSelectPage: (checked: boolean) => void;
  getEditAction: (file: AuthFileItem) => { disabled: boolean; open: () => void } | undefined;
  getCodexRenewalActions?: (file: AuthFileItem) => CodexRenewalActions;
  renderCard: (file: AuthFileItem, quota: CredentialQuotaSource) => ReactNode;
};

export function CredentialList({
  view,
  summaries,
  showCost,
  onReorder,
  getStatusAction,
  files,
  selectable,
  selected,
  theme,
  asOf,
  traffic,
  onToggle,
  onSelectPage,
  getEditAction,
  getCodexRenewalActions,
  renderCard,
}: Props) {
  const { t } = useTranslation();
  const grid = view !== 'list';
  // Expire visible quota observations even when live request polling is off.
  const [checkedAt, setCheckedAt] = useState(Date.now);
  useEffect(() => {
    const check = () => {
      if (!document.hidden) setCheckedAt(Date.now());
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  const quotaAsOf = Math.max(checkedAt, asOf);
  const id = useId();
  const [expanded, setExpanded] = useState<string | null>(null);
  const rowButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const checkAll = useRef<HTMLInputElement>(null);
  const selectableNames = useMemo(() => new Set(selectable.map((item) => item.name)), [selectable]);
  const rows = useMemo(() => {
    const entries = describeCredentials(files, theme, t, quotaAsOf).map((row) => {
      const label = credentialLabel(row.file, row.providerLabel, row.authIndex);
      const shortName = label === row.label ? row.shortName : label;
      return { ...row, label, shortName };
    });
    const hints = credentialHints(
      entries.map(({ file, shortName, label, ref, identity }) => {
        const parent = readableName(ref?.parent_name, identity);
        return {
          label: grid ? shortName : label,
          id: identity,
          description:
            parent && parent !== label ? parent : file.routing_alias || file.api_key_mask,
        };
      })
    );
    return entries.map((row, i) => ({
      ...row,
      identifier: hints[i],
      name: hints[i] ? row.label + ' · ' + hints[i] : row.label,
    }));
  }, [files, theme, t, quotaAsOf, grid]);
  const selectedCount = selectable.filter((item) => selected.has(item.name)).length;
  const all = selectable.length > 0 && selectedCount === selectable.length;
  useLayoutEffect(() => {
    if (checkAll.current) checkAll.current.indeterminate = selectedCount > 0 && !all;
  }, [selectedCount, all]);
  useLayoutEffect(() => {
    if (!expanded) return;
    if (grid && panel.current) {
      panel.current.focus({ preventScroll: true });
      panel.current.scrollIntoView({ block: 'nearest' });
    } else {
      rowButton.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [expanded, grid]);

  // A common action column keeps status, priority and live metrics aligned.
  const showSignIn = !!getCodexRenewalActions && rows.some((row) => row.needsSignIn);
  const trafficNotice = traffic.unsupported
    ? 'traffic.unsupported'
    : traffic.stale
      ? Object.keys(traffic.items).length
        ? 'traffic.stale'
        : 'traffic.unavailable'
      : null;
  return (
    <div
      className={styles.list}
      data-live={traffic.visible}
      data-cost={showCost}
      data-sign-in={showSignIn}
    >
      {traffic.visible && trafficNotice && (
        <p className={styles.trafficNotice} role="status">
          {t(trafficNotice)}
        </p>
      )}
      {!grid && (
        <div className={styles.listHeader}>
          <label className={styles.listCheck}>
            <input
              type="checkbox"
              aria-label={t('auth_files.batch_select_page')}
              ref={checkAll}
              disabled={!selectable.length}
              checked={all}
              onChange={(event) => onSelectPage(event.currentTarget.checked)}
            />
          </label>
          <div className={styles.listColumns} aria-hidden="true">
            <span className={styles.rowName}>{t('credential_desk.name')}</span>
            <span className={styles.rowSource}>{t('auth_files.credential_source_label')}</span>
            <span className={styles.rowStatus}>{t('common.status')}</span>
            <span className={styles.rowQuota}>{t('credential_desk.remaining')}</span>
            {showCost && <span className={styles.rowCost}>{t('credential_desk.cost')}</span>}
            <span className={styles.rowPriority}>{t('common.priority')}</span>
            {traffic.visible && (
              <>
                <span className={styles.rowConcurrency}>{t('traffic.concurrency')}</span>
                <span className={styles.rowRpm}>RPM</span>
              </>
            )}
          </div>
          <span className={styles.switchHeader}>{t('credential_desk.enabled')}</span>
        </div>
      )}
      <ul
        aria-label={t('console_find.credentials')}
        className={grid ? summaryStyles.grid : undefined}
        data-compact={view === 'compact'}
        data-expanded={!!expanded}
      >
        {rows.map((row, index) => {
          const {
            file,
            ref,
            providerLabel,
            icon,
            rowKey,
            authIndex,
            label,
            name,
            identifier,
            status,
            priority,
            source,
          } = row;
          const open = expanded === rowKey;
          const summary = authIndex ? summaries.get(authIndex) : undefined;
          const point = traffic.visible && authIndex ? traffic.items[authIndex] : undefined;
          const quota = (authIndex && traffic.quotas?.get(authIndex)) || file;
          const checked = selected.has(file.name);
          const edit = getEditAction(file);
          const editLabel = t(
            ref ? 'credential_actions.edit_channel' : 'credential_actions.edit_file'
          );
          const nameId = id + '-name-' + index;
          const signIn = row.needsSignIn ? getCodexRenewalActions?.(file) : undefined;
          const editButton = edit && (
            <button
              type="button"
              className={styles.rowEdit}
              aria-label={editLabel}
              aria-describedby={nameId}
              aria-haspopup="dialog"
              title={grid && !ref ? t('auth_files.prefix_proxy_button') : editLabel}
              disabled={edit.disabled}
              onClick={edit.open}
            >
              <IconEdit size={16} aria-hidden="true" />
            </button>
          );
          const onExpand = () => setExpanded(open ? null : rowKey);
          const action = getStatusAction(file);
          const toggle = action && (
            <button
              type="button"
              role="switch"
              aria-label={t('credential_desk.enable', { name })}
              title={
                ref?.parent_disabled
                  ? t('credential_desk.parent_disabled')
                  : t(file.disabled ? 'auth_files.batch_enable' : 'auth_files.batch_disable')
              }
              aria-busy={action.pending}
              aria-checked={!file.disabled}
              disabled={action.disabled}
              className={summaryStyles.switch}
              onClick={() => action.setEnabled(!!file.disabled)}
            />
          );
          const selection = selectableNames.has(file.name) && (
            <label className={styles.listCheck}>
              <input
                type="checkbox"
                checked={checked}
                aria-label={t('credential_desk.select', { name })}
                onChange={() => onToggle(file.name)}
              />
            </label>
          );
          const actions = showSignIn ? (
            <div className={renewalStyles.rowActions}>
              {signIn && (
                <button
                  type="button"
                  className={`${styles.rowEdit} ${renewalStyles.signIn}`}
                  aria-label={t('codex_renewal.for_file', { name: name || authIndex })}
                  title={t('codex_renewal.reauthorize')}
                  aria-haspopup="dialog"
                  disabled={signIn.disabled}
                  onClick={() => signIn.open(file)}
                >
                  <IconKey size={16} aria-hidden="true" />
                </button>
              )}
              {editButton}
            </div>
          ) : (
            editButton
          );
          const detail = open && (
            <div
              className={styles.rowDetail}
              ref={panel}
              tabIndex={-1}
              id={id}
              role="region"
              aria-label={name}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' &&
                  !event.defaultPrevented &&
                  event.currentTarget.contains(event.target as Node)
                ) {
                  event.stopPropagation();
                  rowButton.current?.focus();
                  setExpanded(null);
                }
              }}
            >
              {grid && (
                <button
                  type="button"
                  className={summaryStyles.close}
                  aria-label={t('credential_desk.collapse')}
                  title={t('credential_desk.collapse')}
                  onClick={() => {
                    rowButton.current?.focus();
                    setExpanded(null);
                  }}
                >
                  <IconX size={16} aria-hidden="true" />
                </button>
              )}
              {renderCard(file, quota)}
            </div>
          );
          if (grid) {
            return (
              <Fragment key={rowKey}>
                <li
                  className={summaryStyles.card}
                  data-selected={checked}
                  data-disabled={!!file.disabled}
                  data-expanded={open}
                >
                  <CredentialSummaryCard
                    row={row}
                    nameId={nameId}
                    asOf={quotaAsOf}
                    compact={view === 'compact'}
                    live={traffic.visible}
                    point={point}
                    quota={quota}
                    summary={summary}
                    showCost={showCost}
                    selection={selection}
                    toggle={toggle}
                    actions={actions}
                    expanded={open}
                    triggerRef={open ? rowButton : undefined}
                    detailId={id}
                    onExpand={onExpand}
                    onReorder={
                      onReorder && action && !action.disabled ? () => onReorder(file) : undefined
                    }
                  />
                </li>
                {detail && (
                  <li role="presentation" className={summaryStyles.inspector}>
                    {detail}
                  </li>
                )}
              </Fragment>
            );
          }
          return (
            <li
              key={rowKey}
              className={styles.listEntry}
              data-selected={checked}
              data-expanded={open}
            >
              <div
                className={
                  showSignIn ? [styles.listRow, renewalStyles.signInRow].join(' ') : styles.listRow
                }
              >
                {selection || <span />}
                <button
                  type="button"
                  className={styles.listColumns}
                  ref={open ? rowButton : undefined}
                  aria-expanded={open}
                  aria-controls={open ? id : undefined}
                  onClick={onExpand}
                >
                  <span className={styles.rowName} id={nameId}>
                    {icon ? (
                      <img src={icon} alt="" />
                    ) : (
                      <span aria-hidden="true" className={styles.rowFallback}>
                        {providerLabel.slice(0, 1)}
                      </span>
                    )}
                    <span
                      className={styles.rowText}
                      title={[name, authIndex].filter(Boolean).join(' · ')}
                    >
                      {label}
                    </span>
                    {identifier && (
                      <span className={summaryStyles.identifier}>{identifier}</span>
                    )}
                  </span>
                  <span className={styles.rowSource} title={providerLabel + ' · ' + source}>
                    <span>{providerLabel}</span>
                    {!ref && <span>{source}</span>}
                  </span>
                  <span
                    className={styles.rowStatus}
                    title={status.title}
                    data-warning={!!status.warning}
                    data-disabled={!!file.disabled}
                  >
                    <span className={signIn ? renewalStyles.signInLabel : undefined}>
                      {status.label}
                    </span>
                    {file.disabled && status.warning && <span>{status.warning}</span>}
                  </span>
                  <span className={styles.rowQuota}>
                    <span className={styles.metricLabel}>{t('credential_desk.remaining')} </span>
                    <CredentialQuota file={file} source={quota} asOf={quotaAsOf} inline />
                  </span>
                  {showCost && <CredentialUsageCost cost={summary?.cost} column />}
                  <span className={styles.rowPriority}>
                    <span className={styles.metricLabel}>{t('common.priority')} </span>
                    {priority}
                  </span>
                  {traffic.visible && (
                    <>
                      <span className={styles.rowConcurrency}>
                        <span className={styles.metricLabel}>{t('traffic.concurrency')} </span>
                        {point ? (
                          <>
                            {point.active}
                            <span className={styles.rowLimit}>
                              {' '}
                              / {point.concurrency_limit || t('traffic.unlimited')}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                      <span className={styles.rowRpm}>
                        <span className={styles.metricLabel}>RPM </span>
                        {point?.rpm_60s ?? '—'}
                      </span>
                    </>
                  )}
                  <IconChevronRight className={styles.rowChevron} size={15} aria-hidden="true" />
                </button>
                <span className={styles.rowSwitch}>{toggle}</span>
                {actions}
              </div>
              {detail}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
