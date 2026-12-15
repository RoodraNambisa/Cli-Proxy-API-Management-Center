import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Input } from './Input';
import { ModelThinkingEditor } from './ModelThinkingEditor';
import { ModelInputModalitiesEditor } from './ModelInputModalitiesEditor';
import { ToggleSwitch } from './ToggleSwitch';
import { isValidModelContextLength, MAX_MODEL_CONTEXT_LENGTH } from '@/utils/modelContextLength';
import { IconChevronDown, IconSlidersHorizontal, IconX } from './icons';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { isValidModelThinking } from '@/utils/modelThinking';
import styles from './ModelInputList.module.scss';
import { modelRow, updateModelEntry, type ModelEntry } from './modelInputListUtils';

const emptyRow = { name: '', alias: '' };

interface ModelInputListProps {
  modelSetting?: (
    model: string,
    index: number
  ) => { control: ReactNode; configured: boolean } | undefined;
  entries: ModelEntry[];
  onChange: (entries: ModelEntry[]) => void;
  addLabel?: string;
  disabled?: boolean;
  namePlaceholder?: string;
  aliasPlaceholder?: string;
  showDisplayName?: boolean;
  showContextLength?: boolean;
  showThinking?: boolean;
  showInputModalities?: boolean;
  showCompatibility?: boolean;
  showCodexOptions?: boolean;
  compactionSupported?: boolean;
  hideAddButton?: boolean;
  onAdd?: () => void;
  removeButtonTitle?: string;
  removeButtonAriaLabel?: string;
}

export function ModelInputList({
  entries,
  modelSetting,
  onChange,
  addLabel,
  disabled = false,
  namePlaceholder,
  aliasPlaceholder,
  showDisplayName = false,
  showContextLength = false,
  showThinking = false,
  showInputModalities = false,
  showCompatibility = false,
  showCodexOptions = false,
  compactionSupported = false,
  hideAddButton = false,
  onAdd,
  removeButtonTitle,
  removeButtonAriaLabel,
}: ModelInputListProps) {
  const { t } = useTranslation();
  const currentEntries: ModelEntry[] = entries.length ? entries : [emptyRow];
  const extraFields =
    showDisplayName ||
    showContextLength ||
    showInputModalities ||
    showCodexOptions ||
    showCompatibility ||
    showThinking;

  const updateEntry = (index: number, patch: Partial<ModelEntry>) => {
    onChange(
      currentEntries.map((entry, idx) => (idx === index ? updateModelEntry(entry, patch) : entry))
    );
  };

  const addEntry = () => {
    if (onAdd) {
      onAdd();
    } else {
      onChange([...currentEntries, { name: '', alias: '' }]);
    }
  };

  const removeEntry = (index: number) => {
    const next = currentEntries.filter((_, idx) => idx !== index);
    onChange(next.length ? next : [{ name: '', alias: '' }]);
  };

  return (
    <div className={styles.list}>
      {currentEntries.map((entry, index) => {
        const setting = modelSetting?.(entry.name, index);
        const hasSettings = extraFields || !!setting;
        const invalid =
          (showThinking && !isValidModelThinking(entry.thinking)) ||
          (showContextLength && !isValidModelContextLength(entry.maxContextLength));
        const configured = Boolean(
          setting?.configured ||
          (showCodexOptions && entry['support-configuration-update']) ||
          (showCompatibility && entry.isCompat) ||
          (showThinking && entry.thinking) ||
          (showDisplayName && entry.displayName?.trim()) ||
          (showContextLength && entry.maxContextLength) ||
          (showInputModalities && entry.inputModalities?.length)
        );
        const ordinal = index + 1;
        const model = entry.name.trim() || String(ordinal);
        return (
          <div key={modelRow(entry).key} className={styles.model} data-options={hasSettings}>
            <div className={styles.mapping}>
              <input
                className="input"
                aria-label={t('model_row.name') + ' ' + ordinal}
                placeholder={namePlaceholder ?? t('model_row.name')}
                value={entry.name}
                onChange={(e) => updateEntry(index, { name: e.target.value })}
                disabled={disabled}
              />
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
              <input
                className="input"
                aria-label={t('model_row.alias') + ' ' + ordinal}
                placeholder={aliasPlaceholder ?? t('model_row.alias')}
                value={entry.alias}
                onChange={(e) => updateEntry(index, { alias: e.target.value })}
                disabled={disabled}
              />
            </div>
            {hasSettings && (
              <ModelOptions
                label={t('model_row.settings')}
                model={model}
                configured={configured}
                invalid={invalid}
                control={setting?.control}
              >
                <ModelFields
                  entry={entry}
                  index={index}
                  disabled={disabled}
                  showDisplayName={showDisplayName}
                  showContextLength={showContextLength}
                  showInputModalities={showInputModalities}
                  showCodexOptions={showCodexOptions}
                  showCompatibility={showCompatibility}
                  compactionSupported={compactionSupported}
                  showThinking={showThinking}
                  update={(patch) => updateEntry(index, patch)}
                />
              </ModelOptions>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => removeEntry(index)}
              disabled={disabled || currentEntries.length <= 1}
              className={styles.remove}
              title={removeButtonTitle ?? t('common.delete')}
              aria-label={removeButtonAriaLabel ?? t('common.delete')}
            >
              <IconX size={15} />
            </Button>
          </div>
        );
      })}
      {!hideAddButton && addLabel && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={addEntry}
          disabled={disabled}
          className={styles.add}
        >
          {addLabel}
        </Button>
      )}
    </div>
  );
}

