import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconDownload, IconRefreshCw, IconTrash2 } from '@/components/ui/icons';
import type { BufferedLine } from '@/features/logViewer/runtime/useLogBuffer';
import type { useLiveLogs } from '@/features/logViewer/runtime/useLiveLogs';
import type { useFileLogs } from '@/features/logViewer/runtime/useFileLogs';
import { useNotificationStore } from '@/stores';
import { downloadBlob } from '@/utils/download';
import type { RuntimeSourceMode, useRuntimeLogCleanup } from './useRuntimeLogSource';
import { useLogMessages } from './logMessages';
import styles from '@/styles/views/LogsPage.module.scss';

type ActionsProps = {
  cached: BufferedLine[];
  results: BufferedLine[];
  refresh: () => void;
  refreshDisabled: boolean;
  clearDisplay: () => void;
};

export function RuntimeLogActions({
  cached,
  results,
  refresh,
  refreshDisabled,
  clearDisplay,
}: ActionsProps) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const download = (filtered: boolean) => {
    const text = (filtered ? results : cached).map((line) => line.raw).join('\n');
    downloadBlob({
      filename: filtered ? 'filtered-logs.txt' : 'logs.txt',
      blob: new Blob([text], { type: 'text/plain' }),
    });
    showNotification(t('logs.download_success'), 'success');
  };
  return (
    <div className={styles.actions}>
      <button
        type="button"
        onClick={refresh}
        disabled={refreshDisabled}
        title={t('logs.refresh_button')}
        aria-label={t('logs.refresh_button')}
      >
        <IconRefreshCw size={16} />
      </button>
      {results.length < cached.length && (
        <button
          type="button"
          disabled={!results.length}
          onClick={() => download(true)}
          title={m('filtered')}
          aria-label={m('filtered')}
        >
          <IconDownload size={16} />
          {results.length}
        </button>
      )}
      <button
        type="button"
        disabled={!cached.length}
        onClick={() => download(false)}
        title={t('console_overview.download_buffer', { count: cached.length })}
        aria-label={t('console_overview.download_buffer', { count: cached.length })}
      >
        <IconDownload size={16} />
        {results.length < cached.length && t('console_overview.download_all')}
      </button>
      <button
        type="button"
        onClick={clearDisplay}
        title={t('logs.clear_display_button')}
        aria-label={t('logs.clear_display_button')}
      >
        <IconTrash2 size={16} />
      </button>
    </div>
  );
}

type LiveState = ReturnType<typeof useLiveLogs>;

type SourceControlsProps = {
  mode: RuntimeSourceMode;
  live: Pick<LiveState, 'state' | 'lastError' | 'usingFallback' | 'retry'>;
  selectSource: (enable: boolean) => void;
  onFollow: (follow: boolean) => void;
  onPolling: (enabled: boolean) => void;
  children: ReactNode;
};

export function RuntimeSourceControls({
  mode,
  live,
  selectSource,
  onFollow,
  onPolling,
  children,
}: SourceControlsProps) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const {
    liveAvailable,
    fileAvailable,
    usingLive,
    fileDisabled,
    liveEnabled,
    paused,
    filePolling,
  } = mode;
  return (
    <>
      <div className={styles.tabBar} role="group" aria-label={m('source')}>
        <button
          type="button"
          onClick={() => selectSource(true)}
          disabled={!liveAvailable}
          aria-pressed={usingLive}
        >
          {m('live')}
        </button>
        <button
          type="button"
          onClick={() => selectSource(false)}
          disabled={!fileAvailable}
          aria-pressed={!usingLive && !fileDisabled}
        >
          {m('file')}
        </button>
      </div>
      {children}
      {liveEnabled && (
        <span role="status" className={styles.liveStatus} data-state={live.state}>
          {t(
            live.state === 'error'
              ? 'console_overview.live_failed'
              : 'logs.live_state_' + live.state
          )}
        </span>
      )}
      {usingLive ? (
        <ToggleSwitch checked={!paused} label={m('follow')} onChange={onFollow} />
      ) : (
        !fileDisabled && (
          <ToggleSwitch checked={filePolling} onChange={onPolling} label={t('logs.auto_refresh')} />
        )
      )}
      {liveEnabled && (live.lastError || live.state === 'error' || live.usingFallback) && (
        <Button variant="ghost" size="sm" disabled={paused} onClick={live.retry}>
          {t('logs.live_reconnect')}
        </Button>
      )}
    </>
  );
}

type NoticeProps = {
  mode: RuntimeSourceMode;
  live: Pick<LiveState, 'gapCount' | 'usingFallback' | 'lastError' | 'denied'>;
  file: Pick<ReturnType<typeof useFileLogs>, 'error' | 'denied' | 'gap' | 'legacy'>;
  fileOff: boolean;
  clipped: boolean;
};

export function RuntimeLogNotices({ mode, live, file, fileOff, clipped }: NoticeProps) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const { usingLive, fileDisabled, liveEnabled, filePolling } = mode;
  return (
    <>
      {!usingLive && file.error && (
        <div role="alert" className="error-box">
          {file.error}
        </div>
      )}
      {fileOff && (
        <span className={styles.liveHint} role="status">
          {t('logs.file_logging_disabled_hint')}
        </span>
      )}
      {liveEnabled && live.gapCount > 0 && (
        <span className={styles.liveGap} role="status">
          {t('logs.live_gap', { count: live.gapCount })}
        </span>
      )}
      {live.usingFallback && !file.denied ? (
        <span className={styles.liveHint} role="status">
          {t(
            fileDisabled
              ? 'logs.live_and_file_unavailable_hint'
              : filePolling
                ? 'logs.live_fallback_hint'
                : 'console_overview.polling_stopped'
          )}
        </span>
      ) : (
        usingLive &&
        (live.lastError || live.denied) && (
          <span className={styles.liveHint} role="status">
            {live.denied ? m('denied') : live.lastError}
          </span>
        )
      )}
      {clipped && (
        <span className={styles.liveGap} role="status">
          {m('clipped')}
        </span>
      )}
      {!usingLive && file.gap && (
        <span className={styles.liveGap} role="status">
          {m(file.gap === 'reset' ? 'fileGap' : 'fileSkipped')}
        </span>
      )}
      {!usingLive && !fileDisabled && file.legacy && filePolling && (
        <span className={styles.liveHint}>{m('legacyPoll')}</span>
      )}
    </>
  );
}

export function RuntimeViewOptions({
  total,
  count,
  showRaw,
  setShowRaw,
  cleanup,
}: {
  total: number;
  count: number;
  showRaw: boolean;
  setShowRaw: (value: boolean) => void;
  cleanup: ReturnType<typeof useRuntimeLogCleanup>;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.viewOptions}>
      {!!total && (
        <span className={styles.resultCount}>
          {count} / {total} {t('logs.lines')}
        </span>
      )}
      <ToggleSwitch
        checked={showRaw}
        onChange={setShowRaw}
        label={<span title={t('logs.show_raw_logs_hint')}>{t('logs.show_raw_logs')}</span>}
      />
      {cleanup && (
        <Button variant="ghost" size="sm" disabled={cleanup.disabled} onClick={cleanup.run}>
          {cleanup.label}
        </Button>
      )}
    </div>
  );
}
