import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { readInteger } from './draft';
import { credentialName, strategyName } from './labels';
import { type Preview, type Credential, type Edit } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

type Close = { close: () => void };
export function MoveDialog({
  rows,
  expandedIndexes,
  view,
  close,
  apply,
  disabled,
}: Close & {
  disabled: boolean;
  rows: Credential[];
  expandedIndexes?: ReadonlyMap<string, string>;
  view: Preview;
  apply: (edit: Edit) => void;
}) {
  const { t } = useTranslation();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // The shared modal's first focusable control is its close button.
    const timer = window.setTimeout(() => {
      const input = form.current?.querySelector('input');
      if (input && !form.current?.contains(document.activeElement)) input.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const samePriority = rows.every((r) => r.priority === rows[0].priority);
  const allowWeight = rows.every((row) => row.weight_editable !== false);
  const sameWeight = rows.every((r) => r.weight === rows[0].weight);
  const [target, setTarget] = useState(samePriority ? String(rows[0].priority) : '');
  const [weight, setWeight] = useState(sameWeight ? String(rows[0].weight) : '');
  const priority = readInteger(target, 'priority');
  const number = readInteger(weight, 'weight');
  const invalidPriority = !!target.trim() && priority === undefined;
  const invalidWeight = !!weight.trim() && number === undefined;
  const layer = view.priorities.find((l) => l.priority === priority);
  const change: Edit = {};
  if (priority !== undefined && (!samePriority || priority !== rows[0].priority))
    change.priority = priority;
  if (allowWeight && number !== undefined && (!sameWeight || number !== rows[0].weight))
    change.weight = number;
  const save = () => {
    if (!disabled && !invalidPriority && !invalidWeight && Object.keys(change).length)
      apply(change);
  };
  const strategy = layer?.strategy ?? view.strategy;
  const weightActive =
    target.trim() !== ''
      ? strategy === 'weighted-round-robin'
      : rows.some(
          (row) =>
            view.priorities.find((l) => l.priority === row.priority)?.strategy ===
            'weighted-round-robin'
        );
  return (
    <Modal
      open
      title={t('route_board.adjust')}
      width={510}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={save}
            disabled={disabled || invalidPriority || invalidWeight || !Object.keys(change).length}
          >
            {t('route_board.preview_change')}
          </Button>
        </>
      }
    >
      <form
        ref={form}
        className={styles.dialog}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <strong>
          {rows.length === 1
            ? credentialName(rows[0], expandedIndexes)
            : t('route_board.selected', { count: rows.length })}
        </strong>
        <div className={styles.formPair}>
          <Input
            label={t('route_board.to_priority')}
            value={target}
            placeholder={t('route_board.unchanged')}
            onChange={(e) => setTarget(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
            error={invalidPriority ? t('route_board.priority_error') : undefined}
          />
          <Input
            label={t('route_board.weight')}
            value={weight}
            disabled={!allowWeight}
            inputMode="numeric"
            placeholder={t('route_board.unchanged')}
            onChange={(e) => setWeight(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
            error={invalidWeight ? t('route_board.weight_error') : undefined}
          />
        </div>
        <div className={styles.targets}>
          {view.priorities.map((l) => (
            <button
              type="button"
              key={l.priority}
              aria-pressed={l.priority === priority}
              onClick={() => setTarget(String(l.priority))}
            >
              {l.priority}
            </button>
          ))}
        </div>
        <div className={styles.muted}>
          {priority !== undefined && (
            <p>
              {t(layer ? 'route_board.dest_strategy' : 'route_board.new_layer', {
                priority,
                strategy: strategyName(t, strategy),
              })}
            </p>
          )}
          <p>
            {t(
              !allowWeight
                ? 'route_board.no_weight'
                : weightActive && number === 0
                  ? 'route_board.weight_zero'
                  : weightActive
                    ? 'route_board.weight_use'
                    : 'route_board.weight_inactive'
            )}
          </p>
        </div>
      </form>
    </Modal>
  );
}
