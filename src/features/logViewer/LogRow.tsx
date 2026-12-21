import { memo, useEffect, useRef, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCopy } from '@/components/ui/icons';
import { credentialText } from '@/features/credentialNames';
import { isTraceableRequestPath } from '@/features/logViewer/runtime/useTraceResolver';
import type { ParsedLogLine } from '@/features/logViewer/runtime/logTypes';
import { isIssue } from '@/features/logViewer/runtime/logTypes';
import { useNotificationStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import { formatUnixTimestamp } from '@/utils/format';
import { logCredentialIndex } from './logCredentials';
import { useLogMessages } from './logMessages';
import styles from '@/styles/views/LogsPage.module.scss';

interface Props {
  line: ParsedLogLine;
  resolvedName?: string;
  index: number;
  onRequest: (id: string) => void;
  onTrace: (line: ParsedLogLine) => void;
}

const noNames = new Map<string, string>();

// Some file logs repeat the parsed ID in the message. Keep the original line for
// search, copy and raw view and remove only the exact field shown by the badge.
function displayMessage({ message, authIndex }: ParsedLogLine) {
  if (!authIndex || !message.includes(authIndex)) return message;
  return message
    .replace(/(^|\s)auth(?:_index)?=("[^"]*"|\S+)(?=\s|$)/g, (field, _, value) =>
      value === authIndex || value === '"' + authIndex + '"' ? '' : field
    )
    .trim();
}

export const LogRow = memo(function LogRow({
  line,
  resolvedName,
  index,
  onRequest,
  onTrace,
}: Props) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const indexId = logCredentialIndex(line.authIndex);
  // Keep short legacy references readable. Current credential hashes are 16 characters.
  const credentialName =
    line.authName ||
    resolvedName ||
    (indexId && indexId.length > 12 ? credentialText(indexId, noNames) : indexId);
  const message = displayMessage(line);
  const canTraceRequest = !!line.requestId || isTraceableRequestPath(line.path);
  const error =
    line.level === 'error' ||
    line.level === 'fatal' ||
    line.level === 'panic' ||
    (line.statusCode ?? 0) >= 500;
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancelLongPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelLongPress, []);
  const startLongPress = (event: PointerEvent<HTMLDivElement>) => {
    const id = line.requestId;
    if (!id) return;
    cancelLongPress();
    press.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => onRequest(id), 650),
    };
  };
  const handleLongPressMove = (event: PointerEvent<HTMLDivElement>) => {
    const point = press.current;
    if (point && (Math.abs(event.clientX - point.x) > 10 || Math.abs(event.clientY - point.y) > 10))
      cancelLongPress();
  };
  const copyLogLine = async (raw: string) => {
    const ok = await copyToClipboard(raw);
    useNotificationStore
      .getState()
      .showNotification(t(ok ? 'logs.copy_success' : 'logs.copy_failed'), ok ? 'success' : 'error');
  };
  return (
    <div
      data-log-index={index}
      className={`${styles.logRow} ${error ? styles.rowError : isIssue(line) ? styles.rowWarn : ''}`}
      onDoubleClick={() => {
        void copyLogLine(line.raw);
      }}
      onPointerDown={(event) => {
        if (!(event.target as Element).closest('button, details')) startLongPress(event);
      }}
      onPointerUp={cancelLongPress}
      onPointerLeave={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onPointerMove={handleLongPressMove}
      title={t('logs.double_click_copy_hint', {
        defaultValue: 'Double-click to copy',
      })}
    >
      <div className={styles.timestamp} title={line.timestamp}>
        {line.timestamp ? formatUnixTimestamp(line.timestamp) : ''}
      </div>
      <div className={styles.rowMain}>
        {line.level && (
          <span
            className={[
              styles.badge,
              line.level === 'info' ? styles.levelInfo : '',
              line.level === 'warn' ? styles.levelWarn : '',
              line.level === 'error' || line.level === 'fatal' || line.level === 'panic'
                ? styles.levelError
                : '',
              line.level === 'debug' ? styles.levelDebug : '',
              line.level === 'trace' ? styles.levelTrace : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {line.level.toUpperCase()}
          </span>
        )}

        {typeof line.statusCode === 'number' && (
          <span
            className={[
              styles.badge,
              styles.statusBadge,
              line.statusCode >= 200 && line.statusCode < 300
                ? styles.statusSuccess
                : line.statusCode >= 300 && line.statusCode < 400
                  ? styles.statusInfo
                  : line.statusCode >= 400 && line.statusCode < 500
                    ? styles.statusWarn
                    : styles.statusError,
            ].join(' ')}
          >
            {line.statusCode}
          </span>
        )}

        {line.method && (
          <span className={[styles.badge, styles.methodBadge].join(' ')}>{line.method}</span>
        )}

        {line.path && (
          <span className={styles.path} title={line.path}>
            {line.path}
          </span>
        )}

        {line.latency && <span className={styles.pill}>{line.latency}</span>}
        {line.ip && <span className={styles.pill}>{line.ip}</span>}

        {line.source && (
          <span className={styles.source} title={line.source}>
            {line.source}
          </span>
        )}

        {line.requestId && (
          <button
            type="button"
            className={styles.requestDownload}
            title={m('viewFiles')}
            aria-label={m('viewFiles') + ' ' + line.requestId}
            onClick={() => {
              if (line.requestId) onRequest(line.requestId);
            }}
          >
            {t('logs.request_id_label')} · {line.requestId}
          </button>
        )}
        {credentialName && (
          <span
            className={`${styles.pill} ${styles.credentialName}`}
            title={[line.authName || resolvedName, indexId].filter(Boolean).join('\n')}
          >
            {t('logs.credential_label')}: {credentialName}
          </span>
        )}
        {line.provider && <span className={styles.badge}>{line.provider}</span>}
        {line.code && <span className={styles.pill}>{line.code}</span>}
        {line.stage && <span className={styles.pill}>{line.stage}</span>}
        {line.upstreamRequestId && (
          <span className={styles.pill}>
            {t('logs.upstream_request_id_label')}: {line.upstreamRequestId}
          </span>
        )}

        {line.attempts != null && line.attempts > 1 && (
          <span className={styles.pill}>
            {m('attempts')} · {line.attempts}
          </span>
        )}
        {message && <span className={styles.message}>{message}</span>}
        {line.responseBody && (
          <details className={styles.responseDetails}>
            <summary>{t('logs.response_body_label')}</summary>
            <pre>{line.responseBody}</pre>
            {line.responseTruncated && <span className={styles.liveGap}>{m('truncated')}</span>}
          </details>
        )}

        {canTraceRequest && (
          <button
            type="button"
            className={styles.traceButton}
            onClick={(event) => {
              event.stopPropagation();
              cancelLongPress();
              onTrace(line);
            }}
            title={t('logs.trace_button')}
          >
            {t('logs.trace_button')}
          </button>
        )}
      </div>
      <button
        type="button"
        className={styles.copyButton}
        aria-label={t('console_overview.copy_line')}
        title={t('console_overview.copy_line')}
        onClick={() => void copyLogLine(line.raw)}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <IconCopy size={14} />
      </button>
    </div>
  );
});
