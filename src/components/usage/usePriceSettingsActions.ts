import { useLayoutEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { usageApi } from '@/services/api/usage';
import { useNotificationStore, useUsageStatsStore } from '@/stores';
import type { UsageBillingUpdate, UsageModelPriceConfig, UsagePricesResponse } from '@/types';
import {
  buildSharedModelPricesFromLegacy,
  loadModelPrices,
  normalizeUsageModelPrices,
  normalizeUsagePrices,
  sameModelPrices,
} from '@/utils/usage';
import { sameBilling } from '@/utils/usage/billing';
import { useUsageAction } from './hooks/useUsageAction';
import type { UsageResource } from './hooks/useUsageData';
import type { PriceSource } from './useModelPriceEditor';

const LEGACY_MODEL_PRICES_KEY = 'cli-proxy-model-prices-v2';

type PriceChange = (verified?: UsagePricesResponse) => Promise<void>;

type LegacyImportEffects = {
  t: TFunction;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
  invalidateUsageAuths: () => void;
  resetForm: () => void;
  onChanged: PriceChange;
};

async function importLegacy(
  action: NonNullable<ReturnType<ReturnType<typeof useUsageAction>>>,
  data: UsagePricesResponse,
  { t, showNotification, invalidateUsageAuths, resetForm, onChanged }: LegacyImportEffects
) {
  let written = false;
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
    let conditional = data.defaults !== undefined || data.media_defaults !== undefined;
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
        t(written ? 'usage_stats.legacy_prices_unverified' : 'usage_stats.legacy_prices_conflict'),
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
  }
}

type ActionOptions = {
  resource: UsageResource<UsagePricesResponse>;
  onChanged: PriceChange;
  legacyImportAvailable: boolean;
  normalizedModel: string;
  resetForm: () => void;
};

export function usePriceSettingsActions({
  resource,
  onChanged,
  legacyImportAvailable,
  normalizedModel,
  resetForm,
}: ActionOptions) {
  const { t } = useTranslation();
  const beginAction = useUsageAction();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const invalidateUsageAuths = useUsageStatsStore((state) => state.invalidateUsageAuths);
  const [saving, setSaving] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);
  const [deletingModel, setDeletingModel] = useState('');
  const [importingLegacy, setImportingLegacy] = useState(false);
  const latestResource = useRef(resource);
  useLayoutEffect(() => {
    latestResource.current = resource;
  }, [resource]);
  const controlsDisabled =
    !['ready', 'empty'].includes(resource.status) ||
    saving ||
    savingBilling ||
    importingLegacy ||
    Boolean(deletingModel);

  const showFailure = (key: string, error: unknown) => {
    const message = error instanceof Error ? error.message : '';
    showNotification(`${t(key)}${message ? `: ${message}` : ''}`, 'error');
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

  const savePrice = async (price: UsageModelPriceConfig | null) => {
    if (!normalizedModel || !price) {
      showNotification(t('usage_stats.price_invalid'), 'error');
      return;
    }

    const action = beginAction();
    if (!action) return;
    setSaving(true);
    try {
      await usageApi.patchUsagePrices({ [normalizedModel]: price }, action.request);
      if (!action.current()) return;
      invalidateUsageAuths();
      showNotification(t('usage_stats.price_saved'), 'success');
      resetForm();
      await onChanged();
    } catch (error: unknown) {
      if (!action.current()) return;
      showFailure('usage_stats.price_save_failed', error);
    } finally {
      setSaving(false);
    }
  };

  const deletePrice = async (name: string, source: PriceSource) => {
    const action = beginAction();
    if (!action) return;
    setDeletingModel(name);
    try {
      await usageApi.deleteUsagePrice(name, action.request);
      if (!action.current()) return;
      invalidateUsageAuths();
      showNotification(
        t(
          source === 'media'
            ? 'usage_stats.media_billing.restored'
            : source === 'official'
              ? 'usage_stats.price_restored'
              : 'usage_stats.price_deleted'
        ),
        'success'
      );
      if (normalizedModel === name) resetForm();
      await onChanged();
    } catch (error: unknown) {
      if (!action.current()) return;
      showFailure('usage_stats.price_delete_failed', error);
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
          showFailure('usage_stats.price_delete_failed', error);
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const importLegacyPrices = async () => {
    const data = resource.data;
    if (
      controlsDisabled ||
      !legacyImportAvailable ||
      !data?.models ||
      Object.keys(data.models).length
    )
      return;
    const action = beginAction();
    if (!action) return;
    setImportingLegacy(true);
    try {
      await importLegacy(action, data, {
        t,
        showNotification,
        invalidateUsageAuths,
        resetForm,
        onChanged,
      });
    } finally {
      setImportingLegacy(false);
    }
  };

  return {
    controlsDisabled,
    saving,
    savingBilling,
    deletingModel,
    importingLegacy,
    saveBilling,
    savePrice,
    deletePrice,
    clearPrices,
    importLegacyPrices,
  };
}
