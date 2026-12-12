import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { IconChevronRight, IconEdit } from '@/components/ui/icons';
import type { AuthFileItem } from '@/types';
import type { TrafficSnapshot } from '@/features/traffic/types';
import { normalizeAuthIndex } from '@/utils/usage';
import { parseTimestampMs } from '@/utils/timestamp';
import {
  getAuthFileIcon,
  getAuthFileStatusMessage,
  getTypeLabel,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
  parseDisableCoolingValue,
  parsePriorityValue,
  type ResolvedTheme,
} from '../constants';
import styles from '@/pages/AuthFilesPage.module.scss';

type Props = {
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
  };
  onToggle: (name: string) => void;
  onSelectPage: (checked: boolean) => void;
  getEditAction: (file: AuthFileItem) => { disabled: boolean; open: () => void } | undefined;
  renderCard: (file: AuthFileItem) => ReactNode;
};

function rowStatus(file: AuthFileItem, t: TFunction, asOf: number) {
  const message = getAuthFileStatusMessage(file);
  const code = Number(
    file.lastErrorStatusCode ?? file.last_error_status_code ?? file.last_error?.http_status
  );
  const recovery = file.account_info_recovery_state;
  const disabled = file.disabled === true;
  const cooldown =
    parseDisableCoolingValue(file.cooldownActive ?? file.cooldown_active) &&
    parseTimestampMs(file.cooldownUntil ?? file.cooldown_until) > asOf;
  const issue = () => {
    if (
      file.retired ||
      [file.provider, file.type].some((v) => normalizeProviderKey(String(v)) === 'gemini-cli')
    )
      return t('auth_files.health_status_unsupported');
    if (file.retained_for_dependents || file.deletion_state === 'retained_for_dependents')
      return t('auth_files.retained_codex_state');
    if (code > 0) return 'HTTP ' + code;
    if (cooldown) return t('credential_desk.cooldown');
    if (recovery && recovery !== 'idle')
      return t('auth_files.chatgpt_web_recovery_states.' + recovery, { defaultValue: recovery });
    if (file.source_missing) return t('auth_files.chatgpt_web_source_missing_state');
    if (file.lifecycle_state && file.lifecycle_state !== 'active')
      return t('auth_files.chatgpt_web_lifecycle_' + file.lifecycle_state, {
        defaultValue: file.lifecycle_state,
      });
    if (
      file.unavailable ||
      file.status === 'error' ||
      (message && !/^(ok|healthy|ready|success|available)$/i.test(message))
    )
      return t('credential_desk.problem');
    return '';
  };
  const warning = issue();
  const label = disabled
    ? t('auth_files.health_status_disabled')
    : warning || (isRuntimeOnlyAuthFile(file) ? t('auth_files.type_virtual') : t('common.enabled'));
  return {
    label,
    warning,
    title: [label, disabled ? warning : '', message].filter(Boolean).join(' · '),
  };
}

