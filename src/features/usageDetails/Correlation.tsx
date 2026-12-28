import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useConfigStore } from '@/stores/useConfigStore';
import { CopyableValue } from './CopyableValue';
import { columnLabel } from './columns';
import { requestLogPaths, useLogLinkPermissions } from './logLinks';
import type { RequestEventRow } from './rows';
import styles from './Inspector.module.scss';

const digest = /^sha256:[0-9a-f]{32}$/;

function Identifier({ name, value, masked }: { name: string; value: string; masked: boolean }) {
  const { t } = useTranslation();
  return (
    <div>
      <dt>
        {name}
        {masked && <small>{t('detail_desk.masked')}</small>}
      </dt>
      <dd>
        <CopyableValue name={name} value={value} />
      </dd>
    </div>
  );
}

export function Correlation({ row }: { row: RequestEventRow }) {
  const { t } = useTranslation();
  const canConfigure = useConfigStore(
    (s) => typeof s.config?.raw?.['usage-correlation-id-mode'] === 'string'
  );
  const { files, capture } = useLogLinkPermissions();
  const logs = files && requestLogPaths(row.record);
  const pairs = [
    ['session_id', row.execution.session_id],
    ['parent_session_id', row.execution.parent_session_id],
    ['client_request_id', row.execution.client_request_id],
    ['request_id', row.diagnostics.request_id],
    ['upstream_request_id', row.diagnostics.upstream_request_id],
  ] as const;
  if (!pairs.some(([, value]) => value)) return null;
  return (
    <section>
      <h4>
        {t('detail_desk.group_ids')}
        {canConfigure && (
          <a className={styles.link} href="#/config?section=config-usage-correlation-id-mode">
            {t('detail_desk.id_setting')}
          </a>
        )}
      </h4>
      <dl className={styles.identifiers}>
        {pairs.map(([key, value]) =>
          value ? (
            <Identifier
              key={key + value}
              name={t(columnLabel(key))}
              value={value}
              masked={key !== 'request_id' && key !== 'upstream_request_id' && digest.test(value)}
            />
          ) : null
        )}
      </dl>
      {logs && (
        <div className={styles.logLinks}>
          {capture && (
            <Link className={styles.link} to={logs.capture}>
              {t('request_log_links.capture')}
            </Link>
          )}
          <Link className={styles.link} to={logs.files}>
            {t('request_log_links.files')}
          </Link>
        </div>
      )}
    </section>
  );
}
