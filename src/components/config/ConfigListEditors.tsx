import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { IconChevronDown, IconChevronUp, IconPlus, IconSlidersHorizontal, IconTrash2 } from '@/components/ui/icons';
import styles from './VisualConfigEditor.module.scss';
import { makeClientId } from '@/types/visualConfig';
import { ExpandableInput } from './ExpandableInput';

type TagListSuggestionOption = {
  value: string;
  label: string;
};

export const StringListEditor = memo(function StringListEditor({
  value,
  disabled,
  compact = false,
  placeholder,
  inputAriaLabel,
  onChange,
}: {
  value: string[];
  disabled?: boolean;
  compact?: boolean;
  placeholder?: string;
  inputAriaLabel?: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const items = value.length ? value : [];
  const pendingFocusId = useRef<string | null>(null);
  const compactItemsRef = useRef<HTMLDivElement>(null);
  const [itemIds, setItemIds] = useState(() => items.map(() => makeClientId()));
  const renderItemIds = useMemo(() => {
    if (itemIds.length === items.length) return itemIds;
    if (itemIds.length > items.length) return itemIds.slice(0, items.length);
    return [
      ...itemIds,
      ...Array.from({ length: items.length - itemIds.length }, () => makeClientId()),
    ];
  }, [itemIds, items.length]);

  useLayoutEffect(() => {
    const active = document.activeElement;
    if (compact && active instanceof HTMLInputElement && compactItemsRef.current?.contains(active)) {
      // Typing can move an auto-sized chip onto a new row in the scroll area.
      active.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [compact, value]);

  const updateItem = (index: number, nextValue: string) =>
    onChange(items.map((item, i) => (i === index ? nextValue : item)));
  const addItem = () => {
    const id = makeClientId();
    if (compact) pendingFocusId.current = id;
    setItemIds([...renderItemIds, id]);
    onChange([...items, '']);
  };
  const removeItem = (index: number) => {
    setItemIds(renderItemIds.filter((_, i) => i !== index));
    onChange(items.filter((_, i) => i !== index));
  };

  if (compact) {
    return (
      <div className={styles.compactStringList}>
        {items.length > 0 && <div ref={compactItemsRef} className={styles.compactStringItems}>
          {items.map((item, index) => (
            <div key={renderItemIds[index] ?? `item-${index}`} className={styles.compactStringItem}>
              <input
                ref={(node) => {
                  if (node && pendingFocusId.current === renderItemIds[index]) {
                    pendingFocusId.current = null;
                    node.focus();
                  }
                }}
                className={styles.compactStringInput}
                size={Math.max(10, Math.min((item || placeholder || '').length, 32))}
                placeholder={placeholder}
                aria-label={inputAriaLabel ?? placeholder}
                title={item || placeholder}
                spellCheck={false}
                value={item}
                disabled={disabled}
                onChange={(event) => updateItem(index, event.target.value.replace(/[\r\n]/g, ''))}
              />
              <button
                type="button"
                className={styles.compactStringRemove}
                onClick={() => removeItem(index)}
                disabled={disabled}
                title={t('common.delete')}
                aria-label={`${t('common.delete')}: ${item || index + 1}`}
              >
                <IconTrash2 size={14} />
              </button>
            </div>
          ))}
        </div>}
        <Button type="button" variant="secondary" size="sm" className={styles.compactStringAdd} onClick={addItem} disabled={disabled}>
          <IconPlus size={14} />
          {t('config_management.visual.common.add')}
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.stringList}>
      {items.map((item, index) => (
        <div key={renderItemIds[index] ?? `item-${index}`} className={styles.stringListRow}>
          <ExpandableInput
            placeholder={placeholder}
            ariaLabel={inputAriaLabel ?? placeholder}
            value={item}
            onChange={(nextValue) => updateItem(index, nextValue)}
            disabled={disabled}
          />
          <Button variant="ghost" size="sm" onClick={() => removeItem(index)} disabled={disabled}>
            {t('config_management.visual.common.delete')}
          </Button>
        </div>
      ))}
      <div className={styles.actionRow}>
        <Button variant="secondary" size="sm" onClick={addItem} disabled={disabled}>
          {t('config_management.visual.common.add')}
        </Button>
      </div>
    </div>
  );
});

export const TagListEditor = memo(function TagListEditor({
  value,
  disabled,
  placeholder,
  inputAriaLabel,
  inputId,
  ariaDescribedBy,
  ariaInvalid,
  emptyLabel,
  suggestionOptions = [],
  suggestionButtonLabel,
  suggestionTitle,
  suggestionDescription,
  onChange,
}: {
  value: string[];
  disabled?: boolean;
  placeholder?: string;
  inputAriaLabel?: string;
  inputId?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  emptyLabel?: string;
  suggestionOptions?: readonly TagListSuggestionOption[];
  suggestionButtonLabel?: string;
  suggestionTitle?: string;
  suggestionDescription?: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const [suggestionModalOpen, setSuggestionModalOpen] = useState(false);
  const [selectedSuggestionKeys, setSelectedSuggestionKeys] = useState<Set<string>>(new Set());
  const items = useMemo(() => value.map((item) => item.trim()).filter(Boolean), [value]);
  const availableSuggestionOptions = useMemo(() => {
    const seen = new Set<string>();
    return suggestionOptions.filter((option) => {
      const key = option.value.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [suggestionOptions]);

  const emitChange = (next: string[]) => {
    const seen = new Set<string>();
    onChange(
      next.reduce<string[]>((result, item) => {
        const trimmed = item.trim();
        if (!trimmed) return result;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) return result;
        seen.add(key);
        result.push(trimmed);
        return result;
      }, [])
    );
  };
  const addDraft = () => {
    const nextItems = draft
      .split(/[,，\n\r]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (nextItems.length === 0) return;
    emitChange([...items, ...nextItems]);
    setDraft('');
  };
  const removeItem = (index: number) => {
    emitChange(items.filter((_, itemIndex) => itemIndex !== index));
  };
  const moveItem = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(nextIndex, 0, item);
    emitChange(next);
  };
  const openSuggestionModal = () => {
    const itemKeys = new Set(items.map((item) => item.toLowerCase()));
    setSelectedSuggestionKeys(
      new Set(
        availableSuggestionOptions
          .filter((option) => itemKeys.has(option.value.trim().toLowerCase()))
          .map((option) => option.value.trim().toLowerCase())
      )
    );
    setSuggestionModalOpen(true);
  };
  const toggleSuggestion = (value: string, checked: boolean) => {
    const key = value.trim().toLowerCase();
    setSelectedSuggestionKeys((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  };
  const applySuggestions = () => {
    const suggestionKeys = new Set(
      availableSuggestionOptions.map((option) => option.value.trim().toLowerCase())
    );
    const customItems = items.filter((item) => !suggestionKeys.has(item.toLowerCase()));
    const selectedItems = availableSuggestionOptions
      .filter((option) => selectedSuggestionKeys.has(option.value.trim().toLowerCase()))
      .map((option) => option.value);
    emitChange([...customItems, ...selectedItems]);
    setSuggestionModalOpen(false);
  };

  return (
    <div className={styles.tagListEditor}>
      <div className={styles.tagListChips}>
        {items.length === 0 ? (
          <div className={styles.tagListEmpty}>{emptyLabel ?? '-'}</div>
        ) : (
          items.map((item, index) => (
            <span key={`${item}-${index}`} className={styles.tagChip}>
              <span className={styles.tagChipText}>{item}</span>
              <span className={styles.tagChipActions}>
                <button
                  type="button"
                  className={styles.tagChipAction}
                  disabled={disabled || index === 0}
                  onClick={() => moveItem(index, -1)}
                  title={t('common.move_up')}
                  aria-label={t('common.move_up')}
                >
                  <IconChevronUp size={13} />
                </button>
                <button
                  type="button"
                  className={styles.tagChipAction}
                  disabled={disabled || index === items.length - 1}
                  onClick={() => moveItem(index, 1)}
                  title={t('common.move_down')}
                  aria-label={t('common.move_down')}
                >
                  <IconChevronDown size={13} />
                </button>
                <button
                  type="button"
                  className={`${styles.tagChipAction} ${styles.tagChipDelete}`}
                  disabled={disabled}
                  onClick={() => removeItem(index)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                >
                  <IconTrash2 size={13} />
                </button>
              </span>
            </span>
          ))
        )}
      </div>
      <div className={styles.tagListInputRow}>
        <input
          id={inputId}
          className="input"
          value={draft}
          placeholder={placeholder}
          aria-label={inputAriaLabel ?? placeholder}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid || undefined}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value.replace(/[\r\n]/g, ','))}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              addDraft();
            }
          }}
          onBlur={addDraft}
        />
        <div className={styles.tagListInputActions}>
          {availableSuggestionOptions.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={openSuggestionModal}
              disabled={disabled}
            >
              <IconSlidersHorizontal size={14} />
              {suggestionButtonLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={addDraft}
            disabled={disabled}
          >
            <IconPlus size={14} />
            {t('common.add')}
          </Button>
        </div>
      </div>
      <Modal
        open={suggestionModalOpen}
        onClose={() => setSuggestionModalOpen(false)}
        title={suggestionTitle ?? suggestionButtonLabel}
        width={640}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setSuggestionModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={applySuggestions}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className={styles.tagSuggestionModal}>
          {suggestionDescription ? (
            <p className={styles.tagSuggestionDescription}>{suggestionDescription}</p>
          ) : null}
          <div className={styles.tagSuggestionOptions}>
            {availableSuggestionOptions.map((option) => {
              const optionKey = option.value.trim().toLowerCase();
              return (
                <SelectionCheckbox
                  key={optionKey}
                  checked={selectedSuggestionKeys.has(optionKey)}
                  disabled={disabled}
                  ariaLabel={`${option.label} (${option.value})`}
                  label={
                    <span className={styles.tagSuggestionOptionLabel}>
                      <span>{option.label}</span>
                      <code>{option.value}</code>
                    </span>
                  }
                  onChange={(checked) => toggleSuggestion(option.value, checked)}
                  className={styles.tagSuggestionOption}
                />
              );
            })}
          </div>
        </div>
      </Modal>
    </div>
  );
});
