import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconChevronDown, IconChevronUp } from '@/components/ui/icons';
import { VISUAL_CONFIG_PROTOCOL_OPTIONS } from '@/hooks/useVisualConfig';
import { makeClientId } from '@/types/visualConfig';
import { invalidReplacement, type ReplacementRule, type ReplaceRole } from '@/utils/payloadReplace';
import { ConfigTable, ConfigTableRow, ConfigSummary } from './ConfigTable';
import styles from './VisualConfigEditor.module.scss';

export function PayloadProtocolSelect({
  source = false,
  value = '',
  disabled,
  onChange,
}: {
  source?: boolean;
  value?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const label = t(source ? 'payload_replace.source_protocol' : 'payload_replace.target_protocol');
  const options = VISUAL_CONFIG_PROTOCOL_OPTIONS.map((item) => ({
    value: item.value as string,
    label: item.value
      ? label + ' · ' + t(item.labelKey, { defaultValue: item.defaultLabel })
      : t(source ? 'payload_replace.any_source' : 'payload_replace.any_target'),
  }));
  options.push({ value: 'interactions', label: label + ' · Gemini Interactions' });
  if (value && !options.some((item) => item.value === value))
    options.push({ value, label: label + ' · ' + value });
  return (
    <Select
      ariaLabel={label}
      value={value}
      options={options}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

function ordered<T>(items: T[], index: number, direction: number) {
  const next = [...items];
  const moved = next.splice(index, 1)[0];
  next.splice(index + direction, 0, moved);
  return next;
}

const newModel = () => ({ id: makeClientId(), name: '*' });
const newStep = () => ({ id: makeClientId(), regex: false, source: '', replacement: '' });

export function PayloadReplaceEditor({
  value,
  disabled,
  onChange,
}: {
  value: ReplacementRule[];
  disabled?: boolean;
  onChange: (rules: ReplacementRule[]) => void;
}) {
  const { t } = useTranslation();
  const title = t('payload_replace.title');
  const modelTitle = t('config_management.visual.payload_rules.models');
  const targetTitle = t('payload_replace.target');
  const labels = [t('config_management.visual.common.rule_column'), modelTitle, targetTitle];
  const roles = (['system', 'developer', 'user', 'paths'] as const).map((role) => ({
    value: role,
    label: t('payload_replace.' + role),
  }));
  const actions = (
    index: number,
    length: number,
    move: (offset: number) => void,
    remove: () => void
  ) => (
    <>
      {length > 1 && (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled || index === 0}
            onClick={() => move(-1)}
            aria-label={t('common.move_up')}
          >
            <IconChevronUp size={14} />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled || index === length - 1}
            onClick={() => move(1)}
            aria-label={t('common.move_down')}
          >
            <IconChevronDown size={14} />
          </Button>
        </>
      )}
      <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={remove}>
        {t('config_management.visual.common.delete')}
      </Button>
    </>
  );
  return (
    <div className={styles.blockStack}>
      {value.length > 0 && (
        <ConfigTable
          numbered
          label={title}
          columns={[...labels, t('config_management.visual.common.actions')]}
        >
          {value.map((rule, index) => {
            const patch = (changes: Partial<ReplacementRule>) =>
              onChange(value.map((r) => (r === rule ? { ...r, ...changes } : r)));
            const invalid = invalidReplacement(rule);
            const target = t('payload_replace.' + rule.role);
            const interactionsOnly =
              rule.models.length > 0 &&
              rule.models.every((model) => model.protocol?.trim().toLowerCase() === 'interactions');
            // Keep existing YAML selections visible until the user changes them.
            const targetOptions =
              interactionsOnly && rule.role !== 'developer'
                ? roles.filter((option) => option.value !== 'developer')
                : roles;
            return (
              <ConfigTableRow
                key={rule.id}
                title={title + ' ' + (index + 1)}
                labels={labels}
                invalid={invalid}
                initialExpanded={invalid}
                cells={[
                  <strong>#{index + 1}</strong>,
                  <ConfigSummary
                    entries={rule.models.map((m) => [
                      (m.fromProtocol || '*') + ' → ' + (m.protocol || '*'),
                      m.name,
                    ])}
                  />,
                  <ConfigSummary
                    entries={[
                      [
                        target,
                        rule.role === 'paths'
                          ? rule.paths
                          : rule.all
                            ? t('payload_replace.all')
                            : rule.positions,
                      ],
                      [t('payload_replace.steps'), String(rule.steps.length)],
                    ]}
                  />,
                ]}
                actions={actions(
                  index,
                  value.length,
                  (offset) => onChange(ordered(value, index, offset)),
                  () => onChange(value.filter((r) => r !== rule))
                )}
              >
                <div className={styles.blockStack}>
                  <div className={styles.blockLabel}>{modelTitle}</div>
                  {rule.models.map((model, i) => {
                    const update = (changes: Partial<typeof model>) =>
                      patch({
                        models: rule.models.map((m) => (m === model ? { ...m, ...changes } : m)),
                      });
                    return (
                      <div className={styles.payloadReplacementModel} key={model.id}>
                        <input
                          className="input"
                          disabled={disabled}
                          aria-label={t('config_management.visual.payload_rules.model_name')}
                          placeholder="*"
                          value={model.name}
                          onChange={(e) => update({ name: e.target.value })}
                        />
                        <PayloadProtocolSelect
                          source
                          disabled={disabled}
                          value={model.fromProtocol}
                          onChange={(fromProtocol) => update({ fromProtocol })}
                        />
                        <PayloadProtocolSelect
                          disabled={disabled}
                          value={model.protocol}
                          onChange={(protocol) => update({ protocol })}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          onClick={() => patch({ models: rule.models.filter((_, n) => n !== i) })}
                        >
                          {t('config_management.visual.common.delete')}
                        </Button>
                      </div>
                    );
                  })}
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={disabled}
                      onClick={() => patch({ models: [...rule.models, newModel()] })}
                    >
                      {t('config_management.visual.payload_rules.add_model')}
                    </Button>
                  </div>
                </div>
                <div className={styles.blockStack}>
                  <div className={styles.blockLabel}>{targetTitle}</div>
                  <div className={styles.sectionGrid}>
                    <Select
                      options={targetOptions}
                      ariaLabel={targetTitle}
                      value={rule.role}
                      onChange={(role) => patch({ role: role as ReplaceRole })}
                      disabled={disabled}
                    />
                    {rule.role !== 'paths' && (
                      <ToggleSwitch
                        label={t('payload_replace.all')}
                        checked={rule.all}
                        disabled={disabled}
                        onChange={(all) => patch({ all })}
                      />
                    )}
                  </div>
                  {interactionsOnly && rule.role !== 'paths' && (
                    <div className="hint">{t('payload_replace.interactions_hint')}</div>
                  )}
                  {rule.role === 'paths' ? (
                    <textarea
                      className="input"
                      rows={3}
                      aria-label={t('payload_replace.paths')}
                      placeholder={'tools.#(type=="function")#.description\nmetadata.description'}
                      disabled={disabled}
                      value={rule.paths}
                      onChange={(e) => patch({ paths: e.target.value })}
                    />
                  ) : (
                    !rule.all && (
                      <Input
                        label={t('payload_replace.positions')}
                        disabled={disabled}
                        placeholder="1, 3"
                        value={rule.positions}
                        onChange={(e) => patch({ positions: e.target.value })}
                      />
                    )
                  )}
                  <div className="hint">
                    {t(
                      rule.role === 'paths'
                        ? 'payload_replace.paths_hint'
                        : 'payload_replace.roles_hint'
                    )}
                  </div>
                </div>
                <div className={styles.blockStack}>
                  <div className={styles.blockLabel}>{t('payload_replace.steps')}</div>
                  {rule.steps.map((step, i) => {
                    const update = (changes: Partial<typeof step>) =>
                      patch({
                        steps: rule.steps.map((s) => (s === step ? { ...s, ...changes } : s)),
                      });
                    return (
                      <div className={styles.payloadReplacementStep} key={step.id}>
                        <Select
                          ariaLabel={t('payload_replace.mode')}
                          value={step.regex ? 'regex' : 'literal'}
                          disabled={disabled}
                          options={['literal', 'regex'].map((mode) => ({
                            value: mode,
                            label: t('payload_replace.' + mode),
                          }))}
                          onChange={(mode) => update({ regex: mode === 'regex' })}
                        />
                        <textarea
                          rows={2}
                          className="input"
                          aria-label={t('payload_replace.find')}
                          placeholder={t('payload_replace.find')}
                          value={step.source}
                          disabled={disabled}
                          onChange={(e) => update({ source: e.target.value })}
                        />
                        <textarea
                          rows={2}
                          className="input"
                          aria-label={t('payload_replace.replace')}
                          placeholder={t('payload_replace.replace')}
                          value={step.replacement}
                          disabled={disabled}
                          onChange={(e) => update({ replacement: e.target.value })}
                        />
                        <div className={styles.actionRow}>
                          {actions(
                            i,
                            rule.steps.length,
                            (offset) => patch({ steps: ordered(rule.steps, i, offset) }),
                            () => patch({ steps: rule.steps.filter((s) => s !== step) })
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div className="hint">{t('payload_replace.step_hint')}</div>
                  {invalid && (
                    <div role="alert" className="error-box">
                      {t('payload_replace.invalid')}
                    </div>
                  )}
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={disabled}
                      onClick={() => patch({ steps: [...rule.steps, newStep()] })}
                    >
                      {t('payload_replace.add_step')}
                    </Button>
                  </div>
                </div>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      )}
      <div className={styles.actionRow}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() =>
            onChange([
              ...value,
              {
                id: makeClientId(),
                models: [newModel()],
                role: 'user',
                all: false,
                positions: '1',
                paths: '',
                steps: [newStep()],
              },
            ])
          }
        >
          {t('payload_replace.add_rule')}
        </Button>
      </div>
    </div>
  );
}
