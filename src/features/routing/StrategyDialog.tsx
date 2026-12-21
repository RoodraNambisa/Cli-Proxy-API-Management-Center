import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { IconCheck } from '@/components/ui/icons';
import type { BoardApi } from '@/services/api/routing';
import { routingError } from '@/services/api/routing';
import { strategyValue } from '@/domain/routing/contract';
import { policyPath, strategyName } from './labels';
import { strategies, type Preview, type Strategy } from '@/domain/routing/types';
import { configFieldsApi } from '@/services/api/configFields';
import styles from './RoutingPage.module.scss';

type Close = { close: () => void };
export function StrategyDialog({
  api,
  view,
  close,
  onSaved,
  disabled,
}: Close & {
  api: BoardApi;
  view: Preview;
  disabled: boolean;
  onSaved: (restart: boolean) => void;
}) {
  const { t } = useTranslation();
  const [selection, select] = useState<Strategy>(view.strategy);
  const [etag, setEtag] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void configFieldsApi
      .get<string | null>(['routing', 'strategy'], {
        connection: api.connection,
        signal: controller.signal,
      })
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          if (
            !result.etag ||
            (view.config_etag && view.config_etag !== result.etag) ||
            strategyValue(result.exists ? result.value : undefined) !== view.strategy
          ) {
            setError('conflict');
            return;
          }
          setEtag(result.etag);
          setError(undefined);
        },
        (cause) => {
          if (!controller.signal.aborted) setError(routingError(cause));
        }
      );
    return () => controller.abort();
  }, [api, retry, view.strategy, view.config_etag]);
  const reading = !error && (!etag || (!!view.config_etag && etag !== view.config_etag));
  const save = async () => {
    if (disabled || reading || pending || selection === view.strategy || error) return;
    setPending(true);
    try {
      const result = await configFieldsApi.put(['routing', 'strategy'], selection, etag, {
        connection: api.connection,
      });
      onSaved(!!result.restartRequired);
    } catch (cause) {
      setError(routingError(cause));
      setPending(false);
    }
  };
  return (
    <Modal
      open
      onClose={close}
      closeDisabled={pending}
      width={520}
      title={t('route_board.global_strategy')}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={pending}
            disabled={disabled || reading || selection === view.strategy || !!error}
            onClick={save}
          >
            {t('route_board.apply_strategy')}
          </Button>
        </>
      }
    >
      <div className={styles.dialog}>
        {reading && (
          <p role="status" className={styles.muted}>
            {t('route_board.loading')}
          </p>
        )}
        <div className={styles.policies} aria-busy={reading}>
          {strategies.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={selection === value}
              disabled={pending}
              onClick={() => select(value)}
            >
              <span>
                {strategyName(t, value)}
                <small>{t('route_board.explain.' + value)}</small>
              </span>
              {selection === value && <IconCheck size={18} />}
            </button>
          ))}
        </div>
        {error && (
          <div className={styles.alert} role="alert">
            {t('route_board.errors.' + error)}{' '}
            {error !== 'conflict' && (
              <button
                type="button"
                className={styles.link}
                onClick={() => {
                  setEtag('');
                  setError(undefined);
                  setRetry((n) => n + 1);
                }}
              >
                {t('route_board.retry')}
              </button>
            )}
          </div>
        )}
        <p className={styles.muted}>
          {t('route_board.applies')} <Link to={policyPath()}>{t('route_board.overrides')}</Link>
        </p>
      </div>
    </Modal>
  );
}
