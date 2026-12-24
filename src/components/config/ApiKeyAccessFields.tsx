import { useTranslation } from 'react-i18next';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { ToggleRow } from '@/features/config/SettingsLayout';
import type { ClientApiKeyGroup } from '@/types/config';
import { ApiKeyPriorityFields } from './ApiKeyPriorityFields';
import type { ApiKeyPriorityField } from '@/utils/apiKeyGroups';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import styles from './ApiKeysCardEditor.module.scss';

const targetingOptions = [
  [
    'credentialTargetRespectRequestLimit',
    'credential_target.respect_limit',
    'credential_target.respect_limit_hint',
  ],
  [
    'credentialTargetRespectStatePolicy',
    'credential_target.respect_state',
    'credential_target.respect_state_hint',
  ],
  ['credentialTargetResponseGuard', 'response_guard.apply_test', 'response_guard.test_hint'],
  [
    'credentialTargetResponseModelRewrite',
    'credential_target.rewrite_model',
    'credential_target.rewrite_model_hint',
  ],
] as const;

type Props = {
  group?: ClientApiKeyGroup;
  providers: string[];
  options: { value: string; label: string }[];
  priorities?: number[];
  targeting: boolean;
  targetOptions: boolean;
  guard: boolean;
  disabled: boolean;
  onProvider: (provider: string, checked: boolean) => void;
  onPriority: (field: ApiKeyPriorityField, priorities: number[]) => Promise<boolean>;
  onTargeting: (enabled: boolean) => void;
  onOption: (field: (typeof targetingOptions)[number][0], enabled: boolean) => void;
};

export function ApiKeyAccessFields({
  group,
  providers,
  options,
  priorities,
  targeting,
  targetOptions,
  guard,
  disabled,
  onProvider,
  onPriority,
  onTargeting,
  onOption,
}: Props) {
  const { t } = useTranslation();
  const providerLabel = t('config_management.visual.api_keys.provider_column');
  const priorityLabel = t('config_management.visual.api_keys.priorities_column');
  return (
    <div className={styles.access}>
      <div className={styles.heading}>
        <strong>{t('key_workspace.access')}</strong>
        <span>{t('key_workspace.immediate')}</span>
      </div>
      <div>
        <div className={styles.caption}>
          {providerLabel}
          <ConfigHelp
            compact
            title={providerLabel}
            text={t('config_management.visual.api_keys.provider_hint')}
          />
          {!providers.length && <span>{t('key_workspace.all_providers')}</span>}
        </div>
        <div className={styles.providers}>
          {options.map(({ label, value }) => (
            <SelectionCheckbox
              key={value}
              checked={providers.includes(value)}
              disabled={disabled}
              ariaLabel={label + ' (' + value + ')'}
              title={value}
              label={label}
              onChange={(checked) => onProvider(value, checked)}
            />
          ))}
        </div>
      </div>
      {priorities === undefined ? (
        <div className="hint">{t('config_management.visual.api_keys.priority_unsupported')}</div>
      ) : (
        <div>
          <div className={styles.caption}>
            {priorityLabel}
            <ConfigHelp
              compact
              title={priorityLabel}
              text={t('config_management.visual.api_keys.priority_hint')}
            />
            {!!group?.excludedPriorities?.length && (
              <span>{t('key_workspace.exclusions_first')}</span>
            )}
          </div>
          <ApiKeyPriorityFields
            options={[
              ...new Set([
                ...priorities,
                ...(group?.allowedPriorities ?? []),
                ...(group?.excludedPriorities ?? []),
              ]),
            ].sort((a, b) => b - a)}
            allowedPriorities={group?.allowedPriorities}
            excludedPriorities={group?.excludedPriorities}
            disabled={disabled}
            onChange={onPriority}
          />
        </div>
      )}
      {targeting && (
        <div className={styles.targeting}>
          <ToggleRow
            title={t('credential_target.allow')}
            description={t('credential_target.allow_hint')}
            checked={group?.allowCredentialTargeting === true}
            disabled={disabled}
            onChange={onTargeting}
          />
          {group?.allowCredentialTargeting &&
            (targetOptions ? (
              targetingOptions.map(([field, title, hint]) => {
                const unavailable = field === 'credentialTargetResponseGuard' && !guard;
                return (
                  <ToggleRow
                    key={field}
                    title={t(title)}
                    description={t(hint)}
                    notice={unavailable ? t('response_guard.upgrade') : undefined}
                    disabled={disabled || unavailable}
                    checked={group[field] === true}
                    onChange={(enabled) => onOption(field, enabled)}
                  />
                );
              })
            ) : (
              <div className="hint">{t('credential_target.options_upgrade')}</div>
            ))}
        </div>
      )}
    </div>
  );
}
