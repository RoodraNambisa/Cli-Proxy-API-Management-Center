import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useTraceResolver } from '@/pages/hooks/useTraceResolver';
import type { ParsedLogLine } from '@/pages/hooks/logTypes';
import { useLogMessages } from './logMessages';
import styles from '@/pages/LogsPage.module.scss';

interface Props {
  line: ParsedLogLine;
  onClose: () => void;
  onFiles: (id: string) => void;
}

export function LogTraceDialog({ line, onClose, onFiles }: Props) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const trace = useTraceResolver(line);
  const info = (key: string, value?: string | number | null) => (
    <div className={styles.traceInfoItem}>
      <span className={styles.traceInfoLabel}>{t('logs.trace_' + key)}</span>
      <span className={styles.traceInfoValue}>{value || '—'}</span>
    </div>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={m('trace')}
      width={660}
      footer={
        <>
          {line.requestId && (
            <Button
              variant="secondary"
              onClick={() => {
                if (line.requestId) onFiles(line.requestId);
              }}
            >
              {m('viewFiles')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <div className={styles.tracePanel}>
        {!line.requestId && <div className={styles.traceNotice}>{m('estimate')}</div>}
        <h3 className={styles.traceSectionTitle}>{t('logs.trace_log_info')}</h3>
        <div className={styles.traceInfoGrid}>
          {info('request_id', line.requestId)}
          {info('timestamp', line.timestamp)}
          {info('method', line.method)}
          {info('path', line.path)}
          {info('status_code', line.statusCode)}
          {info('latency', line.latency)}
          {info('ip', line.ip)}
          {info('message', line.message)}
        </div>
        <div className={styles.traceCandidatesHeader}>
          <h3 className={styles.traceSectionTitle}>{t('logs.trace_candidates_title')}</h3>
          <Button variant="secondary" size="sm" onClick={trace.refresh} loading={trace.loading}>
            {t('common.refresh')}
          </Button>
        </div>
        {trace.data?.unverifiedFilter && (
          <div className={styles.traceNotice}>{m('limitedTrace')}</div>
        )}
        {trace.loading ? (
          <div className="hint">{t('logs.trace_loading')}</div>
        ) : trace.error ? (
          <div role="alert" className="error-box">
            {trace.error === 'denied' || trace.error === 'limited'
              ? m(trace.error)
              : t('logs.trace_usage_load_error')}
          </div>
        ) : !trace.data?.candidates.length ? (
          <div className="hint">{line.requestId ? m('noExact') : t('logs.trace_no_match')}</div>
        ) : (
          <div className={styles.traceCandidates}>
            {trace.data.candidates.map((candidate, index) => (
              <div key={index} className={styles.traceCandidate}>
                <div className={styles.traceCandidateHeader}>
                  {line.requestId && <span className={styles.traceModelBadge}>{m('exact')}</span>}
                  {candidate.modelMatched && (
                    <span className={styles.traceModelBadge}>{t('logs.trace_model_matched')}</span>
                  )}
                  {candidate.delta !== null && (
                    <span className={styles.traceDelta}>
                      {t('logs.trace_delta_seconds', {
                        seconds: (candidate.delta / 1000).toFixed(2),
                      })}
                    </span>
                  )}
                </div>
                <div className={styles.traceCandidateGrid}>
                  {info('endpoint', candidate.endpoint)}
                  {info('model', candidate.model)}
                  {info('source', candidate.source)}
                  {info('auth_index', candidate.authIndex)}
                  {info('timestamp', candidate.timestamp)}
                  {info(
                    'result',
                    [t(candidate.failed ? 'stats.failure' : 'stats.success'), candidate.status]
                      .filter(Boolean)
                      .join(' · ')
                  )}
                </div>
                {candidate.attemptCount != null && candidate.attemptCount > 1 && (
                  <div className={styles.traceInfoValue}>
                    <strong>
                      {m('attempts')} · {candidate.attemptCount}
                    </strong>
                    {candidate.attempts?.map((attempt) => (
                      <div key={attempt.number}>
                        {[
                          '#' + attempt.number,
                          attempt.auth_index,
                          attempt.status_code,
                          attempt.error_code,
                          attempt.duration_ms != null && attempt.duration_ms + ' ms',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
