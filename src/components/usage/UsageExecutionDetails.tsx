import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import {
  executionFields,
  formatExecutionValue,
  mediaRows,
  tierFields,
  type UsageExecution,
  type UsageModalities,
} from '@/utils/usage/execution';
import styles from './UsageErrorDetails.module.scss';
import table from '@/pages/UsagePage.module.scss';

type Props = {
  model: string;
  execution: UsageExecution;
  media: UsageModalities;
  requestId?: string;
  onClose: () => void;
};

export function UsageExecutionDetails({ model, execution, media, requestId, onClose }: Props) {
  const { t } = useTranslation();
  const label = (key: string) => t(`usage_stats.${key}`);
  const fields = [
    ['model_name', model],
    ...[...executionFields, ...tierFields].map((field) => [field, execution[field]] as const),
    ['log_request_id', requestId],
  ] as const;
  const rows = mediaRows.filter(([, input, cached, output]) =>
    [input, cached, output].some((key) => media[key] !== undefined)
  );
  return (
    <Modal open onClose={onClose} title={label('execution_details')} width={680}>
      <div className={styles.content}>
        <dl className={styles.fields}>
          {fields.map(
            ([key, value]) =>
              value && (
                <div key={key}>
                  <dt>{label(key)}</dt>
                  <dd>{formatExecutionValue(key, value, t)}</dd>
                </div>
              )
          )}
        </dl>
        {rows.length > 0 && (
          <section>
            <h4>{label('modality_tokens')}</h4>
            <div className={table.requestEventsTableWrapper}>
              <table className={table.table}>
                <thead>
                  <tr>
                    {['media_type', 'input_tokens', 'cached_tokens', 'output_tokens'].map((key) => (
                      <th key={key}>{label(key)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([type, input, cached, output]) => (
                    <tr key={type}>
                      <th scope="row">{label(`media_${type}`)}</th>
                      {[input, cached, output].map((key) => (
                        <td key={key}>{media[key]?.toLocaleString() ?? '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">{label('modality_hint')}</p>
          </section>
        )}
      </div>
    </Modal>
  );
}
