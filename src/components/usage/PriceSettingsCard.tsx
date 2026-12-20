import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { Input } from '@/components/ui/Input';
import { usageApi } from '@/services/api/usage';
import { useNotificationStore, useUsageStatsStore } from '@/stores';
import type {
  EffectiveUsageModelPrices,
  UsageBillingUpdate,
  UsageModelPriceConfig,
  UsageModelPrices,
  UsagePricesResponse,
} from '@/types';
import {
  buildSharedModelPricesFromLegacy,
  loadModelPrices,
  normalizeUsageModelPrices,
  normalizeUsagePrices,
  sameModelPrices,
  usagePriceKey,
} from '@/utils/usage';
import { sameBilling } from '@/utils/usage/billing';
import { mediaPriceId } from '@/utils/usage/media';
import { BillingRules } from './BillingRules';
import { MediaPrices } from './MediaPrices';
import { useUsageAction } from './hooks/useUsageAction';
import { useUsageConnectionKey, type UsageResource } from './hooks/useUsageData';
import styles from '@/pages/UsagePage.module.scss';

const LEGACY_MODEL_PRICES_KEY = 'cli-proxy-model-prices-v2';
const emptyRates: NonNullable<UsagePricesResponse['fast_defaults']> = {};

export interface PriceSettingsCardProps {
  active?: boolean;
  modelNames: string[];
  /** Effective prices. The resource keeps the custom and official maps separate. */
  modelPrices: EffectiveUsageModelPrices;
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

function PriceTable({
  title,
  rows,
  accelerated,
  longContextDefaults,
  overrides,
  actions,
}: {
  title: string;
  rows: [string, UsageModelPriceConfig][];
  accelerated?: UsagePricesResponse['fast_defaults'];
  longContextDefaults?: UsagePricesResponse['long_context_defaults'];
  overrides?: UsageModelPrices;
  actions: (name: string, price: UsageModelPriceConfig, tiered: boolean) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 17 });
  const showTiers = rows.some(
    ([name]) => (longContextDefaults && hasPrice(longContextDefaults, name)) ||
      accelerated?.[name]?.['long-context']
  );
  const rateCells = (price: UsageModelPriceConfig) =>
    priceFields.map(([key, label]) => (
      <td key={key} data-label={t(label)}>
        {format.format(price[key])}
      </td>
    ));

