import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { CredentialPicker } from '@/features/credentialNames';
import { HTTP_METHODS, STATUS_GROUPS } from '@/features/logViewer/runtime/logTypes';
import { emptyLiveFilters, liveFields, type useLogFilters } from '@/features/logViewer/runtime/useLogFilters';
import { MANAGEMENT_API_PREFIX } from '@/utils/constants';
import { liveFilterErrors } from './liveFilters';
import styles from '@/styles/views/LogsPage.module.scss';

interface LogFilterPanelProps {
  filters: ReturnType<typeof useLogFilters>;
  liveFilters: typeof emptyLiveFilters;
  live: boolean;
  disabled: boolean;
  onLiveChange: (value: typeof emptyLiveFilters) => void;
  hideManagement: boolean;
  setHideManagement: (value: boolean) => void;
  clear: () => void;
  canClear: boolean;
}

export function LogFilterPanel({
  filters,
  liveFilters,
  live,
  disabled,
  onLiveChange,
  hideManagement,
  setHideManagement,
  clear,
  canClear,
}: LogFilterPanelProps) {
  const { t } = useTranslation();
  const errors = liveFilterErrors(liveFilters);
  return (
    <div className={styles.structuredFilters}>
      <div className={styles.filterOptions}>
        <ToggleSwitch
          checked={hideManagement}
          onChange={setHideManagement}
          label={t('logs.hide_management_logs', { prefix: MANAGEMENT_API_PREFIX })}
        />
        <Button variant="ghost" size="sm" onClick={clear} disabled={!canClear}>
          {t('logs.clear_filters')}
        </Button>
      </div>
      <div className={styles.filterChipGroup}>
        <span className={styles.filterChipLabel}>{t('logs.filter_method')}</span>
        <div className={styles.filterChipList}>
          {HTTP_METHODS.map((method) => {
            const active = filters.methodFilters.includes(method);
            const count = filters.methodCounts[method] ?? 0;
            return (
              <button
                key={method}
                type="button"
                className={`${styles.filterChip} ${active ? styles.filterChipActive : ''}`}
                onClick={() => filters.toggleMethodFilter(method)}
                disabled={count === 0 && !active}
                aria-pressed={active}
              >
                {method} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.filterChipGroup}>
        <span className={styles.filterChipLabel}>{t('logs.filter_status')}</span>
        <div className={styles.filterChipList}>
          {STATUS_GROUPS.map((statusGroup) => {
            const active = filters.statusFilters.includes(statusGroup);
            const count = filters.statusCounts[statusGroup] ?? 0;
            return (
              <button
                key={statusGroup}
                type="button"
                className={`${styles.filterChip} ${active ? styles.filterChipActive : ''}`}
                onClick={() => filters.toggleStatusFilter(statusGroup)}
                disabled={count === 0 && !active}
                aria-pressed={active}
              >
                {t(`logs.filter_status_${statusGroup}`)} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.filterChipGroup}>
        <span className={styles.filterChipLabel}>{t('logs.filter_path')}</span>
        <div className={styles.filterChipList}>
          {filters.pathOptions.length === 0 ? (
            <span className={styles.filterChipHint}>{t('logs.filter_path_empty')}</span>
          ) : (
            filters.pathOptions.map(({ path, count }) => {
              const active = filters.pathFilters.includes(path);
              return (
                <button
                  key={path}
                  type="button"
                  className={`${styles.filterChip} ${active ? styles.filterChipActive : ''}`}
                  onClick={() => filters.togglePathFilter(path)}
                  aria-pressed={active}
                  title={path}
                >
                  {path} ({count})
                </button>
              );
            })
          )}
        </div>
      </div>

      <fieldset className={styles.liveFilterGrid}>
        <legend>{t(live ? 'console_overview.live_filters' : 'logs.filter_panel_title')}</legend>
        {liveFields.map((field) => {
          if (field === 'authIndex') {
            return (
              <CredentialPicker
                key={field}
                label={t('logs.live_filter_auth')}
                placeholder={t('logs.credential_search')}
                value={liveFilters.authIndex}
                disabled={disabled}
                onChange={(authIndex) => onLiveChange({ ...liveFilters, authIndex })}
              />
            );
          }
          const label =
            field === 'requestId' ? t('logs.request_id_label') : t(`logs.live_filter_${field}`);
          const error = field === 'status' || field === 'level' ? errors[field] : undefined;
          return (
            <Input
              key={field}
              label={label}
              error={error && t(error)}
              inputMode={field === 'status' ? 'numeric' : 'text'}
              autoComplete="off"
              value={liveFilters[field]}
              onChange={(event) => {
                const value = event.target.value;
                onLiveChange({
                  ...liveFilters,
                  [field]:
                    field === 'status'
                      ? value.replace(/\D/g, '').slice(0, 3)
                      : field === 'method'
                        ? value.toUpperCase()
                        : value,
                });
              }}
            />
          );
        })}
      </fieldset>
    </div>
  );
}
