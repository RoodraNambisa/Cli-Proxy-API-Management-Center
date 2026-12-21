import { apiClient, type ApiClientConnectionSnapshot } from './client';
import {
  IMAGE_FORMATS_FEATURE,
  readModelOutputFormats,
  type ImageFormatsCapability,
} from '@/domain/chatgptWeb/imageOutputFormats';
import { IMAGE_USAGE_PROFILES_FEATURE } from '@/domain/chatgptWeb/imageUsageProfiles';

type Capabilities = {
  features?: unknown;
  image_model_output_formats?: ImageFormatsCapability;
};

function capabilities(connection: ApiClientConnectionSnapshot, signal?: AbortSignal) {
  return apiClient.getAtConnection<Capabilities>(connection, '/chatgpt-web/capabilities', {
    signal,
  });
}

// Always resolve against the captured connection. Callers choose when to
// refetch so capabilities cannot carry over between management sessions.
function supports(feature: string) {
  return async (
    connection: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<boolean> => {
    const data = await capabilities(connection, signal);
    return Array.isArray(data?.features) && data.features.includes(feature);
  };
}

export const supportsGIFAspectRatio = supports('gif_aspect_ratio_exception_v1');
export const supportsImageAggregation = supports('image_n_parallel_v2');
export const supportsImageRefill = supports('image_n_refill_delivery_v1');
export const supportsTLSTrustAnchors = supports('tls_trust_anchors_v1');
export const supportsImageUsageProfiles = supports(IMAGE_USAGE_PROFILES_FEATURE);

export async function fetchImageFormatsCapability(
  connection: ApiClientConnectionSnapshot,
  signal?: AbortSignal
): Promise<ImageFormatsCapability | null> {
  const response = await capabilities(connection, signal);
  if (!Array.isArray(response?.features) || !response.features.includes(IMAGE_FORMATS_FEATURE))
    return null;
  const data = response.image_model_output_formats;
  if (
    !data ||
    !Array.isArray(data.default_aliases) ||
    !data.default_aliases.length ||
    data.default_aliases.some((alias) => typeof alias !== 'string' || !alias.trim()) ||
    !Array.isArray(data.default_formats) ||
    !data.default_formats.length ||
    !Array.isArray(data.supported_formats) ||
    !Array.isArray(data.aliases)
  )
    throw new Error('Invalid image formats capability');
  const defaults = readModelOutputFormats({
    defaults: data.default_formats,
    supported: data.supported_formats,
  });
  return {
    ...data,
    default_formats: defaults.defaults,
    supported_formats: defaults.supported,
    default_overrides: readModelOutputFormats(data.default_overrides),
  };
}
