import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconCopy, IconExternalLink, IconRefreshCw } from '@/components/ui/icons';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import type { AuthFileItem } from '@/types/authFile';
import { copyToClipboard } from '@/utils/clipboard';
import { codexTarget, validVerificationModel } from '../codexRenewal';
import {
  createCodexAuthorization,
  sameManagementConnection,
  type AuthorizationView,
} from '../codexAuthorization';
import styles from './CodexRenewal.module.scss';

type Props = {
  file: AuthFileItem;
  available: boolean;
  onRefresh: () => Promise<unknown>;
  onClose: () => void;
};

export function CodexReauthorizationDialog(props: Props) {
  const {
    label,
    close,
    pending,
    phase,
    view,
    active,
    t,
    showOptions,
    canStart,
    start,
    invalidModel,
    refresh,
    waiting,
    target,
    result,
    success,
    verify,
    setVerify,
    model,
    setModel,
    evidence,
    verdict,
    verification,
    copy,
    copied,
    callback,
    setCallback,
    reload,
  } = useCodexReauthorization(props);
  return (
    <Modal
      open
      title={label('dialog_title')}
      width={520}
      onClose={close}
      footer={
        <>
          {pending && phase !== 'verifying' ? (
            <Button
              variant="secondary"
              loading={view.cancelling}
              onClick={() => void active.current?.cancel()}
            >
              {label('cancel')}
            </Button>
          ) : (
            <Button variant="secondary" onClick={close}>
              {t('common.close')}
            </Button>
          )}
          {showOptions && canStart && (
            <Button onClick={start} disabled={invalidModel || refresh === 'busy'}>
              {label('start')}
            </Button>
          )}
          {(waiting || phase === 'verifying') && (
            <Button
              variant="ghost"
              loading={view.checking}
              disabled={view.cancelling}
              onClick={() => void active.current?.check()}
            >
              {label('check')}
            </Button>
          )}
        </>
      }
    >
      <div className={styles.dialog}>
        <strong className={styles.target}>
          {target.name || String(target.auth_index ?? target.authIndex ?? '')}
        </strong>
        {result && (
          <div
            className={success ? styles.success : styles.error}
            role={success ? 'status' : 'alert'}
          >
            {label(result)}
          </div>
        )}
        {showOptions && !canStart && (
          <div role="alert" className={styles.error}>
            {label('changed')}
          </div>
        )}
        {showOptions && canStart && (
          <>
            <p>{label('target_hint')}</p>
            {target.disabled ? (
              <p className="hint">{label('verify_disabled')}</p>
            ) : (
              <div className={styles.verify}>
                <ToggleSwitch checked={verify} onChange={setVerify} label={label('verify')} />
                <p className="hint">{label('verify_hint')}</p>
                {verify && (
                  <Input
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    label={label('model')}
                    placeholder={label('model_hint')}
                    autoComplete="off"
                    spellCheck={false}
                    error={invalidModel ? label('model_invalid') : undefined}
                  />
                )}
              </div>
            )}
          </>
        )}
        {phase === 'starting' && <p role="status">{t('common.loading')}</p>}
        {(waiting || phase === 'verifying') && (
          <p role="status" className={styles.waiting}>
            {label(phase === 'verifying' && evidence?.saved !== true ? 'verifying_status' : phase)}
          </p>
        )}
        {evidence && Object.keys(evidence).length > 0 && (
          <dl className={styles.times}>
            <dt>{label('saved')}</dt>
            <dd>{verdict(evidence.saved)}</dd>
            <dt>{label('adoption')}</dt>
            <dd>{verdict(evidence.adopted)}</dd>
            <dt>{label('verification')}</dt>
            <dd>
              {verification
                ? label(verification === 'not_requested' ? verification : verification + '_status')
                : label('unknown')}
            </dd>
            <dt>{label('inference')}</dt>
            <dd>{verdict(evidence.inference_verified)}</dd>
            <dt>{label('renewal')}</dt>
            <dd>{verdict(evidence.renewal_verified)}</dd>
          </dl>
        )}
        {waiting && view.url && (
          <>
            <div className={styles.actions}>
              {!view.cancelling && (
                <a
                  className="btn btn-primary btn-sm"
                  href={view.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  <IconExternalLink size={15} aria-hidden="true" />{' '}
                  {t('auth_login.codex_open_link')}
                </a>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void copy()}
                disabled={view.cancelling}
              >
                <IconCopy size={15} aria-hidden="true" /> {t('auth_login.codex_copy_link')}
              </Button>
            </div>
            {copied === true && (
              <span role="status" className={styles.success}>
                {label('copy_success')}
              </span>
            )}
            {copied === false && (
              <Input
                label={label('copy_failed')}
                readOnly
                value={view.url}
                onFocus={(event) => event.target.select()}
              />
            )}
            {view.callback === 'sent' ? (
              <p role="status">{t('auth_login.oauth_callback_success')}</p>
            ) : (
              <details className={styles.manual}>
                <summary>{label('callback_toggle')}</summary>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void active.current?.submit(callback);
                  }}
                >
                  <Input
                    label={t('auth_login.oauth_callback_label')}
                    value={callback}
                    placeholder={t('auth_login.oauth_callback_placeholder')}
                    hint={t('auth_login.oauth_callback_hint')}
                    onChange={(event) => setCallback(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={view.cancelling || view.callback === 'sending'}
                    error={
                      view.callback === 'wrong_callback' || view.callback === 'callback_failed'
                        ? label(view.callback)
                        : undefined
                    }
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={!callback.trim() || view.cancelling}
                    loading={view.callback === 'sending'}
                  >
                    {t('auth_login.oauth_callback_button')}
                  </Button>
                </form>
              </details>
            )}
          </>
        )}
        {(view.cancelFailed || view.pollFailed) && (
          <p role="alert" className={styles.error}>
            {label(view.cancelFailed ? 'cancel_failed' : 'poll_failed')}
          </p>
        )}
        {(phase === 'result' || (phase === 'verifying' && refresh === 'failed')) && (
          <div className={styles.actions}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void reload()}
              loading={refresh === 'busy'}
            >
              <IconRefreshCw size={15} aria-hidden="true" /> {label('refresh')}
            </Button>
            {refresh === 'failed' && (
              <span role="alert" className={styles.error}>
                {label('refresh_failed')}
              </span>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function useCodexReauthorization({ file, available, onRefresh, onClose }: Props) {
  const { t } = useTranslation();
  const label = (key: string) => t('codex_renewal.' + key);
  // The dialog is keyed to a management connection and a single row. A list
  // refresh must never retarget an existing attempt or generate another link.
  const [target] = useState(() => file);
  const [connection] = useState(() => apiClient.captureConnection());
  const [view, setView] = useState<AuthorizationView>({ phase: 'idle' });
  const [verify, setVerify] = useState(false);
  const [model, setModel] = useState('');
  const [callback, setCallback] = useState('');
  const [copied, setCopied] = useState<boolean>();
  const [refresh, setRefresh] = useState<'busy' | 'failed'>();
  const active = useRef<ReturnType<typeof createCodexAuthorization> | null>(null);
  const refreshId = useRef<symbol | undefined>(undefined);
  // The attempt keeps its original connection and target, but must refresh
  // the current list even if the query or snapshot changed during verification.
  const refreshList = useRef(onRefresh);
  useLayoutEffect(() => {
    refreshList.current = onRefresh;
  }, [onRefresh]);
  const closeForSwitch = useEffectEvent(() => {
    active.current?.release();
    onClose();
  });
  useLayoutEffect(() => {
    const opener = document.activeElement;
    // Catch even an A -> B -> A change batched into a single React render.
    let retired = false;
    const unsubscribe = useAuthStore.subscribe((next, previous) => {
      if (retired) return;
      if (
        next.connectionGeneration !== previous.connectionGeneration ||
        next.managementKey !== previous.managementKey ||
        next.apiBase !== previous.apiBase ||
        next.managementAccessPath !== previous.managementAccessPath ||
        next.serverIdMismatch ||
        (previous.serverId && previous.serverId !== next.serverId) ||
        next.connectionStatus !== previous.connectionStatus ||
        next.isAuthenticated !== previous.isAuthenticated
      ) {
        retired = true;
        closeForSwitch();
      }
    });
    return () => {
      unsubscribe();
      refreshId.current = undefined;
      active.current?.release();
      active.current = null;
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    active.current?.release();
    onClose();
  };
  const reload = async () => {
    if (!sameManagementConnection(connection)) return close();
    const id = Symbol();
    refreshId.current = id;
    setRefresh('busy');
    try {
      await refreshList.current();
      if (id === refreshId.current) setRefresh(undefined);
    } catch {
      if (id === refreshId.current) setRefresh('failed');
    }
  };

  const canStart = available && !!codexTarget(target);
  const invalidModel = verify && !validVerificationModel(model);
  const start = () => {
    if (!canStart || invalidModel || active.current || refresh === 'busy') return;
    const run = createCodexAuthorization(
      connection,
      (next) => {
        setView(next);
        if (next.phase !== 'waiting' || next.callback === 'sent') setCallback('');
        if (next.phase === 'result') {
          active.current = null;
          setCopied(undefined);
          setVerify(false);
          setModel('');
        }
      },
      () => void reload(),
      onClose
    );
    active.current = run;
    void run.start(target, { verify, verifyModel: model });
  };
  const copy = async () => {
    const run = active.current;
    if (!run || !view.url || view.cancelling) return;
    if (!sameManagementConnection(connection)) return close();
    const ok = await copyToClipboard(view.url).catch(() => false);
    if (active.current === run && sameManagementConnection(connection)) setCopied(ok);
  };

  const { phase, result } = view;
  const pending = phase === 'waiting' || phase === 'verifying' || phase === 'starting';
  const retry =
    result === 'expired' ||
    result === 'failed' ||
    result === 'identity' ||
    result === 'start_failed';
  const success = result === 'success' || result === 'verified';
  const showOptions = phase === 'idle' || retry;
  const waiting = phase === 'waiting';
  const evidence = view.evidence;
  const verdict = (value: boolean | undefined) =>
    value === undefined ? label('unknown') : t(value ? 'common.yes' : 'common.no');
  const verification = evidence?.verification_status;

  return {
    label,
    close,
    pending,
    phase,
    view,
    active,
    t,
    showOptions,
    canStart,
    start,
    invalidModel,
    refresh,
    waiting,
    target,
    result,
    success,
    verify,
    setVerify,
    model,
    setModel,
    evidence,
    verdict,
    verification,
    copy,
    copied,
    callback,
    setCallback,
    reload,
  };
}
