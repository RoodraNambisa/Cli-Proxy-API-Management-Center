import { isSeq, type YAMLMap } from 'yaml';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setStringInDoc,
  setIntFromStringInDoc,
  setNumberFromStringInDoc,
  normalizeStringListItems,
  areStringArraysEqual,
} from '@/features/config/document/yaml';
import {
  writeNativeImageEndpointInDoc,
  areNativeImagesEqual,
} from '@/features/config/document/images';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeImages({ doc, values, dirtyFields }: WriteContext) {
  const imagesDefaults = DEFAULT_VISUAL_VALUES.images;
  const imagesDefined =
    Object.keys(values.chatgptWebModelOutputFormats).length > 0 ||
    docHas(doc, ['images']) ||
    values.images.codexModel !== imagesDefaults.codexModel ||
    values.images.codexRequestTimeoutSeconds !== imagesDefaults.codexRequestTimeoutSeconds ||
    values.images.imageModel !== imagesDefaults.imageModel ||
    !areStringArraysEqual(values.images.imageModels, imagesDefaults.imageModels) ||
    !areStringArraysEqual(
      values.chatgptWebImageModels,
      DEFAULT_VISUAL_VALUES.chatgptWebImageModels
    ) ||
    values.images.enableFreePlanImageModel !== imagesDefaults.enableFreePlanImageModel ||
    values.images.enableNAggregation !== imagesDefaults.enableNAggregation ||
    values.images.enableStreamFlush !== imagesDefaults.enableStreamFlush ||
    values.images.overrideResponseFormatUrl !== imagesDefaults.overrideResponseFormatUrl ||
    values.images.responseFormatUrlDataUrl !== imagesDefaults.responseFormatUrlDataUrl ||
    values.images.overrideTransparentBackground !== imagesDefaults.overrideTransparentBackground ||
    values.images.overrideInputFidelity !== imagesDefaults.overrideInputFidelity ||
    values.images.unsupportedStatusCode !== imagesDefaults.unsupportedStatusCode ||
    values.images.streamFlushIntervalMs !== imagesDefaults.streamFlushIntervalMs ||
    values.images.streamFlushMinBytes !== imagesDefaults.streamFlushMinBytes ||
    values.chatgptWebImageUpstreamModel !== DEFAULT_VISUAL_VALUES.chatgptWebImageUpstreamModel ||
    values.chatgptWebImageReasoningMode !== DEFAULT_VISUAL_VALUES.chatgptWebImageReasoningMode ||
    values.chatgptWebIgnoreUnsupportedImageParams !==
      DEFAULT_VISUAL_VALUES.chatgptWebIgnoreUnsupportedImageParams ||
    values.chatgptWebSanitizeErrorResponses !==
      DEFAULT_VISUAL_VALUES.chatgptWebSanitizeErrorResponses ||
    values.chatgptWebAutoCleanupLibraryOnFull !==
      DEFAULT_VISUAL_VALUES.chatgptWebAutoCleanupLibraryOnFull ||
    values.chatgptWebNormalizeMismatchedImageMime !==
      DEFAULT_VISUAL_VALUES.chatgptWebNormalizeMismatchedImageMime ||
    values.chatgptWebRemoteImageUrlEnabled !==
      DEFAULT_VISUAL_VALUES.chatgptWebRemoteImageUrlEnabled ||
    values.chatgptWebRemoteImageUrlDownloadMode !==
      DEFAULT_VISUAL_VALUES.chatgptWebRemoteImageUrlDownloadMode ||
    values.chatgptWebNormalizeRemoteImageMime !==
      DEFAULT_VISUAL_VALUES.chatgptWebNormalizeRemoteImageMime ||
    values.chatgptWebAdaptSizeToAspectRatio !==
      DEFAULT_VISUAL_VALUES.chatgptWebAdaptSizeToAspectRatio ||
    values.chatgptWebGIFAllowAspectRatioMismatch !==
      DEFAULT_VISUAL_VALUES.chatgptWebGIFAllowAspectRatioMismatch ||
    values.chatgptWebGIFAspectRatioMaxErrorPercent !==
      DEFAULT_VISUAL_VALUES.chatgptWebGIFAspectRatioMaxErrorPercent ||
    values.chatgptWebStrictSize !== DEFAULT_VISUAL_VALUES.chatgptWebStrictSize ||
    values.chatgptWebAspectRatioMaxErrorPercent !==
      DEFAULT_VISUAL_VALUES.chatgptWebAspectRatioMaxErrorPercent ||
    values.chatgptWebResizeToRequestedSize !==
      DEFAULT_VISUAL_VALUES.chatgptWebResizeToRequestedSize ||
    values.chatgptWebResizeFilter !== DEFAULT_VISUAL_VALUES.chatgptWebResizeFilter ||
    values.chatgptWebMaxResizeEdgePixels !== DEFAULT_VISUAL_VALUES.chatgptWebMaxResizeEdgePixels ||
    values.chatgptWebMaxImageResponseMegabytes !==
      DEFAULT_VISUAL_VALUES.chatgptWebMaxImageResponseMegabytes ||
    values.chatgptWebMaxN !== DEFAULT_VISUAL_VALUES.chatgptWebMaxN ||
    values.chatgptWebNAggregationMaxRetries !==
      DEFAULT_VISUAL_VALUES.chatgptWebNAggregationMaxRetries ||
    values.chatgptWebNAggregationReturnPartial !==
      DEFAULT_VISUAL_VALUES.chatgptWebNAggregationReturnPartial ||
    values.chatgptWebNAggregationConcurrency !==
      DEFAULT_VISUAL_VALUES.chatgptWebNAggregationConcurrency ||
    values.chatgptWebImageMaxInFlight !== DEFAULT_VISUAL_VALUES.chatgptWebImageMaxInFlight ||
    values.chatgptWebImageAdmissionQueueSize !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionQueueSize ||
    values.chatgptWebImageAdmissionWaitMilliseconds !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionWaitMilliseconds ||
    values.chatgptWebImageMaxFinalizers !== DEFAULT_VISUAL_VALUES.chatgptWebImageMaxFinalizers ||
    values.chatgptWebImageCompletionReserveMegabytes !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageCompletionReserveMegabytes ||
    values.chatgptWebImageMemoryCapacityMegabytes !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryCapacityMegabytes ||
    values.chatgptWebImagePollConcurrency !==
      DEFAULT_VISUAL_VALUES.chatgptWebImagePollConcurrency ||
    values.chatgptWebImagePollStallBreakerEnabled !==
      DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallBreakerEnabled ||
    values.chatgptWebImagePollStallSeconds !==
      DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallSeconds ||
    values.chatgptWebImageRequestTimeoutSeconds !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageRequestTimeoutSeconds ||
    values.chatgptWebImageBootstrapTimeoutSeconds !== '0' ||
    values.chatgptWebImageBootstrapRetries !== '0' ||
    values.chatgptWebImageMemoryFinalizerConcurrency !==
      DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryFinalizerConcurrency ||
    docHas(doc, ['images', 'chatgpt-web']) ||
    docHas(doc, ['images', 'native']) ||
    !areNativeImagesEqual(values.images.native, imagesDefaults.native);
  if (imagesDefined) {
    ensureMapInDoc(doc, ['images']);
    setStringInDoc(doc, ['images', 'codex-model'], values.images.codexModel);
    setIntFromStringInDoc(
      doc,
      ['images', 'codex-request-timeout-seconds'],
      values.images.codexRequestTimeoutSeconds
    );
    doc.deleteIn(['images', 'codexRequestTimeoutSeconds']);
    setStringInDoc(doc, ['images', 'image-model'], values.images.imageModel);
    if (
      docHas(doc, ['images', 'image-models']) ||
      docHas(doc, ['images', 'imageModels']) ||
      values.images.imageModels.length > 0
    ) {
      doc.setIn(['images', 'image-models'], normalizeStringListItems(values.images.imageModels));
      doc.deleteIn(['images', 'imageModels']);
    }
    doc.setIn(['images', 'enable-free-plan-image-model'], values.images.enableFreePlanImageModel);
    doc.setIn(['images', 'enable-n-aggregation'], values.images.enableNAggregation);
    doc.setIn(['images', 'enable-stream-flush'], values.images.enableStreamFlush);
    doc.setIn(['images', 'override-response-format-url'], values.images.overrideResponseFormatUrl);
    doc.setIn(['images', 'response-format-url-data-url'], values.images.responseFormatUrlDataUrl);
    doc.setIn(
      ['images', 'override-transparent-background'],
      values.images.overrideTransparentBackground
    );
    doc.setIn(['images', 'override-input-fidelity'], values.images.overrideInputFidelity);
    setIntFromStringInDoc(
      doc,
      ['images', 'unsupported-status-code'],
      values.images.unsupportedStatusCode
    );
    setIntFromStringInDoc(
      doc,
      ['images', 'stream-flush-interval-ms'],
      values.images.streamFlushIntervalMs
    );
    setIntFromStringInDoc(
      doc,
      ['images', 'stream-flush-min-bytes'],
      values.images.streamFlushMinBytes
    );
    if (
      Object.keys(values.chatgptWebModelOutputFormats).length > 0 ||
      docHas(doc, ['images', 'chatgpt-web']) ||
      !areStringArraysEqual(
        values.chatgptWebImageModels,
        DEFAULT_VISUAL_VALUES.chatgptWebImageModels
      ) ||
      values.chatgptWebImageUpstreamModel !== DEFAULT_VISUAL_VALUES.chatgptWebImageUpstreamModel ||
      values.chatgptWebImageReasoningMode !== DEFAULT_VISUAL_VALUES.chatgptWebImageReasoningMode ||
      values.chatgptWebIgnoreUnsupportedImageParams !==
        DEFAULT_VISUAL_VALUES.chatgptWebIgnoreUnsupportedImageParams ||
      values.chatgptWebSanitizeErrorResponses !==
        DEFAULT_VISUAL_VALUES.chatgptWebSanitizeErrorResponses ||
      values.chatgptWebAutoCleanupLibraryOnFull !==
        DEFAULT_VISUAL_VALUES.chatgptWebAutoCleanupLibraryOnFull ||
      values.chatgptWebNormalizeMismatchedImageMime !==
        DEFAULT_VISUAL_VALUES.chatgptWebNormalizeMismatchedImageMime ||
      values.chatgptWebRemoteImageUrlEnabled !==
        DEFAULT_VISUAL_VALUES.chatgptWebRemoteImageUrlEnabled ||
      values.chatgptWebRemoteImageUrlDownloadMode !==
        DEFAULT_VISUAL_VALUES.chatgptWebRemoteImageUrlDownloadMode ||
      values.chatgptWebNormalizeRemoteImageMime !==
        DEFAULT_VISUAL_VALUES.chatgptWebNormalizeRemoteImageMime ||
      values.chatgptWebAdaptSizeToAspectRatio !==
        DEFAULT_VISUAL_VALUES.chatgptWebAdaptSizeToAspectRatio ||
      values.chatgptWebGIFAllowAspectRatioMismatch !==
        DEFAULT_VISUAL_VALUES.chatgptWebGIFAllowAspectRatioMismatch ||
      values.chatgptWebGIFAspectRatioMaxErrorPercent !==
        DEFAULT_VISUAL_VALUES.chatgptWebGIFAspectRatioMaxErrorPercent ||
      values.chatgptWebStrictSize !== DEFAULT_VISUAL_VALUES.chatgptWebStrictSize ||
      values.chatgptWebAspectRatioMaxErrorPercent !==
        DEFAULT_VISUAL_VALUES.chatgptWebAspectRatioMaxErrorPercent ||
      values.chatgptWebResizeToRequestedSize !==
        DEFAULT_VISUAL_VALUES.chatgptWebResizeToRequestedSize ||
      values.chatgptWebResizeFilter !== DEFAULT_VISUAL_VALUES.chatgptWebResizeFilter ||
      values.chatgptWebMaxResizeEdgePixels !==
        DEFAULT_VISUAL_VALUES.chatgptWebMaxResizeEdgePixels ||
      values.chatgptWebMaxImageResponseMegabytes !==
        DEFAULT_VISUAL_VALUES.chatgptWebMaxImageResponseMegabytes ||
      values.chatgptWebMaxN !== DEFAULT_VISUAL_VALUES.chatgptWebMaxN ||
      values.chatgptWebNAggregationMaxRetries !==
        DEFAULT_VISUAL_VALUES.chatgptWebNAggregationMaxRetries ||
      values.chatgptWebNAggregationReturnPartial !==
        DEFAULT_VISUAL_VALUES.chatgptWebNAggregationReturnPartial ||
      values.chatgptWebNAggregationConcurrency !==
        DEFAULT_VISUAL_VALUES.chatgptWebNAggregationConcurrency ||
      values.chatgptWebImageMaxInFlight !== DEFAULT_VISUAL_VALUES.chatgptWebImageMaxInFlight ||
      values.chatgptWebImageAdmissionQueueSize !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionQueueSize ||
      values.chatgptWebImageAdmissionWaitMilliseconds !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionWaitMilliseconds ||
      values.chatgptWebImageMaxFinalizers !== DEFAULT_VISUAL_VALUES.chatgptWebImageMaxFinalizers ||
      values.chatgptWebImageCompletionReserveMegabytes !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageCompletionReserveMegabytes ||
      values.chatgptWebImageMemoryCapacityMegabytes !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryCapacityMegabytes ||
      values.chatgptWebImagePollConcurrency !==
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollConcurrency ||
      values.chatgptWebImagePollStallBreakerEnabled !==
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallBreakerEnabled ||
      values.chatgptWebImagePollStallSeconds !==
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallSeconds ||
      values.chatgptWebImageRequestTimeoutSeconds !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageRequestTimeoutSeconds ||
      values.chatgptWebImageBootstrapTimeoutSeconds !== '0' ||
      values.chatgptWebImageBootstrapRetries !== '0' ||
      values.chatgptWebImageMemoryFinalizerConcurrency !==
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryFinalizerConcurrency
    ) {
      ensureMapInDoc(doc, ['images', 'chatgpt-web']);
      if (dirtyFields.has('chatgptWebModelOutputFormats')) {
        const formatsPath = ['images', 'chatgpt-web', 'model-output-formats'];
        const formats = values.chatgptWebModelOutputFormats;
        if (Object.keys(formats).length) {
          ensureMapInDoc(doc, formatsPath);
          const previous = doc.getIn(formatsPath) as YAMLMap;
          for (const item of [...previous.items]) {
            const key = String(item.key);
            if (!Object.prototype.hasOwnProperty.call(formats, key))
              doc.deleteIn([...formatsPath, key]);
          }
          for (const [model, allowed] of Object.entries(formats)) {
            const path = [...formatsPath, model];
            const node = doc.getIn(path);
            const current = isSeq(node) ? node.toJSON() : undefined;
            if (JSON.stringify(current) !== JSON.stringify(allowed)) doc.setIn(path, allowed);
          }
        } else {
          doc.deleteIn(formatsPath);
        }
      }
      if (
        docHas(doc, ['images', 'chatgpt-web', 'image-models']) ||
        docHas(doc, ['images', 'chatgpt-web', 'imageModels']) ||
        values.chatgptWebImageModels.length > 0
      ) {
        doc.setIn(
          ['images', 'chatgpt-web', 'image-models'],
          normalizeStringListItems(values.chatgptWebImageModels)
        );
        doc.deleteIn(['images', 'chatgpt-web', 'imageModels']);
      }
      setStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'upstream-model'],
        values.chatgptWebImageUpstreamModel
      );
      doc.deleteIn(['images', 'chatgpt-web', 'reasoningMode']);
      setStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'reasoning-mode'],
        values.chatgptWebImageReasoningMode.trim().toLowerCase() || 'auto'
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'ignore-unsupported-params'],
        values.chatgptWebIgnoreUnsupportedImageParams
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'sanitize-error-responses'],
        values.chatgptWebSanitizeErrorResponses
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'auto-cleanup-library-on-full'],
        values.chatgptWebAutoCleanupLibraryOnFull
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'normalize-mismatched-image-mime'],
        values.chatgptWebNormalizeMismatchedImageMime
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'remote-image-url-enabled'],
        values.chatgptWebRemoteImageUrlEnabled
      );
      setStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'remote-image-url-download-mode'],
        values.chatgptWebRemoteImageUrlDownloadMode
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'normalize-remote-image-mime'],
        values.chatgptWebNormalizeRemoteImageMime
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'adapt-size-to-aspect-ratio'],
        values.chatgptWebAdaptSizeToAspectRatio
      );
      doc.setIn(['images', 'chatgpt-web', 'strict-size'], values.chatgptWebStrictSize);
      if (dirtyFields.has('chatgptWebGIFAllowAspectRatioMismatch')) {
        doc.setIn(
          ['images', 'chatgpt-web', 'gif-allow-aspect-ratio-mismatch'],
          values.chatgptWebGIFAllowAspectRatioMismatch
        );
      }
      if (dirtyFields.has('chatgptWebGIFAspectRatioMaxErrorPercent')) {
        setNumberFromStringInDoc(
          doc,
          ['images', 'chatgpt-web', 'gif-aspect-ratio-max-error-percent'],
          values.chatgptWebGIFAspectRatioMaxErrorPercent
        );
      }
      setNumberFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'aspect-ratio-max-error-percent'],
        values.chatgptWebAspectRatioMaxErrorPercent
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'resize-to-requested-size'],
        values.chatgptWebResizeToRequestedSize
      );
      setStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'resize-filter'],
        values.chatgptWebResizeFilter
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'max-resize-edge-pixels'],
        values.chatgptWebMaxResizeEdgePixels
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'max-image-response-megabytes'],
        values.chatgptWebMaxImageResponseMegabytes
      );
      setIntFromStringInDoc(doc, ['images', 'chatgpt-web', 'max-n'], values.chatgptWebMaxN);
      if (dirtyFields.has('chatgptWebNAggregationMaxRetries')) {
        setIntFromStringInDoc(
          doc,
          ['images', 'chatgpt-web', 'n-aggregation-max-retries'],
          values.chatgptWebNAggregationMaxRetries
        );
      }
      if (dirtyFields.has('chatgptWebNAggregationReturnPartial')) {
        doc.setIn(
          ['images', 'chatgpt-web', 'n-aggregation-return-partial'],
          values.chatgptWebNAggregationReturnPartial
        );
      }
      if (dirtyFields.has('chatgptWebNAggregationConcurrency')) {
        setIntFromStringInDoc(
          doc,
          ['images', 'chatgpt-web', 'n-aggregation-concurrency'],
          values.chatgptWebNAggregationConcurrency
        );
      }
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'max-in-flight'],
        values.chatgptWebImageMaxInFlight
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'admission-queue-size'],
        values.chatgptWebImageAdmissionQueueSize
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'admission-wait-milliseconds'],
        values.chatgptWebImageAdmissionWaitMilliseconds
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'max-finalizers'],
        values.chatgptWebImageMaxFinalizers
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'completion-reserve-megabytes'],
        values.chatgptWebImageCompletionReserveMegabytes
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'memory-capacity-megabytes'],
        values.chatgptWebImageMemoryCapacityMegabytes
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'poll-concurrency'],
        values.chatgptWebImagePollConcurrency
      );
      doc.setIn(
        ['images', 'chatgpt-web', 'poll-stall-breaker-enabled'],
        values.chatgptWebImagePollStallBreakerEnabled
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'poll-stall-seconds'],
        values.chatgptWebImagePollStallSeconds
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'request-timeout-seconds'],
        values.chatgptWebImageRequestTimeoutSeconds
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'bootstrap-timeout-seconds'],
        values.chatgptWebImageBootstrapTimeoutSeconds
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'bootstrap-retries'],
        values.chatgptWebImageBootstrapRetries
      );
      setIntFromStringInDoc(
        doc,
        ['images', 'chatgpt-web', 'memory-finalizer-concurrency'],
        values.chatgptWebImageMemoryFinalizerConcurrency
      );
      for (const legacyKey of [
        'maxInFlight',
        'admissionQueueSize',
        'admissionWaitMilliseconds',
        'maxFinalizers',
        'completionReserveMegabytes',
        'memoryCapacityMegabytes',
        'pollConcurrency',
        'pollStallBreakerEnabled',
        'pollStallSeconds',
        'requestTimeoutSeconds',
        'bootstrapTimeoutSeconds',
        'bootstrapRetries',
        'memoryFinalizerConcurrency',
        'remoteImageUrlEnabled',
        'remoteImageUrlDownloadMode',
        'sanitizeErrorResponses',
        'autoCleanupLibraryOnFull',
        'normalizeMismatchedImageMime',
        'normalizeRemoteImageMime',
      ]) {
        if (docHas(doc, ['images', 'chatgpt-web', legacyKey])) {
          doc.deleteIn(['images', 'chatgpt-web', legacyKey]);
        }
      }
      deleteIfMapEmpty(doc, ['images', 'chatgpt-web']);
    }
    if (
      docHas(doc, ['images', 'native']) ||
      !areNativeImagesEqual(values.images.native, imagesDefaults.native)
    ) {
      ensureMapInDoc(doc, ['images', 'native']);
      writeNativeImageEndpointInDoc(
        doc,
        ['images', 'native', 'generations'],
        values.images.native.generations,
        imagesDefaults.native.generations
      );
      writeNativeImageEndpointInDoc(
        doc,
        ['images', 'native', 'edits'],
        values.images.native.edits,
        imagesDefaults.native.edits
      );
      deleteIfMapEmpty(doc, ['images', 'native']);
    }
    deleteIfMapEmpty(doc, ['images']);
  }
}
