import { makeClientId } from '@/utils/clientId';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { Button } from '@/components/ui/Button';
import type { useCodexStateOptions } from '@/hooks/useCodexStateOptions';
import {
  guardNameError,
  GUARD_LIST_LIMIT,
  validGuardPriority,
  newGuardRule,
  type GuardRule,
  type GuardSettings,
  type GuardModelOverride,
  type CodexResponseGuard,
} from '@/utils/codexResponseGuard';
import { StateValuePicker, type StateChoice } from '../StateValuePicker';
import { GuardSettingsEditor } from './GuardSettingsEditor';
import styles from '../CodexResponseGuardEditor.module.scss';

type Catalog = ReturnType<typeof useCodexStateOptions>;
const matchFields = [
  'credentials',
  'excluded-credentials',
  'priorities',
  'plan-types',
  'models',
] as const;
type MatchField = (typeof matchFields)[number];
type Choices = Record<MatchField, StateChoice[]>;

function matchChoices(data: Catalog['data']): Choices {
  const credentials = data.credentials.map((c) => ({
    value: c.id,
    label: c.alias ? `${c.alias} · ${c.name}` : c.name,
    detail: `${c.id} · ${c.plan} · ${c.priority}`,
  }));
  return {
    credentials,
    'excluded-credentials': credentials,
    priorities: [...new Set([0, ...data.priorities])].map((n) => ({
      value: String(n),
      label: String(n),
    })),
    'plan-types': data.plans.map((p) => ({ value: p, label: p })),
    models: data.models.map((m) => ({ value: m.id, label: m.id, detail: m.upstream_id })),
  };
}

type MatchProps = {
  choices: Choices;
  catalog: Catalog;
  disabled?: boolean;
};

