import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCheck, IconCopy } from '@/components/ui/icons';
import { copyToClipboard } from '@/utils/clipboard';
import styles from './CopyableValue.module.scss';

interface CopyableValueProps {
  name: string;
  value: string;
  singleLine?: boolean;
}

export function CopyableValue({ name, value, singleLine }: CopyableValueProps) {
  const { t } = useTranslation();
  const [result, setResult] = useState<boolean>();
  useEffect(() => {
    if (result === undefined) return;
    const timer = window.setTimeout(() => setResult(undefined), 1800);
    return () => window.clearTimeout(timer);
  }, [result]);
  const copy = t('detail_desk.copy', { name });
  return (
    <span className={styles.value} data-single-line={singleLine}>
      <code>
        {!singleLine && value.includes(':')
          ? value.split(/(?<=:)(?!:)/).map((part, index) => (
              <Fragment key={index}>
                {index > 0 && <wbr />}
                {part}
              </Fragment>
            ))
          : value}
      </code>
      <button
        type="button"
        aria-label={copy}
        title={copy}
        onClick={async () => setResult(await copyToClipboard(value))}
      >
        {result ? <IconCheck size={14} /> : <IconCopy size={14} />}
      </button>
      {result !== undefined && (
        <span role="status" className={result ? styles.copied : styles.copyFailed}>
          {t(result ? 'detail_desk.copied' : 'detail_desk.copy_failed')}
        </span>
      )}
    </span>
  );
}
