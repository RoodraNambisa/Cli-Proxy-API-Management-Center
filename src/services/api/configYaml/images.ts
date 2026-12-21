import {
  supportsImageRefill,
  supportsImageAggregation,
  supportsImageUsageProfiles,
  supportsGIFAspectRatio,
  fetchImageFormatsCapability,
  supportsTLSTrustAnchors,
} from '../chatgptWebCapabilities';
import {
  IMAGE_REFILL_KEYS,
  readImageRefillRetries,
  readImageReturnPartial,
} from '@/domain/chatgptWeb/imageRefill';
import {
  IMAGE_AGGREGATION_KEY,
  readImageAggregationConcurrency,
} from '@/domain/chatgptWeb/imageAggregation';
import {
  readImageUsageMode,
  readImageUsageModelProfiles,
} from '@/domain/chatgptWeb/imageUsageProfiles';
import {
  GIF_RATIO_EXCEPTION_KEY,
  GIF_RATIO_TOLERANCE_KEY,
  readGIFRatioException,
  readGIFRatioTolerance,
} from '@/domain/chatgptWeb/gifAspectRatio';
import {
  IMAGE_FORMATS_KEY,
  readModelOutputFormats,
  effectiveImageAliases,
} from '@/domain/chatgptWeb/imageOutputFormats';

import { readTLSTrustAnchors, TLS_TRUST_ANCHORS_KEY } from '@/domain/chatgptWeb/tlsTrustAnchors';

import i18n from '@/i18n';

import type { ApiClientConnectionSnapshot } from '../client';
import type { YamlComparison } from './document';
export async function checkWebImages(
  { current, previous, mappingChanged }: YamlComparison,
  snapshot: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  const { root, merged } = current;
  let connectionError: string | undefined;
  async function requireWebCapability<T>(
    probe: (connection: ApiClientConnectionSnapshot, signal?: AbortSignal) => Promise<T>,
    unsupported: string,
    changed = 'chatgpt_web.image_formats.connection_changed'
  ) {
    try {
      const result = await probe(snapshot, signal);
      if (result) {
        connectionError ??= changed;
        return result;
      }
    } catch (error) {
      if (![404, 405, 501].includes((error as { status?: number })?.status ?? 0)) throw error;
    }
    throw new Error(i18n.t(unsupported));
  }

  const imageUsage = merged?.['chatgpt-web']?.['image-usage'];
  const previousImageUsage = previous?.merged?.['chatgpt-web']?.['image-usage'];
  const imageSettings = merged?.images?.['chatgpt-web'];
  const previousSettings = previous?.merged?.images?.['chatgpt-web'];
  const models = imageSettings?.['image-models'] ?? [];
  const legacyModel = merged?.images?.['image-model'] ?? '';
  readImageUsageMode(imageUsage?.['estimation-profile']);
  readImageUsageModelProfiles(
    imageUsage?.['model-profiles'],
    effectiveImageAliases(models, legacyModel)
  );
  const needsUsageProfiles = ['estimation-profile', 'model-profiles'].some((key) =>
    mappingChanged(imageUsage?.[key], previousImageUsage?.[key])
  );
  if (needsUsageProfiles) {
    await requireWebCapability(
      supportsImageUsageProfiles,
      'chatgpt_web.usage_profiles.unsupported'
    );
  }

  const imageChanged = (key: string) => imageSettings?.[key] !== previousSettings?.[key];
  readImageRefillRetries(imageSettings?.['n-aggregation-max-retries']);
  readImageReturnPartial(imageSettings?.['n-aggregation-return-partial']);
  if (IMAGE_REFILL_KEYS.some(imageChanged)) {
    await requireWebCapability(supportsImageRefill, 'chatgpt_web.image_refill.unsupported');
  }
  readImageAggregationConcurrency(imageSettings?.[IMAGE_AGGREGATION_KEY]);
  if (imageChanged(IMAGE_AGGREGATION_KEY)) {
    await requireWebCapability(supportsImageAggregation, 'chatgpt_web.n_aggregation.unsupported');
  }
  readGIFRatioException(imageSettings?.[GIF_RATIO_EXCEPTION_KEY]);
  readGIFRatioTolerance(imageSettings?.[GIF_RATIO_TOLERANCE_KEY]);
  if ([GIF_RATIO_EXCEPTION_KEY, GIF_RATIO_TOLERANCE_KEY].some(imageChanged)) {
    await requireWebCapability(
      supportsGIFAspectRatio,
      'chatgpt_web.gif_aspect_ratio.unsupported',
      'chatgpt_web.gif_aspect_ratio.connection_changed'
    );
  }
  const formats = imageSettings?.[IMAGE_FORMATS_KEY];
  if (mappingChanged(formats, previousSettings?.[IMAGE_FORMATS_KEY])) {
    const capability = await requireWebCapability(
      fetchImageFormatsCapability,
      'chatgpt_web.image_formats.unsupported'
    );
    try {
      readModelOutputFormats(
        formats,
        effectiveImageAliases(models, legacyModel, capability.default_aliases)
      );
    } catch {
      throw new Error(i18n.t('config_management.visual.validation.image_output_formats'));
    }
  }
  const tlsValue = root?.['chatgpt-web']?.[TLS_TRUST_ANCHORS_KEY];
  readTLSTrustAnchors(tlsValue);
  if (tlsValue !== previous?.root?.['chatgpt-web']?.[TLS_TRUST_ANCHORS_KEY]) {
    await requireWebCapability(
      supportsTLSTrustAnchors,
      'chatgpt_web.tls_trust_anchors.unsupported',
      'chatgpt_web.tls_trust_anchors.connection_changed'
    );
  }

  return connectionError;
}
