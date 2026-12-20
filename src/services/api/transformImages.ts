import { readModelOutputFormats } from '@/features/chatgptWeb/imageOutputFormats';
import type { ImagesConfig, NativeImageEndpointConfig } from '@/types/config';
import * as scalars from './transformScalars';

const { isRecord, normalizeNumber, normalizeBoolean, normalizeString, normalizeStringArray } =
  scalars;

const normalizeNativeImageEndpoint = (value: unknown): NativeImageEndpointConfig | undefined => {
  if (!isRecord(value)) return undefined;

  return {
    enabled: normalizeBoolean(value.enabled),
    models: normalizeStringArray(value.models),
    paramRules: normalizeStringArray(value['param-rules'] ?? value.paramRules),
    unsupportedModelStatusCode: normalizeNumber(
      value['unsupported-model-status-code'] ?? value.unsupportedModelStatusCode
    ),
    unsupportedModelMessage: normalizeString(
      value['unsupported-model-message'] ?? value.unsupportedModelMessage
    ),
  };
};

function normalizeWebImages(web: Record<string, unknown>): ImagesConfig['chatgptWeb'] {
  const formats = web['model-output-formats'] ?? web.modelOutputFormats;
  const upstream = web['upstream-model'] ?? web.upstreamModel;
  const mode = web['reasoning-mode'] ?? web.reasoningMode;
  return {
    imageModels: normalizeStringArray(web['image-models'] ?? web.imageModels),
    modelOutputFormats: formats === undefined ? undefined : readModelOutputFormats(formats),
    upstreamModel: typeof upstream === 'string' ? upstream : undefined,
    reasoningMode: typeof mode === 'string' ? mode : undefined,
    sanitizeErrorResponses: normalizeBoolean(
      web['sanitize-error-responses'] ?? web.sanitizeErrorResponses
    ),
    autoCleanupLibraryOnFull: normalizeBoolean(
      web['auto-cleanup-library-on-full'] ?? web.autoCleanupLibraryOnFull
    ),
    normalizeMismatchedImageMime: normalizeBoolean(
      web['normalize-mismatched-image-mime'] ?? web.normalizeMismatchedImageMime
    ),
    gifAllowAspectRatioMismatch: normalizeBoolean(
      web['gif-allow-aspect-ratio-mismatch'] ?? web.gifAllowAspectRatioMismatch
    ),
    gifAspectRatioMaxErrorPercent: normalizeNumber(
      web['gif-aspect-ratio-max-error-percent'] ?? web.gifAspectRatioMaxErrorPercent
    ),
    normalizeRemoteImageMime: normalizeBoolean(
      web['normalize-remote-image-mime'] ?? web.normalizeRemoteImageMime
    ),
    pollStallBreakerEnabled: normalizeBoolean(
      web['poll-stall-breaker-enabled'] ?? web.pollStallBreakerEnabled
    ),
    pollStallSeconds: normalizeNumber(web['poll-stall-seconds'] ?? web.pollStallSeconds),
    requestTimeoutSeconds: normalizeNumber(
      web['request-timeout-seconds'] ?? web.requestTimeoutSeconds
    ),
    bootstrapTimeoutSeconds: normalizeNumber(
      web['bootstrap-timeout-seconds'] ?? web.bootstrapTimeoutSeconds
    ),
    bootstrapRetries: normalizeNumber(web['bootstrap-retries'] ?? web.bootstrapRetries),
  };
}

export function normalizeImages(images: Record<string, unknown>): ImagesConfig {
  const native = isRecord(images.native) ? images.native : undefined;
  const nativeGenerations = normalizeNativeImageEndpoint(native?.generations);
  const nativeEdits = normalizeNativeImageEndpoint(native?.edits);
  const chatgptWeb = isRecord(images['chatgpt-web'])
    ? images['chatgpt-web']
    : isRecord(images.chatgptWeb)
      ? images.chatgptWeb
      : undefined;
  return {
    imageModels: normalizeStringArray(images['image-models'] ?? images.imageModels),
    codexModel: normalizeString(images['codex-model'] ?? images.codexModel),
    imageModel: normalizeString(images['image-model'] ?? images.imageModel),
    enableFreePlanImageModel: normalizeBoolean(
      images['enable-free-plan-image-model'] ?? images.enableFreePlanImageModel
    ),
    codexRequestTimeoutSeconds: normalizeNumber(
      images['codex-request-timeout-seconds'] ?? images.codexRequestTimeoutSeconds
    ),
    enableNAggregation: normalizeBoolean(
      images['enable-n-aggregation'] ?? images.enableNAggregation
    ),
    enableStreamFlush: normalizeBoolean(images['enable-stream-flush'] ?? images.enableStreamFlush),
    unsupportedStatusCode: normalizeNumber(
      images['unsupported-status-code'] ?? images.unsupportedStatusCode
    ),
    overrideUnsupportedParams: normalizeBoolean(
      images['override-unsupported-params'] ?? images.overrideUnsupportedParams
    ),
    overrideResponseFormatUrl: normalizeBoolean(
      images['override-response-format-url'] ??
        images.overrideResponseFormatUrl ??
        images.overrideResponseFormatURL
    ),
    responseFormatUrlDataUrl: normalizeBoolean(
      images['response-format-url-data-url'] ??
        images.responseFormatUrlDataUrl ??
        images.responseFormatURLDataURL
    ),
    overrideTransparentBackground: normalizeBoolean(
      images['override-transparent-background'] ?? images.overrideTransparentBackground
    ),
    overrideInputFidelity: normalizeBoolean(
      images['override-input-fidelity'] ?? images.overrideInputFidelity
    ),
    streamFlushIntervalMs: normalizeNumber(
      images['stream-flush-interval-ms'] ??
        images.streamFlushIntervalMs ??
        images.streamFlushIntervalMS
    ),
    streamFlushMinBytes: normalizeNumber(
      images['stream-flush-min-bytes'] ?? images.streamFlushMinBytes
    ),
    chatgptWeb: chatgptWeb ? normalizeWebImages(chatgptWeb) : undefined,
    native:
      nativeGenerations || nativeEdits
        ? {
            generations: nativeGenerations,
            edits: nativeEdits,
          }
        : undefined,
  };
}
