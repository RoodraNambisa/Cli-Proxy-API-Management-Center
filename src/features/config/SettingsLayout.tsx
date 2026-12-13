import { useId, type ComponentProps, type ReactNode } from 'react';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import styles from '@/components/config/VisualConfigEditor.module.scss';

type ToggleRowProps = {
  id?: string;
  title: string;
  description?: string;
  notice?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
};

export function ToggleRow({
  id,
  title,
  description,
  notice,
  checked,
  disabled,
  onChange,
}: ToggleRowProps) {
  return (
    <div id={id} className={styles.toggleRow}>
      <div className={styles.toggleCopy}>
        <div className={styles.toggleTitle}>{title}</div>
        {description ? <ConfigHelp compact title={title} text={description} /> : null}
      </div>
      <ToggleSwitch checked={checked} onChange={onChange} disabled={disabled} ariaLabel={title} />
      {notice && <span className={styles.toggleNotice}>{notice}</span>}
    </div>
  );
}

export function SectionGrid({ children }: { children: ReactNode }) {
  return <div className={styles.sectionGrid}>{children}</div>;
}

export function SectionStack({ children }: { children: ReactNode }) {
  return <div className={styles.sectionStack}>{children}</div>;
}

export function PageGroup({
  active,
  id,
  children,
}: {
  active: boolean;
  id?: string;
  children: ReactNode;
}) {
  if (!active) return null;
  return (
    <div id={id} className={styles.pageGroup}>
      {children}
    </div>
  );
}

export function Divider() {
  return <div className={styles.divider} />;
}

export function SectionSubsection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.subsection}>
      <div className={styles.subsectionHeader}>
        <h4 className={styles.subsectionTitle}>{title}</h4>
        {description ? <p className={styles.subsectionDescription}>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function FieldShell({
  label,
  labelId,
  htmlFor,
  hint,
  hintId,
  compactHint = false,
  error,
  errorId,
  children,
}: {
  label: string;
  labelId?: string;
  htmlFor?: string;
  hint?: string;
  hintId?: string;
  compactHint?: boolean;
  error?: string;
  errorId?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.fieldShell}>
      <div className={styles.fieldCaption}>
        <label id={labelId} htmlFor={htmlFor} className={styles.fieldLabel}>
          {label}
        </label>
        {hint && compactHint && <ConfigHelp compact title={label} text={hint} />}
      </div>
      {children}
      {error ? (
        <div id={errorId} className="error-box">
          {error}
        </div>
      ) : null}
      {hint ? (
        <div id={hintId} className={compactHint ? styles.readerHint : styles.fieldHint}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export function SettingInput({ label, hint, id, ...input }: ComponentProps<typeof Input>) {
  const generated = useId();
  if (!label || !hint) return <Input {...input} id={id} label={label} hint={hint} />;
  const field = id ?? generated;
  const hintId = field + '-details';
  const description = [input['aria-describedby'], hintId].filter(Boolean).join(' ');
  return (
    <FieldShell label={label} htmlFor={field} hint={hint} hintId={hintId} compactHint>
      <Input {...input} id={field} aria-describedby={description} />
    </FieldShell>
  );
}