function ModelOptions({
  label,
  model,
  configured,
  invalid,
  control,
  children,
}: {
  label: string;
  model: string;
  configured: boolean;
  invalid: boolean;
  control?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const status = invalid
    ? t('credential_editor.invalid')
    : configured
      ? t('model_row.configured')
      : '';
  const description = [label, model, status].filter(Boolean).join(' · ');
  return (
    <details
      className={styles.options}
      data-configured={configured}
      data-invalid={invalid}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary aria-label={description} title={description}>
        <IconSlidersHorizontal size={15} aria-hidden="true" />
        <span>{status || label}</span>
        <IconChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className={styles.panel}>
        {/* The service tier exceptions list links to this control even before the first expansion. */}
        {control}
        {open && children}
      </div>
    </details>
  );
}

type ModelFieldsProps = Pick<
  ModelInputListProps,
  | 'disabled'
  | 'showDisplayName'
  | 'showContextLength'
  | 'showInputModalities'
  | 'showCodexOptions'
  | 'showCompatibility'
  | 'compactionSupported'
  | 'showThinking'
> & {
  entry: ModelEntry;
  index: number;
  update: (patch: Partial<ModelEntry>) => void;
};

function ModelFields({
  entry,
  index,
  update,
  disabled,
  showDisplayName,
  showContextLength,
  showInputModalities,
  showCodexOptions,
  showCompatibility,
  compactionSupported,
  showThinking,
}: ModelFieldsProps) {
  const { t } = useTranslation();
  const displayNameId = useId();
  const ordinal = index + 1;
  return (
    <>
      {(showDisplayName || showContextLength) && (
        <div className={styles.fields}>
          {showDisplayName && (
            <div className="form-group">
              <label htmlFor={displayNameId + '-' + index}>
                {t('common.model_display_name_label')} {ordinal}
              </label>
              <input
                id={displayNameId + '-' + index}
                className="input"
                placeholder={t('common.model_display_name_placeholder')}
                aria-describedby={displayNameId + '-' + index + '-hint'}
                value={entry.displayName ?? ''}
                onChange={(e) => update({ displayName: e.target.value })}
                disabled={disabled}
              />
              <div id={displayNameId + '-' + index + '-hint'} className="hint">
                {t('common.model_display_name_hint')}
              </div>
            </div>
          )}
          {showContextLength && (
            <Input
              label={t('common.model_context_length_label') + ' ' + ordinal}
              hint={t('common.model_context_length_hint')}
              placeholder={t('common.model_context_length_inherit')}
              type="number"
              min={0}
              max={MAX_MODEL_CONTEXT_LENGTH}
              step={1}
              value={
                entry.maxContextLength !== undefined && Number.isFinite(entry.maxContextLength)
                  ? entry.maxContextLength
                  : ''
              }
              error={
                isValidModelContextLength(entry.maxContextLength)
                  ? undefined
                  : t('common.model_context_length_invalid')
              }
              disabled={disabled}
              onChange={(event) => {
                const value = event.currentTarget.validity.badInput
                  ? NaN
                  : event.currentTarget.value.trim() === ''
                    ? undefined
                    : Number(event.currentTarget.value);
                update({ maxContextLength: value });
              }}
            />
          )}
        </div>
      )}
      {showInputModalities && (
        <ModelInputModalitiesEditor
          value={entry.inputModalities}
          index={index}
          disabled={disabled}
          onChange={(inputModalities) => update({ inputModalities })}
        />
      )}
      {(showCodexOptions || showCompatibility) && (
        <div className={styles.switches}>
          {showCodexOptions && (
            <div className={styles.option}>
              <ToggleSwitch
                checked={entry['support-configuration-update'] === true}
                label={t('codex_work.update')}
                ariaLabel={t('codex_work.update') + ' ' + ordinal}
                disabled={disabled}
                onChange={(enabled) => update({ 'support-configuration-update': enabled })}
              />
              <ConfigHelp
                compact
                title={t('codex_work.update')}
                text={t('codex_work.update_hint')}
              />
            </div>
          )}
          {showCompatibility && (
            <div className={styles.option}>
              <ToggleSwitch
                checked={entry.isCompat === true}
                label={t('model_compatibility.label')}
                ariaLabel={t('model_compatibility.label') + ' ' + ordinal}
                disabled={disabled}
                onChange={(isCompat) => update({ isCompat })}
              />
              <ConfigHelp
                compact
                title={t('model_compatibility.label')}
                text={[
                  t('model_compatibility.hint'),
                  compactionSupported && t('model_compatibility.compaction_hint'),
                ]
                  .filter(Boolean)
                  .join('\n\n')}
              />
            </div>
          )}
        </div>
      )}
      {showCompatibility && compactionSupported && entry.isCompat && (
        <p className={styles.cost}>{t('model_row.compaction_cost')}</p>
      )}
      {showThinking && (
        <ModelThinkingEditor
          showWorkModes={showCodexOptions}
          index={index}
          value={entry.thinking}
          disabled={disabled}
          onChange={(thinking) => update({ thinking })}
        />
      )}
    </>
  );
}
