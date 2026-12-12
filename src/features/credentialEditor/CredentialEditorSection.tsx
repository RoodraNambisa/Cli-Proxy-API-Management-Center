import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronRight } from '@/components/ui/icons';
import styles from './CredentialEditorSection.module.scss';

export function CredentialEditorForm({
  error,
  children,
}: {
  error?: string | null;
  children: ReactNode;
}) {
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) message.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  return (
    <div
      className={styles.form}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation();
      }}
    >
      {error && (
        <div ref={message} className={`error-box ${styles.error}`} role="alert">
          {error}
        </div>
      )}
      {children}
    </div>
  );
}

type SectionProps = {
  title: string;
  summary?: string;
  invalid?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
};

export function CredentialEditorSection({
  title,
  summary,
  invalid,
  defaultOpen,
  children,
}: SectionProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <details className={styles.section} open={defaultOpen} aria-labelledby={id}>
      <summary>
        <IconChevronRight size={15} aria-hidden="true" />
        <span id={id}>{title}</span>
        {invalid ? (
          <span className={styles.invalid}>{t('credential_editor.invalid')}</span>
        ) : summary ? (
          <span className={styles.preview} title={summary}>
            {summary}
          </span>
        ) : null}
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}

export function CredentialEditorHint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className={styles.help}>
      <summary>{label}</summary>
      <div>{children}</div>
    </details>
  );
}