export function CredentialList({
  files,
  selectable,
  selected,
  theme,
  asOf,
  traffic,
  onToggle,
  onSelectPage,
  getEditAction,
  renderCard,
}: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState<string | null>(null);
  const rowButton = useRef<HTMLButtonElement>(null);
  const checkAll = useRef<HTMLInputElement>(null);
  const selectableNames = new Set(selectable.map((item) => item.name));
  const selectedCount = selectable.filter((item) => selected.has(item.name)).length;
  const all = selectable.length > 0 && selectedCount === selectable.length;
  useLayoutEffect(() => {
    if (checkAll.current) checkAll.current.indeterminate = selectedCount > 0 && !all;
  }, [selectedCount, all]);
  useLayoutEffect(() => {
    if (!expanded) return;
    rowButton.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);

  const trafficNotice = traffic.unsupported
    ? 'traffic.unsupported'
    : traffic.stale
      ? Object.keys(traffic.items).length
        ? 'traffic.stale'
        : 'traffic.unavailable'
      : null;
  return (
    <div className={styles.list} data-live={traffic.visible}>
      {traffic.visible && trafficNotice && (
        <p className={styles.trafficNotice} role="status">
          {t(trafficNotice)}
        </p>
      )}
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
          <span className={styles.rowPriority}>{t('common.priority')}</span>
          {traffic.visible && (
            <>
              <span className={styles.rowConcurrency}>{t('traffic.concurrency')}</span>
              <span className={styles.rowRpm}>RPM</span>
            </>
          )}
        </div>
      </div>
      <ul aria-label={t('console_find.credentials')}>
        {files.map((file, index) => {
          const open = expanded === file.name;
          const ref = file.config_ref;
          const provider = normalizeProviderKey(
            String(
              ref?.kind === 'interactions'
                ? 'gemini'
                : (ref?.kind ?? file.provider ?? file.type ?? 'unknown')
            )
          );
          const icon = getAuthFileIcon(provider, theme);
          const providerLabel = ref
            ? t('api_credentials.kinds.' + ref.kind)
            : getTypeLabel(t, provider);
          const name = ref ? file.display_name || ref.parent_name || providerLabel : file.name;
          const authIndex = normalizeAuthIndex(file.auth_index ?? file.authIndex);
          const point = traffic.visible && authIndex ? traffic.items[authIndex] : undefined;
          const status = rowStatus(file, t, asOf);
          const source =
            ref || file.entry_kind === 'api'
              ? t('api_credentials.source_api')
              : t('api_credentials.source_file');
          const checked = selected.has(file.name);
          const edit = getEditAction(file);
          const editLabel = t(
            ref ? 'credential_actions.edit_channel' : 'credential_actions.edit_file'
          );
          const nameId = id + '-name-' + index;
          return (
            <li
              key={file.name}
              className={styles.listEntry}
              data-selected={checked}
              data-expanded={open}
            >
              <div className={styles.listRow}>
                {selectableNames.has(file.name) ? (
                  <label className={styles.listCheck}>
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={t('credential_desk.select', { name })}
                      onChange={() => onToggle(file.name)}
                    />
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  className={styles.listColumns}
                  ref={open ? rowButton : undefined}
                  aria-expanded={open}
                  aria-controls={open ? id : undefined}
                  onClick={() => setExpanded(open ? null : file.name)}
                >
                  <span className={styles.rowName} id={nameId}>
                    {icon ? (
                      <img src={icon} alt="" />
                    ) : (
                      <span aria-hidden="true" className={styles.rowFallback}>
                        {providerLabel.slice(0, 1)}
                      </span>
                    )}
                    <span className={styles.rowText} title={name}>
                      {name}
                    </span>
                    {ref && authIndex && (
                      <span className={styles.rowId} title={authIndex}>
                        {authIndex}
                      </span>
                    )}
                  </span>
                  <span className={styles.rowSource} title={providerLabel + ' · ' + source}>
                    <span>{providerLabel}</span>
                    <span>{source}</span>
                  </span>
                  <span
                    className={styles.rowStatus}
                    title={status.title}
                    data-warning={!!status.warning}
                    data-disabled={!!file.disabled}
                  >
                    <span>{status.label}</span>
                    {file.disabled && status.warning && <span>{status.warning}</span>}
                  </span>
                  <span className={styles.rowPriority}>
                    <span className={styles.metricLabel}>{t('common.priority')} </span>
                    {parsePriorityValue(file.priority) ?? 0}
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
                {edit && (
                  <button
                    type="button"
                    className={styles.rowEdit}
                    aria-label={editLabel}
                    aria-describedby={nameId}
                    aria-haspopup="dialog"
                    title={editLabel}
                    disabled={edit.disabled}
                    onClick={edit.open}
                  >
                    <IconEdit size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              {open && (
                <div
                  className={styles.rowDetail}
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
                  {renderCard(file)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
