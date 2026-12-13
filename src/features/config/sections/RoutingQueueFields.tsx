import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { emptyQueue, type QueueSettings } from '@/features/traffic/types';
import { FieldShell, SectionGrid, SettingInput } from '../SettingsLayout';
import { getValidationMessage } from '../settingsFields';
import type { SettingsSectionProps } from '../settingsTypes';
import styles from '@/components/config/VisualConfigEditor.module.scss';

type Props = Pick<SettingsSectionProps, 'disabled' | 'validationErrors' | 'focusTarget'> & {
  id?: string;
  path: string;
  value?: QueueSettings;
  inheritedLabel?: string;
  onChange: (queue: QueueSettings | undefined) => void;
};

export function RoutingQueueFields({
  id,
  path,
  value,
  inheritedLabel,
  disabled,
  focusTarget,
  validationErrors,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const labelId = useId();
  const queue = value ?? emptyQueue();
  const waitingError = getValidationMessage(t, validationErrors?.[`${path}.max-waiting`]);
  const timeoutError = getValidationMessage(t, validationErrors?.[`${path}.wait-timeout-seconds`]);
  return (
    <div id={id} className={styles.routingQueue}>
      {inheritedLabel !== undefined ? (
        <FieldShell
          labelId={labelId}
          label={t('traffic.queue_policy')}
          hint={t('traffic.queue_hint')}
          compactHint
        >
          <Select
            ariaLabelledBy={labelId}
            value={value === undefined ? 'inherit' : queue.enabled ? 'on' : 'off'}
            disabled={disabled}
            options={[
              { value: 'inherit', label: inheritedLabel },
              { value: 'off', label: t('traffic.no_queue') },
              { value: 'on', label: t('traffic.queue_on') },
            ]}
            onChange={(choice) =>
              onChange(choice === 'inherit' ? undefined : { ...queue, enabled: choice === 'on' })
            }
          />
        </FieldShell>
      ) : (
        <ToggleSwitch
          label={t('traffic.queue_on')}
          checked={queue.enabled}
          disabled={disabled}
          onChange={(enabled) => onChange({ ...queue, enabled })}
        />
      )}
      {queue.enabled || waitingError || timeoutError ? (
        <SectionGrid>
          <SettingInput
            id={id && id + '-max-waiting'}
            label={t('traffic.max_waiting')}
            type="number"
            min={0}
            value={queue['max-waiting'] || ''}
            placeholder={t('traffic.process_bound')}
            error={waitingError}
            disabled={disabled}
            onChange={(e) => onChange({ ...queue, 'max-waiting': Number(e.target.value) })}
          />
          <SettingInput
            id={id && id + '-wait-timeout-seconds'}
            label={t('traffic.wait_seconds')}
            type="number"
            min={0}
            max={86400}
            value={queue['wait-timeout-seconds'] || ''}
            placeholder={t('traffic.no_timeout')}
            error={timeoutError}
            disabled={disabled}
            onChange={(e) => onChange({ ...queue, 'wait-timeout-seconds': Number(e.target.value) })}
          />
        </SectionGrid>
      ) : id && focusTarget?.startsWith(id + '-') ? (
        <div id={focusTarget} role="note" className="hint" tabIndex={-1}>
          {t('config_management.visual.sections.network.queue_inactive')}
        </div>
      ) : null}
      {!inheritedLabel && queue.enabled && <div className="hint">{t('traffic.queue_hint')}</div>}
    </div>
  );
}
