import { readImageRefillRetries, readImageReturnPartial } from '@/domain/chatgptWeb/imageRefill';
import { readImageAggregationConcurrency } from '@/domain/chatgptWeb/imageAggregation';
import { readGIFRatioException, readGIFRatioTolerance } from '@/domain/chatgptWeb/gifAspectRatio';
import { readModelOutputFormats } from '@/domain/chatgptWeb/imageOutputFormats';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import type { ImagesVisualConfig } from '@/types/visualConfig';
import { parseNativeImagesConfig, parseChatGPTWebRemoteImageDownloadMode } from './images';
import { readFlushInterval, readFlushMinBytes } from './readStreaming';
import { parseBooleanValue, parseStringList } from './yaml';

type ImageSection = Record<string, unknown> | null;

export function readImageReasoningMode(web: ImageSection) {
  const imageReasoningMode =
    web && Object.prototype.hasOwnProperty.call(web, 'reasoning-mode')
      ? web['reasoning-mode']
      : web?.reasoningMode;
  if (imageReasoningMode !== undefined && typeof imageReasoningMode !== 'string') {
    throw new Error('images.chatgpt-web.reasoning-mode must be a string');
  }
  return (imageReasoningMode ?? 'auto').trim().toLowerCase() || 'auto';
}

export function readImageModelOptions(web: ImageSection, reasoningMode: string) {
  return {
    chatgptWebImageUpstreamModel:
      typeof web?.['upstream-model'] === 'string'
        ? web['upstream-model']
        : typeof web?.upstreamModel === 'string'
          ? web.upstreamModel
          : DEFAULT_VISUAL_VALUES.chatgptWebImageUpstreamModel,
    chatgptWebImageReasoningMode: reasoningMode,
    chatgptWebModelOutputFormats: readModelOutputFormats(web?.['model-output-formats']),
  };
}

export function readImageProcessing(web: ImageSection) {
  return {
    chatgptWebImageModels: parseStringList(web?.['image-models'] ?? web?.imageModels),
    chatgptWebIgnoreUnsupportedImageParams: Boolean(
      web?.['ignore-unsupported-params'] ?? web?.ignoreUnsupportedParams
    ),
    chatgptWebSanitizeErrorResponses: parseBooleanValue(
      web?.['sanitize-error-responses'] ?? web?.sanitizeErrorResponses
    ),
    chatgptWebAutoCleanupLibraryOnFull: parseBooleanValue(
      web?.['auto-cleanup-library-on-full'] ?? web?.autoCleanupLibraryOnFull
    ),
    chatgptWebNormalizeMismatchedImageMime: parseBooleanValue(
      web?.['normalize-mismatched-image-mime'] ?? web?.normalizeMismatchedImageMime
    ),
    chatgptWebRemoteImageUrlEnabled: parseBooleanValue(
      web?.['remote-image-url-enabled'] ?? web?.remoteImageUrlEnabled
    ),
    chatgptWebRemoteImageUrlDownloadMode: parseChatGPTWebRemoteImageDownloadMode(
      web?.['remote-image-url-download-mode'] ?? web?.remoteImageUrlDownloadMode
    ),
    chatgptWebNormalizeRemoteImageMime: parseBooleanValue(
      web?.['normalize-remote-image-mime'] ??
        web?.normalizeRemoteImageMime ??
        DEFAULT_VISUAL_VALUES.chatgptWebNormalizeRemoteImageMime
    ),
    chatgptWebAdaptSizeToAspectRatio: parseBooleanValue(
      web?.['adapt-size-to-aspect-ratio'] ?? web?.adaptSizeToAspectRatio
    ),
    chatgptWebGIFAllowAspectRatioMismatch: readGIFRatioException(
      web?.['gif-allow-aspect-ratio-mismatch'] ?? web?.gifAllowAspectRatioMismatch
    ),
    chatgptWebGIFAspectRatioMaxErrorPercent: String(
      readGIFRatioTolerance(
        web?.['gif-aspect-ratio-max-error-percent'] ?? web?.gifAspectRatioMaxErrorPercent
      ) ?? ''
    ),
    chatgptWebStrictSize: parseBooleanValue(web?.['strict-size'] ?? web?.strictSize),
    chatgptWebAspectRatioMaxErrorPercent: String(
      web?.['aspect-ratio-max-error-percent'] ??
        web?.aspectRatioMaxErrorPercent ??
        DEFAULT_VISUAL_VALUES.chatgptWebAspectRatioMaxErrorPercent
    ),
    chatgptWebResizeToRequestedSize: parseBooleanValue(
      web?.['resize-to-requested-size'] ?? web?.resizeToRequestedSize
    ),
    chatgptWebResizeFilter: String(
      web?.['resize-filter'] ?? web?.resizeFilter ?? DEFAULT_VISUAL_VALUES.chatgptWebResizeFilter
    ),
    chatgptWebMaxResizeEdgePixels: String(
      web?.['max-resize-edge-pixels'] ??
        web?.maxResizeEdgePixels ??
        DEFAULT_VISUAL_VALUES.chatgptWebMaxResizeEdgePixels
    ),
    chatgptWebMaxImageResponseMegabytes: String(
      web?.['max-image-response-megabytes'] ??
        web?.maxImageResponseMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebMaxImageResponseMegabytes
    ),
  };
}

