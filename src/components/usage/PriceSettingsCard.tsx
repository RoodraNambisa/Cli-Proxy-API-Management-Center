import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { Input } from '@/components/ui/Input';
import { usageApi } from '@/services/api/usage';
import { useNotificationStore, useUsageStatsStore } from '@/stores';
import type { UsageModelPriceConfig, UsageModelPrices, UsagePricesResponse } from '@/types';
import {
  buildSharedModelPricesFromLegacy,
  loadModelPrices,
  normalizeUsageModelPrices,
  normalizeUsagePrices,
  usagePriceKey,
} from '@/utils/usage';
import { useUsageAction } from './hooks/useUsageAction';
import type { UsageResource } from './hooks/useUsageData';
import styles from '@/pages/UsagePage.module.scss';

const LEGACY_MODEL_PRICES_KEY = 'cli-proxy-model-prices-v2';

export interface PriceSettingsCardProps {
  active?: boolean;
  modelNames: string[];
  /** Effective prices. The resource keeps the custom and official maps separate. */
  modelPrices: UsageModelPrices;
  resource: UsageResource<UsagePricesResponse>;
  legacyImportAvailable: boolean;
  onChanged: (verifiedPrices?: UsagePricesResponse) => Promise<void>;
}

const parsePrice = (value: string): number | null => {
  const parsed = value.trim() === '' ? 0 : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const priceFields = [
  ['input-per-million', 'usage_stats.model_price_input'],
  ['output-per-million', 'usage_stats.model_price_output'],
  ['cached-input-per-million', 'usage_stats.model_price_cached_input'],
] as const;

const hasPrice = (prices: UsageModelPrices, name: string) =>
  Object.prototype.hasOwnProperty.call(prices, name);

function matchesImport(expected: UsageModelPrices, actual: UsageModelPrices) {
  const keys = Object.keys(expected);
  return (
    keys.length === Object.keys(actual).length &&
    keys.every(
      (name) =>
        hasPrice(actual, name) &&
        priceFields.every(([field]) => expected[name][field] === actual[name][field])
    )
  );
}

function PriceTable({
  title,
  rows,
  overrides,
  actions,
}: {
  title: string;
  rows: [string, UsageModelPriceConfig][];
  overrides?: UsageModelPrices;
  actions: (name: string, price: UsageModelPriceConfig) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 17 });

  return (
    <div className={styles.priceScroll}>
      <table className={styles.priceTable} aria-label={title}>
        <thead>
          <tr>
            <th scope="col">{t('usage_stats.model_name')}</th>
            {priceFields.map(([key, label]) => (
              <th key={key} scope="col">
                {t(label)}
              </th>
            ))}
            <th scope="col">{t('common.action')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, price]) => (
            <tr key={name}>
              <th scope="row">
                {name}
                {overrides && hasPrice(overrides, name) && (
                  <span className={styles.priceOverride}>{t('usage_stats.price_overridden')}</span>
                )}
              </th>
              {priceFields.map(([key, label]) => (
                <td key={key} data-label={t(label)}>
                  {format.format(price[key] ?? 0)}
                </td>
              ))}
              <td>
                <div className={styles.priceActions}>{actions(name, price)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OfficialPrices({
  defaults,
  asOf,
  overrides,
  disabled,
  onSelect,
}: {
  defaults: UsageModelPrices;
  asOf?: string;
  overrides: UsageModelPrices;
  disabled: boolean;
  onSelect: (name: string, price: UsageModelPriceConfig) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const entries = useMemo(
    () => Object.entries(defaults).sort(([a], [b]) => a.localeCompare(b)),
    [defaults]
  );
  const query = usagePriceKey(search);
  const rows = query ? entries.filter(([name]) => name.toLowerCase().includes(query)) : entries;

  return (
    <div className={styles.pricesList}>
      <div className={styles.priceHeader}>
        <button
          type="button"
          className={styles.subAction}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {t('usage_stats.price_official')} ({entries.length})
          <IconChevronDown size={14} />
        </button>
        {asOf && <time dateTime={asOf}>{t('usage_stats.price_updated', { date: asOf })}</time>}
        <span>{t('usage_stats.price_scope')}</span>
      </div>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <>
            <Input
              type="search"
              aria-label={t('usage_stats.price_search')}
              placeholder={t('usage_stats.price_search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {rows.length ? (
              <PriceTable
                key={query}
                title={t('usage_stats.price_official')}
                rows={rows}
                overrides={overrides}
                actions={(name, price) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onSelect(name, price)}
                  >
                    {t('usage_stats.price_use_official')}
                  </Button>
                )}
              />
            ) : (
              <div className={styles.hint} role="status">
                {t('usage_stats.price_no_match')}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function PriceSettingsCard({
  active = true,
  modelNames,
  modelPrices,
  resource,
  legacyImportAvailable,
  onChanged,
}: PriceSettingsCardProps) {
  const { t } = useTranslation();
  const beginAction = useUsageAction();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const invalidateUsageAuths = useUsageStatsStore((state) => state.invalidateUsageAuths);
  const listId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [model, setModel] = useState('');
  const [draft, setDraft] = useState<Partial<Record<keyof UsageModelPriceConfig, string>>>({});
  const [saving, setSaving] = useState(false);
  const [deletingModel, setDeletingModel] = useState('');
  const [importingLegacy, setImportingLegacy] = useState(false);

  const suggestions = useMemo(
    () =>
      active
        ? Array.from(new Set([...modelNames.map(usagePriceKey), ...Object.keys(modelPrices)]))
            .filter(Boolean)
            .sort()
        : [],
    [active, modelNames, modelPrices]
  );
  if (!active) return null;
  const controlsDisabled =
    !['ready', 'empty'].includes(resource.status) ||
    saving ||
    importingLegacy ||
    Boolean(deletingModel);
  const custom = resource.data?.models ?? {};
  const defaults = resource.data?.defaults ?? {};
  const hasDefaults = Object.keys(defaults).length > 0;
  const customRows = Object.entries(custom);
  const normalizedModel = usagePriceKey(model);
  const current = hasPrice(modelPrices, normalizedModel) ? modelPrices[normalizedModel] : undefined;
  const fieldValue = (key: keyof UsageModelPriceConfig) =>
    draft[key] ?? String(current?.[key] ?? '');

  const resetForm = () => {
    setModel('');
    setDraft({});
  };

  const editPrice = (name: string, price: UsageModelPriceConfig) => {
    setModel(name);
    setDraft(Object.fromEntries(priceFields.map(([key]) => [key, String(price[key] ?? 0)])));
    formRef.current?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
  };

  const savePrice = async () => {
    const input = parsePrice(fieldValue('input-per-million'));
    const output = parsePrice(fieldValue('output-per-million'));
    const cachedInput = parsePrice(fieldValue('cached-input-per-million'));
    if (!normalizedModel || input === null || output === null || cachedInput === null) {
      showNotification(t('usage_stats.price_invalid'), 'error');
      return;
    }

    const action = beginAction();
    if (!action) return;
    setSaving(true);
    try {
      await usageApi.patchUsagePrices(
        {
          [normalizedModel]: {
            'input-per-million': input,
            'output-per-million': output,
            'cached-input-per-million': cachedInput,
          },
        },
        action.request
      );
      if (!action.current()) return;
      invalidateUsageAuths();
      showNotification(t('usage_stats.price_saved'), 'success');
      resetForm();
      await onChanged();
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = error instanceof Error ? error.message : '';
      showNotification(
        `${t('usage_stats.price_save_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const deletePrice = async (name: string) => {
    const action = beginAction();
    if (!action) return;
    setDeletingModel(name);
    try {
      await usageApi.deleteUsagePrice(name, action.request);
      if (!action.current()) return;
      invalidateUsageAuths();
      showNotification(
        t(hasPrice(defaults, name) ? 'usage_stats.price_restored' : 'usage_stats.price_deleted'),
        'success'
      );
      if (normalizedModel === name) resetForm();
      await onChanged();
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = error instanceof Error ? error.message : '';
      showNotification(
        `${t('usage_stats.price_delete_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setDeletingModel('');
    }
  };

  const clearPrices = () => {
    const action = beginAction();
    if (!action) return;
    showConfirmation({
      title: t('usage_stats.price_clear_title'),
      message: t('usage_stats.price_clear_confirm'),
      variant: 'danger',
      confirmText: t('usage_stats.price_clear_all'),
      onConfirm: async () => {
        if (!action.current()) return;
        setSaving(true);
        try {
          await usageApi.clearUsagePrices(action.request);
          if (!action.current()) return;
          invalidateUsageAuths();
          resetForm();
          showNotification(t('usage_stats.price_cleared'), 'success');
          await onChanged();
        } catch (error: unknown) {
          if (!action.current()) return;
          const message = error instanceof Error ? error.message : '';
          showNotification(
            `${t('usage_stats.price_delete_failed')}${message ? `: ${message}` : ''}`,
            'error'
          );
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const importLegacyPrices = async () => {
    if (controlsDisabled || !legacyImportAvailable || !resource.data?.models || customRows.length)
      return;
    const action = beginAction();
    if (!action) return;
    let written = false;
    setImportingLegacy(true);
    try {
      const snapshot = localStorage.getItem(LEGACY_MODEL_PRICES_KEY);
      if (!snapshot) {
        await onChanged();
        return;
      }
      const models = normalizeUsageModelPrices(
        buildSharedModelPricesFromLegacy(loadModelPrices(snapshot))
      );
      if (!models || !Object.keys(models).length) {
        showNotification(t('usage_stats.legacy_prices_invalid'), 'error');
        return;
      }

      // Servers with a catalog check table emptiness atomically. Older servers
      // need a fresh read immediately before PATCH.
      let conditional = resource.data.defaults !== undefined;
      if (!conditional) {
        const before = normalizeUsagePrices(await usageApi.getUsagePrices(action.request));
        if (!action.current()) return;
        if (!before) throw new Error(t('usage_stats.price_invalid_response'));
        if (Object.keys(before.models).length) {
          invalidateUsageAuths();
          showNotification(t('usage_stats.legacy_prices_conflict'), 'warning');
          await onChanged(before).catch(() => {});
          return;
        }
        if (localStorage.getItem(LEGACY_MODEL_PRICES_KEY) !== snapshot) {
          showNotification(t('usage_stats.legacy_prices_unverified'), 'warning');
          return;
        }
        conditional = before.defaults !== undefined;
      }
      await usageApi.patchUsagePrices(
        models,
        conditional ? { ...action.request, ifEmpty: true } : action.request
      );
      if (!action.current()) return;
      written = true;
      invalidateUsageAuths();
      const after = normalizeUsagePrices(await usageApi.getUsagePrices(action.request));
      if (!action.current()) return;
      if (
        after &&
        matchesImport(models, after.models) &&
        localStorage.getItem(LEGACY_MODEL_PRICES_KEY) === snapshot
      ) {
        localStorage.removeItem(LEGACY_MODEL_PRICES_KEY);
        resetForm();
        showNotification(t('usage_stats.legacy_prices_imported'), 'success');
      } else {
        showNotification(t('usage_stats.legacy_prices_unverified'), 'warning');
      }
      await onChanged(after ?? undefined).catch(() => {});
    } catch (error: unknown) {
      if (!action.current()) return;
      if (written || (error as { status?: number })?.status === 412) {
        if (!written) invalidateUsageAuths();
        showNotification(
          t(
            written ? 'usage_stats.legacy_prices_unverified' : 'usage_stats.legacy_prices_conflict'
          ),
          'warning'
        );
        await onChanged().catch(() => {});
        return;
      }
      const message = error instanceof Error ? error.message : '';
      showNotification(
        `${t('usage_stats.legacy_prices_import_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setImportingLegacy(false);
    }
  };

  return (
    <Card
      title={t('usage_stats.model_price_settings')}
      extra={<span className={styles.formHint}>{t('usage_stats.price_unit')}</span>}
    >
      {resource.status === 'unsupported' ? (
        <div className={styles.hint}>{t('usage_stats.state_unsupported')}</div>
      ) : (
        <div className={styles.pricingSection}>
          {resource.status === 'error' && (
            <div className={styles.errorBox} role="alert">
              {resource.error || t('usage_stats.state_error')}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void onChanged().catch(() => {})}
              >
                {t('usage_workspace.retry')}
              </Button>
            </div>
          )}
          {legacyImportAvailable && !customRows.length && (
            <div className={styles.legacyImportRow}>
              <span>{t('usage_stats.legacy_prices_found')}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void importLegacyPrices()}
                loading={importingLegacy}
                disabled={controlsDisabled}
              >
                {t('usage_stats.import_legacy_prices')}
              </Button>
            </div>
          )}
          <form
            className={styles.priceForm}
            ref={formRef}
            onSubmit={(event) => {
              event.preventDefault();
              if (!controlsDisabled) void savePrice();
            }}
          >
            <div className={styles.formRow}>
              <Input
                label={t('usage_stats.model_name')}
                list={listId}
                value={model}
                autoComplete="off"
                onChange={(event) => {
                  const name = event.target.value;
                  if (usagePriceKey(name) !== normalizedModel) setDraft({});
                  setModel(name);
                }}
                placeholder={t('usage_stats.model_price_select_placeholder')}
                disabled={controlsDisabled}
              />
              <datalist id={listId}>
                {suggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              {priceFields.map(([key, label]) => (
                <Input
                  key={key}
                  label={t(label)}
                  type="number"
                  min="0"
                  step="any"
                  value={fieldValue(key)}
                  onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                  placeholder="0"
                  disabled={controlsDisabled}
                />
              ))}
              <Button type="submit" loading={saving} disabled={controlsDisabled}>
                {t('common.save')}
              </Button>
            </div>
            <div className={styles.formHint}>
              {current && (
                <strong>
                  {t(
                    hasPrice(custom, normalizedModel)
                      ? 'usage_stats.price_active_custom'
                      : 'usage_stats.price_active_official'
                  )}
                </strong>
              )}
              {t('usage_stats.model_price_exact_hint')}
              {hasDefaults && ' ' + t('usage_stats.price_override_hint')}
            </div>
          </form>

          {hasDefaults && (
            <OfficialPrices
              defaults={defaults}
              asOf={resource.data?.defaults_as_of}
              overrides={custom}
              disabled={controlsDisabled}
              onSelect={editPrice}
            />
          )}

          <div className={styles.pricesList}>
            <div className={styles.priceHeader}>
              <h4>{t('usage_stats.saved_prices')}</h4>
              {customRows.length > 0 && (
                <Button
                  variant="ghost"
                  className={styles.destructive}
                  size="sm"
                  onClick={clearPrices}
                  disabled={controlsDisabled}
                >
                  {t('usage_stats.price_clear_all')}
                </Button>
              )}
            </div>
            {resource.status === 'error' ? null : resource.status === 'loading' ? (
              <div className={styles.hint}>{t('common.loading')}</div>
            ) : customRows.length > 0 ? (
              <PriceTable
                title={t('usage_stats.saved_prices')}
                rows={customRows}
                actions={(name, price) => {
                  const restore = hasPrice(defaults, name);
                  return (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => editPrice(name, price)}
                        disabled={controlsDisabled}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        className={restore ? undefined : styles.destructive}
                        size="sm"
                        onClick={() => void deletePrice(name)}
                        loading={deletingModel === name}
                        disabled={controlsDisabled}
                      >
                        {t(restore ? 'usage_stats.price_restore' : 'common.delete')}
                      </Button>
                    </>
                  );
                }}
              />
            ) : (
              <div className={styles.formHint}>{t('usage_stats.model_price_empty')}</div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
