import { UnconfirmedProviderWrite } from './submission';
import type { TFunction } from 'i18next';
import { validPool } from '@/domain/network/settings';
import type { ApiError } from '@/types';
import { CODEX_IMAGE_FIELD } from '@/utils/codexImageGeneration';
import { isValidModelThinking, serializeModelThinking } from '@/utils/modelThinking';
import type { CredentialValues } from '@/types/providerCredential';

export type ChannelCapabilities = {
  tiers: boolean;
  network: boolean;
  vertexArguments: boolean;
  image: boolean;
  workModes: boolean;
};

const writable = new Set([
  'channel-name',
  'api-key',
  'base-url',
  'proxy-url',
  'proxy-region',
  'priority',
  'weight',
  'disabled',
  'prefix',
  'headers',
  'models',
  'models-mode',
  'models-endpoint',
  'excluded-models',
  'websockets',
  'alpha-search',
  'request-retry',
  'request-scoped-errors',
  'time-context',
  'cloak',
]);

function canSubmit(field: string, capabilities: ChannelCapabilities) {
  switch (field) {
    case 'service-tier-policy':
    case 'service-tier-models':
      return capabilities.tiers;
    case 'connection-pool':
      return capabilities.network;
    case 'stream-function-call-arguments':
      return capabilities.vertexArguments;
    case CODEX_IMAGE_FIELD:
      return capabilities.image;
    default:
      return writable.has(field);
  }
}

export function channelPatch(
  values: CredentialValues,
  capabilities: ChannelCapabilities,
  missingName: boolean,
  t: TFunction
): CredentialValues {
  if (missingName) throw new Error(t('notification.openai_model_name_required'));
  if (
    values['models-mode'] === 'selected' &&
    !values.models?.some((m) => String(m.name ?? '').trim())
  ) {
    throw new Error(t('api_credentials.models_required'));
  }
  if (capabilities.network && !validPool(values['connection-pool'])) {
    throw new Error(t('network_settings.pool_invalid'));
  }

  // Preserve explicit nulls (inheritance) and the original raw rows when unsupported.
  const patch: CredentialValues = Object.fromEntries(
    Object.entries(values).filter(([key]) => canSubmit(key, capabilities))
  );
  if (Array.isArray(patch.models)) {
    patch.models = patch.models.filter((model) => String(model.name ?? '').trim());
    if (capabilities.workModes) {
      if (patch.models.some((model) => !isValidModelThinking(model.thinking))) {
        throw new Error(t('model_thinking.invalid'));
      }
      patch.models = patch.models.map((model) =>
        model.thinking ? { ...model, thinking: serializeModelThinking(model.thinking) } : model
      );
    }
  }
  return patch;
}

export function channelError(err: unknown, t: TFunction) {
  const { status, data, message } = (err ?? {}) as ApiError;
  const details = data as { error?: string; proxy_pool?: string } | undefined;
  const code = details?.error ?? message;
  if (err instanceof UnconfirmedProviderWrite) return t('provider_draft.uncertain');
  if (status === 409 || status === 412) return t('api_credentials.conflict');
  if (status === 503 && code === 'proxy_unavailable') {
    return details?.proxy_pool
      ? t('api_credentials.proxy_pool_unavailable', { pool: details.proxy_pool })
      : t('api_credentials.proxy_unavailable');
  }
  if (status === 400 && code === 'invalid_proxy_url') return t('api_credentials.proxy_invalid');
  return message || String(err);
}
