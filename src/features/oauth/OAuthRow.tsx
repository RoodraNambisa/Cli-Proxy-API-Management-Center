import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronDown } from '@/components/ui/icons';
import styles from '@/styles/views/OAuthPage.module.scss';

interface OAuthRowProps {
  id: string;
  icon: string;
  title: string;
  summary: ReactNode;
  setupLabel?: string;
  actions: ReactNode;
  options: ReactNode;
  children?: ReactNode;
}

export function OAuthRow({
  id,
  icon,
  title,
  summary,
  setupLabel,
  actions,
  options,
  children,
}: OAuthRowProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const nameId = useId();
  const optionsId = useId();
  const disclosure = {
    'aria-controls': optionsId,
    'aria-expanded': expanded,
    onClick: () => setExpanded((open) => !open),
  };

  return (
    <section id={id} tabIndex={-1} className={styles.providerAnchor} aria-labelledby={nameId}>
      <div className={styles.rowHeader}>
        <h2 className={styles.rowTitle}>
          <button
            type="button"
            className={styles.disclosure}
            title={t(expanded ? 'common.collapse' : 'common.expand')}
            {...disclosure}
          >
            <img src={icon} alt="" width={20} height={20} />
            <span id={nameId}>{title}</span>
            <IconChevronDown size={15} />
          </button>
        </h2>
        <div className={styles.summary}>
          {setupLabel ? (
            <button type="button" className={styles.setup} {...disclosure}>
              {setupLabel}
            </button>
          ) : (
            summary
          )}
        </div>
        <div className={styles.actions}>{actions}</div>
      </div>
      {children}
      {/* Keep drafts and file inputs mounted independently of the disclosure. */}
      <div id={optionsId} className={styles.options} hidden={!expanded}>
        {options}
      </div>
    </section>
  );
}