  return (
    <div className={styles.priceScroll}>
      <table className={styles.priceTable} aria-label={title} data-tiered={showTiers}>
        {showTiers && <caption>{t('usage_stats.price_tier_hint')}</caption>}
        <thead>
          <tr>
            <th scope="col">{t('usage_stats.model_name')}</th>
            {showTiers && <th scope="col">{t('usage_stats.price_request_input')}</th>}
            {priceFields.map(([key, label]) => (
              <th key={key} scope="col">
                {t(label)}
              </th>
            ))}
            <th scope="col">{t('common.action')}</th>
          </tr>
        </thead>
        {rows.map(([name, standard]) => {
          const standardLong =
            longContextDefaults && hasPrice(longContextDefaults, name)
              ? longContextDefaults[name]
              : undefined;
          const speedPrice = accelerated && hasPrice(accelerated, name) ? accelerated[name] : undefined;
          const price = speedPrice ?? standard;
          const long = speedPrice?.['long-context'] ?? standardLong;
          const fallback = accelerated && !speedPrice;
          const longFallback = accelerated && long && !speedPrice?.['long-context'];
          const span = long ? 2 : 1;
          return (
            <tbody key={name}>
              <tr>
                <th scope={showTiers ? 'rowgroup' : 'row'} rowSpan={span}>
                  {name}
                  {overrides && hasPrice(overrides, name) && (
                    <span className={styles.priceOverride}>{t('usage_stats.price_overridden')}</span>
                  )}
                  {fallback && (
                    <span className={styles.priceFallback}>{t('usage_stats.price_fallback')}</span>
                  )}
                </th>
                {showTiers && (
                  <th scope="row">
                    {long
                      ? t('usage_stats.price_short_context', {
                          max: format.format(long['min-input-tokens'] - 1),
                        })
                      : t('usage_stats.price_all_contexts')}
                  </th>
                )}
                {rateCells(price)}
                <td rowSpan={span}>
                  <div className={styles.priceActions}>{actions(name, price, Boolean(long))}</div>
                </td>
              </tr>
              {long && (
                <tr>
                  <th scope="row">
                    {t('usage_stats.price_long_context', {
                      min: format.format(long['min-input-tokens']),
                    })}
                    {longFallback && !fallback && (
                      <span className={styles.priceFallback}>{t('usage_stats.price_fallback')}</span>
                    )}
                  </th>
                  {rateCells(long)}
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function OfficialPrices({
  defaults,
  longContextDefaults,
  fast,
  ultrafast,
  asOf,
  overrides,
  disabled,
  onSelect,
}: {
  defaults: UsageModelPrices;
  longContextDefaults?: UsagePricesResponse['long_context_defaults'];
  fast?: UsagePricesResponse['fast_defaults'];
  ultrafast?: UsagePricesResponse['ultrafast_defaults'];
  asOf?: string;
  overrides: UsageModelPrices;
  disabled: boolean;
  onSelect: (name: string, price: UsageModelPriceConfig) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [speed, setSpeed] = useState<'Standard' | 'Fast' | 'Ultrafast'>('Standard');
  const hasSpeeds = fast !== undefined || ultrafast !== undefined;
  const selected = hasSpeeds ? speed : 'Standard';
  const accelerated =
    selected === 'Standard' ? undefined : (selected === 'Fast' ? fast : ultrafast) ?? emptyRates;
  const title = t(hasSpeeds ? 'usage_stats.price_catalog' : 'usage_stats.price_official');
  const entries = useMemo<[string, UsageModelPriceConfig][]>(
    () => {
      const rows = Object.entries(defaults);
      if (accelerated) {
        for (const [name, price] of Object.entries(accelerated)) {
          if (!hasPrice(defaults, name)) rows.push([name, price]);
        }
      }
      return rows.sort(([a], [b]) => a.localeCompare(b));
    },
    [defaults, accelerated]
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
          {title} ({entries.length})
          <IconChevronDown size={14} />
        </button>
        {asOf && <time dateTime={asOf}>{t('usage_stats.price_updated', { date: asOf })}</time>}
        <span>{t('usage_stats.price_scope')}</span>
      </div>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <>
            <div className={styles.priceTools}>
              <Input
                type="search"
                aria-label={t('usage_stats.price_search')}
                placeholder={t('usage_stats.price_search')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {hasSpeeds && (
                <div className={styles.segment} role="group" aria-label={t('usage_stats.price_speed')}>
                  {(['Standard', 'Fast', 'Ultrafast'] as const).map((tier) => (
                    <button
                      type="button"
                      key={tier}
                      aria-pressed={selected === tier}
                      onClick={() => setSpeed(tier)}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {accelerated && <p className={styles.formHint}>{t('usage_workspace.estimated_hint')}</p>}
            {rows.length ? (
              <PriceTable
                key={selected + query}
                title={title}
                rows={rows}
                accelerated={accelerated}
                longContextDefaults={longContextDefaults}
                overrides={overrides}
                actions={(name, price, tiered) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onSelect(name, price)}
                  >
                    {t(tiered ? 'usage_stats.price_use_short' : 'usage_stats.price_use_official')}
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

export function PriceSettingsCard(props: PriceSettingsCardProps) {
  const connection = useUsageConnectionKey();
  return <PriceEditor key={connection} {...props} />;
}

function PriceEditor({
  active = true,
  modelNames,
  modelPrices,
  resource,
  legacyImportAvailable,
  onChanged,
}: PriceSettingsCardProps) {
  const { t, i18n } = useTranslation();
  const beginAction = useUsageAction();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const invalidateUsageAuths = useUsageStatsStore((state) => state.invalidateUsageAuths);
  const listId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [model, setModel] = useState('');
  const [draft, setDraft] = useState<Partial<Record<keyof UsageModelPriceConfig, string>>>({});
  const [saving, setSaving] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);
  const [deletingModel, setDeletingModel] = useState('');
  const [importingLegacy, setImportingLegacy] = useState(false);
  const latestResource = useRef(resource);
  useLayoutEffect(() => {
    latestResource.current = resource;
  }, [resource]);

  const media = resource.data?.media_defaults;
  const suggestions = useMemo(
    () =>
      active
        ? Array.from(
            new Set([
              ...modelNames.map(usagePriceKey),
              ...Object.keys(modelPrices),
              ...Object.keys(media ?? {}),
            ])
          )
            .filter(Boolean)
            .sort()
        : [],
    [active, modelNames, modelPrices, media]
  );
  if (!active) return null;
  const controlsDisabled =
    !['ready', 'empty'].includes(resource.status) ||
    saving ||
    savingBilling ||
    importingLegacy ||
    Boolean(deletingModel);
  const custom = resource.data?.models ?? {};
  const defaults = resource.data?.defaults ?? {};
  const hasDefaults =
    Object.keys(defaults).length > 0 ||
    Boolean(resource.data?.fast_defaults || resource.data?.ultrafast_defaults);
  const hasOfficialPrice = (name: string) =>
    hasPrice(defaults, name) ||
    hasPrice(resource.data?.fast_defaults ?? emptyRates, name) ||
    hasPrice(resource.data?.ultrafast_defaults ?? emptyRates, name);
  const billing = resource.data?.billing;
  const standardTiers =
    !billing ||
    (billing['long-context'] &&
      !billing.accelerated &&
      !billing.priorities &&
      !billing.credentials);
  const customRows = Object.entries(custom);
  const normalizedModel = usagePriceKey(model);
  const hasMediaPrice = (name: string) =>
    !hasOfficialPrice(name) && !!mediaPriceId(name, media, custom);
  const mediaModel = hasMediaPrice(normalizedModel);
  const customModel = hasPrice(custom, normalizedModel);
  const current =
    customModel || (!mediaModel && hasPrice(defaults, normalizedModel))
      ? modelPrices[normalizedModel]
      : undefined;
  const fieldValue = (key: keyof UsageModelPriceConfig) =>
    draft[key] ?? String(current?.[key] ?? '');
  // A lookup alone must never convert missing media rates to a zero-price override.
  const canSave =
    !controlsDisabled &&
    (!mediaModel || customModel || priceFields.some(([key]) => fieldValue(key).trim() !== ''));

  const resetForm = () => {
    setModel('');
    setDraft({});
  };

  const editPrice = (name: string, price: UsageModelPriceConfig) => {
    setModel(name);
    setDraft(Object.fromEntries(priceFields.map(([key]) => [key, String(price[key] ?? 0)])));
    formRef.current?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
  };

  const saveBilling = async (update: UsageBillingUpdate) => {
    const action = beginAction();
    if (!action || controlsDisabled) return;
    setSavingBilling(true);
    try {
      const result = await usageApi.putUsageBilling(update, action.request);
      if (!action.current()) return;
      invalidateUsageAuths();
      const verified = normalizeUsagePrices(result);
      if (!verified?.billing || !sameBilling(update.billing, verified.billing)) {
        showNotification(t('usage_stats.price_invalid_response'), 'error');
        await onChanged().catch(() => {});
        return 'failed' as const;
      }
      showNotification(t('usage_stats.billing_saved'), 'success');
      // A concurrent refresh can already have observed a later revision or price edit.
      await onChanged(latestResource.current === resource ? verified : undefined).catch(() => {});
      return 'saved' as const;
    } catch (error: unknown) {
      if (!action.current()) return;
      if ((error as { status?: number })?.status === 409) {
        invalidateUsageAuths();
        return 'conflict' as const;
      }
      showNotification(t('usage_stats.billing_failed'), 'error');
      return 'failed' as const;
    } finally {
      setSavingBilling(false);
    }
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
        t(
          hasMediaPrice(name)
            ? 'usage_stats.media_billing.restored'
            : hasOfficialPrice(name)
              ? 'usage_stats.price_restored'
              : 'usage_stats.price_deleted'
        ),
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
      let conditional = resource.data.defaults !== undefined || media !== undefined;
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
        conditional = before.defaults !== undefined || before.media_defaults !== undefined;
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
        sameModelPrices(models, after.models) &&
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
          {resource.data?.billing && resource.data.billing_revision !== undefined && (
            <BillingRules
              billing={resource.data.billing}
              billing_revision={resource.data.billing_revision}
              disabled={controlsDisabled}
              saving={savingBilling}
              onSave={saveBilling}
              onReload={onChanged}
            />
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
              if (canSave) void savePrice();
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
                  placeholder={mediaModel && !customModel ? '—' : '0'}
                  disabled={controlsDisabled}
                />
              ))}
              <Button type="submit" loading={saving} disabled={!canSave}>
                {t('common.save')}
              </Button>
            </div>
            <div className={styles.formHint}>
              {mediaModel ? (
                <strong>
                  {t(
                    customModel
                      ? 'usage_stats.media_billing.custom'
                      : 'usage_stats.media_billing.default'
                  )}
                </strong>
              ) : (
                current && (
                  <strong>
                    {current.longContext && standardTiers
                      ? t('usage_stats.price_active_tiered', {
                          min: current.longContext['min-input-tokens'].toLocaleString(
                            i18n.language
                          ),
                        })
                      : t(
                          customModel
                            ? 'usage_stats.price_active_custom'
                            : 'usage_stats.price_active_official'
                        )}
                  </strong>
                )
              )}
              {t('usage_stats.model_price_exact_hint')}
              {hasDefaults && !mediaModel && ' ' + t('usage_stats.price_override_hint')}
            </div>
          </form>

          {hasDefaults && (
            <OfficialPrices
              defaults={defaults}
              longContextDefaults={resource.data?.long_context_defaults}
              fast={resource.data?.fast_defaults}
              ultrafast={resource.data?.ultrafast_defaults}
              asOf={resource.data?.defaults_as_of}
              overrides={custom}
              disabled={controlsDisabled}
              onSelect={editPrice}
            />
          )}

          {media && Object.keys(media).length > 0 && (
            <MediaPrices
              prices={media}
              asOf={resource.data?.media_defaults_as_of}
              overrides={custom}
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
                  const restoreMedia = hasMediaPrice(name);
                  const restore = restoreMedia || hasOfficialPrice(name);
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
                        {t(
                          restoreMedia
                            ? 'usage_stats.media_billing.restore'
                            : restore
                              ? 'usage_stats.price_restore'
                              : 'common.delete'
                        )}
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
