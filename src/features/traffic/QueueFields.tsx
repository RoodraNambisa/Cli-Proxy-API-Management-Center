import { ConfigHelp } from '@/components/config/ConfigHelp';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { emptyQueue, type QueueSettings } from '@/domain/traffic/types';
import styles from './Traffic.module.scss';
export function QueueFields({
  id,
  value,
  onChange,
  disabled = false,
  inherit = false,
  inheritedLabel,
}: {
  id?: string;
  value?: QueueSettings;
  onChange: (queue: QueueSettings | undefined) => void;
  disabled?: boolean;
  inherit?: boolean;
  inheritedLabel?: string;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const queue = value ?? emptyQueue();
  return (
    <div id={id} className={styles.queueFields}>
      {inherit && (
        <div className="form-group">
          <div className="queue-caption">
            <label id={labelId}>{t('traffic.queue_policy')}</label>
            <ConfigHelp compact title={t('traffic.queue_policy')} text={t('traffic.queue_hint')} />
          </div>
          <Select
            ariaLabelledBy={labelId}
            value={value === undefined ? 'inherit' : queue.enabled ? 'on' : 'off'}
            disabled={disabled}
            options={[
              { value: 'inherit', label: inheritedLabel ?? t('traffic.inherit') },
              { value: 'off', label: t('traffic.no_queue') },
              { value: 'on', label: t('traffic.queue_on') },
            ]}
            onChange={(selected) =>
              onChange(
                selected === 'inherit' ? undefined : { ...queue, enabled: selected === 'on' }
              )
            }
          />
        </div>
      )}
      {!inherit && (
        <ToggleSwitch
          label={t('traffic.queue_on')}
          checked={queue.enabled}
          disabled={disabled}
          onChange={(enabled) => onChange({ ...queue, enabled })}
        />
      )}
      {queue.enabled && (
        <div className={styles.fields}>
          <Input
            label={t('traffic.max_waiting')}
            type="number"
            min={0}
            value={queue['max-waiting'] || ''}
            placeholder={t('traffic.process_bound')}
            disabled={disabled}
            onChange={(e) => onChange({ ...queue, 'max-waiting': Number(e.target.value) })}
          />
          <Input
            label={t('traffic.wait_seconds')}
            type="number"
            min={0}
            max={86400}
            value={queue['wait-timeout-seconds'] || ''}
            placeholder={t('traffic.no_timeout')}
            disabled={disabled}
            onChange={(e) => onChange({ ...queue, 'wait-timeout-seconds': Number(e.target.value) })}
          />
        </div>
      )}
      {!inherit && queue.enabled && <div className="hint">{t('traffic.queue_hint')}</div>}
    </div>
  );
}
