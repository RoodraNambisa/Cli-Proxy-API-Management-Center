import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import type {
  EffectiveUsageModelPrices,
  UsageModelPriceConfig,
  UsagePricesResponse,
} from '@/types';
import { usagePriceKey } from '@/utils/usage';
import { BillingRules } from './BillingRules';
import { MediaPrices } from './MediaPrices';
import { useUsageConnectionKey, type UsageResource } from './hooks/useUsageData';
import { OfficialPrices, SavedPrices } from './ModelPriceTables';
import {
  hasPrice,
  priceCatalog,
  priceFields,
  readFixedPrice,
  useModelPriceEditor,
  type PriceCatalog,
} from './useModelPriceEditor';
import { usePriceSettingsActions } from './usePriceSettingsActions';
import styles from '@/styles/views/UsagePage.module.scss';

export interface PriceSettingsCardProps {
  active?: boolean;
  modelNames: string[];
  /** Effective prices. The resource keeps the custom and official maps separate. */
  modelPrices: EffectiveUsageModelPrices;
  resource: UsageResource<UsagePricesResponse>;
  legacyImportAvailable: boolean;
  onChanged: (verifiedPrices?: UsagePricesResponse) => Promise<void>;
}

type PriceFormProps = Pick<PriceSettingsCardProps, 'modelNames' | 'modelPrices'> & {
  editor: ReturnType<typeof useModelPriceEditor>;
  catalog: PriceCatalog;
  controlsDisabled: boolean;
  saving: boolean;
  savePrice: (value: UsageModelPriceConfig | null) => Promise<void>;
};

function PriceForm({
  modelNames,
  modelPrices,
  editor,
  catalog,
  controlsDisabled,
  saving,
  savePrice,
}: PriceFormProps) {
  const { t, i18n } = useTranslation();
  const { listId, formRef, model, normalizedModel, draft, changeModel, changeField } = editor;
  const { custom, defaults, media, hasDefaults, standardTiers, sourceFor } = catalog;
  const suggestions = useMemo(
    () =>
      Array.from(
        new Set([
          ...modelNames.map(usagePriceKey),
          ...Object.keys(modelPrices),
          ...Object.keys(media ?? {}),
        ])
      )
        .filter(Boolean)
        .sort(),
    [modelNames, modelPrices, media]
  );
  const mediaModel = sourceFor(normalizedModel) === 'media';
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

  return (
    <form
      className={styles.priceForm}
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) void savePrice(readFixedPrice(fieldValue));
      }}
    >
      <div className={styles.formRow}>
        <Input
          label={t('usage_stats.model_name')}
          list={listId}
          value={model}
          autoComplete="off"
          onChange={(event) => changeModel(event.target.value)}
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
            onChange={(event) => changeField(key, event.target.value)}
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
              customModel ? 'usage_stats.media_billing.custom' : 'usage_stats.media_billing.default'
            )}
          </strong>
        ) : (
          current && (
            <strong>
              {current.longContext && standardTiers
                ? t('usage_stats.price_active_tiered', {
                    min: current.longContext['min-input-tokens'].toLocaleString(i18n.language),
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
  const { t } = useTranslation();
  const editor = useModelPriceEditor();
  const actions = usePriceSettingsActions({
    resource,
    onChanged,
    legacyImportAvailable,
    normalizedModel: editor.normalizedModel,
    resetForm: editor.resetForm,
  });
  const catalog = useMemo(
    () => (active ? priceCatalog(resource.data) : null),
    [active, resource.data]
  );
  if (!catalog) return null;
  const { custom, customRows, media, hasDefaults } = catalog;
  const { controlsDisabled, savingBilling, saveBilling, importingLegacy, importLegacyPrices } =
    actions;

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
          <PriceForm
            editor={editor}
            catalog={catalog}
            modelNames={modelNames}
            modelPrices={modelPrices}
            controlsDisabled={controlsDisabled}
            saving={actions.saving}
            savePrice={actions.savePrice}
          />

          {hasDefaults && (
            <OfficialPrices
              catalog={catalog}
              disabled={controlsDisabled}
              onSelect={editor.editPrice}
            />
          )}
          {media && Object.keys(media).length > 0 && (
            <MediaPrices
              prices={media}
              asOf={resource.data?.media_defaults_as_of}
              overrides={custom}
            />
          )}
          <SavedPrices
            catalog={catalog}
            status={resource.status}
            disabled={controlsDisabled}
            deletingModel={actions.deletingModel}
            onSelect={editor.editPrice}
            onDelete={actions.deletePrice}
            onClear={actions.clearPrices}
          />
        </div>
      )}
    </Card>
  );
}