export function readImageCapacity(web: ImageSection) {
  return {
    chatgptWebNAggregationMaxRetries: String(
      readImageRefillRetries(web?.['n-aggregation-max-retries'])
    ),
    chatgptWebNAggregationReturnPartial: readImageReturnPartial(
      web?.['n-aggregation-return-partial']
    ),
    chatgptWebNAggregationConcurrency: String(
      readImageAggregationConcurrency(web?.['n-aggregation-concurrency'])
    ),
    chatgptWebMaxN: String(web?.['max-n'] ?? web?.maxN ?? DEFAULT_VISUAL_VALUES.chatgptWebMaxN),
    chatgptWebImageMaxInFlight: String(
      web?.['max-in-flight'] ?? web?.maxInFlight ?? DEFAULT_VISUAL_VALUES.chatgptWebImageMaxInFlight
    ),
    chatgptWebImageAdmissionQueueSize: String(
      web?.['admission-queue-size'] ??
        web?.admissionQueueSize ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionQueueSize
    ),
    chatgptWebImageAdmissionWaitMilliseconds: String(
      web?.['admission-wait-milliseconds'] ??
        web?.admissionWaitMilliseconds ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionWaitMilliseconds
    ),
    chatgptWebImageMaxFinalizers: String(
      web?.['max-finalizers'] ??
        web?.maxFinalizers ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMaxFinalizers
    ),
    chatgptWebImageCompletionReserveMegabytes: String(
      web?.['completion-reserve-megabytes'] ??
        web?.completionReserveMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageCompletionReserveMegabytes
    ),
    chatgptWebImageMemoryCapacityMegabytes: String(
      web?.['memory-capacity-megabytes'] ??
        web?.memoryCapacityMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryCapacityMegabytes
    ),
    chatgptWebImagePollConcurrency: String(
      web?.['poll-concurrency'] ??
        web?.pollConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollConcurrency
    ),
    chatgptWebImagePollStallBreakerEnabled: parseBooleanValue(
      web?.['poll-stall-breaker-enabled'] ??
        web?.pollStallBreakerEnabled ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallBreakerEnabled
    ),
    chatgptWebImagePollStallSeconds: String(
      web?.['poll-stall-seconds'] ??
        web?.pollStallSeconds ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallSeconds
    ),
    chatgptWebImageRequestTimeoutSeconds: String(
      web?.['request-timeout-seconds'] ?? web?.requestTimeoutSeconds ?? '0'
    ),
    chatgptWebImageBootstrapTimeoutSeconds: String(
      web?.['bootstrap-timeout-seconds'] ?? web?.bootstrapTimeoutSeconds ?? '0'
    ),
    chatgptWebImageBootstrapRetries: String(
      web?.['bootstrap-retries'] ?? web?.bootstrapRetries ?? '0'
    ),
    chatgptWebImageMemoryFinalizerConcurrency: String(
      web?.['memory-finalizer-concurrency'] ??
        web?.memoryFinalizerConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryFinalizerConcurrency
    ),
  };
}

// Older documents used one switch for all three parameter overrides.
// Explicit null still suppresses that fallback, as does an explicit false.
function imageFlag(canonical: unknown, alias: unknown, fallback: boolean, legacy?: unknown) {
  if (canonical === undefined && alias === undefined && legacy === undefined) return fallback;
  return Boolean(canonical ?? alias ?? legacy);
}

export function readImages(images: ImageSection): ImagesVisualConfig {
  const defaults = DEFAULT_VISUAL_VALUES.images;
  const override = Boolean(
    images?.['override-unsupported-params'] ?? images?.overrideUnsupportedParams
  );
  return {
    codexModel:
      typeof images?.['codex-model'] === 'string'
        ? images['codex-model']
        : typeof images?.codexModel === 'string'
          ? images.codexModel
          : defaults.codexModel,
    codexRequestTimeoutSeconds: String(
      images?.['codex-request-timeout-seconds'] ?? images?.codexRequestTimeoutSeconds ?? '0'
    ),
    imageModel:
      typeof images?.['image-model'] === 'string'
        ? images['image-model']
        : typeof images?.imageModel === 'string'
          ? images.imageModel
          : defaults.imageModel,
    imageModels: parseStringList(images?.['image-models'] ?? images?.imageModels),
    enableFreePlanImageModel: imageFlag(
      images?.['enable-free-plan-image-model'],
      images?.enableFreePlanImageModel,
      defaults.enableFreePlanImageModel
    ),
    enableNAggregation: imageFlag(
      images?.['enable-n-aggregation'],
      images?.enableNAggregation,
      defaults.enableNAggregation
    ),
    enableStreamFlush: imageFlag(
      images?.['enable-stream-flush'],
      images?.enableStreamFlush,
      defaults.enableStreamFlush
    ),
    overrideResponseFormatUrl: imageFlag(
      images?.['override-response-format-url'],
      images?.overrideResponseFormatUrl,
      override,
      images?.overrideResponseFormatURL
    ),
    responseFormatUrlDataUrl: imageFlag(
      images?.['response-format-url-data-url'],
      images?.responseFormatUrlDataUrl,
      defaults.responseFormatUrlDataUrl,
      images?.responseFormatURLDataURL
    ),
    overrideTransparentBackground: imageFlag(
      images?.['override-transparent-background'],
      images?.overrideTransparentBackground,
      override
    ),
    overrideInputFidelity: imageFlag(
      images?.['override-input-fidelity'],
      images?.overrideInputFidelity,
      override
    ),
    unsupportedStatusCode:
      images?.['unsupported-status-code'] === undefined &&
      images?.unsupportedStatusCode === undefined
        ? defaults.unsupportedStatusCode
        : String(images?.['unsupported-status-code'] ?? images?.unsupportedStatusCode ?? ''),
    streamFlushIntervalMs: readFlushInterval(images, defaults.streamFlushIntervalMs),
    streamFlushMinBytes: readFlushMinBytes(images, defaults.streamFlushMinBytes),
    native: parseNativeImagesConfig(images?.native),
  };
}
