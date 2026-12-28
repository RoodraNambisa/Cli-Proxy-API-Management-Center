import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconChevronDown } from '@/components/ui/icons';
import type { UsageMediaPrice, UsageModelPrices } from '@/types';
import { usagePriceKey } from '@/utils/usage';
import {
  mediaKindLabel,
  mediaMinuteRates,
  mediaPriceId,
  mediaTokenRates,
} from '@/utils/usage/media';
import styles from '@/styles/views/UsagePage.module.scss';

interface Props {
  prices: Record<string, UsageMediaPrice>;
  asOf?: string;
  overrides: UsageModelPrices;
}

const tokenLabels = ['model_price_input', 'model_price_cached_input', 'model_price_output'];
const minuteLabels = mediaMinuteRates.map((field) => 'media_billing.' + field);

function RateTables({ prices, overrides, query }: Props & { query: string }) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 17 });
  const id = mediaPriceId(query, prices, overrides);
  const matches = Object.entries(prices)
    .filter(([name]) => name.includes(query) || name === id)
    .sort(([a], [b]) => a.localeCompare(b));
  if (!matches.length) {
    return (
      <div className={styles.hint} role="status">
        {t('usage_stats.price_no_match')}
      </div>
    );
  }
  // In the read-only catalog a zero means there is no applicable rate.
  // This convention does not apply to custom prices or calculated amounts.
  const minutes = matches.filter(([, price]) => price.kind === 'live' || price.kind === 'speech');
  const characters = matches.filter(([, price]) => !!price.character_input);
  const tokens = matches
    .filter(
      ([, price]) => price.kind !== 'live' && price.kind !== 'speech' && !price.character_input
    )
    .map(([name, price]) => ({
      name,
      price,
      rows: mediaTokenRates.filter(([, ...fields]) => fields.some((key) => (price[key] ?? 0) > 0)),
    }));
  const model = (name: string, price: UsageMediaPrice, span = 1) => (
    <th scope={span > 1 ? 'rowgroup' : 'row'} rowSpan={span}>
      {name}
      {Object.prototype.hasOwnProperty.call(overrides, name) && (
        <span className={styles.priceOverride}>{t('usage_stats.price_overridden')}</span>
      )}
      <span className={styles.priceFallback}>
        {mediaKindLabel(price.kind, t)}
        {price.reference && ' · ' + t('usage_stats.media_billing.reference')}
      </span>
      {price.kind === 'live' && !!price.minimum_seconds && (
        <span className={styles.priceFallback}>
          {t('usage_stats.media_billing.minimum_seconds', {
            seconds: format.format(price.minimum_seconds),
          })}
        </span>
      )}
    </th>
  );
  const headers = (labels: string[]) =>
    labels.map((label) => (
      <th key={label} scope="col">
        {t('usage_stats.' + label)}
      </th>
    ));
  const cells = (labels: string[], values: (number | undefined)[]) =>
    labels.map((label, i) => (
      <td key={label} data-label={t('usage_stats.' + label)}>
        {values[i] ? format.format(values[i]) : '—'}
      </td>
    ));
  return (
    <div className={styles.priceScroll}>
      {tokens.length > 0 && (
        <table className={styles.priceTable} data-tiered="true">
          <caption>{t('usage_stats.price_unit')}</caption>
          <thead>
            <tr>{headers(['model_name', 'media_type', ...tokenLabels])}</tr>
          </thead>
          {tokens.map(({ name, price, rows }) => (
            <tbody key={name}>
              {rows.length ? (
                rows.map(([type, ...keys], index) => (
                  <tr key={type}>
                    {index === 0 && model(name, price, rows.length)}
                    <th scope="row">{t('usage_stats.media_' + type)}</th>
                    {cells(
                      tokenLabels,
                      keys.map((key) => price[key])
                    )}
                  </tr>
                ))
              ) : (
                <tr>
                  {model(name, price)}
                  <td colSpan={4}>—</td>
                </tr>
              )}
            </tbody>
          ))}
        </table>
      )}
      {characters.length > 0 && (
        <table className={styles.priceTable}>
          <caption>{t('usage_stats.media_billing.character_unit')}</caption>
          <thead>
            <tr>{headers(['model_name', 'media_billing.input_characters'])}</tr>
          </thead>
          <tbody>
            {characters.map(([name, price]) => (
              <tr key={name}>
                {model(name, price)}
                {cells(['media_billing.input_characters'], [price.character_input])}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {minutes.length > 0 && (
        <table className={styles.priceTable}>
          <caption>{t('usage_stats.media_billing.minute_unit')}</caption>
          <thead>
            <tr>{headers(['model_name', ...minuteLabels])}</tr>
          </thead>
          {minutes.map(([name, price]) => (
            <tbody key={name}>
              <tr>
                {model(name, price)}
                {cells(
                  minuteLabels,
                  mediaMinuteRates.map((key) => price[key])
                )}
              </tr>
            </tbody>
          ))}
        </table>
      )}
    </div>
  );
}

export function MediaPrices({ prices, asOf, overrides }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const query = usagePriceKey(search);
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
          {t('usage_stats.media_billing.catalog')} ({Object.keys(prices).length})
          <IconChevronDown size={14} />
        </button>
        {asOf && <time dateTime={asOf}>{t('usage_stats.price_updated', { date: asOf })}</time>}
        <span>{t('usage_stats.media_billing.scope')}</span>
      </div>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <>
            <p className={styles.formHint}>{t('usage_stats.media_billing.estimate_hint')}</p>
            <Input
              type="search"
              aria-label={t('usage_stats.media_billing.search')}
              placeholder={t('usage_stats.media_billing.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <RateTables key={query} prices={prices} overrides={overrides} query={query} />
          </>
        )}
      </div>
    </div>
  );
}