function MatchPicker({
  field,
  current,
  onChange,
  choices,
  catalog,
  disabled,
}: MatchProps & {
  field: MatchField;
  current: (string | number)[];
  onChange: (v: string[]) => void;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  return (
    <StateValuePicker
      label={text(field)}
      value={current.map(String)}
      choices={choices[field]}
      emptyLabel={text(field === 'excluded-credentials' ? 'excluded_empty' : 'any')}
      maxItems={GUARD_LIST_LIMIT}
      disabled={disabled}
      onChange={onChange}
      onOpen={() => void catalog.refresh()}
      loading={catalog.loading}
      loadError={catalog.error}
      validate={(v) =>
        field === 'priorities'
          ? /^-?\d+$/.test(v) && validGuardPriority(Number(v))
            ? undefined
            : text('invalid_priority')
          : guardNameError(v)
            ? text('invalid_name')
            : undefined
      }
    />
  );
}

export function GuardRulesEditor({
  value,
  onChange,
  catalog,
  disabled,
}: {
  value: CodexResponseGuard;
  onChange: (next: CodexResponseGuard) => void;
  catalog: Catalog;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const rules = Array.isArray(value.rules) ? value.rules : [];
  const changeRules = (next: GuardRule[]) => onChange({ ...value, rules: next });
  const choices = useMemo(() => matchChoices(catalog.data), [catalog.data]);
  return (
    <>
      <div className={styles.heading}>
        <h4>{text('rules')}</h4>
        <Button
          variant="secondary"
          disabled={disabled || rules.length >= GUARD_LIST_LIMIT}
          onClick={() => changeRules([...rules, newGuardRule()])}
        >
          {text('add_rule')}
        </Button>
      </div>
      <p className="hint">{text('rules_hint')}</p>
      {value.rules !== undefined && !rules.length && (
        <div className={styles.heading}>
          <span className="hint">{text('empty_rules')}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => {
              const next = { ...value };
              delete next.rules;
              onChange(next);
            }}
          >
            {text('use_defaults')}
          </Button>
        </div>
      )}
      {rules.map((rule, index) => {
        const patch = (next: Partial<GuardRule>) =>
          changeRules(rules.map((r, i) => (i === index ? { ...r, ...next } : r)));
        const move = (d: number) => {
          const next = [...rules];
          [next[index], next[index + d]] = [next[index + d], next[index]];
          changeRules(next);
        };
        return (
          <GuardRuleEditor
            key={rule.id}
            rule={rule}
            index={index}
            count={rules.length}
            defaults={value}
            patch={patch}
            move={move}
            remove={() => changeRules(rules.filter((_, i) => i !== index))}
            choices={choices}
            catalog={catalog}
            disabled={disabled}
          />
        );
      })}
    </>
  );
}

function GuardRuleEditor({
  rule,
  index,
  count,
  defaults,
  patch,
  move,
  remove,
  ...picker
}: MatchProps & {
  rule: GuardRule;
  index: number;
  count: number;
  defaults: GuardSettings;
  patch: (fields: Partial<GuardRule>) => void;
  move: (direction: 1 | -1) => void;
  remove: () => void;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const { disabled } = picker;
  return (
    <details className={styles.rule}>
      <summary>
        <strong>
          #{index + 1} · {rule.name || text('unnamed')}
        </strong>
        <span>
          {rule.models?.join(', ') || text('any_model')} ·{' '}
          {text(`mode_${rule.settings?.mode ?? defaults.mode ?? 'off'}`)}
        </span>
      </summary>
      <div className={styles.ruleBody}>
        <div className={styles.heading}>
          <ToggleSwitch
            label={text('rule_enabled')}
            checked={rule.enabled !== false}
            disabled={disabled}
            onChange={(enabled) => patch({ enabled })}
          />
          <div className={styles.actions}>
            <Button
              size="sm"
              variant="secondary"
              aria-label={text('move_up')}
              disabled={disabled || index === 0}
              onClick={() => move(-1)}
            >
              ↑
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label={text('move_down')}
              disabled={disabled || index === count - 1}
              onClick={() => move(1)}
            >
              ↓
            </Button>
            <Button size="sm" variant="danger" disabled={disabled} onClick={remove}>
              {text('remove')}
            </Button>
          </div>
        </div>
        <Input
          label={text('name')}
          value={rule.name ?? ''}
          disabled={disabled}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <div className={styles.grid}>
          {matchFields.map((field) => (
            <div key={field}>
              <MatchPicker
                {...picker}
                field={field}
                current={rule[field] ?? []}
                onChange={(v) => patch({ [field]: field === 'priorities' ? v.map(Number) : v })}
              />
            </div>
          ))}
        </div>
        <GuardSettingsEditor
          value={rule.settings ?? {}}
          inherited={defaults}
          onChange={(settings) => patch({ settings })}
          disabled={disabled}
        />
        <ModelOverrides
          {...picker}
          overrides={rule['model-overrides'] ?? []}
          inherited={{ ...defaults, ...rule.settings }}
          onChange={(next) => patch({ 'model-overrides': next })}
        />
      </div>
    </details>
  );
}

function ModelOverrides({
  overrides,
  inherited,
  onChange,
  ...picker
}: MatchProps & {
  overrides: GuardModelOverride[];
  inherited: GuardSettings;
  onChange: (next: GuardModelOverride[]) => void;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const { disabled } = picker;
  return (
    <>
      <div className={styles.heading}>
        <h4>{text('model_overrides')}</h4>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() =>
            onChange([...overrides, { id: makeClientId(), models: [], settings: {} }])
          }
        >
          {text('add_override')}
        </Button>
      </div>
      {overrides.map((override, i) => {
        const update = (patch: Partial<GuardModelOverride>) =>
          onChange(overrides.map((item, n) => (i === n ? { ...item, ...patch } : item)));
        return (
          <details className={styles.rule} key={override.id}>
            <summary>{override.models.join(', ') || text('select_models')}</summary>
            <div className={styles.ruleBody}>
              <div className={styles.heading}>
                <ToggleSwitch
                  label={text('rule_enabled')}
                  checked={override.enabled !== false}
                  disabled={disabled}
                  onChange={(enabled) => update({ enabled })}
                />
                <Button
                  variant="danger"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onChange(overrides.filter((_, n) => i !== n))}
                >
                  {text('remove')}
                </Button>
              </div>
              <MatchPicker
                {...picker}
                field="models"
                current={override.models}
                onChange={(models) => update({ models })}
              />
              <GuardSettingsEditor
                value={override.settings}
                inherited={inherited}
                disabled={disabled}
                onChange={(settings) => update({ settings })}
              />
            </div>
          </details>
        );
      })}
    </>
  );
}
