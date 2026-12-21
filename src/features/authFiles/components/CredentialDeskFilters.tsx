import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconSearch, IconSlidersHorizontal, IconX } from '@/components/ui/icons';
import {
  MAX_CARD_PAGE_SIZE,
  MIN_CARD_PAGE_SIZE,
  getAuthFileIcon,
  getTypeLabel,
  type ResolvedTheme,
} from '../constants';
import type { CredentialDesk, CredentialSource } from '../hooks/useCredentialDesk';
import type { CredentialResults } from '../hooks/useCredentialResults';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type Props = {
  desk: CredentialDesk;
  results: CredentialResults;
  theme: ResolvedTheme;
};

function PageSize({ desk }: { desk: CredentialDesk }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className={styles.filterField}>
      {t('auth_files.page_size_label')}
      <input
        type="number"
        className="input"
        min={MIN_CARD_PAGE_SIZE}
        max={MAX_CARD_PAGE_SIZE}
        step={1}
        value={draft ?? desk.pageSize}
        onChange={(event) => {
          const { value, valueAsNumber } = event.currentTarget;
          setDraft(value);
          if (valueAsNumber >= MIN_CARD_PAGE_SIZE && valueAsNumber <= MAX_CARD_PAGE_SIZE)
            desk.setPageSize(valueAsNumber);
        }}
        onBlur={(event) => {
          const value = event.currentTarget.valueAsNumber;
          if (Number.isFinite(value)) desk.setPageSize(value);
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function CredentialDeskFilters({ desk, results, theme }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [advanced, setAdvanced] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { filters, update, source } = desk;
  const {
    filter,
    search,
    problemOnly,
    enabledOnly,
    disabledOnly,
    planFilter,
    priorityFilter,
    recoveryFilter,
  } = filters;
  const activeOptions = [
    planFilter !== 'all' &&
      results.planFilterOptions.find((option) => option.value === planFilter)?.label,
    recoveryFilter !== 'all' &&
      results.recoveryFilterOptions.find((option) => option.value === recoveryFilter)?.label,
    desk.sortMode !== 'default' &&
      results.sortOptions.find((option) => option.value === desk.sortMode)?.label,
  ].filter(Boolean);
  return (
    <div className={styles.filters}>
      <div className={styles.searchRow}>
        <div className={styles.search}>
          <IconSearch size={16} aria-hidden="true" />
          <Input
            type="search"
            aria-label={t('auth_files.search_label')}
            value={search}
            placeholder={t('credential_desk.search')}
            title={t('auth_files.search_placeholder')}
            onChange={(e) => update({ search: e.target.value })}
          />
        </div>
        {desk.apiSupported && (
          <Select
            className={styles.sourceSelect}
            ariaLabel={t('auth_files.credential_source_label')}
            value={source}
            options={[
              { value: 'all', label: t('api_credentials.source_all') },
              { value: 'file', label: t('api_credentials.source_file') },
              { value: 'api', label: t('api_credentials.source_api') },
            ]}
            onChange={(value) => {
              if (value === source) return;
              update({ source: value as CredentialSource });
            }}
          />
        )}
        <Select
          className={styles.prioritySelect}
          ariaLabel={t('auth_files.priority_filter_label')}
          value={priorityFilter}
          options={results.priorityFilterOptions}
          onChange={results.changePriority}
        />
        <button
          ref={trigger}
          type="button"
          className={styles.advancedButton}
          aria-label={t('credential_desk.filters')}
          aria-describedby={activeOptions.length ? id + '-summary' : undefined}
          title={activeOptions.length ? activeOptions.join(' · ') : undefined}
          aria-expanded={advanced}
          aria-controls={advanced ? id : undefined}
          onClick={() => setAdvanced(!advanced)}
        >
          <IconSlidersHorizontal size={15} aria-hidden="true" />
          {t('credential_desk.filters')}
          {activeOptions.length > 0 && (
            <>
              <span aria-hidden="true">{activeOptions.length}</span>
              <span id={id + '-summary'} className={styles.visuallyHidden}>
                {activeOptions.join(' · ')}
              </span>
            </>
          )}
        </button>
        <div
          className={styles.viewSwitch}
          role="group"
          aria-label={t('auth_files.display_options_label')}
        >
          {(['list', 'regular', 'compact'] as const).map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={view === desk.view}
              onClick={() => desk.changeView(view)}
            >
              {t('credential_desk.' + view)}
            </button>
          ))}
        </div>
      </div>
      {advanced && (
        <div
          className={styles.advanced}
          id={id}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.defaultPrevented) {
              setAdvanced(false);
              trigger.current?.focus();
            }
          }}
        >
          <div className={styles.filterField}>
            <label htmlFor={id + '-plan'}>{t('auth_files.plan_filter_label')}</label>
            <Select
              id={id + '-plan'}
              value={planFilter}
              options={results.planFilterOptions}
              ariaLabel={t('auth_files.plan_filter_label')}
              onChange={(value) => update({ planFilter: value })}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor={id + '-recovery'}>
              {t('auth_files.chatgpt_web_recovery_filter_label')}
            </label>
            <Select
              id={id + '-recovery'}
              value={recoveryFilter}
              options={results.recoveryFilterOptions}
              ariaLabel={t('auth_files.chatgpt_web_recovery_filter_label')}
              onChange={(value) => update({ recoveryFilter: value })}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor={id + '-sort'}>{t('auth_files.sort_label')}</label>
            <Select
              id={id + '-sort'}
              value={desk.sortMode}
              options={results.sortOptions}
              ariaLabel={t('auth_files.sort_label')}
              onChange={desk.changeSort}
            />
          </div>
          <PageSize desk={desk} />
        </div>
      )}
      <div className={styles.quickFilters}>
        <div className={styles.providers} role="group" aria-label={t('credential_desk.provider')}>
          {results.existingTypes.map((value) => {
            const icon = getAuthFileIcon(value, theme);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => update({ filter: value })}
              >
                {icon && <img src={icon} alt="" />}
                {getTypeLabel(t, value)}
                {results.typeCounts[value] !== undefined && (
                  <span>{results.typeCounts[value]}</span>
                )}
              </button>
            );
          })}
        </div>
        <div className={styles.statusFilters} role="group" aria-label={t('common.status')}>
          <button
            type="button"
            aria-label={t('auth_files.enabled_filter_only')}
            aria-pressed={enabledOnly}
            onClick={() => update({ enabledOnly: !enabledOnly, disabledOnly: false })}
          >
            {t('common.enabled')}
          </button>
          <button
            type="button"
            aria-label={t('auth_files.disabled_filter_only')}
            aria-pressed={disabledOnly}
            onClick={() => update({ disabledOnly: !disabledOnly, enabledOnly: false })}
          >
            {t('auth_files.health_status_disabled')}
          </button>
          <button
            type="button"
            title={t('credential_desk.with_message_hint')}
            aria-pressed={problemOnly}
            onClick={() => update({ problemOnly: !problemOnly })}
          >
            {t('credential_desk.with_message')}
          </button>
          {desk.hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              title={t('credential_desk.clear')}
              aria-label={t('credential_desk.clear')}
              onClick={desk.clear}
            >
              <IconX size={15} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
