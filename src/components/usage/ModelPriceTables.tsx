import { memo, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import { Input } from '@/components/ui/Input';
import type { UsageModelPriceConfig, UsageModelPrices, UsagePricesResponse } from '@/types';
import { usagePriceKey } from '@/utils/usage';
import type { UsageResourceStatus } from './hooks/useUsageData';
import {
  emptyRates,
  hasPrice,
  priceFields,
  type PriceCatalog,
  type PriceSource,
} from './useModelPriceEditor';
import styles from '@/styles/views/UsagePage.module.scss';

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
    ([name]) =>
      (longContextDefaults && hasPrice(longContextDefaults, name)) ||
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
          const speedPrice =
            accelerated && hasPrice(accelerated, name) ? accelerated[name] : undefined;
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
                    <span className={styles.priceOverride}>
                      {t('usage_stats.price_overridden')}
                    </span>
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
                      <span className={styles.priceFallback}>
                        {t('usage_stats.price_fallback')}
                      </span>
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

type TableProps = {
  catalog: PriceCatalog;
  disabled: boolean;
  onSelect: (name: string, price: UsageModelPriceConfig) => void;
};

export const OfficialPrices = memo(function OfficialPrices({
  catalog,
  disabled,
  onSelect,
}: TableProps) {
  const { defaults, longContextDefaults, fast, ultrafast, asOf, custom: overrides } = catalog;
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [speed, setSpeed] = useState<'Standard' | 'Fast' | 'Ultrafast'>('Standard');
  const hasSpeeds = fast !== undefined || ultrafast !== undefined;
  const selected = hasSpeeds ? speed : 'Standard';
  const accelerated =
    selected === 'Standard' ? undefined : ((selected === 'Fast' ? fast : ultrafast) ?? emptyRates);
  const title = t(hasSpeeds ? 'usage_stats.price_catalog' : 'usage_stats.price_official');
  const entries = useMemo<[string, UsageModelPriceConfig][]>(() => {
    const rows = Object.entries(defaults);
    if (accelerated) {
      for (const [name, price] of Object.entries(accelerated)) {
        if (!hasPrice(defaults, name)) rows.push([name, price]);
      }
    }
    return rows.sort(([a], [b]) => a.localeCompare(b));
  }, [defaults, accelerated]);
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
                <div
                  className={styles.segment}
                  role="group"
                  aria-label={t('usage_stats.price_speed')}
                >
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
            {accelerated && (
              <p className={styles.formHint}>{t('usage_workspace.estimated_hint')}</p>
            )}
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
});

type SavedPricesProps = TableProps & {
  status: UsageResourceStatus;
  deletingModel: string;
  onDelete: (name: string, source: PriceSource) => void;
  onClear: () => void;
};

export function SavedPrices({
  catalog,
  status,
  disabled: controlsDisabled,
  deletingModel,
  onSelect: editPrice,
  onDelete,
  onClear,
}: SavedPricesProps) {
  const { t } = useTranslation();
  const { customRows, sourceFor } = catalog;
  return (
    <div className={styles.pricesList}>
      <div className={styles.priceHeader}>
        <h4>{t('usage_stats.saved_prices')}</h4>
        {customRows.length > 0 && (
          <Button
            variant="ghost"
            className={styles.destructive}
            size="sm"
            onClick={onClear}
            disabled={controlsDisabled}
          >
            {t('usage_stats.price_clear_all')}
          </Button>
        )}
      </div>
      {status === 'error' ? null : status === 'loading' ? (
        <div className={styles.hint}>{t('common.loading')}</div>
      ) : customRows.length > 0 ? (
        <PriceTable
          title={t('usage_stats.saved_prices')}
          rows={customRows}
          actions={(name, price) => {
            const source = sourceFor(name);
            const restore = source !== 'custom';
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
                  onClick={() => onDelete(name, source)}
                  loading={deletingModel === name}
                  disabled={controlsDisabled}
                >
                  {t(
                    source === 'media'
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
  );
}
